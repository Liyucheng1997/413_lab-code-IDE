// 用户设置（settings.json）与会话状态（state.json），保存在 userData 目录。
const { app, nativeTheme } = require('electron');
const path = require('path');
const { readJson, writeJson, setAside } = require('../lib/json-store');
const log = require('./logger');

const DEFAULTS = {
  theme: 'system', // light | dark | system
  fontSize: 14,
  fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
  fontLigatures: true,
  lineHeight: 22,
  tabSize: 4,
  insertSpaces: true,
  detectIndentation: true,
  wordWrap: 'off',
  minimap: true,
  lineNumbers: 'on',
  renderWhitespace: 'selection',
  bracketPairColorization: true,
  stickyScroll: true,
  cursorBlinking: 'smooth',
  smoothScrolling: true,
  autoSave: 'off', // off | afterDelay | onFocusChange
  autoSaveDelay: 1000,
  formatOnSave: false,
  trimTrailingWhitespace: false,
  insertFinalNewline: false,
  fallbackEncoding: 'gb18030', // 既没有 BOM 也不是 UTF-8 的文件按什么编码打开
  autoClosingBrackets: 'always',
  suggestOnTriggerCharacters: true,
  quickSuggestions: true,
  inlayHints: true,
  terminalFontSize: 13,
  terminalShell: '', // 为空时自动选择
  excludeGlobs: ['**/node_modules', '**/.git', '**/__pycache__', '**/.venv', '**/dist', '**/build', '**/out', '**/target', '**/.idea', '**/.vs'],
  aiUseSubscription: false, // 优先用本机 Claude Code 登录的订阅额度，用不了再走 API（仅限个人使用）
  aiModel: 'claude-opus-5-5',
  aiBaseURL: '', // 留空使用官方 API
  aiEffort: 'high', // low | medium | high | xhigh | max
  aiAutoApply: false, // 自动应用 AI 的文件修改
  aiAutoRun: false, // 自动运行 AI 请求的命令
  aiWebSearch: true, // 允许 AI 搜索网页（仅官方接口）
  aiProjectsDir: '', // AI 新建项目的默认位置，留空为“文档/TuringProjects”
  autoUpdate: true, // 后台自动检查并下载更新，退出时安装
  gitAutoFetch: true, // 每 5 分钟在后台 git fetch 一次
  gitSyncRebase: false, // 拉取/同步时用 rebase 代替 merge
  pythonPath: '', // 调试用的 Python 解释器，留空自动查找
  runCommands: {}, // 例如 { ".py": "python -u \"${file}\"" }
  lsp: {}, // 例如 { "go": { "command": "gopls", "args": [] } }
};

let cache = null;
let loadError = null; // settings.json 写坏时的原因，此时用默认设置运行
let stateCache = null;
let stateTimer = null;

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const statePath = () => path.join(app.getPath('userData'), 'state.json');

function get() {
  if (!cache) {
    const r = readJson(settingsPath());
    loadError = r.error || null;
    if (loadError) log.warn('settings.json 无法解析：', loadError);
    cache = { ...DEFAULTS, ...r.data };
    if (r.missing) writeJson(settingsPath(), {});
  }
  return cache;
}

function reload() {
  cache = null;
  return get();
}

const problem = () => (get(), loadError);

// 只把与默认值不同的项写入文件，保持 settings.json 精简
function set(patch) {
  const next = { ...get(), ...patch };
  const diff = {};
  for (const [k, v] of Object.entries(next)) {
    if (JSON.stringify(v) !== JSON.stringify(DEFAULTS[k])) diff[k] = v;
  }
  // 文件是坏的：先留底再写，不覆盖用户手写的内容
  if (loadError) {
    log.warn('损坏的 settings.json 已另存为', setAside(settingsPath()));
    loadError = null;
  }
  writeJson(settingsPath(), diff);
  cache = next;
  return cache;
}

function getState() {
  if (!stateCache) {
    const r = readJson(statePath());
    if (r.error) log.warn('state.json 损坏，已重置会话状态：', r.error, setAside(statePath()));
    stateCache = r.data;
  }
  return stateCache;
}

// 拖动窗口时每秒会触发几十次，合并后再写盘；退出时用 flush 立即写入
function setState(patch) {
  stateCache = { ...getState(), ...patch };
  if (!stateTimer) stateTimer = setTimeout(flush, 300);
  return stateCache;
}

function flush() {
  if (!stateTimer) return;
  clearTimeout(stateTimer);
  stateTimer = null;
  try {
    writeJson(statePath(), stateCache);
  } catch (err) {
    log.error('会话状态写入失败：', err);
  }
}

function isDark() {
  const t = get().theme;
  return t === 'dark' || (t === 'system' && nativeTheme.shouldUseDarkColors);
}

module.exports = { DEFAULTS, get, set, reload, problem, getState, setState, flush, isDark, settingsPath };
