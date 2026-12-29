// 解析 `git status --porcelain=v1 -b -z` 的输出。
// 用 -z：文件名原样输出，不加引号也不转义，含空格、引号、“ -> ”的文件名都不会解析错。
function parseStatus(stdout) {
  const parts = stdout.split('\0');
  const res = { branch: '', upstream: '', ahead: 0, behind: 0, files: [] };
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    if (!line) continue;
    if (line.startsWith('## ')) {
      Object.assign(res, parseHead(line.slice(3)));
      continue;
    }
    const index = line[0];
    const worktree = line[1];
    const rel = line.slice(3);
    // 重命名/复制时，下一段是原来的文件名
    const from = 'RC'.includes(index) || 'RC'.includes(worktree) ? parts[++i] : null;
    res.files.push({ rel, from, index, worktree });
  }
  return res;
}

function parseHead(head) {
  if (head.startsWith('HEAD (no branch)')) return { branch: 'HEAD（分离）' };
  // 分支名里可以有单个点（release-1.2），但不允许出现“..”和空格，所以“...”一定是分隔符
  const m = head.match(/^(?:No commits yet on |Initial commit on )?(\S+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/);
  if (!m) return {};
  const info = m[3] || '';
  const num = (re) => +(info.match(re) || [0, 0])[1];
  return { branch: m[1], upstream: m[2] || '', ahead: num(/ahead (\d+)/), behind: num(/behind (\d+)/) };
}

module.exports = { parseStatus, parseHead };
