// 文件读写：编码不被破坏、外部修改不被静默覆盖、搜索替换、Git 分支识别。
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { until, page, booted, type, click } = require('../util');

const GBK = Buffer.from('c4e3bac3a3accac0bde70a', 'hex'); // 你好，世界

exports.setup = ({ project, git }) => {
  fs.writeFileSync(path.join(project, 'gbk.txt'), GBK);
  fs.writeFileSync(path.join(project, 'a.js'), 'const a = 1;\n');
  git('init', '-q', '-b', 'release-1.2');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(project, '新 文件[1].txt'), 'x');
};

module.exports = async ({ win }) => {
  const root = process.env.E2E_PROJECT;
  const p = page(win);
  const file = (n) => path.join(root, n);
  const open = (n) => p(`await T.editors.openFile(${JSON.stringify(file(n))}, { pinned: true });`);
  await booted(win, root);

  await open('gbk.txt');
  assert.equal(await p('return T.editors.activeDoc().model.getValue()'), '你好，世界\n');
  assert.match(await p('return document.getElementById("statusbar").textContent'), /GB18030/);
  await p(type('x') + 'await T.editors.saveActive();');
  assert.deepEqual(fs.readFileSync(file('gbk.txt')), Buffer.concat([Buffer.from('x'), GBK]));

  // 连续输入只在“已保存 → 未保存”时重建一次标签栏
  await open('a.js');
  const rebuilds = await p(`let n = 0; const o = new MutationObserver(() => n++); o.observe(document.querySelector('.tabs-scroll'), { childList: true });
    for (let i = 0; i < 20; i++) { ${type('/**/')} await new Promise((r) => setTimeout(r, 2)); } o.disconnect(); return n;`);
  assert.ok(rebuilds <= 2, `标签栏重建了 ${rebuilds} 次`);

  // 编辑期间文件被别的程序改了：先取消，再选覆盖
  fs.writeFileSync(file('a.js'), '// 外部修改\n');
  await new Promise((r) => setTimeout(r, 600));
  let saving = p('return T.editors.saveActive()');
  await click(win, '取消');
  assert.equal(await saving, false);
  assert.equal(fs.readFileSync(file('a.js'), 'utf8'), '// 外部修改\n');
  saving = p('return T.editors.saveActive()');
  await click(win, '覆盖');
  assert.equal(await saving, true);
  assert.match(fs.readFileSync(file('a.js'), 'utf8'), /const a = 1/);

  // 搜索（工作线程）；同一面板的新搜索会取消旧的
  const find = (q) => `window.ide.search.find(${JSON.stringify(root)}, { query: ${JSON.stringify(q)} })`;
  const [first, second] = await p(`return Promise.all([${find('const')}, ${find('世界')}])`);
  assert.ok(first.cancelled);
  assert.equal(second.total, 1);

  // Git：带点的分支名、文件名里的空格和方括号
  const st = await p(`return window.ide.git.status(${JSON.stringify(root)})`);
  assert.equal(st.branch, 'release-1.2');
  const odd = st.files.find((f) => f.index === '?');
  assert.equal(odd.rel, '新 文件[1].txt');
  await p(`await window.ide.git.stage(${JSON.stringify(root)}, [${JSON.stringify(odd.path)}])`);
  const staged = await p(`return window.ide.git.status(${JSON.stringify(root)})`);
  assert.deepEqual(staged.files.filter((f) => f.index === 'A').map((f) => f.rel), ['新 文件[1].txt']);

  // 终端真的能跑命令
  await p(`T.runCommand('terminal.new')`);
  await until(() => p('return /[>$]\\s*$/.test(document.querySelector(".xterm-rows")?.textContent.trimEnd() || "")'), '终端提示符');
};
module.exports.setup = exports.setup;
