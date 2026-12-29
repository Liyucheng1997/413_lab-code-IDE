// 运行日志：写到 userData/logs/main.log，超过 2 MB 轮换，保留最近 3 份。
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const MAX_SIZE = 2 * 1024 * 1024;
const KEEP = 3;

const dir = () => path.join(app.getPath('userData'), 'logs');
const file = () => path.join(dir(), 'main.log');

function rotate() {
  try {
    if (fs.statSync(file()).size < MAX_SIZE) return;
  } catch {
    return;
  }
  for (let i = KEEP - 1; i >= 1; i--) {
    const from = i === 1 ? file() : `${file()}.${i - 1}`;
    if (fs.existsSync(from)) fs.renameSync(from, `${file()}.${i}`);
  }
}

function write(level, args) {
  const text = args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  if (level === 'error') console.error(text);
  else console.log(text);
  try {
    fs.mkdirSync(dir(), { recursive: true });
    rotate();
    fs.appendFileSync(file(), `${new Date().toISOString()} [${level}] ${text}\n`);
  } catch {}
}

const info = (...a) => write('info', a);
const warn = (...a) => write('warn', a);
const error = (...a) => write('error', a);

function installHandlers() {
  process.on('uncaughtException', (err) => error('主进程未捕获的异常：', err));
  process.on('unhandledRejection', (err) => error('主进程未处理的 Promise 拒绝：', err instanceof Error ? err : String(err)));
  app.on('child-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit' && d.reason !== 'killed') warn(`子进程退出：${d.type} ${d.reason}（${d.exitCode}）`);
  });
}

module.exports = { info, warn, error, installHandlers, dir };
