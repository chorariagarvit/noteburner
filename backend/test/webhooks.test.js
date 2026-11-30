import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isPublicHttpsUrl, signPayload, retryDelayMs, sendWebhook, attemptDelivery, emitWebhookEvent,
  retryDueDeliveries, MAX_ATTEMPTS, MAX_CONSECUTIVE_FAILURES, newWebhookSecret
} from '../src/utils/webhooks.js';

// A minimal D1 stand-in: records every statement, answers selects from `tables`
function fakeDb({ webhooks = [], deliveries = [] } = {}) {
  const log = [];
  const db = {
    log,
    prepare(sql) {
      const stmt = { sql, args: [] };
      stmt.bind = (...args) => { stmt.args = args; return stmt; };
      stmt.run = async () => { log.push(stmt); return {}; };
      stmt.first = async () => { log.push(stmt); return deliveries.find((d) => d.id === stmt.args[0]) || null; };
      stmt.all = async () => {
        log.push(stmt);
        if (/FROM webhooks WHERE user_id/.test(sql)) return { results: webhooks };
        if (/FROM webhook_deliveries d/.test(sql)) return { results: deliveries };
        return { results: [] };
      };
      return stmt;
    },
    async batch(stmts) { stmts.forEach((s) => log.push(s)); return []; }
  };
  return db;
}

test('only public HTTPS endpoints are accepted', () => {
  assert.equal(isPublicHttpsUrl('https://hooks.example.com/in'), true);
  for (const bad of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1/', 'https://10.0.0.5/', 'https://192.168.1.1/',
    'https://172.16.0.1/', 'https://169.254.169.254/', 'https://[::1]/', 'https://svc.internal/', 'https://u:p@example.com/', 'not a url', '']) {
    assert.equal(isPublicHttpsUrl(bad), false, bad);
  }
});

test('signature is an HMAC-SHA256 of "<timestamp>.<body>" that a receiver can recompute', async () => {
  const secret = newWebhookSecret();
  assert.match(secret, /^whsec_[0-9a-f]{64}$/);
  const sig = await signPayload(secret, 1700000000, '{"a":1}');
  const expected = `sha256=${crypto.createHmac('sha256', secret).update('1700000000.{"a":1}').digest('hex')}`;
  assert.equal(sig, expected);
  assert.notEqual(await signPayload(secret, 1700000001, '{"a":1}'), sig); // timestamp is covered
  assert.notEqual(await signPayload(secret, 1700000000, '{"a":2}'), sig); // body is covered
});

test('retry waits grow and stop after the last attempt', () => {
  const delays = [1, 2, 3, 4].map(retryDelayMs);
  assert.deepEqual([...delays].sort((a, b) => a - b), delays);
  assert.equal(retryDelayMs(MAX_ATTEMPTS), null);
});

test('a delivery sends signed headers, does not follow redirects, and a 2xx counts as delivered', async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return { status: 204 }; };
  const res = await sendWebhook({
    url: 'https://hooks.example.com/in', secret: 'whsec_x', event: 'message.burned', deliveryId: 'd1',
    body: '{"x":1}', now: 1700000000_000, fetchImpl
  });
  assert.deepEqual(res, { ok: true, status: 204, error: null });
  assert.equal(seen.init.redirect, 'manual');
  assert.equal(seen.init.headers['X-NoteBurner-Event'], 'message.burned');
  assert.equal(seen.init.headers['X-NoteBurner-Timestamp'], '1700000000');
  assert.equal(seen.init.headers['X-NoteBurner-Signature'], await signPayload('whsec_x', 1700000000, '{"x":1}'));
});

test('redirects, errors and network failures are failed attempts', async () => {
  const base = { url: 'https://h.example.com', secret: 's', event: 'e', deliveryId: 'd', body: '{}' };
  assert.equal((await sendWebhook({ ...base, fetchImpl: async () => ({ status: 302 }) })).ok, false);
  assert.equal((await sendWebhook({ ...base, fetchImpl: async () => ({ status: 500 }) })).ok, false);
  const net = await sendWebhook({ ...base, fetchImpl: async () => { throw new Error('boom'); } });
  assert.deepEqual([net.ok, net.error], [false, 'network error']);
  const slow = await sendWebhook({ ...base, fetchImpl: async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); } });
  assert.equal(slow.error, 'timeout');
});

const row = (over = {}) => ({ id: 'd1', webhook_id: 'w1', event: 'message.burned', payload: '{}', attempts: 0, url: 'https://h.example.com', secret: 'whsec_x', ...over });
const sqlOf = (db, re) => db.log.filter((s) => re.test(s.sql));

test('success marks the delivery delivered and resets the failure count', async () => {
  const db = fakeDb();
  const out = await attemptDelivery({ DB: db }, row(), { fetchImpl: async () => ({ status: 200 }) });
  assert.equal(out, 'delivered');
  assert.equal(sqlOf(db, /SET status = 'delivered'/).length, 1);
  assert.equal(sqlOf(db, /failure_count = 0/).length, 1);
});

test('a failure stays pending with a later attempt time, and does not count against the webhook yet', async () => {
  const db = fakeDb();
  const now = 1_000_000;
  const out = await attemptDelivery({ DB: db }, row(), { fetchImpl: async () => ({ status: 500 }), now });
  assert.equal(out, 'pending');
  const [update] = sqlOf(db, /UPDATE webhook_deliveries/);
  assert.equal(update.args[0], 'pending');
  assert.equal(update.args[2], now + retryDelayMs(1));
  assert.equal(sqlOf(db, /failure_count \+ 1/).length, 0);
});

test('after the last attempt the delivery fails and the webhook failure count rises (and switches off at the limit)', async () => {
  const db = fakeDb();
  const out = await attemptDelivery({ DB: db }, row({ attempts: MAX_ATTEMPTS - 1 }), { fetchImpl: async () => ({ status: 500 }) });
  assert.equal(out, 'failed');
  const [bump] = sqlOf(db, /failure_count \+ 1/);
  assert.equal(bump.args[0], MAX_CONSECUTIVE_FAILURES);
  assert.match(bump.sql, /active = CASE WHEN failure_count \+ 1 >= \? THEN 0/);
});

test('emitting queues one delivery per matching webhook only, with no message content', async () => {
  const db = fakeDb({ webhooks: [
    { id: 'w1', events: '["message.burned"]' },
    { id: 'w2', events: '["message.created"]' },
    { id: 'w3', events: 'not json' }
  ] });
  const c = { env: { DB: db }, get executionCtx() { throw new Error('none'); } };
  await emitWebhookEvent(c, 'u1', 'message.burned', { message_id: 'tok', reason: 'deleted' });
  const inserts = sqlOf(db, /INSERT INTO webhook_deliveries/);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].args[1], 'w1');
  const payload = JSON.parse(inserts[0].args[3]);
  assert.deepEqual(Object.keys(payload).sort(), ['created_at', 'data', 'event', 'id']);
  assert.deepEqual(payload.data, { message_id: 'tok', reason: 'deleted' });
});

test('emitting never throws, and does nothing without an owner', async () => {
  await emitWebhookEvent({ env: { DB: { prepare() { throw new Error('db down'); } } } }, 'u1', 'message.burned', {});
  const db = fakeDb();
  await emitWebhookEvent({ env: { DB: db } }, null, 'message.burned', {});
  assert.equal(db.log.length, 0);
});

test('the retry job attempts due deliveries, ends orphaned ones and prunes old rows', async () => {
  const db = fakeDb({ deliveries: [row()] });
  const n = await retryDueDeliveries({ DB: db }, { fetchImpl: async () => ({ status: 200 }) });
  assert.equal(n, 1);
  assert.equal(sqlOf(db, /webhook inactive/).length, 1);
  assert.equal(sqlOf(db, /DELETE FROM webhook_deliveries WHERE created_at/).length, 1);
});
