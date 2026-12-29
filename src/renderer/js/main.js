// 渲染进程入口：加载设置与 Monaco，初始化各模块，恢复上次的工作区。
import { ctx, initSettingsSync } from './state.js';
import { hydrateIcons } from './icons.js';
import { loadMonaco } from './monaco-setup.js';
import { installKeyHandler } from './commands.js';
import { initEditors, showWelcome, openFile, restoreBackups } from './editors.js';
import { initExplorer } from './explorer.js';
import { initSearch } from './search-view.js';
import { initGit } from './git-view.js';
import { initRunView } from './run-view.js';
import { initTerminal, hasTerminals, newTerminal } from './terminal.js';
import { initProblems } from './problems.js';
import { initOutput, log } from './output.js';
import { initStatusbar } from './statusbar.js';
import { initLsp } from './lsp-client.js';
import { registerSnippets } from './snippets.js';
import { initWorkbench, applyTheme, openFolder } from './workbench.js';
import { initDebug } from './debug.js';
import { initDebugConsole } from './debug-console.js';
import { initAiPanel } from './ai-panel.js';
import { initUpdate } from './update.js';
import { toast } from './ui.js';
import { runCommand } from './commands.js';
import * as editorsApi from './editors.js';
import * as lspApi from './lsp-client.js';
import * as debugApi from './debug.js';

// Monaco 在切换模型时会取消进行中的请求，产生无害的 Canceled 拒绝，这里静默掉
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && (e.reason.name === 'Canceled' || e.reason.message === 'Canceled')) return e.preventDefault();
  window.ide.app.logError('未处理的 Promise 拒绝：' + ((e.reason && e.reason.stack) || e.reason));
});
window.addEventListener('error', (e) => window.ide.app.logError((e.error && e.error.stack) || e.message));

async function boot() {
  const [info, settings, state, windowId, problem] = await Promise.all([window.ide.app.info(), window.ide.settings.get(), window.ide.state.get(), window.ide.app.windowId(), window.ide.settings.problem()]);
  ctx.info = info;
  ctx.windowId = windowId;
  ctx.settings = settings;
  document.body.classList.add('platform-' + info.platform);
  hydrateIcons();
  await applyTheme();

  ctx.monaco = await loadMonaco();
  ctx.monaco.editor.setTheme(ctx.isDark ? 'turing-dark' : 'turing-light');

  initSettingsSync();
  initLsp();
  registerSnippets(ctx.monaco);
  initEditors();
  initExplorer();
  initSearch();
  initGit();
  initRunView();
  initTerminal(document.querySelector('.panel-view[data-panel=terminal]'));
  initProblems(document.querySelector('.panel-view[data-panel=problems]'));
  initOutput(document.querySelector('.panel-view[data-panel=output]'));
  initStatusbar();
  initDebugConsole(document.querySelector('.panel-view[data-panel=debug]'));
  initDebug();
  await initWorkbench(state);
  initAiPanel(state);
  initUpdate();
  installKeyHandler();
  // 调试/自动化测试入口
  window.__turing = { ctx, runCommand, editors: editorsApi, lsp: lspApi, openFolder, debug: debugApi, booted: false };
  log('图灵IDE', `图灵IDE ${info.version} 已启动（Electron ${info.electron}）`);

  await openInitial(info.open, state);
  // 从这里开始，关闭窗口会先检查未保存的文件
  await window.ide.app.ready();
  window.__turing.booted = true;
  if (problem) toast(`settings.json 格式有误，正在使用默认设置：${problem}`, 'error', 8000);
  // 上次关闭时终端面板是打开的：自动开一个终端
  if (!document.body.classList.contains('panel-hidden') && !document.querySelector('.panel-view[data-panel=terminal]').hidden && !hasTerminals()) newTerminal();
}

// open：主进程指定要打开的路径；null 表示恢复上次的文件夹；空字符串表示空窗口
async function openInitial(open, state) {
  if (open) {
    const st = await window.ide.fs.stat(open);
    if (st && st.isDir) return openFolder(open);
    showWelcome();
    if (st) await openFile(open, { pinned: true });
    else toast('路径不存在：' + open, 'error', 5000);
  } else if (open === null && state.lastRoot && (await window.ide.fs.stat(state.lastRoot))) {
    await openFolder(state.lastRoot);
    if (ctx.root) return;
    showWelcome();
  } else showWelcome();
  await restoreBackups();
}

boot().catch((err) => {
  window.ide.app.logError('启动失败：' + ((err && err.stack) || err));
  document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:60px;z-index:9999;background:#fff;color:#d70015;padding:20px;border-radius:12px;white-space:pre-wrap;user-select:text">启动失败：\n${String(err && err.stack || err)}</pre>`);
});
