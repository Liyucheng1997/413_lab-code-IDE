// 场景脚本共用的小工具。所有代码都在被测 IDE 的主进程里运行。
async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('等待超时：' + what);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// 在某个窗口的界面里执行代码，T 是调试入口（window.__turing）
const page = (win) => (code) => win.webContents.executeJavaScript(`(async () => { const T = window.__turing; ${code} })()`, true);

const booted = (win, root) => until(() => page(win)(`return !!T && T.booted && (${JSON.stringify(root || null)} === null || T.ctx.root === ${JSON.stringify(root || null)})`), '界面启动');

// 在当前文件里插入文字
const type = (text, line = 1) => `T.editors.activeDoc().model.pushEditOperations([], [{ range: new T.ctx.monaco.Range(${line}, 1, ${line}, 1), text: ${JSON.stringify(text)} }], () => null);`;

// 点对话框里的按钮
const click = (win, label) => until(() => page(win)(`const b = [...document.querySelectorAll('.modal .btn')].find((x) => x.textContent === ${JSON.stringify(label)}); if (b) b.click(); return !!b;`), `按钮“${label}”`);

module.exports = { until, page, booted, type, click };
