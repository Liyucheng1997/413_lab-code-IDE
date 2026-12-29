const js = require('@eslint/js');
const globals = require('globals');

const rules = {
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-control-regex': 'off', // 解析 git 和终端输出时要匹配控制字符
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'prefer-const': ['error', { destructuring: 'all' }],
};

module.exports = [
  { ignores: ['node_modules/', 'dist/', 'out/'] },
  js.configs.recommended,
  { files: ['src/main/**/*.js', 'scripts/**/*.js', 'test/**/*.js', 'eslint.config.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node }, rules },
  { files: ['src/renderer/**/*.js'], languageOptions: { sourceType: 'module', globals: globals.browser }, rules },
  { files: ['**/*.mjs'], languageOptions: { sourceType: 'module', globals: globals.node }, rules },
];
