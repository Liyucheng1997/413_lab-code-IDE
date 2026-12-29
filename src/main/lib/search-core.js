// 跨文件搜索与替换的核心（纯 Node，不依赖 Electron），在工作线程里运行，见 search-worker.js。
const fsp = require('fs').promises;
const path = require('path');
const glob = require('./glob');
const codec = require('./text-codec');

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const CONCURRENCY = 24;

// 列出目录下所有文件，跳过排除的路径
async function listFiles(root, excludeGlobs, limit = 50000) {
  const excluded = glob.compile(excludeGlobs);
  const out = [];
  let level = [root];
  while (level.length && out.length < limit) {
    const next = [];
    await pool(level, CONCURRENCY, async (dir) => {
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (excluded && excluded(path.relative(root, p).replace(/\\/g, '/'))) continue;
        if (e.isDirectory()) next.push(p);
        else if (e.isFile()) out.push(p);
      }
    });
    level = next;
  }
  // 并发读取的完成顺序不固定，排序后结果才稳定
  return out.sort().slice(0, limit);
}

async function pool(items, size, fn) {
  let i = 0;
  const run = async () => {
    while (i < items.length) await fn(items[i], i++);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

function buildRegex({ query, isRegex, matchCase, wholeWord }) {
  let src = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // \b 只认 ASCII 单词，中文要用 Unicode 属性判断边界
  if (wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  const flags = 'g' + (matchCase ? '' : 'i');
  if (!wholeWord) return new RegExp(src, flags);
  try {
    return new RegExp(src, flags + 'u');
  } catch {
    // 用户的正则在 u 模式下不合法（例如多余的转义），退回 \b
    return new RegExp(`\\b(?:${isRegex ? query : src})\\b`, flags);
  }
}

async function candidates(root, opts) {
  const files = await listFiles(root, opts.excludeGlobs || []);
  const inc = glob.compile(String(opts.include || '').split(','));
  const exc = glob.compile(String(opts.exclude || '').split(','));
  return files.filter((f) => {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    return (!inc || inc(rel)) && !(exc && exc(rel));
  });
}

async function readText(file, fallback) {
  const stat = await fsp.stat(file);
  if (stat.size > MAX_FILE_SIZE) return null;
  const buf = await fsp.readFile(file);
  return codec.looksBinary(buf) ? null : codec.decode(buf, fallback);
}

// 找出一行里的所有非空匹配
function matchLine(re, line, each) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(line))) {
    if (!m[0].length) {
      re.lastIndex++;
      continue;
    }
    if (each(m) === false) return;
  }
}

function searchText(text, re, max) {
  const matches = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length && matches.length < max; i++) {
    const line = lines[i];
    matchLine(re, line, (m) => {
      const start = Math.max(0, m.index - 40); // 预览文本过长时截取匹配附近的内容
      matches.push({ line: i + 1, col: m.index + 1, length: m[0].length, preview: line.slice(start, m.index + m[0].length + 80), previewOffset: m.index - start });
      return matches.length < max;
    });
  }
  return matches;
}

async function search(root, opts) {
  if (!opts.query) return { results: [], total: 0, truncated: false };
  try {
    buildRegex(opts);
  } catch (err) {
    return { error: '正则表达式无效：' + err.message, results: [], total: 0 };
  }
  const max = opts.maxResults || 20000;
  const files = await candidates(root, opts);
  const found = new Array(files.length);
  let total = 0;
  await pool(files, CONCURRENCY, async (file, i) => {
    if (total >= max) return;
    const doc = await readText(file, opts.fallbackEncoding).catch(() => null);
    if (!doc) return;
    const matches = searchText(doc.text, buildRegex(opts), max);
    if (!matches.length) return;
    found[i] = { file, matches };
    total += matches.length;
  });
  // 按文件顺序整理，并裁到上限
  const results = [];
  let count = 0;
  for (const r of found) {
    if (!r) continue;
    if (count >= max) break;
    r.matches = r.matches.slice(0, max - count);
    count += r.matches.length;
    results.push(r);
  }
  return { results, total: count, truncated: total >= max };
}

// 展开替换文本里的 $1、$&、$<name>、$$（与 String.replace 一致）
function expand(tpl, m) {
  return tpl.replace(/\$(\$|&|<([^>]+)>|\d{1,2})/g, (all, key, name) => {
    if (key === '$') return '$';
    if (key === '&') return m[0];
    if (name !== undefined) return m.groups ? m.groups[name] || '' : all;
    let n = +key;
    if (n > 0 && n < m.length) return m[n] || '';
    n = +key[0];
    return key.length === 2 && n > 0 && n < m.length ? (m[n] || '') + key[1] : all;
  });
}

// 逐行替换，和搜索的匹配范围保持一致：搜到几处就替换几处，不会误吞换行
function replaceText(text, opts, replacement) {
  const re = buildRegex(opts);
  let count = 0;
  const out = text.split(/(\r?\n)/).map((line, i) => {
    if (i % 2) return line;
    let last = 0;
    let s = '';
    matchLine(re, line, (m) => {
      s += line.slice(last, m.index) + (opts.isRegex ? expand(replacement, m) : replacement);
      last = m.index + m[0].length;
      count++;
    });
    return s + line.slice(last);
  });
  return { text: count ? out.join('') : text, count };
}

async function replace(root, opts, replacement, onlyFiles) {
  const files = onlyFiles && onlyFiles.length ? onlyFiles : await candidates(root, opts);
  let count = 0;
  const changed = [];
  const failed = [];
  for (const file of files) {
    try {
      const doc = await readText(file, opts.fallbackEncoding);
      if (!doc) continue;
      const r = replaceText(doc.text, opts, replacement);
      if (!r.count) continue;
      if (!codec.canEncode(r.text, doc.encoding)) throw new Error(`替换内容无法用文件原来的编码（${doc.encoding}）保存`);
      await fsp.writeFile(file, codec.encode(r.text, doc.encoding));
      count += r.count;
      changed.push(file);
    } catch (err) {
      failed.push({ file, message: err.message });
    }
  }
  return { count, files: changed, failed };
}

module.exports = { listFiles, buildRegex, searchText, search, replaceText, replace };
