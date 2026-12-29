// 跨文件搜索与替换：放到工作线程里执行，大项目搜索时界面、终端和调试都不受影响；
// 新的搜索会直接终止上一次，写错的正则（灾难性回溯）也不会卡死 IDE。
const path = require('path');
const { Worker } = require('worker_threads');
const settings = require('./settings');

const WORKER = path.join(__dirname, '..', 'lib', 'search-worker.js');
const active = new Map(); // 窗口 id → { worker, cancel }

function run(task, args, onStart) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { task, args } });
    let settled = false;
    const finish = (fn, v) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      fn(v);
    };
    worker.once('message', (m) => (m.error ? finish(reject, new Error(m.error)) : finish(resolve, m.result)));
    worker.once('error', (err) => finish(reject, err));
    worker.once('exit', () => finish(reject, new Error('搜索线程意外退出')));
    if (onStart) onStart(() => finish(resolve, { cancelled: true, results: [], total: 0, truncated: false }));
  });
}

function withDefaults(opts) {
  const s = settings.get();
  return { ...opts, excludeGlobs: s.excludeGlobs, fallbackEncoding: s.fallbackEncoding };
}

async function find(sender, root, opts) {
  // AI 助手的搜索（scope: 'ai'）和搜索面板互不打断
  const key = `${sender.id}:${opts.scope || 'panel'}`;
  const prev = active.get(key);
  if (prev) prev();
  let mine;
  try {
    return await run('search', [root, withDefaults(opts)], (cancel) => {
      mine = cancel;
      active.set(key, cancel);
    });
  } finally {
    if (active.get(key) === mine) active.delete(key);
  }
}

function disposeFor(senderId) {
  for (const [key, cancel] of active) if (key.startsWith(senderId + ':')) cancel();
}

function register(ipc) {
  ipc.handle('search:find', (e, root, opts) => find(e.sender, root, opts));
  ipc.handle('search:replace', (_e, root, opts, replacement, files) => run('replace', [root, withDefaults(opts), replacement, files]));
}

module.exports = { register, disposeFor };
