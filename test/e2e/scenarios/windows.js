// 多窗口：再次启动复用同一个进程、同一文件夹不重复打开、设置同步、窗口关闭时清理自己的终端。
const assert = require('node:assert');
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { until, page, booted } = require('../util');

module.exports = async ({ win }) => {
  const root = process.env.E2E_PROJECT;
  const other = path.join(process.env.E2E_WORK, 'other');
  await booted(win, root);

  app.emit('second-instance', {}, [process.execPath, app.getAppPath(), 'other'], process.env.E2E_WORK);
  const win2 = await until(() => BrowserWindow.getAllWindows().find((w) => w !== win), '第二个窗口');
  await booted(win2, other);

  // 在窗口 2 里打开窗口 1 的文件夹：不切换，留在原来的文件夹
  await page(win2)(`await T.openFolder(${JSON.stringify(root)})`);
  assert.equal(await page(win2)('return T.ctx.root'), other);
  app.emit('second-instance', {}, [process.execPath, app.getAppPath(), root], root);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(BrowserWindow.getAllWindows().length, 2);

  await page(win2)('await window.ide.settings.set({ fontSize: 19 })');
  await until(() => page(win)('return T.ctx.settings.fontSize === 19'), '设置同步');

  // 终端输出只发给创建它的窗口
  await page(win)('window.__got = 0; window.ide.term.onData(() => window.__got++)');
  await page(win2)('window.__got = 0; window.ide.term.onData(() => window.__got++); await window.ide.term.create({})');
  await until(() => page(win2)('return window.__got > 0'), '终端输出');
  assert.equal(await page(win)('return window.__got'), 0);

  win2.close();
  await until(() => win2.isDestroyed(), '关闭窗口 2');
  assert.equal(await page(win)('return T.ctx.root'), root);
};
module.exports.setup = ({ work }) => {
  fs.mkdirSync(path.join(work, 'other'));
};
