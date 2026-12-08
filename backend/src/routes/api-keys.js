import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { requireAuth, getUserId } from '../middleware/requireAuth.js';
import { sha256hex } from '../utils/password.js';
import { MAX_ACTIVE_API_KEYS } from '../utils/messageOptions.js';
import { stopWebhooksIfNoKeys } from '../utils/apiAccess.js';

const router = new Hono();

/** The most requests a day any one key of this user may be given: their plan's api_calls_limit (-1 = no plan cap). */
async function dailyApiLimitFor(db, userId) {
  const sub = await db.prepare(`
    SELECT pp.api_calls_limit AS plan_limit
    FROM user_subscriptions us
    JOIN premium_plans pp ON pp.id = us.plan_id
    WHERE us.user_id = ? AND us.status IN ('active', 'trialing')
    ORDER BY us.created_at DESC
    LIMIT 1
  `).bind(userId).first();
  if (sub) return sub.plan_limit;
  const free = await db.prepare(`SELECT api_calls_limit AS plan_limit FROM premium_plans WHERE id = 'free'`).first();
  return free?.plan_limit ?? 1000;
}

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
router.post('/', requireAuth, async (c) => {
  const userId = getUserId(c);
  const body = await c.req.json();

  const { name, rate_limit = 1000 } = body;

  if (!name) {
    return c.json({ error: 'Name is required', code: 'NAME_REQUIRED' }, 400);
  }

  // Validate rate limit
  const validLimits = [100, 1000, 10000, 100000];
  if (!validLimits.includes(rate_limit)) {
    return c.json({ 
      error: 'Invalid rate limit. Must be one of: 100, 1000, 10000, 100000', 
      code: 'INVALID_RATE_LIMIT' 
    }, 400);
  }

  // A key's daily limit is per key, so unlimited keys would mean unlimited capacity
  const { n: activeKeys } = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND active = 1'
  ).bind(userId).first();
  if (activeKeys >= MAX_ACTIVE_API_KEYS) {
    return c.json({
      error: `You can have at most ${MAX_ACTIVE_API_KEYS} active API keys. Revoke one to create another.`,
      code: 'API_KEY_LIMIT_REACHED',
      max: MAX_ACTIVE_API_KEYS
    }, 409);
  }

  // A key's daily limit may not exceed what the account's plan allows (free 1000, premium 10000, lifetime unlimited)
  const planLimit = await dailyApiLimitFor(c.env.DB, userId);
  if (planLimit >= 0 && rate_limit > planLimit) {
    return c.json({
      error: `Your plan allows keys of up to ${planLimit} requests a day. Pick a lower limit or upgrade.`,
      code: 'UPGRADE_REQUIRED',
      max: planLimit
    }, 403);
  }

  const id = nanoid(16);
  const key = `nb_${nanoid(32)}`;

  await c.env.DB.prepare(`
    INSERT INTO api_keys (id, user_id, key, name, rate_limit, active, requests_today, requests_month)
    VALUES (?, ?, ?, ?, ?, 1, 0, 0)
  `).bind(id, userId, await sha256hex(key), name, rate_limit).run(); // only the hash is stored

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
