import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import sonarjs from 'eslint-plugin-sonarjs';

// Bug-finding rules only (unused names, undefined names, hook rules). Formatting is left alone.
// Errors from the crypto code are deliberately thrown without their cause so details never reach the UI.
const noCause = { 'preserve-caught-error': 'off' };
const unused = ['error', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none' }];

export default [
  {
    ignores: [
      '**/node_modules/**', 'frontend/dist/**', 'frontend/public/**', 'playwright-report/**',
      'test-results/**', 'graphify-out/**', '**/.wrangler/**', 'extension/icons/**',
    ],
  },
  js.configs.recommended,
  {
    // The same measure SonarCloud reports (rule S3776): split a function up before it gets past 15
    files: ['backend/src/**/*.js', 'frontend/src/**/*.{js,jsx}', 'frontend/studio/**/*.{js,jsx}'],
    plugins: { sonarjs },
    rules: { 'sonarjs/cognitive-complexity': ['error', 15] },
  },
  {
    // Cloudflare Worker + shared Node scripts and tests
    files: ['backend/**/*.js', 'scripts/**/*.{js,mjs}', 'frontend/test/**/*.js', 'frontend/scripts/**/*.mjs', 'frontend/tooling/**/*.js', 'frontend/vite.config.js', 'e2e/**/*.js', 'e2e-csp/**/*.js', '*.config.js', 'extension/test/**/*.js', 'extension/generate-icons.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.serviceworker, ...globals.browser } },
    rules: { ...noCause, 'no-unused-vars': unused, 'no-empty-pattern': 'off' }, // Playwright fixtures use `async ({}, use)`
  },
  {
    // React app
    files: ['frontend/src/**/*.{js,jsx}', 'frontend/studio/**/*.{js,jsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      // Classic hook rules only; the React Compiler rules in the plugin's preset are advisory and very noisy.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      ...noCause,
      'no-unused-vars': ['error', { ...unused[1], varsIgnorePattern: '^_|^[A-Z]' }],
    },
  },
  {
    // Browser extension (classic scripts)
    files: ['extension/*.js'],
    ignores: ['extension/generate-icons.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser, ...globals.webextensions, chrome: 'readonly', browser: 'readonly' } },
    rules: { ...noCause, 'no-unused-vars': unused },
  },
  {
    // Shared by popup.js through script tags, so nothing here looks "used" inside the file itself
    files: ['extension/crypto.js', 'extension/theme.js', 'extension/envelope.js', 'extension/festive.js'],
    rules: { 'no-unused-vars': 'off' },
  },
  {
    // popup.html loads theme.js first; its top-level names are shared between the two scripts
    files: ['extension/popup.js'],
    languageOptions: { globals: Object.fromEntries(['generatePassword', 'createSecureMessage', 'isNoteBurnerUrl', 'isDarkScheme', 'COLOR_SCHEME_ICONS', 'COLOR_SCHEME_LABELS', 'readColorScheme', 'nextColorScheme', 'ENVELOPE_PAPERS', 'ENVELOPE_PATTERNS', 'ENVELOPE_SEALS', 'ENVELOPE_FONTS', 'envelopeLabel', 'envelopeCode', 'readEnvelopeChoice', 'currentFestiveSeason', 'startFestivePopup', 'applyFestiveIcon'].map((n) => [n, 'readonly'])) },
  },
  {
    // background.js: festive.js is loaded before it (importScripts in Chrome, the scripts list in Firefox)
    files: ['extension/background.js'],
    languageOptions: { globals: { importScripts: 'readonly', ...Object.fromEntries(['applyFestiveIcon', 'festiveActiveSeason', 'readFestiveSeasons'].map((n) => [n, 'readonly'])) } },
  },
];
