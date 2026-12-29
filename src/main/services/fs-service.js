// 文件系统服务：读写、目录列表、新建/重命名/删除、文件索引、目录监听。
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { shell } = require('electron');
const glob = require('../lib/glob');
const codec = require('../lib/text-codec');
const { listFiles } = require('../lib/search-core');
const { emitter } = require('../lib/ipc');
const settings = require('./settings');
const log = require('./logger');

const IMAGE_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
const MAX_TEXT_SIZE = 50 * 1024 * 1024;

const watchers = new Map(); // 窗口 id → { watcher, timer, pending }

function excluder(root) {
  const test = glob.compile(settings.get().excludeGlobs);
  return (abs) => {
    if (!test) return false;
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    return rel && test(rel);
  };
}

async function readDir(dir) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const list = entries.map((e) => {
    const p = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) {
      try {
        isDir = fs.statSync(p).isDirectory();
      } catch {}
    }
    return { name: e.name, path: p, isDir };
  });
  list.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })));
  return list;
}

// encoding 为空时自动识别；指定时按该编码打开（状态栏“通过编码重新打开”）
async function readFile(file, encoding) {
  const stat = await fsp.stat(file);
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_EXT[ext] && !encoding) {
    const buf = await fsp.readFile(file);
    return { kind: 'image', size: stat.size, mtime: stat.mtimeMs, dataUrl: `data:${IMAGE_EXT[ext]};base64,${buf.toString('base64')}` };
  }
  if (stat.size > MAX_TEXT_SIZE) return { kind: 'toolarge', size: stat.size, mtime: stat.mtimeMs };
  const buf = await fsp.readFile(file);
  if (!encoding && codec.looksBinary(buf)) return { kind: 'binary', size: stat.size, mtime: stat.mtimeMs };
  const r = encoding ? { text: codec.decodeAs(buf, encoding), encoding } : codec.decode(buf, settings.get().fallbackEncoding);
  return { kind: 'text', content: r.text, encoding: r.encoding, size: stat.size, mtime: stat.mtimeMs };
}

// 写入文本。返回 { mtime }，或者没有写入的原因：
//   { conflict: true }     磁盘上的文件在 expectMtime 之后被别的程序改过，且内容不同
//   { unencodable: true }  内容里有该编码表示不了的字符
async function writeFile(file, content, encoding = 'utf8', { expectMtime } = {}) {
  if (!codec.canEncode(content, encoding)) return { unencodable: true };
  const data = codec.encode(content, encoding);
  if (expectMtime) {
    const st = await fsp.stat(file).catch(() => null);
    if (st && Math.abs(st.mtimeMs - expectMtime) >= 1 && !(await fsp.readFile(file)).equals(data)) return { conflict: true };
  }
  await fsp.mkdir(path.dirname(file), { recursive: true });
  // 直接写原文件而不是“临时文件 + 改名”：后者会破坏符号链接、硬链接和文件权限。
  // 写到一半断电的情况由未保存内容的备份兜底（保存成功后才删除备份）
  await fsp.writeFile(file, data);
  return { mtime: (await fsp.stat(file)).mtimeMs };
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function createFile(file) {
  if (await exists(file)) throw new Error('已存在同名文件：' + path.basename(file));
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, '');
}

async function createDir(dir) {
  if (await exists(dir)) throw new Error('已存在同名文件夹：' + path.basename(dir));
  await fsp.mkdir(dir, { recursive: true });
}

async function rename(from, to) {
  if (from.toLowerCase() !== to.toLowerCase() && (await exists(to))) throw new Error('目标已存在：' + path.basename(to));
  await fsp.rename(from, to);
}

// 删除走系统回收站，可以恢复
async function remove(p) {
  await shell.trashItem(p);
}

async function copy(from, toDir) {
  let target = path.join(toDir, path.basename(from));
  if (path.resolve(target) === path.resolve(from) || (await exists(target))) {
    const ext = path.extname(from);
    const base = path.basename(from, ext);
    let n = 1;
    do target = path.join(toDir, `${base} copy${n > 1 ? ' ' + n : ''}${ext}`);
    while (await exists(target) && ++n);
  }
  await fsp.cp(from, target, { recursive: true });
  return target;
}

// 列出工作区所有文件（用于 Ctrl+P 快速打开），跳过排除目录
const listAllFiles = (root) => listFiles(root, settings.get().excludeGlobs);

// 监听整个工作区，合并 150ms 内的变化后统一通知该窗口
function watch(sender, root) {
  unwatch(sender.id);
  const emit = emitter(sender);
  const isExcluded = excluder(root);
  const w = { watcher: null, timer: null, pending: new Set() };
  try {
    w.watcher = fs.watch(root, { recursive: true }, (_type, name) => {
      if (!name) return;
      const abs = path.join(root, name.toString());
      if (isExcluded(abs) && !abs.endsWith(`${path.sep}.git${path.sep}HEAD`)) return;
      w.pending.add(abs);
      clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        const paths = [...w.pending];
        w.pending.clear();
        emit('fs:changed', { root, paths });
      }, 150);
    });
    w.watcher.on('error', (err) => {
      log.warn('文件监听中断：', root, err.message);
      unwatch(sender.id);
    });
    watchers.set(sender.id, w);
  } catch (err) {
    log.warn('无法监听文件夹：', root, err.message);
  }
}

function unwatch(senderId) {
  const w = watchers.get(senderId);
  if (!w) return;
  watchers.delete(senderId);
  clearTimeout(w.timer);
  w.watcher.close();
}

function register(ipc) {
  ipc.handle('fs:read-dir', (_e, dir) => readDir(dir));
  ipc.handle('fs:read-file', (_e, file, encoding) => readFile(file, encoding));
  ipc.handle('fs:write-file', (_e, file, content, encoding, opts) => writeFile(file, content, encoding, opts));
  ipc.handle('fs:create-file', (_e, file) => createFile(file));
  ipc.handle('fs:create-dir', (_e, dir) => createDir(dir));
  ipc.handle('fs:rename', (_e, from, to) => rename(from, to));
  ipc.handle('fs:delete', (_e, p) => remove(p));
  ipc.handle('fs:copy', (_e, from, toDir) => copy(from, toDir));
  ipc.handle('fs:exists', (_e, p) => exists(p));
  ipc.handle('fs:stat', async (_e, p) => {
    try {
      const s = await fsp.stat(p);
      return { isDir: s.isDirectory(), size: s.size, mtime: s.mtimeMs };
    } catch {
      return null;
    }
  });
  ipc.handle('fs:list-all', (_e, root) => listAllFiles(root));
  ipc.handle('fs:watch', (e, root) => watch(e.sender, root));
}

module.exports = { register, disposeFor: unwatch, readFile };
