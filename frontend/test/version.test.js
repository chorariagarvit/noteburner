import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_VERSION, logVersion } from '../src/utils/version.js';

test('outside a Vite build the version falls back to "dev" instead of crashing', () => {
  assert.equal(APP_VERSION, 'dev');
});

test('the console line is one bold message carrying the version', () => {
  const calls = [];
  logVersion((...args) => calls.push(args));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '%cNoteBurner vdev');
  assert.match(calls[0][1], /font-weight:\s*bold/);
});
