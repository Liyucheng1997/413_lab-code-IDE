// 未保存内容的恢复：界面崩溃后自动恢复；整个进程被强制结束后，下次启动恢复；选择“不保存”则不再恢复。
const assert = require('node:assert');
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { until, page, booted, type, click } = require('../util');

const backups = () => {
  try {
    return fs.readdirSync(path.join(app.getPath('userData'), 'backups')).filter((f) => f.endsWith('.json')).length;
  } catch {
    return 0;
  }
};

module.exports = async ({ win }) => {
  const root = process.env.E2E_PROJECT;
  const file = path.join(root, 'a.txt');
  const p = page(win);
  const content = () => p(`const d = T.editors.getDoc(${JSON.stringify(file)}); return d && d.isDirty() && d.model.getValue()`);
  await booted(win, root);

  if (process.env.E2E_LAUNCH === '1') {
    await p(`await T.editors.openFile(${JSON.stringify(file)}, { pinned: true }); ${type('未保存')}`);
    await p(`T.editors.newFile(); ${type('草稿')}`);
    await until(() => backups() === 2, '写入备份');
    win.webContents.forcefullyCrashRenderer();
    await until(async () => (await content()) === '未保存原文\n', '崩溃后恢复');
    assert.equal(fs.readFileSync(file, 'utf8'), '原文\n');
    console.log('[e2e:killed]');
    process.kill(process.pid, 'SIGKILL');
  }
  if (process.env.E2E_LAUNCH === '2') {
    await until(async () => (await content()) === '未保存原文\n', '重启后恢复');
    assert.ok(await p('return T.editors.allDocs().some((d) => d.untitled && d.model.getValue() === "草稿")'));
    // 关闭窗口时选“不保存”
    const { BrowserWindow } = require('electron');
    app.removeAllListeners('window-all-closed');
    app.on('window-all-closed', () => {});
    win.close();
    await click(win, '不保存');
    await until(() => BrowserWindow.getAllWindows().length === 0, '窗口关闭');
    assert.equal(backups(), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), '原文\n');
  }
};
module.exports.launches = 2;
module.exports.setup = ({ project }) => fs.writeFileSync(path.join(project, 'a.txt'), '原文\n');
