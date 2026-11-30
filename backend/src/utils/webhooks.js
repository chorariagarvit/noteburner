/**
 * Webhook delivery.
 *
 * Events: message.created, message.viewed, message.burned. They fire for messages created through the
 * API (those carry a user_id); the owner of the API key that subscribed receives them.
 *
 * - Every event is written to `webhook_deliveries` first, then sent right away (in the background, after
 *   the response). A failure is retried by the hourly job, up to MAX_ATTEMPTS attempts in total.
 * - Requests are signed: `X-NoteBurner-Signature: sha256=<hex>`, an HMAC-SHA256 of
 *   `<timestamp>.<body>` with the webhook's secret; `X-NoteBurner-Timestamp` lets receivers reject replays.
 * - The payload never contains message content, only the identifier and counters.
 * - A webhook that fails MAX_CONSECUTIVE_FAILURES deliveries in a row is switched off.
 * - Emitting never throws: a webhook problem must not break creating, viewing or burning a message.
 */
import { nanoid } from 'nanoid';
import { sealSecret, openSecret } from './secretBox.js';

export const WEBHOOK_EVENTS = ['message.created', 'message.viewed', 'message.burned'];
export const MAX_ATTEMPTS = 5;
export const MAX_CONSECUTIVE_FAILURES = 20;
export const MAX_WEBHOOKS_PER_USER = 10;
const REQUEST_TIMEOUT_MS = 5000;
const RETRY_BATCH = 50;
const RETENTION_DAYS = 7;
// Wait before attempt 2, 3, 4 and 5 (the retry job runs hourly, so the real wait is "at least this long")
const BACKOFF_MS = [5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000];

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Only public HTTPS endpoints: no http, localhost, private ranges or IP-literal IPv6. */
export function isPublicHttpsUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host.startsWith('[')) return false;
  return !/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host);
}

export function newWebhookSecret() {
  return `whsec_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
}

/** HMAC-SHA256 signature header value for a body sent at `timestamp` (seconds). */
export async function signPayload(secret, timestamp, body) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `sha256=${hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${body}`)))}`;
}

/** Milliseconds to wait after `attempts` failed attempts, or null when no attempt is left. */
export function retryDelayMs(attempts) {
  return attempts >= MAX_ATTEMPTS ? null : BACKOFF_MS[attempts - 1] ?? BACKOFF_MS.at(-1);
}

export async function createWebhook(env, { userId, url, events }) {
  const id = nanoid(16);
  const secret = newWebhookSecret();
  await env.DB.prepare(
    `INSERT INTO webhooks (id, user_id, url, events, active, secret) VALUES (?, ?, ?, ?, 1, ?)`
  ).bind(id, userId, url, JSON.stringify(events), await sealSecret(env, secret, id)).run();
  return { id, secret };
}

/** One attempt. Returns { ok, status, error }. Never follows redirects (an endpoint must not bounce us elsewhere). */
export async function sendWebhook({ url, secret, event, deliveryId, body, now = Date.now(), fetchImpl = fetch }) {
  const timestamp = Math.floor(now / 1000);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'NoteBurner-Webhooks/1',
        'X-NoteBurner-Event': event,
        'X-NoteBurner-Delivery': deliveryId,
        'X-NoteBurner-Timestamp': String(timestamp),
        'X-NoteBurner-Signature': await signPayload(secret, timestamp, body)
      },
      body
    });
    return { ok: res.status >= 200 && res.status < 300, status: res.status, error: null };
  } catch (err) {
    return { ok: false, status: null, error: err?.name === 'TimeoutError' ? 'timeout' : 'network error' };
  }
}

/** Attempt one stored delivery and record the outcome. `row` joins webhook_deliveries with its webhook. */
export async function attemptDelivery(env, row, { fetchImpl, now = Date.now() } = {}) {
  const attempts = row.attempts + 1;
  let outcome;
  try {
    outcome = await sendWebhook({
      url: row.url, event: row.event, deliveryId: row.id, body: row.payload, now, fetchImpl,
      secret: await openSecret(env, row.secret, row.webhook_id)
    });
  } catch {
    outcome = { ok: false, status: null, error: 'secret unavailable' };
  }

  if (outcome.ok) {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, last_status = ?, last_error = NULL, delivered_at = ? WHERE id = ?`
      ).bind(attempts, outcome.status, now, row.id),
      env.DB.prepare(`UPDATE webhooks SET failure_count = 0, last_triggered_at = datetime('now') WHERE id = ?`).bind(row.webhook_id)
    ]);
    return 'delivered';
  }

  const delay = retryDelayMs(attempts);
  const status = delay === null ? 'failed' : 'pending';
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE webhook_deliveries SET status = ?, attempts = ?, next_attempt_at = ?, last_status = ?, last_error = ? WHERE id = ?`
    ).bind(status, attempts, now + (delay ?? 0), outcome.status, outcome.error, row.id),
    // Count a failure once per delivery that gave up, so a slow endpoint is not switched off by one event's retries
    ...(status === 'failed'
      ? [env.DB.prepare(
          `UPDATE webhooks SET failure_count = failure_count + 1, active = CASE WHEN failure_count + 1 >= ? THEN 0 ELSE active END WHERE id = ?`
        ).bind(MAX_CONSECUTIVE_FAILURES, row.webhook_id)]
      : [])
  ]);
  return status;
}

async function loadDelivery(env, id) {
  return env.DB.prepare(
    `SELECT d.id, d.webhook_id, d.event, d.payload, d.attempts, w.url, w.secret
     FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
     WHERE d.id = ? AND d.status = 'pending' AND w.active = 1`
  ).bind(id).first();
}

/**
 * Queue an event for every active webhook of `userId` that subscribed to it, then send them in the
 * background. `c` is the Hono context. Safe to call without awaiting its result being checked.
 */
export async function emitWebhookEvent(c, userId, event, data) {
  if (!userId) return;
  try {
    const env = c.env;
    const { results } = await env.DB.prepare(
      `SELECT id, events FROM webhooks WHERE user_id = ? AND active = 1`
    ).bind(userId).all();
    const targets = (results || []).filter((w) => {
      try { return JSON.parse(w.events).includes(event); } catch { return false; }
    });
    if (!targets.length) return;

    const now = Date.now();
    const queued = targets.map((w) => {
      const id = nanoid(21);
      const payload = JSON.stringify({ id, event, created_at: new Date(now).toISOString(), data });
      return { id, webhookId: w.id, payload };
    });
    await env.DB.batch(queued.map((q) => env.DB.prepare(
      `INSERT INTO webhook_deliveries (id, webhook_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(q.id, q.webhookId, event, q.payload, now, now)));

    const work = (async () => {
      for (const q of queued) {
        const row = await loadDelivery(env, q.id);
        if (row) await attemptDelivery(env, row);
      }
    })().catch((err) => console.error('Webhook delivery error:', err.message));
    try { c.executionCtx.waitUntil(work); } catch { await work; } // no execution context (tests): finish inline
  } catch (err) {
    console.error('Webhook emit error:', err.message);
  }
}

/** Hourly job: retry due deliveries, then drop old finished ones. Returns how many were attempted. */
export async function retryDueDeliveries(env, { limit = RETRY_BATCH, fetchImpl } = {}) {
  const now = Date.now();
  const { results } = await env.DB.prepare(
    `SELECT d.id, d.webhook_id, d.event, d.payload, d.attempts, w.url, w.secret
     FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
     WHERE d.status = 'pending' AND d.next_attempt_at <= ? AND w.active = 1
     ORDER BY d.next_attempt_at LIMIT ?`
  ).bind(now, limit).all();
  for (const row of results || []) await attemptDelivery(env, row, { fetchImpl, now });

  // Deliveries of a webhook that was switched off or deleted will never be sent
  await env.DB.prepare(
    `UPDATE webhook_deliveries SET status = 'failed', last_error = 'webhook inactive'
     WHERE status = 'pending' AND webhook_id NOT IN (SELECT id FROM webhooks WHERE active = 1)`
  ).run();
  await env.DB.prepare(`DELETE FROM webhook_deliveries WHERE created_at < ?`)
    .bind(now - RETENTION_DAYS * 86_400_000).run();
  return (results || []).length;
}
