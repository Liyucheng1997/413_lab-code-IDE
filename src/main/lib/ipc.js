// IPC 的两个小工具：
//   guard(ipcMain)   只接受来自 IDE 自己页面（app://ide/）的调用
//   emitter(sender)  返回向某个窗口发消息的函数，窗口关掉后自动失效
function trusted(event) {
  const frame = event.senderFrame;
  return !!frame && frame.url.startsWith('app://ide/');
}

function guard(ipcMain) {
  return {
    handle: (channel, fn) =>
      ipcMain.handle(channel, (event, ...args) => {
        if (!trusted(event)) throw new Error('拒绝来自未知页面的调用：' + channel);
        return fn(event, ...args);
      }),
    on: (channel, fn) => ipcMain.on(channel, (event, ...args) => trusted(event) && fn(event, ...args)),
  };
}

const emitter = (sender) => (channel, payload) => {
  if (!sender.isDestroyed()) sender.send(channel, payload);
};

module.exports = { guard, emitter };
