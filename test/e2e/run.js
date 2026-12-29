// 端到端测试：每个场景启动一个真正的 IDE（独立的数据目录和临时工作区），并行执行。
// 用法：npm run test:e2e [场景名…]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// E2E_APP 可以指向打包后的 app.asar，用来验证安装包里的代码
const ROOT = process.env.E2E_APP || path.join(__dirname, '..', '..');
const DIR = path.join(__dirname, 'scenarios');
const TIMEOUT = 90000;
const electron = require('electron');

const only = process.argv.slice(2);
const names = fs.readdirSync(DIR).map((f) => path.basename(f, '.js')).filter((n) => !only.length || only.includes(n));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'turing-e2e-'));

function launch(name, script, env, args) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env, TURING_AUTOTEST: script, TURING_AUTOTEST_QUIT: '1', ...env };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, ['-r', path.join(__dirname, 'hidden-window.js'), ROOT, ...args], { env: childEnv, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => {
      out += `\n超过 ${TIMEOUT / 1000} 秒未结束`;
      child.kill();
    }, TIMEOUT);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ name, code, out });
    });
  });
}

async function runScenario(name) {
  const script = path.join(DIR, name + '.js');
  const work = path.join(tmp, name);
  const project = path.join(work, 'project');
  fs.mkdirSync(project, { recursive: true });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: project });
  const { setup, launches = 1 } = require(script);
  if (setup) setup({ project, work, git });
  // 有些场景要连续启动多次（例如强制结束后再打开）
  for (let n = 1; n <= launches; n++) {
    const r = await launch(name, script, { E2E_PROJECT: project, E2E_WORK: work, E2E_LAUNCH: String(n), TURING_LEGACY_DIR: path.join(work, 'legacy') }, [project, `--user-data-dir=${path.join(work, 'user-data')}`]);
    if (r.code !== 0 && !r.out.includes('[e2e:killed]')) return r;
  }
  return { name, code: 0 };
}

Promise.all(names.map(runScenario)).then((results) => {
  for (const r of results) {
    console.log(`${r.code === 0 ? '✔' : '✖'} ${r.name}`);
    if (r.code !== 0) console.log(r.out.replace(/^/gm, '    '));
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {}
  process.exit(results.every((r) => r.code === 0) ? 0 : 1);
});
