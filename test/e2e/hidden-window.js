// 由 electron -r 预加载：测试窗口放到屏幕外、不抢焦点，不影响正在使用电脑的人。
const { BrowserWindow, app } = require('electron');

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
BrowserWindow.prototype.show = function () {
  if (this.isVisible()) return;
  this.setBounds({ x: -6000, y: 0, width: 1400, height: 880 });
  this.showInactive();
};
BrowserWindow.prototype.focus = function () {};
BrowserWindow.prototype.maximize = function () {};
