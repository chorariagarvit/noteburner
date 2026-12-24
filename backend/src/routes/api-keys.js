import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { requireAuth, requireVerifiedEmail, getUserId } from '../middleware/requireAuth.js';
import { sha256hex } from '../utils/password.js';
import { MAX_ACTIVE_API_KEYS } from '../utils/messageOptions.js';
import { stopWebhooksIfNoKeys } from '../utils/apiAccess.js';
import { planLimitsFor } from '../utils/plans.js';
import { overBudget } from '../utils/budget.js';

const MAX_KEY_NAME = 100;
const MAX_REVOKED_KEPT = 20;  // revoked keys stay listed for a while, not forever

const router = new Hono();

/**
 * GET /api/api-keys
 * List all API keys for the authenticated user
 */
router.get('/', requireAuth, async (c) => {
  const userId = getUserId(c);

  const keys = await c.env.DB.prepare(`
    SELECT id, name, rate_limit, active, created_at, last_used_at,
           requests_today, requests_month
    FROM api_keys 
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).bind(userId).all();

  return c.json({ keys: keys.results || [] });
});

/**
 * POST /api/api-keys
 * Create a new API key
 */
router.post('/', requireAuth, requireVerifiedEmail, async (c) => {
  const userId = getUserId(c);
  const body = await c.req.json();

  const { name, rate_limit = 1000 } = body;

  if (typeof name !== 'string' || !name.trim()) {
    return c.json({ error: 'Name is required', code: 'NAME_REQUIRED' }, 400);
  }
  if (name.length > MAX_KEY_NAME) {
    return c.json({ error: `Name must be ${MAX_KEY_NAME} characters or fewer`, code: 'NAME_TOO_LONG' }, 400);
  }

  // Validate rate limit
  const validLimits = [100, 1000, 10000, 100000];
  if (!validLimits.includes(rate_limit)) {
    return c.json({ 
      error: 'Invalid rate limit. Must be one of: 100, 1000, 10000, 100000', 
      code: 'INVALID_RATE_LIMIT' 
    }, 400);
  }

  const full = () => c.json({
    error: `You can have at most ${MAX_ACTIVE_API_KEYS} active API keys. Revoke one to create another.`,
    code: 'API_KEY_LIMIT_REACHED',
    max: MAX_ACTIVE_API_KEYS
  }, 409);
  const { n: activeKeys } = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND active = 1'
  ).bind(userId).first();
  if (activeKeys >= MAX_ACTIVE_API_KEYS) return full();

  // A key's daily limit may not exceed what the account's plan allows (free 1000, premium 10000, lifetime unlimited)
  const planLimit = (await planLimitsFor(c.env.DB, userId)).api_calls_limit;
  if (planLimit >= 0 && rate_limit > planLimit) {
    return c.json({
      error: `Your plan allows keys of up to ${planLimit} requests a day. Pick a lower limit or upgrade.`,
      code: 'UPGRADE_REQUIRED',
      max: planLimit
    }, 403);
  }

  const id = nanoid(16);
  const key = `nb_${nanoid(32)}`;

  if (await overBudget(c.env, `api-keys:${userId}`, 30, 3600)) {
    return c.json({ error: 'Too many API keys created. Please try again later.', code: 'RATE_LIMITED' }, 429);
  }

  await c.env.DB.prepare(`
    DELETE FROM api_keys WHERE user_id = ?1 AND active = 0 AND id NOT IN (
      SELECT id FROM api_keys WHERE user_id = ?1 AND active = 0 ORDER BY created_at DESC, rowid DESC LIMIT ?2)
  `).bind(userId, MAX_REVOKED_KEPT).run();

  // A key's daily limit is per key, so unlimited keys would mean unlimited capacity. Counted inside the insert,
  // so parallel requests cannot all pass the check. Only the hash of the key is stored.
  const inserted = await c.env.DB.prepare(`
    INSERT INTO api_keys (id, user_id, key, name, rate_limit, active, requests_today, requests_month)
    SELECT ?1, ?2, ?3, ?4, ?5, 1, 0, 0
    WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id = ?2 AND active = 1) < ?6
  `).bind(id, userId, await sha256hex(key), name, rate_limit, MAX_ACTIVE_API_KEYS).run();
  if (!inserted.meta.changes) return full();

  return c.json({
    success: true,
    key, // Raw key shown once; only its SHA-256 is stored
    api_key: {
      id,
      name,
      rate_limit,
      active: true,
      created_at: new Date().toISOString()
    }
  }, 201);
});

/**
 * DELETE /api/api-keys/:id
 * Revoke an API key
 */
router.delete('/:id', requireAuth, async (c) => {
  const userId = getUserId(c);
  const keyId = c.req.param('id');

  const result = await c.env.DB.prepare(`
    UPDATE api_keys 
    SET active = 0 
    WHERE id = ? AND user_id = ?
  `).bind(keyId, userId).run();

  if (result.meta.changes === 0) {
    return c.json({ error: 'API key not found', code: 'NOT_FOUND' }, 404);
  }

  await stopWebhooksIfNoKeys(c.env.DB, userId);

  return c.json({ success: true, message: 'API key revoked' });
});

export default router;
