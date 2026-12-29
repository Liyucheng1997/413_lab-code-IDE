// 从 Lumen IDE 1.x 升级：设置、最近打开和加密保存的 API Key 都能带过来。
// 第一次启动用来生成一份“旧版”数据，第二次用全新的数据目录启动并检查迁移结果。
const assert = require('node:assert');
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { page, booted } = require('../util');

const FAKE_KEY = 'sk-ant-e2e-not-a-real-key-0000'; // 只用来验证加密数据能解开，不会发出请求

module.exports = async ({ win }) => {
  const p = page(win);
  const legacy = path.join(process.env.E2E_WORK, 'legacy');
  await booted(win, process.env.E2E_PROJECT);
  if (process.env.E2E_LAUNCH === '1') {
    await new Promise((r) => setTimeout(r, 1000)); // 等启动时的会话保存写完，免得盖掉下面写入的内容
    await p(`await window.ide.settings.set({ fontSize: 17 }); await window.ide.ai.setKey('${FAKE_KEY}'); await window.ide.state.set({ recent: ['C:\\\\旧项目'] });`);
    await new Promise((r) => setTimeout(r, 11000)); // Chromium 每 10 秒写一次 Local State
    fs.mkdirSync(legacy);
    for (const f of ['settings.json', 'state.json', 'ai-key.bin', 'Local State']) fs.copyFileSync(path.join(app.getPath('userData'), f), path.join(legacy, f));
    // 模拟新装：清掉新目录里的设置
    for (const f of ['settings.json', 'state.json', 'ai-key.bin', 'Local State']) fs.rmSync(path.join(app.getPath('userData'), f), { force: true });
    require('../../../src/main/services/settings').flush();
    fs.rmSync(path.join(app.getPath('userData'), 'state.json'), { force: true });
    return;
  }
  assert.equal(await p('return T.ctx.settings.fontSize'), 17);
  assert.ok((await p('return (await window.ide.state.get()).recent')).includes('C:\\旧项目'));
  const c = await p('return window.ide.ai.config()');
  assert.equal(c.keyHint, 'sk-ant-…0000');
};
module.exports.launches = 2;
