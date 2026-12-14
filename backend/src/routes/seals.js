import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { requireAuth, requireVerifiedEmail, getUserId } from '../middleware/requireAuth.js';
import { consume } from '../utils/rateLimitStore.js';
import { parseSealPath } from '../utils/sealPath.js';

/**
 * A user's own envelope seal (docs/ENVELOPE_DESIGN.md, "Your own seal").
 * The browser traces the picture; only the outline is stored, after a strict check. One seal per account:
 * uploading again replaces it, and messages that pointed at the old one show the flame seal.
 */
const router = new Hono();

const UPLOADS_PER_DAY = 3;
const DAY_SECONDS = 24 * 60 * 60;

/** GET /api/seals/mine: the caller's seal, or `{ seal: null }`. */
router.get('/mine', requireAuth, async (c) => {
  const row = await c.env.DB.prepare('SELECT id, path_d, created_at FROM user_seals WHERE user_id = ?').bind(getUserId(c)).first();
  return c.json({ seal: row ? { id: row.id, pathD: row.path_d, createdAt: row.created_at } : null });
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
    c.env.DB.prepare('DELETE FROM user_seals WHERE user_id = ?').bind(userId),
    c.env.DB.prepare('INSERT INTO user_seals (id, user_id, path_d, created_at) VALUES (?, ?, ?, ?)').bind(id, userId, parsed.value, Date.now()),
  ]);
  return c.json({ seal: { id, pathD: parsed.value } }, 201);
});

/** DELETE /api/seals/mine */
router.delete('/mine', requireAuth, async (c) => {
  await c.env.DB.prepare('DELETE FROM user_seals WHERE user_id = ?').bind(getUserId(c)).run();
  return c.json({ success: true });
});

export default router;
