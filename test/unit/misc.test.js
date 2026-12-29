const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const glob = require('../../src/main/lib/glob');
const { migrate } = require('../../src/main/services/migrate');

test('glob：任意层级、目录、花括号', () => {
  const m = glob.compile(['**/node_modules', '*.{js,ts}', 'docs/**']);
  for (const p of ['node_modules/a/b', 'x/node_modules', 'src/a.ts', 'docs/a/b.md']) assert.equal(m(p), true, p);
  for (const p of ['src/a.py', 'my_node_modules/a']) assert.equal(m(p), false, p);
  assert.equal(glob.compile(['', ' ']), null);
});

test('迁移：只在新目录没有设置时复制，不动旧目录', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turing-migrate-'));
  const from = path.join(dir, 'old');
  const to = path.join(dir, 'new');
  assert.deepEqual(migrate(from, to), []);
  fs.mkdirSync(from);
  fs.writeFileSync(path.join(from, 'settings.json'), '{"fontSize":18}');
  assert.deepEqual(migrate(from, to), ['settings.json']);
  fs.writeFileSync(path.join(to, 'settings.json'), '{"fontSize":20}');
  assert.deepEqual(migrate(from, to), []);
  assert.equal(fs.readFileSync(path.join(to, 'settings.json'), 'utf8'), '{"fontSize":20}');
  assert.ok(fs.existsSync(path.join(from, 'settings.json')));
  fs.rmSync(dir, { recursive: true, force: true });
});
