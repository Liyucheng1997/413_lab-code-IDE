const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../../src/main/lib/search-core');
const codec = require('../../src/main/lib/text-codec');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'turing-search-'));
const put = (name, data) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), data);
};
put('a.js', 'const foo = 1;\nfoo();\n');
put('src/b.txt', codec.encode('第一行\n目标文字 foo\n', 'gb18030'));
put('node_modules/x.js', 'foo');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const base = { excludeGlobs: ['**/node_modules'], fallbackEncoding: 'gb18030' };

test('搜索：跳过排除目录，能搜到 GBK 文件里的中文', async () => {
  const r = await core.search(root, { ...base, query: 'foo' });
  assert.equal(r.total, 3);
  assert.deepEqual(r.results.map((x) => path.basename(x.file)), ['a.js', 'b.txt']);
  const cn = await core.search(root, { ...base, query: '目标' });
  assert.deepEqual(cn.results[0].matches[0], { line: 2, col: 1, length: 2, preview: '目标文字 foo', previewOffset: 0 });
});

test('搜索：数量上限和无效正则', async () => {
  const r = await core.search(root, { ...base, query: 'foo', maxResults: 2 });
  assert.equal(r.total, 2);
  assert.equal(r.truncated, true);
  assert.match((await core.search(root, { ...base, query: '(', isRegex: true })).error, /正则表达式无效/);
});

test('替换 GBK 文件后仍是 GBK', async () => {
  const f = path.join(root, 'src', 'b.txt');
  const r = await core.replace(root, { ...base, query: '目标' }, '新的', [f]);
  assert.equal(r.count, 1);
  assert.deepEqual(fs.readFileSync(f), codec.encode('第一行\n新的文字 foo\n', 'gb18030'));
});

const rep = (text, opts, to) => core.replaceText(text, { isRegex: true, matchCase: true, ...opts }, to);

test('替换：分组、环视、不吞换行、$ 按字面处理', () => {
  assert.equal(rep('ab ab', { query: '(a)(b)' }, '$2$1').text, 'ba ba');
  assert.equal(rep('x1 y1', { query: '(?<=x)1' }, '2').text, 'x2 y1');
  assert.deepEqual(rep('a  \r\n\r\nb ', { query: '\\s+$' }, ''), { text: 'a\r\n\r\nb', count: 2 });
  assert.equal(rep('价格', { query: '价格', isRegex: false }, '$&$1').text, '$&$1');
});

test('全字匹配对中文有效', () => {
  assert.equal(rep('变量 变量名', { query: '变量', isRegex: false, wholeWord: true }, 'v').text, 'v 变量名');
});
