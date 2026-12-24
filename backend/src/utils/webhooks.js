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
 * - The payload never contains message content, only counters and `message_id`, which is the SHA-256 (hex) of
 *   the message token. The token itself is a bearer secret (anyone holding it can burn a message that has no
 *   password), so it is never sent to webhook endpoints; the owner can hash the token they got at creation.
 * - A webhook that fails MAX_CONSECUTIVE_FAILURES deliveries in a row is switched off.
 * - Emitting never throws: a webhook problem must not break creating, viewing or burning a message.
 */
import { nanoid } from 'nanoid';
import { sealSecret, openSecret } from './secretBox.js';
import { sha256hex } from './password.js';
import { eachInOrder } from './sequence.js';
import { overBudget } from './budget.js';

export const WEBHOOK_EVENTS = ['message.created', 'message.viewed', 'message.burned'];
export const MAX_ATTEMPTS = 5;
export const MAX_CONSECUTIVE_FAILURES = 20;
export const MAX_WEBHOOKS_PER_USER = 10;
export const MAX_WEBHOOK_URL = 2048;
const REQUEST_TIMEOUT_MS = 5000;
const RETRY_BATCH = 50;
const RETRY_PER_WEBHOOK = 5;        // one dead endpoint must not use up a whole retry run
const MAX_PENDING_PER_WEBHOOK = 100; // a backlog this long means the endpoint is not coming back soon
const MAX_EVENTS_PER_MINUTE = 60;    // per webhook; more are dropped (a view-heavy message must not flood an endpoint)
const MAX_EVENTS_PER_ACCOUNT_MINUTE = 120; // however many webhooks the account has
const RETRY_PER_USER = 10;           // nor may one account use up a retry run
const FIRST_ATTEMPT_GRACE_MS = 120_000; // the hourly job leaves a new delivery alone while its first attempt runs
const RETENTION_DAYS = 7;
// Wait before attempt 2, 3, 4 and 5 (the retry job runs hourly, so the real wait is "at least this long")
const BACKOFF_MS = [5 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000];

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Is this dotted IPv4 address in a private, loopback, link-local, shared, benchmarking, multicast or reserved range? */
function isReservedIPv4(host) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224 ||
    (a === 192 && b === 0 && m[3] === '0') ||            // 192.0.0.0/24 protocol assignments
    (a === 192 && b === 0 && m[3] === '2') ||            // documentation ranges
    (a === 198 && b === 51 && m[3] === '100') ||
    (a === 203 && b === 0 && m[3] === '113');
}

/** Only public HTTPS endpoints: no http, localhost, internal names, private or reserved IPv4, or IPv6 literals. */
export function isPublicHttpsUrl(value) {
  if (String(value).length > MAX_WEBHOOK_URL) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, ''); // "localhost." is localhost too
  if (!host || host.startsWith('[')) return false;
  // A name with no dot is a one-label internal name (http://intranet/); these suffixes are never public
  if (!host.includes('.')) return false;
  if (['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.intranet', '.corp', '.private'].some((suffix) => host.endsWith(suffix))) return false;
  return !isReservedIPv4(host);
}

export function newWebhookSecret() {
  return `whsec_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
}

/** HMAC-SHA256 signature header value for a body sent at `timestamp` (seconds). */
export async function signPayload(secret, timestamp, body) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${body}`));
  return `sha256=${hex(mac)}`;
}

/** Milliseconds to wait after `attempts` failed attempts, or null when no attempt is left. */
export function retryDelayMs(attempts) {
  return attempts >= MAX_ATTEMPTS ? null : BACKOFF_MS[attempts - 1] ?? BACKOFF_MS.at(-1);
}

/**
 * Create a webhook, enforcing "one active subscription per URL" and the per-account cap in ONE statement, so
 * two simultaneous requests cannot both pass a check-then-insert. Returns { id, secret }, or null when refused
 * (use `webhookRefusal` to tell the caller why).
 */
export async function createWebhook(env, { userId, url, events }) {
  const id = nanoid(16);
  const secret = newWebhookSecret();
  // Switched-off subscriptions are not kept: they would let the table grow past the cap without bound
  await env.DB.prepare(`DELETE FROM webhook_deliveries WHERE webhook_id IN (SELECT id FROM webhooks WHERE user_id = ? AND active = 0)`).bind(userId).run();
  await env.DB.prepare(`DELETE FROM webhooks WHERE user_id = ? AND active = 0`).bind(userId).run();
  const result = await env.DB.prepare(
    `INSERT INTO webhooks (id, user_id, url, events, active, secret)
     SELECT ?1, ?2, ?3, ?4, 1, ?5
     WHERE (SELECT COUNT(*) FROM webhooks WHERE user_id = ?2 AND active = 1) < ?6
       AND NOT EXISTS (SELECT 1 FROM webhooks WHERE user_id = ?2 AND url = ?3 AND active = 1)
       AND EXISTS (SELECT 1 FROM api_keys WHERE user_id = ?2 AND active = 1)`
  ).bind(id, userId, url, JSON.stringify(events), await sealSecret(env, secret, id), MAX_WEBHOOKS_PER_USER).run();
  return (result?.meta?.changes ?? 0) > 0 ? { id, secret } : null;
}

/** Why was `createWebhook` refused? 'duplicate' (URL already subscribed) or 'limit' (too many webhooks). */
export async function webhookRefusal(env, { userId, url }) {
  const duplicate = await env.DB.prepare(`SELECT id FROM webhooks WHERE user_id = ? AND url = ? AND active = 1`).bind(userId, url).first();
  return duplicate ? 'duplicate' : 'limit';
}

/** One attempt. Returns { ok, status, error }. Never follows redirects (an endpoint must not bounce us elsewhere). */
export async function sendWebhook({ url, secret, event, deliveryId, body, now = Date.now(), fetchImpl = fetch }) {
  // Checked again at every send, not only when subscribing: rules get stricter, and old rows predate them
  if (!isPublicHttpsUrl(url)) return { ok: false, status: null, error: 'blocked address' };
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
    try { await res.body?.cancel(); } catch { /* nothing to release */ }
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
    // A webhook without a secret (created before delivery existed) must never be signed with a made-up key
    const secret = row.secret ? await openSecret(env, row.secret, row.webhook_id) : null;
    if (!secret) throw new Error('no secret');
    outcome = await sendWebhook({ url: row.url, event: row.event, deliveryId: row.id, body: row.payload, now, fetchImpl, secret });
  } catch {
    outcome = { ok: false, status: null, error: 'secret unavailable' };
  }

  if (outcome.ok) {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, last_status = ?, last_error = NULL, delivered_at = ? WHERE id = ? AND status = 'pending'`
      ).bind(attempts, outcome.status, now, row.id),
      env.DB.prepare(`UPDATE webhooks SET failure_count = 0, last_triggered_at = datetime('now') WHERE id = ?`).bind(row.webhook_id)
    ]);
    return 'delivered';
  }

  const delay = retryDelayMs(attempts);
  const status = delay === null ? 'failed' : 'pending';
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE webhook_deliveries SET status = ?, attempts = ?, next_attempt_at = ?, last_status = ?, last_error = ? WHERE id = ? AND status = 'pending'`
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
    const now = Date.now();
    // The token is a bearer secret: receivers get its hash (see the header comment)
    const safeData = data?.message_id ? { ...data, message_id: await sha256hex(data.message_id) } : data;
    const { results } = await env.DB.prepare(
      `SELECT w.id, w.events,
         (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.status = 'pending') AS pending,
         (SELECT COUNT(*) FROM webhook_deliveries d WHERE d.webhook_id = w.id AND d.created_at > ?) AS recent
       FROM webhooks w WHERE w.user_id = ? AND w.active = 1 AND w.secret IS NOT NULL`
    ).bind(now - 60_000, userId).all();
    const targets = (results || []).filter((w) => {
      if (w.pending >= MAX_PENDING_PER_WEBHOOK || w.recent >= MAX_EVENTS_PER_MINUTE) return false;
      try { return JSON.parse(w.events).includes(event); } catch { return false; }
    });
    if (!targets.length) return;
    if (await overBudget(env, `webhook-events:${userId}`, MAX_EVENTS_PER_ACCOUNT_MINUTE, 60, targets.length)) return;

    const queued = targets.map((w) => {
      const id = nanoid(21);
      const payload = JSON.stringify({ id, event, created_at: new Date(now).toISOString(), data: safeData });
      return { id, webhookId: w.id, payload };
    });
    await env.DB.batch(queued.map((q) => env.DB.prepare(
      `INSERT INTO webhook_deliveries (id, webhook_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(q.id, q.webhookId, event, q.payload, now + FIRST_ATTEMPT_GRACE_MS, now)));

    // One at a time, so a receiver sees the events of one message in the order they happened
    const work = eachInOrder(queued, async (q) => {
      const row = await loadDelivery(env, q.id);
      if (row) await attemptDelivery(env, row);
    }).catch((err) => console.error('Webhook delivery error:', err.message));
    try { c.executionCtx.waitUntil(work); } catch { await work; } // no execution context (tests): finish inline
  } catch (err) {
    console.error('Webhook emit error:', err.message);
  }
}

/** Hourly job: retry due deliveries, then end and drop old ones. Returns how many were attempted. */
export async function retryDueDeliveries(env, { limit = RETRY_BATCH, fetchImpl } = {}) {
  const now = Date.now();
  // At most RETRY_PER_WEBHOOK per webhook, oldest first, so one dead endpoint cannot starve the others
  const { results } = await env.DB.prepare(
    `SELECT id, webhook_id, event, payload, attempts, url, secret FROM (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY next_attempt_at) AS user_rn FROM (
         SELECT d.id, d.webhook_id, d.event, d.payload, d.attempts, d.next_attempt_at, w.url, w.secret, w.user_id,
                ROW_NUMBER() OVER (PARTITION BY d.webhook_id ORDER BY d.next_attempt_at) AS rn
         FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
         WHERE d.status = 'pending' AND d.next_attempt_at <= ? AND w.active = 1
       ) WHERE rn <= ?
     ) WHERE user_rn <= ? ORDER BY next_attempt_at LIMIT ?`
  ).bind(now, RETRY_PER_WEBHOOK, RETRY_PER_USER, limit).all();
  // one at a time: each attempt signs with its own clock
  await eachInOrder(results || [], (row) => attemptDelivery(env, row, { fetchImpl }));

  // Deliveries of a webhook that was switched off or deleted will never be sent
  await env.DB.prepare(
    `UPDATE webhook_deliveries SET status = 'failed', last_error = 'webhook inactive'
     WHERE status = 'pending' AND webhook_id NOT IN (SELECT id FROM webhooks WHERE active = 1)`
  ).run();
  // A delivery still pending after the retention period is given up on (counted as failed), then old rows are dropped
  const cutoff = now - RETENTION_DAYS * 86_400_000;
  await env.DB.prepare(
    `UPDATE webhook_deliveries SET status = 'failed', last_error = 'expired' WHERE status = 'pending' AND created_at < ?`
  ).bind(cutoff).run();
  await env.DB.prepare(`DELETE FROM webhook_deliveries WHERE created_at < ?`).bind(cutoff).run();
  return (results || []).length;
}
