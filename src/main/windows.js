// 窗口管理：可同时打开多个窗口，每个窗口一个工作区。
// 终端、语言服务器、调试、AI 对话都归属于创建它们的窗口，窗口关闭、重新加载或崩溃时一起清理。
const { BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const settings = require('./services/settings');
const log = require('./services/logger');
const { emitter } = require('./lib/ipc');

const SERVICES = ['fs-service', 'search-service', 'terminal-service', 'lsp-service', 'dap-service', 'ai-service', 'backup-service'].map((n) => require('./services/' + n));
const ICON = path.join(__dirname, '..', '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const ACK_TIMEOUT = 5000;
const TITLE_HEIGHT = 44;

const windows = new Map(); // webContents id → 窗口信息
let devTools = false;

const titleColors = () => (settings.isDark() ? { bg: '#000000', symbol: '#f5f5f7' } : { bg: '#f5f5f7', symbol: '#1d1d1f' });
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function initialBounds() {
  const { windowBounds: b } = settings.getState();
  if (!b) return { width: 1400, height: 880 };
  const last = BrowserWindow.getFocusedWindow();
  return last ? { ...b, x: b.x + 28, y: b.y + 28 } : b; // 新窗口错开一点，不完全盖住原来的
}

// open: 打开后要载入的文件夹或文件路径；null 表示恢复上次的工作区；空字符串表示空窗口
function create(open = null) {
  const colors = titleColors();
  const win = new BrowserWindow({
    ...initialBounds(),
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: '图灵IDE',
    backgroundColor: colors.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : { color: colors.bg, symbolColor: colors.symbol, height: TITLE_HEIGHT },
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  const wc = win.webContents;
  const id = wc.id;
  // ready：界面已启动完成；confirmed：用户已确认关闭；closing：正在等界面回应关闭请求
  const info = { win, open, root: null, ready: false, confirmed: false, closing: null, crashes: [], send: emitter(wc) };
  windows.set(id, info);

  if (settings.getState().maximized && windows.size === 1) win.maximize();
  win.loadURL('app://ide/src/renderer/index.html');
  win.once('ready-to-show', () => win.show());
  if (devTools) wc.openDevTools({ mode: 'detach' });

  const saveBounds = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const maximized = win.isMaximized();
    settings.setState(maximized ? { maximized } : { maximized, windowBounds: win.getBounds() });
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);

  win.on('close', (e) => {
    // 界面没启动成功或已经崩溃时没有东西可确认，直接关
    if (info.confirmed || !info.ready) return;
    e.preventDefault();
    requestClose(info);
  });
  win.on('closed', () => {
    windows.delete(id);
    release(id);
    if (info.closing) info.closing.resolve(true);
  });

  wc.on('console-message', (e) => {
    if (e.level === 'error') log.error(`[界面] ${e.message} (${e.sourceId}:${e.lineNumber})`);
    else if (e.level === 'warning' || devTools) console.log(`[界面:${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
  });
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return;
    log.error(`界面进程崩溃：${d.reason}（${d.exitCode}）`);
    onCrash(info);
  });
  wc.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://ide/')) e.preventDefault();
  });
  return info;
}

// 结束某个窗口名下的终端、语言服务器、调试会话等
function release(id) {
  for (const s of SERVICES) {
    try {
      s.disposeFor(id);
    } catch (err) {
      log.error('清理窗口资源失败：', err);
    }
  }
}

function reload(info) {
  release(info.win.webContents.id);
  info.ready = false;
  info.win.webContents.reload();
}

// 崩溃后自动重新加载，未保存的内容由备份恢复；一分钟内反复崩溃就停下来让用户决定
async function onCrash(info) {
  const now = Date.now();
  info.crashes = info.crashes.filter((t) => now - t < 60000).concat(now);
  if (info.closing) info.closing.resolve(false);
  if (info.crashes.length > 2) {
    const r = await dialog.showMessageBox(info.win, { type: 'error', message: '图灵IDE 的界面反复崩溃', detail: '未保存的内容已经备份，下次打开同一个文件夹时会恢复。', buttons: ['重新加载', '关闭窗口'], noLink: true });
    if (info.win.isDestroyed()) return;
    if (r.response === 1) return info.win.destroy();
    info.crashes = [];
  }
  reload(info);
}

// 请界面确认未保存的文件，返回是否真的关闭了
function requestClose(info) {
  if (!info.closing) {
    const c = {};
    c.promise = new Promise((r) => (c.resolve = r));
    info.closing = c;
    c.promise.then(() => {
      clearTimeout(c.timer);
      info.closing = null;
    });
  }
  // 再次点关闭时也重新确认一次界面是否还活着
  const c = info.closing;
  clearTimeout(c.timer);
  // 界面收到后会马上回应 ack；迟迟没有回应说明卡死了，给用户一个强制关闭的出口
  c.timer = setTimeout(async () => {
    const r = await dialog.showMessageBox(info.win, { type: 'warning', message: '窗口没有响应', detail: '强制关闭后，未保存的内容会在下次打开同一个文件夹时恢复。', buttons: ['继续等待', '强制关闭'], defaultId: 0, cancelId: 0, noLink: true });
    if (info.win.isDestroyed() || info.closing !== c) return;
    if (r.response === 1) info.win.destroy();
    else c.resolve(false);
  }, ACK_TIMEOUT);
  info.send('app:before-close');
  return c.promise;
}

// 安装更新前：依次让其他窗口确认并关闭，最后放行发起更新的窗口（它自己已经确认过）
async function closeForInstall(sender) {
  for (const info of [...windows.values()]) {
    if (info.win.webContents === sender) continue;
    if (!info.ready) info.win.destroy();
    else {
      info.win.show();
      if (!(await requestClose(info))) return false;
    }
  }
  const self = windows.get(sender.id);
  if (self) self.confirmed = true;
  return true;
}

function focus(info) {
  if (info.win.isMinimized()) info.win.restore();
  info.win.show();
  info.win.focus();
}

// 打开路径：已经有窗口打开了这个文件夹就切过去，否则新开一个
function openPath(p) {
  const existing = p && [...windows.values()].find((w) => w.root && samePath(w.root, p));
  if (existing) focus(existing);
  else create(p || '');
}

function openExternal(url) {
  // 只交给系统打开网页和邮件地址：file:、ms-msdt: 之类的协议可以被用来执行本机程序
  if (/^(https?|mailto):/i.test(String(url))) return shell.openExternal(url);
  log.warn('已拦截外部链接：', String(url).slice(0, 200));
}

const byEvent = (e) => windows.get(e.sender.id);

function register(ipc) {
  ipc.handle('app:ready', (e) => {
    byEvent(e).ready = true;
  });
  ipc.handle('app:close-ack', (e) => {
    const { closing } = byEvent(e);
    if (closing) clearTimeout(closing.timer);
  });
  ipc.handle('app:confirm-close', (e, ok) => {
    const info = byEvent(e);
    if (!ok) return info.closing && info.closing.resolve(false);
    info.confirmed = true;
    info.win.close();
  });
  ipc.handle('app:reload', (e) => reload(byEvent(e)));
  ipc.handle('app:toggle-devtools', (e) => e.sender.toggleDevTools());
  ipc.handle('app:open-external', (_e, url) => openExternal(url));
  ipc.handle('app:set-title-colors', (e, { bg, symbol }) => {
    const { win } = byEvent(e);
    if (process.platform !== 'darwin' && win.setTitleBarOverlay) win.setTitleBarOverlay({ color: bg, symbolColor: symbol });
  });
  ipc.handle('window:new', (_e, p) => openPath(p));
  // 切换工作区前登记；同一个文件夹已在别的窗口打开时切到那个窗口，返回 false
  ipc.handle('window:set-root', (e, root) => {
    const other = root && [...windows.values()].find((w) => w.win.webContents !== e.sender && w.root && samePath(w.root, root));
    if (other) {
      focus(other);
      return false;
    }
    const info = byEvent(e);
    info.root = root || null;
    info.open = root || ''; // 重新加载时回到当前的文件夹，而不是最初打开的那个
    return true;
  });
}

module.exports = {
  create,
  register,
  openPath,
  closeForInstall,
  byEvent,
  broadcast: (channel, payload) => windows.forEach((w) => w.send(channel, payload)),
  focusAny: () => windows.size && focus([...windows.values()].pop()),
  enableDevTools: () => (devTools = true),
};
