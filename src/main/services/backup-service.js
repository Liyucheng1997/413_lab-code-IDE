// 未保存内容的备份：编辑过程中写到 userData/backups，正常保存或放弃后删除。
// IDE 崩溃、断电或被强制结束后，下次打开同一个文件夹时据此恢复。
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { writeJson, readJson } = require('../lib/json-store');

const dir = () => path.join(app.getPath('userData'), 'backups');
const fileFor = (id) => path.join(dir(), id + '.json');
const owners = new Map(); // 备份 id → 正在使用它的窗口 id

function check(id) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error('无效的备份 id');
}

function write(senderId, id, data) {
  check(id);
  owners.set(id, senderId);
  writeJson(fileFor(id), { ...data, time: Date.now() });
}

function remove(id) {
  check(id);
  owners.delete(id);
  fs.rmSync(fileFor(id), { force: true });
}

// 某个文件夹（root 为空表示没有打开文件夹）遗留的备份；别的窗口正在编辑的不算
function list(senderId, root) {
  let names;
  try {
    names = fs.readdirSync(dir());
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const id = name.slice(0, -5);
    const owner = owners.get(id);
    if (owner !== undefined && owner !== senderId) continue;
    const { data, error } = readJson(path.join(dir(), name));
    if (error || typeof data.content !== 'string') continue;
    if ((data.root || '').toLowerCase() === (root || '').toLowerCase()) out.push({ id, ...data });
  }
  return out.sort((a, b) => a.time - b.time);
}

function disposeFor(senderId) {
  for (const [id, owner] of owners) if (owner === senderId) owners.delete(id);
}

function register(ipc) {
  ipc.handle('backup:write', (e, id, data) => write(e.sender.id, id, data));
  ipc.handle('backup:remove', (_e, id) => remove(id));
  ipc.handle('backup:list', (e, root) => list(e.sender.id, root));
}

module.exports = { register, disposeFor };
