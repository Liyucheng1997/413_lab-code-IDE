// JSON 文件读写：先写临时文件再改名，写到一半断电或崩溃也不会留下半个文件。
const fs = require('fs');
const path = require('path');

let seq = 0;

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${seq++}.tmp`;
  fs.writeFileSync(tmp, data);
  // Windows 上目标文件正被杀毒软件或同步盘占用时，改名会短暂失败
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        fs.rmSync(tmp, { force: true });
        throw err;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1));
    }
  }
}

const writeJson = (file, data) => writeAtomic(file, JSON.stringify(data, null, 2));

// 允许整行 // 注释。返回 { data, error }：文件不存在时 data 为 {}；内容损坏时 error 说明原因
function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' ? { data: {}, missing: true } : { data: {}, error: err.message };
  }
  try {
    const data = JSON.parse(text.replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, '') || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { data: {}, error: '最外层必须是 { … }' };
    return { data };
  } catch (err) {
    return { data: {}, error: err.message };
  }
}

// 把损坏的文件改名留底，返回备份路径
function setAside(file) {
  const bak = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  try {
    fs.renameSync(file, bak);
    return bak;
  } catch {
    return null;
  }
}

module.exports = { writeAtomic, writeJson, readJson, setAside };
