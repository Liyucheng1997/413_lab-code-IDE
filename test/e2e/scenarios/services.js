// 语言服务器、调试、AI 助手执行命令：确认消息能送回发起的窗口。
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { until, page, booted } = require('../util');

module.exports = async ({ win }) => {
  const root = process.env.E2E_PROJECT;
  const p = page(win);
  const open = (n) => p(`await T.editors.openFile(${JSON.stringify(path.join(root, n))}, { pinned: true });`);
  await booted(win, root);

  // Pyright 启动并报告未定义变量
  await open('bad.py');
  await until(() => p(`return T.ctx.monaco.editor.getModelMarkers({ owner: 'lsp' }).some((m) => m.message.includes('not_defined'))`), 'Python 诊断', 40000);

  // Node 调试：停在断点，读到变量，继续到结束
  const file = path.join(root, 'dbg.js');
  await p(`window.__dap = []; window.ide.dap.onEvent((e) => window.__dap.push(e));`);
  const s = await p(`return window.ide.dap.start(${JSON.stringify(file)}, { breakpoints: { ${JSON.stringify(file)}: [{ line: 2 }] } })`);
  assert.ok(s.id, s.message);
  const stopped = await until(() => p(`return window.__dap.find((e) => e.event === 'stopped')`), '断点命中');
  const evaluated = await p(`const st = await window.ide.dap.request(${s.id}, 'stackTrace', { threadId: ${stopped.body.threadId || 1} });
    return window.ide.dap.request(${s.id}, 'evaluate', { expression: 'x + 1', frameId: st.stackFrames[0].id, context: 'watch' })`);
  assert.equal(evaluated.result, '42');
  await p(`await window.ide.dap.stop(${s.id})`);
  await until(() => p(`return window.__dap.some((e) => e.event === 'turing.ended')`), '调试结束');

  // AI 助手执行命令：实时输出和退出码
  const r = await p(`window.__exec = ''; window.ide.ai.onExecData((d) => (window.__exec += d.text)); return window.ide.ai.exec('e2e', 'node -e "console.log(6*7); process.exit(3)"', { cwd: ${JSON.stringify(root)} })`);
  assert.equal(r.code, 3);
  assert.match(r.output, /42/);
  assert.match(await p('return window.__exec'), /42/);
};
module.exports.setup = ({ project }) => {
  fs.writeFileSync(path.join(project, 'bad.py'), 'print(not_defined)\n');
  fs.writeFileSync(path.join(project, 'dbg.js'), 'const x = 41;\nconsole.log(x);\n');
};
