import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isPublicHttpsUrl, signPayload, retryDelayMs, sendWebhook, attemptDelivery, emitWebhookEvent,
  retryDueDeliveries, MAX_ATTEMPTS, MAX_CONSECUTIVE_FAILURES, newWebhookSecret, createWebhook, webhookRefusal, MAX_WEBHOOKS_PER_USER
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
        if (/FROM webhooks w WHERE w.user_id/.test(sql)) return { results: webhooks };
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
    'https://172.16.0.1/', 'https://169.254.169.254/', 'https://[::1]/', 'https://svc.internal/', 'https://u:p@example.com/', 'not a url', '',
    'https://localhost./', 'https://app.localhost/', 'https://svc.internal./', 'https://100.64.0.1/', 'https://198.18.0.1/', 'https://224.0.0.1/', 'https://240.0.0.1/',
    'https://2130706433/', 'https://0x7f.0.0.1/', 'https://0177.0.0.1/', 'https://intranet/', 'https://nas.lan/', 'https://printer.home.arpa/',
    'https://192.0.2.5/', 'https://198.51.100.9/', 'https://203.0.113.9/', 'https://192.0.0.8/']) {
    assert.equal(isPublicHttpsUrl(bad), false, bad);
  }
});

test('a stored address that no longer passes the rules is not contacted', async () => {
  let called = false;
  const out = await sendWebhook({ url: 'https://intranet/hook', secret: 's', event: 'message.burned', deliveryId: 'd', body: '{}', fetchImpl: async () => { called = true; return { status: 200 }; } });
  assert.deepEqual(out, { ok: false, status: null, error: 'blocked address' });
  assert.equal(called, false);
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
    { id: 'w1', events: '["message.burned"]', pending: 0, recent: 0 },
    { id: 'w2', events: '["message.created"]', pending: 0, recent: 0 },
    { id: 'w3', events: 'not json', pending: 0, recent: 0 },
    { id: 'w4', events: '["message.burned"]', pending: 100, recent: 0 }, // backlog: dropped
    { id: 'w5', events: '["message.burned"]', pending: 0, recent: 60 }  // over the per-minute limit: dropped
  ] });
  const c = { env: { DB: db }, get executionCtx() { throw new Error('none'); } };
  await emitWebhookEvent(c, 'u1', 'message.burned', { message_id: 'tok', reason: 'deleted' });
  const inserts = sqlOf(db, /INSERT INTO webhook_deliveries/);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].args[1], 'w1');
  const payload = JSON.parse(inserts[0].args[3]);
  assert.deepEqual(Object.keys(payload).sort(), ['created_at', 'data', 'event', 'id']);
  const tokenHash = crypto.createHash('sha256').update('tok').digest('hex');
  assert.deepEqual(payload.data, { message_id: tokenHash, reason: 'deleted' }); // the token itself is never sent
  assert.ok(!inserts[0].args[3].includes('"tok"'), 'the raw token must not appear in the stored payload');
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

test('a webhook with no secret is never signed or sent', async () => {
  let called = false;
  const db = fakeDb();
  const out = await attemptDelivery({ DB: db }, row({ secret: null }), { fetchImpl: async () => { called = true; return { status: 200 }; } });
  assert.equal(called, false);
  assert.equal(out, 'pending'); // counted as a failed attempt, retried, eventually given up on
  assert.equal(sqlOf(db, /last_error = \?/).length, 1);
});

test('emitting only queues webhooks that have a secret, and a first attempt leaves the hourly job a grace period', async () => {
  const db = fakeDb({ webhooks: [{ id: 'w1', events: '["message.burned"]', pending: 0, recent: 0 }] });
  const [select] = (await (async () => { await emitWebhookEvent({ env: { DB: db }, get executionCtx() { throw new Error('none'); } }, 'u1', 'message.burned', {}); return sqlOf(db, /FROM webhooks w WHERE/); })());
  assert.match(select.sql, /w\.secret IS NOT NULL/);
  const insert = sqlOf(db, /INSERT INTO webhook_deliveries/)[0];
  assert.ok(insert.args[4] > insert.args[5], 'next_attempt_at must be after created_at');
});

test('the retry job is fair per webhook and expires deliveries before deleting them', async () => {
  const db = fakeDb({ deliveries: [] });
  await retryDueDeliveries({ DB: db });
  assert.match(sqlOf(db, /ROW_NUMBER\(\) OVER \(PARTITION BY d\.webhook_id/)[0].sql, /rn <= \?/);
  const order = db.log.map((s) => s.sql);
  const expire = order.findIndex((q) => /last_error = 'expired'/.test(q));
  const prune = order.findIndex((q) => /DELETE FROM webhook_deliveries/.test(q));
  assert.ok(expire >= 0 && expire < prune, 'pending rows must be ended before the delete');
});

test('every status update is guarded so a finished delivery cannot be flipped back', async () => {
  const db = fakeDb();
  await attemptDelivery({ DB: db }, row(), { fetchImpl: async () => ({ status: 200 }) });
  await attemptDelivery({ DB: db }, row(), { fetchImpl: async () => ({ status: 500 }) });
  for (const stmt of sqlOf(db, /UPDATE webhook_deliveries/)) assert.match(stmt.sql, /AND status = 'pending'/);
});

test('creating a webhook is one atomic statement that enforces the cap and one subscription per URL', async () => {
  const db = fakeDb();
  const created = await createWebhook({ DB: db }, { userId: 'u1', url: 'https://h.example.com/x', events: ['message.burned'] });
  assert.equal(created, null); // the fake reports no changes: refused
  const [insert] = sqlOf(db, /INSERT INTO webhooks/);
  assert.match(insert.sql, /WHERE \(SELECT COUNT\(\*\) FROM webhooks WHERE user_id = \?2 AND active = 1\) < \?6/);
  assert.match(insert.sql, /AND NOT EXISTS \(SELECT 1 FROM webhooks WHERE user_id = \?2 AND url = \?3 AND active = 1\)/);
  assert.equal(insert.args[5], MAX_WEBHOOKS_PER_USER);
  assert.equal(db.log.filter((s) => /INSERT INTO webhooks/.test(s.sql)).length, 1, 'no separate check-then-insert');
  assert.ok(['duplicate', 'limit'].includes(await webhookRefusal({ DB: db }, { userId: 'u1', url: 'https://h.example.com/x' })));
});
