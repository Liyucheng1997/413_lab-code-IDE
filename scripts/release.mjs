// 发布新版本：检查 → 打包 → 更新本机已安装的版本 → 推送 → 上传 GitHub Release
//   npm run release            发布 package.json 里的当前版本
//   npm run release -- patch   先升版本号（patch | minor | major | 2.1.0）再发布
// 需要已登录的 gh（gh auth login）。发布说明取自 CHANGELOG.md 里对应版本的一节。
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();
const step = (msg) => console.log(`\n▶ ${msg}`);
const fail = (msg) => {
  console.error('\n✖ ' + msg);
  process.exit(1);
};

try {
  out('gh auth status');
} catch {
  fail('需要先登录 GitHub：gh auth login');
}
if (out('git status --porcelain')) fail('工作区有未提交的修改，请先提交。');

const bump = process.argv[2];
if (bump) run(`npm version ${bump} -m "版本 %s"`); // 自动提交并打标签

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const { version } = pkg;
const name = pkg.build.productName;
const tag = 'v' + version;
if (out(`git ls-remote --tags origin ${tag}`)) fail(`${tag} 已经发布过，请升级版本号：npm run release -- patch`);

const section = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((s) => s.startsWith(version));
if (!section) fail(`CHANGELOG.md 里没有 ${version} 的更新说明`);

step('检查：Lint、单元测试、端到端测试');
run('npm run check');

step(`打包 ${tag}`);
run('npm run dist');
if (!out(`git tag -l ${tag}`)) run(`git tag ${tag}`);

// 先更新本机安装的版本（几十秒），再慢慢上传
step(`更新本机安装的${name}`);
const setup = `dist/Turing-IDE-Setup-${version}.exe`;
try {
  run(`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-local.ps1 -Setup "${setup}" -Version ${version}`);
} catch {
  console.error('⚠ 本机更新失败，继续发布（可稍后手动运行 scripts/install-local.ps1）');
}

step(`推送代码和 ${tag}`);
run('git push origin HEAD');
run(`git push origin ${tag}`);

step('上传到 GitHub Releases');
const notes = `${section.slice(section.indexOf('\n')).trim()}

---
安装版会自动更新；首次安装请下载 **Turing-IDE-Setup-${version}.exe**，免安装用 **Turing-IDE-${version}-portable.exe**。安装包没有代码签名，SmartScreen 拦截时点“更多信息 → 仍要运行”。\`latest.yml\` 和 \`.blockmap\` 是自动更新用的文件，不需要下载。
`;
writeFileSync('dist/notes.md', notes);
const files = [setup, `${setup}.blockmap`, `dist/Turing-IDE-${version}-portable.exe`, 'dist/latest.yml'].map((f) => `"${f}"`).join(' ');
run(`gh release create ${tag} ${files} --title "${name} ${version}" --notes-file dist/notes.md`);
console.log(`\n✔ 已发布：${pkg.homepage}/releases/tag/${tag}`);
