// 从 Lumen IDE（1.x）升级：把旧数据目录里的设置、会话状态和加密的 API Key 带过来。
// 必须在 app ready 之前调用：API Key 的解密密钥在 Local State 里，Chromium 启动时就会读取它。
const fs = require('fs');
const path = require('path');

const FILES = ['settings.json', 'state.json', 'ai-key.bin', 'Local State'];

function migrate(from, to) {
  if (!fs.existsSync(from) || fs.existsSync(path.join(to, 'settings.json'))) return [];
  const copied = [];
  fs.mkdirSync(to, { recursive: true });
  for (const name of FILES) {
    const src = path.join(from, name);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(to, name)); // 只复制，旧目录原样保留
    copied.push(name);
  }
  return copied;
}

module.exports = { migrate };
