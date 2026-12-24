import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGETS, chargeStorage, chargeAppToken } from '../src/utils/storageBudget.js';

const store = () => {
  const data = new Map();
  return { get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); } };
};
const context = (env, headers = {}) => ({
  env,
  req: { header: (name) => headers[name] },
  json: (body, status) => ({ body, status })
});

test('one client cannot store more than its daily share, and others still can', async () => {
  const env = { CACHE: store() };
  const one = context(env, { 'CF-Connecting-IP': '203.0.113.1' });
  assert.equal(await chargeStorage(one, 'text', BUDGETS.text.perClient), null);
  assert.equal((await chargeStorage(one, 'text', 1)).status, 429);
  assert.equal(await chargeStorage(context(env, { 'CF-Connecting-IP': '203.0.113.2' }), 'text', 1), null);
});

test('everyone together cannot store more than the daily total', async () => {
  const env = { CACHE: store() };
  const clients = BUDGETS.text.total / BUDGETS.text.perClient;
  for (let i = 0; i < clients; i++) {
    assert.equal(await chargeStorage(context(env, { 'CF-Connecting-IP': `198.51.100.${i}` }), 'text', BUDGETS.text.perClient), null);
  }
  assert.equal((await chargeStorage(context(env, { 'CF-Connecting-IP': '203.0.113.9' }), 'text', 1)).status, 429);
});

test('one app token has a creation budget, whatever address uses it', async () => {
  const env = { CACHE: store() };
  for (let i = 0; i < BUDGETS.createsPerAppToken; i++) {
    assert.equal(await chargeAppToken(context(env, { 'X-App-Token': 't', 'CF-Connecting-IP': `198.51.100.${i % 250}` })), null);
  }
  assert.equal((await chargeAppToken(context(env, { 'X-App-Token': 't' }))).status, 429);
  assert.equal(await chargeAppToken(context(env)), null, 'signed-in callers are not counted here');
});
