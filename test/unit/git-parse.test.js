const test = require('node:test');
const assert = require('node:assert');
const { parseStatus, parseHead } = require('../../src/main/lib/git-parse');

test('分支名可以带点、斜杠', () => {
  assert.equal(parseHead('release-1.2').branch, 'release-1.2');
  assert.deepEqual(parseHead('feat/v1.2.3...origin/feat/v1.2.3 [ahead 2, behind 3]'), { branch: 'feat/v1.2.3', upstream: 'origin/feat/v1.2.3', ahead: 2, behind: 3 });
  assert.equal(parseHead('main...origin/main [gone]').upstream, 'origin/main');
  assert.equal(parseHead('No commits yet on main').branch, 'main');
  assert.equal(parseHead('HEAD (no branch)').branch, 'HEAD（分离）');
});

test('文件名含空格、引号、箭头，以及重命名', () => {
  const r = parseStatus('## main\0 M a b.txt\0?? "引号" -> x.txt\0R  new.txt\0old.txt\0A  z\0');
  assert.deepEqual(r.files, [
    { rel: 'a b.txt', from: null, index: ' ', worktree: 'M' },
    { rel: '"引号" -> x.txt', from: null, index: '?', worktree: '?' },
    { rel: 'new.txt', from: 'old.txt', index: 'R', worktree: ' ' },
    { rel: 'z', from: null, index: 'A', worktree: ' ' },
  ]);
});
