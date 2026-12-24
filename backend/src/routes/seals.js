import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { requireAuth, requireVerifiedEmail, getUserId } from '../middleware/requireAuth.js';
import { consume } from '../utils/rateLimitStore.js';
import { parseSealPath } from '../utils/sealPath.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { rateLimitIp } from '../utils/clientIp.js';
import { validateSession } from '../utils/session.js';
import { ipFingerprint } from '../utils/ipPrivacy.js';

/**
 * A user's own envelope seal (docs/ENVELOPE_DESIGN.md, "Your own seal").
 * The browser traces the picture; only the outline is stored, after a strict check. One seal per account:
 * uploading again replaces it, and messages that pointed at the old one show the flame seal.
 */
const router = new Hono();

/** How many different people must report a seal before it is switched off. */
export const HIDE_AT_REPORTS = 3;
/** Reports without an account are cheap to make from several addresses, so it takes more of them. */
export const HIDE_AT_ANONYMOUS_REPORTS = 5;
const MAX_REASON = 200;
const UPLOADS_PER_DAY = 3;
const DAY_SECONDS = 24 * 60 * 60;

/** GET /api/seals/mine: the caller's seal, or `{ seal: null }`. */
router.get('/mine', requireAuth, async (c) => {
  const row = await c.env.DB.prepare('SELECT id, path_d, created_at, hidden FROM user_seals WHERE user_id = ?').bind(getUserId(c)).first();
  // `hidden`: enough people reported it, so it is switched off (the owner is told and can delete it and upload another)
  return c.json({ seal: row ? { id: row.id, pathD: row.path_d, createdAt: row.created_at, hidden: row.hidden === 1 } : null });
});

/**
 * POST /api/seals/report { sealId, reason? }: a recipient reports a seal. Anyone can; one person counts once (a keyed hash of
 * their address is the only thing kept); a few reports a minute per address. At HIDE_AT_REPORTS different people the seal is
 * switched off (verified accounts), or at HIDE_AT_ANONYMOUS_REPORTS addresses. The answer never says how many there are.
 */
router.post('/report', rateLimitMiddleware(5, 60), async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Invalid request', code: 'INVALID_JSON' }, 400); }
  const sealId = body?.sealId;
  if (typeof sealId !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(sealId)) return c.json({ error: 'Invalid seal', code: 'INVALID_SEAL' }, 400);
  const reason = body?.reason === undefined || body.reason === null ? null : body.reason;
  if (reason !== null && (typeof reason !== 'string' || reason.length > MAX_REASON)) {
    return c.json({ error: `The reason can be at most ${MAX_REASON} characters`, code: 'INVALID_REASON' }, 400);
  }

  const exists = await c.env.DB.prepare('SELECT 1 AS ok FROM user_seals WHERE id = ?').bind(sealId).first();
  if (!exists) return c.json({ error: 'That seal does not exist any more', code: 'SEAL_NOT_FOUND' }, 404);

  const token = c.req.header('Authorization')?.replace('Bearer ', '') || c.req.header('X-Session-Token');
  const session = token ? await validateSession(c.env.DB, token) : null;
  const account = session ? await c.env.DB.prepare('SELECT 1 AS ok FROM users WHERE id = ? AND email_verified = 1').bind(session.userId).first() : null;
  const reporter = account ? `account:${session.userId}` : await ipFingerprint(c.env, rateLimitIp(c.req));
  await c.env.DB.prepare('INSERT OR IGNORE INTO seal_reports (id, seal_id, reporter, reason, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(nanoid(16), sealId, reporter, reason?.trim() || null, Date.now()).run();
  const { n, verified } = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(reporter LIKE 'account:%'), 0) AS verified FROM seal_reports WHERE seal_id = ?"
  ).bind(sealId).first();
  if (verified >= HIDE_AT_REPORTS || n >= HIDE_AT_ANONYMOUS_REPORTS) await c.env.DB.prepare('UPDATE user_seals SET hidden = 1 WHERE id = ?').bind(sealId).run();
  return c.json({ success: true });
});

/** POST /api/seals { pathD }: save (or replace) the caller's seal. */
router.post('/', requireAuth, requireVerifiedEmail, async (c) => {
  const userId = getUserId(c);
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Invalid request', code: 'INVALID_JSON' }, 400); }
  const parsed = parseSealPath(body?.pathD);
  if (parsed.error) return c.json({ error: parsed.error, code: 'INVALID_SEAL' }, 400);

  // a daily allowance per account; a store outage never blocks anyone
  try {
    const result = await consume(c.env, `seal-upload:${userId}`, UPLOADS_PER_DAY, DAY_SECONDS);
    if (result && !result.allowed) {
      return c.json({ error: `You can save your seal ${UPLOADS_PER_DAY} times a day. Try again tomorrow.`, code: 'SEAL_LIMIT' }, 429);
    }
  } catch (err) {
    console.warn('[Seals] rate limit store failed, request allowed:', err.message);
  }

  const id = nanoid(16);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM seal_reports WHERE seal_id IN (SELECT id FROM user_seals WHERE user_id = ?)').bind(userId),
    c.env.DB.prepare('DELETE FROM user_seals WHERE user_id = ?').bind(userId),
    c.env.DB.prepare('INSERT INTO user_seals (id, user_id, path_d, created_at) VALUES (?, ?, ?, ?)').bind(id, userId, parsed.value, Date.now()),
  ]);
  return c.json({ seal: { id, pathD: parsed.value } }, 201);
});

/** DELETE /api/seals/mine */
router.delete('/mine', requireAuth, async (c) => {
  const userId = getUserId(c);
  await c.env.DB.prepare('DELETE FROM seal_reports WHERE seal_id IN (SELECT id FROM user_seals WHERE user_id = ?)').bind(userId).run();
  await c.env.DB.prepare('DELETE FROM user_seals WHERE user_id = ?').bind(userId).run();
  return c.json({ success: true });
});

export default router;
