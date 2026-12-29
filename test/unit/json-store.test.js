const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeJson, readJson, setAside } = require('../../src/main/lib/json-store');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turing-json-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('写入后能读回，不留临时文件', () => {
  const f = path.join(dir, 'sub', 'a.json');
  writeJson(f, { x: 1 });
  writeJson(f, { x: 2 });
  assert.deepEqual(readJson(f), { data: { x: 2 } });
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['a.json']);
});

test('区分“不存在”和“内容损坏”，损坏的文件留底', () => {
  assert.equal(readJson(path.join(dir, 'none.json')).missing, true);
  const f = path.join(dir, 'bad.json');
  fs.writeFileSync(f, '{ "a": 1, ');
  assert.ok(readJson(f).error);
  const bak = setAside(f);
  assert.equal(fs.readFileSync(bak, 'utf8'), '{ "a": 1, ');
});

test('允许整行注释和 BOM', () => {
  const f = path.join(dir, 'c.json');
  fs.writeFileSync(f, '\uFEFF{\n  // 说明\n  "url": "http://x"\n}');
  assert.deepEqual(readJson(f).data, { url: 'http://x' });
});
