// 图灵IDE 主进程入口：单实例、数据目录、app:// 协议、IPC 注册。窗口的生命周期在 windows.js。
const { app, protocol, net, ipcMain, dialog, shell, Menu, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const log = require('./services/logger');
const { migrate } = require('./services/migrate');

const ROOT = path.join(__dirname, '..', '..');
const isDev = process.argv.includes('--dev');

// 与安装包的 appId 一致，任务栏图标和通知才会归到同一个程序。改名后仍沿用旧 ID：换掉就无法覆盖升级 1.x
app.setAppUserModelId('io.github.liyucheng1997.lumen-ide');
log.installHandlers();

// 用默认数据目录启动时，带上改名前（Lumen IDE）的设置；TURING_LEGACY_DIR 供测试指定旧目录
if (!app.commandLine.hasSwitch('user-data-dir') || process.env.TURING_LEGACY_DIR) {
  try {
    const copied = migrate(process.env.TURING_LEGACY_DIR || path.join(app.getPath('appData'), 'lumen-ide'), app.getPath('userData'));
    if (copied.length) log.info('已从 Lumen IDE 迁移：', copied.join('、'));
  } catch (err) {
    log.error('迁移旧设置失败：', err);
  }
}

// 命令行里的第一个非选项参数：要打开的文件夹或文件。相对路径按启动时所在的目录解析
function pathArg(argv, cwd) {
  // 源码运行时是 electron [选项] <应用目录> <路径>，从应用目录之后开始找
  const skip = app.isPackaged ? 0 : argv.findIndex((a) => path.resolve(cwd, a) === app.getAppPath());
  const arg = argv.slice(skip + 1).find((a) => !a.startsWith('-'));
  return arg ? path.resolve(cwd, arg) : null;
}

if (!app.requestSingleInstanceLock()) app.quit();
else start();

function start() {
  const settings = require('./services/settings');
  const windows = require('./windows');
  const updateService = require('./services/update-service');

  // app:// 是同源的自定义协议，让 Monaco 的 Web Worker 和 ES 模块都能正常加载
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

  // 再次启动时不开第二个进程（两个进程会互相覆盖会话状态），而是在已有进程里打开
  app.on('second-instance', async (_e, argv, cwd) => {
    await app.whenReady();
    const p = pathArg(argv, cwd);
    if (p) windows.openPath(p);
    else windows.focusAny();
  });

  app.whenReady().then(() => {
    protocol.handle('app', serveApp);
    Menu.setApplicationMenu(null);
    if (isDev) windows.enableDevTools();
    applyThemeSource(settings.get());
    registerIpc(settings, windows, updateService);
    updateService.init({ send: windows.broadcast, beforeInstall: windows.closeForInstall });
    log.info(`图灵IDE ${app.getVersion()} 启动（Electron ${process.versions.electron}）`);
    const info = windows.create(pathArg(process.argv, process.cwd()));
    if (process.env.TURING_AUTOTEST && !app.isPackaged) runAutotest(info.win);
  });

  app.on('before-quit', () => settings.flush());
  app.on('window-all-closed', () => app.quit());
}

function serveApp(req) {
  const { host, pathname } = new URL(req.url);
  if (host !== 'ide') return new Response('Not found', { status: 404 });
  const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
  if (!file.startsWith(ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
  return net.fetch(pathToFileURL(file).toString());
}

function applyThemeSource(s) {
  nativeTheme.themeSource = ['light', 'dark'].includes(s.theme) ? s.theme : 'system';
}

function registerIpc(settings, windows, updateService) {
  const ipc = require('./lib/ipc').guard(ipcMain);

  ipc.handle('app:info', (e) => ({
    platform: process.platform,
    version: app.getVersion(),
    electron: process.versions.electron,
    home: app.getPath('home'),
    settingsPath: settings.settingsPath(),
    open: windows.byEvent(e).open,
  }));
  ipc.handle('app:reveal', (_e, p) => shell.showItemInFolder(p));
  ipc.handle('app:open-path', (_e, p) => shell.openPath(p));
  ipc.handle('app:open-logs', () => {
    fs.mkdirSync(log.dir(), { recursive: true });
    return shell.openPath(log.dir());
  });
  ipc.on('app:log-error', (_e, text) => log.error('[界面]', String(text).slice(0, 4000)));

  ipc.handle('dialog:open-folder', async (e) => {
    const r = await dialog.showOpenDialog(windows.byEvent(e).win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipc.handle('dialog:open-file', async (e) => {
    const r = await dialog.showOpenDialog(windows.byEvent(e).win, { properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipc.handle('dialog:save-file', async (e, defaultPath) => {
    const r = await dialog.showSaveDialog(windows.byEvent(e).win, { defaultPath });
    return r.canceled ? null : r.filePath;
  });

  ipc.handle('settings:get', () => settings.get());
  ipc.handle('settings:problem', () => settings.problem());
  ipc.handle('settings:set', (e, patch) => {
    const s = settings.set(patch);
    applyThemeSource(s);
    broadcastSettings(e, s, patch);
    return s;
  });
  ipc.handle('settings:reload', (e) => {
    const s = settings.reload();
    applyThemeSource(s);
    broadcastSettings(e, s, s);
    return s;
  });
  // 一个窗口改了设置，其他窗口也立即生效
  const broadcastSettings = (e, s, patch) => windows.broadcast('settings:changed', { settings: s, patch, from: e.sender.id });
  ipc.handle('app:window-id', (e) => e.sender.id);
  ipc.handle('state:get', () => settings.getState());
  ipc.handle('state:set', (_e, patch) => settings.setState(patch));
  ipc.handle('theme:is-dark', () => nativeTheme.shouldUseDarkColors);
  nativeTheme.on('updated', () => windows.broadcast('theme:changed', nativeTheme.shouldUseDarkColors));

  windows.register(ipc);
  updateService.register(ipc);
  for (const name of ['fs', 'search', 'git', 'terminal', 'lsp', 'dap', 'ai', 'backup']) require(`./services/${name}-service`).register(ipc);
  require('./services/runner').register(ipc);
}

// 端到端测试入口（仅源码运行时有效）：TURING_AUTOTEST 指向一个脚本，导出 async ({ js, shot, wait, win }) => {}
function runAutotest(win) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const shot = async (file) => fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
  win.webContents.once('did-finish-load', async () => {
    let code = 0;
    try {
      await require(process.env.TURING_AUTOTEST)({ js, shot, wait, win });
    } catch (err) {
      code = 1;
      console.log('[autotest] 失败', err && err.stack);
    }
    if (process.env.TURING_AUTOTEST_QUIT) app.exit(code);
  });
}
