// 工作线程入口：执行一次搜索或替换，把结果发回主线程后退出。
const { parentPort, workerData } = require('worker_threads');
const core = require('./search-core');

const { task, args } = workerData;
core[task](...args).then(
  (result) => parentPort.postMessage({ result }),
  (err) => parentPort.postMessage({ error: err.message }),
);
