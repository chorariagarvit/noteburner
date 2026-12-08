import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRecordable } from '../src/utils/clarity.js';

test('only public pages are recordable', () => {
  for (const ok of ['/pricing', '/pricing/', '/privacy', '/changelog', '/support']) assert.equal(isRecordable(ok), true, ok);
});

test('every page that shows or builds a secret is not', () => {
  const secret = ['/', '/create', '/m/abc', '/m/', '/reset-password', '/verify-email', '/settings', '/login', '/signup',
    '/forgot-password', '/teams', '/my-teams', '/api-keys', '/premium', '/anything-new', '', undefined];
  for (const path of secret) assert.equal(isRecordable(path), false, String(path));
});
