import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { sha256hex } from '../utils/password.js';
import { hashCreatorToken } from '../utils/creatorToken.js';
import { readCountry } from '../utils/geo.js';
import { validateSlug, sanitizeSlug, isSlugAvailable } from '../utils/slugValidation.js';
import { limitOrUnlimited, flag, validIvOrSalt, validKdf, MAX_ENCRYPTED_CHARS, MAX_LIVE_MESSAGES_PER_USER, MAX_LIVE_CHARS_PER_USER } from '../utils/messageOptions.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { planLimitsFor } from '../utils/plans.js';
import { stopWebhooksIfNoKeys } from '../utils/apiAccess.js';
import { markMediaForCleanup } from '../utils/messageHelpers.js';
import { bumpTeamStat } from '../utils/teamStats.js';
import { emitWebhookEvent } from '../utils/webhooks.js';
import { checkEnvelope } from '../utils/envelopeCheck.js';

const router = new Hono();

/**
 * Middleware: API Key Authentication
 */
async function requireApiKey(c, next) {
  const apiKey = c.req.header('X-API-Key');
  
  if (!apiKey) {
    return c.json({ error: 'API key required', code: 'API_KEY_MISSING' }, 401);
  }

  // Hash the incoming key before DB lookup — raw keys are never stored
  const hashedKey = await sha256hex(apiKey);

  // Verify API key and check if active
  const keyData = await c.env.DB.prepare(`
    SELECT id, user_id, rate_limit, active, last_reset_at
    FROM api_keys
    WHERE key = ? AND active = 1
  `).bind(hashedKey).first();

  if (!keyData) {
    return c.json({ error: 'Invalid or inactive API key', code: 'API_KEY_INVALID' }, 401);
  }

  // A key made under a plan that has since ended gets today's plan limit, not its own
  const { api_calls_limit: planLimit } = await planLimitsFor(c.env.DB, keyData.user_id);
  const limit = planLimit >= 0 ? Math.min(keyData.rate_limit, planLimit) : keyData.rate_limit;

  // One statement resets the day's counter, checks it and counts this request, so parallel requests cannot overshoot
  const counted = await c.env.DB.prepare(`
    UPDATE api_keys
    SET requests_today = CASE WHEN julianday('now') - julianday(last_reset_at) >= 1 THEN 1 ELSE requests_today + 1 END,
        last_reset_at = CASE WHEN julianday('now') - julianday(last_reset_at) >= 1 THEN datetime('now') ELSE last_reset_at END,
        requests_month = requests_month + 1,
        last_used_at = datetime('now')
    WHERE id = ?1 AND ?2 > 0
      AND (julianday('now') - julianday(last_reset_at) >= 1 OR requests_today < ?2)
    RETURNING id
  `).bind(keyData.id, limit).first();

  if (!counted) {
    return c.json({ 
      error: 'Rate limit exceeded', 
      code: 'RATE_LIMIT_EXCEEDED',
      limit,
      reset_at: new Date(new Date(keyData.last_reset_at).getTime() + 24 * 60 * 60 * 1000).toISOString()
    }, 429);
  }

  // Store user info in context
  c.set('userId', keyData.user_id);
  c.set('apiKeyId', keyData.id);

  await next();
}

// Per-IP ceiling first (a key's own daily limit does not slow a client that holds many keys), then the key
router.use('*', rateLimitMiddleware(300, 60));
router.use('*', requireApiKey);

/**
 * GET /api/v1/messages
 * List messages for authenticated user/team
 */
router.get('/messages', async (c) => {
  const userId = c.get('userId');
  const limit = Number.parseInt(c.req.query('limit') || '50');
  const offset = Number.parseInt(c.req.query('offset') || '0');
  const teamId = c.req.query('team_id');

  let query = `
    SELECT token, created_at, expires_at, view_count, max_views, 
           custom_slug, team_id, user_id
    FROM messages 
    WHERE user_id = ?
  `;
  const params = [userId];

  if (teamId) {
    query += ` AND team_id = ?`;
    params.push(teamId);
  }

  query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const messages = await c.env.DB.prepare(query).bind(...params).all();

  // Get total count
  let countQuery = `SELECT COUNT(*) as total FROM messages WHERE user_id = ?`;
  const countParams = [userId];
  if (teamId) {
    countQuery += ` AND team_id = ?`;
    countParams.push(teamId);
  }
  const { total } = await c.env.DB.prepare(countQuery).bind(...countParams).first();

  // message_id is what webhook events carry (the SHA-256 of the token): lets you match an event to a message
  const rows = await Promise.all((messages.results || []).map(async (m) => ({ ...m, message_id: await sha256hex(m.token) })));

  return c.json({
    messages: rows,
    pagination: {
      total,
      limit,
      offset,
      has_more: offset + limit < total
    }
  });
});

/** Validate the encrypted payload fields of a create request; returns an error descriptor or null. */
function validateEncryptionFields({ encryptedData, iv, salt, authTag, kdf }) {
  if (!validKdf(kdf)) return { status: 400, error: 'kdf must be 1 or 2', code: 'INVALID_KDF' };
  if (typeof encryptedData !== 'string' || !encryptedData || !iv || !salt) {
    return { status: 400, error: 'encryptedData, iv, and salt are required', code: 'ENCRYPTION_DATA_REQUIRED' };
  }
  if (!validIvOrSalt(iv) || !validIvOrSalt(salt)) {
    return { status: 400, error: 'iv and salt must be 16 bytes (24 base64 characters)', code: 'INVALID_IV_OR_SALT' };
  }
  if (encryptedData.length > MAX_ENCRYPTED_CHARS) {
    return { status: 413, error: 'Message too large', code: 'MESSAGE_TOO_LARGE' };
  }
  if (authTag !== undefined && (typeof authTag !== 'string' || authTag.length < 32 || authTag.length > 128)) {
    return { status: 400, error: 'Invalid auth tag', code: 'INVALID_AUTH_TAG' };
  }
  return null;
}

/** Sanitise and check a requested custom slug. Returns { value } (null when none was asked for) or { response }. */
async function resolveCustomSlug(c, customSlug, hasPassword) {
  if (!customSlug) return { value: null };
  // A chosen URL is far easier to guess than a random token, so on its own it must not be the only secret
  if (!hasPassword) {
    return { response: c.json({ error: 'A custom slug needs a password proof (authTag): without one, anyone who guesses the slug can read the message', code: 'SLUG_NEEDS_PASSWORD' }, 400) };
  }
  const sanitized = sanitizeSlug(String(customSlug));
  const validation = validateSlug(sanitized);
  if (!validation.valid) {
    return { response: c.json({ error: validation.error, code: 'INVALID_SLUG' }, 400) };
  }
  if (!(await isSlugAvailable(c.env.DB, sanitized))) {
    return { response: c.json({ error: 'Custom slug already taken', code: 'SLUG_TAKEN' }, 409) };
  }
  return { value: sanitized };
}

/**
 * A key may only write into teams its owner belongs to (members and admins, not viewers), and a team can
 * require a password on every message. The server only checks that a password proof was sent, never how
 * strong the password is (it never sees it). Returns a response to send, or null when all is well.
 */
async function checkTeamRules(c, teamId, userId, authTag) {
  if (!teamId) return null;
  const membership = await c.env.DB.prepare(
    `SELECT role FROM team_members WHERE team_id = ? AND user_id = ? AND role IN ('member', 'admin')`
  ).bind(String(teamId), userId).first();
  if (!membership) {
    return c.json({ error: 'You are not a member of this team', code: 'TEAM_ACCESS_DENIED' }, 403);
  }
  const policy = await c.env.DB.prepare(
    `SELECT require_password FROM compliance_settings WHERE team_id = ?`
  ).bind(String(teamId)).first();
  if (policy?.require_password === 1 && !authTag) {
    return c.json({ error: 'This team requires a password on every message', code: 'PASSWORD_REQUIRED' }, 400);
  }
  return null;
}

const quotaExceeded = (c) => c.json({
  error: 'Storage limit reached for this account. Wait for messages to expire or delete some.',
  code: 'STORAGE_QUOTA_EXCEEDED'
}, 429);

/**
 * What one account may hold, however many keys it has: stored messages and bytes, and the plan's cap on
 * custom URLs (free 5; premium and lifetime unlimited). Returns a response to send, or null when all is well.
 */
async function checkAccountLimits(c, userId, finalSlug, newChars) {
  const used = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(CAST(encrypted_data AS BLOB))), 0) AS chars FROM messages WHERE user_id = ?'
  ).bind(userId).first();
  if (used.n >= MAX_LIVE_MESSAGES_PER_USER || used.chars + newChars > MAX_LIVE_CHARS_PER_USER) return quotaExceeded(c);
  if (!finalSlug) return null;
  const { custom_urls_limit: urlLimit } = await planLimitsFor(c.env.DB, userId);
  if (urlLimit < 0) return null;
  const { n } = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND custom_slug IS NOT NULL').bind(userId).first();
  if (n < urlLimit) return null;
  return c.json({ error: `Your plan allows ${urlLimit} custom URLs at a time. Let some expire, delete one, or upgrade.`, code: 'UPGRADE_REQUIRED', max: urlLimit }, 403);
}

/**
 * Insert a message only while the account is within its quota: parallel creates can all pass the earlier check.
 * `values` are the columns in order. Returns the response to send when it was refused, else null.
 */
async function insertWithinQuota(c, userId, bytes, values) {
  try {
    const inserted = await c.env.DB.prepare(`
      INSERT INTO messages (
        token, encrypted_data, iv, salt, expires_at, created_at, 
        custom_slug, user_id, team_id, created_via, creator_token,
        max_views, view_count, max_password_attempts, 
        require_geo_match, creator_country, auto_burn_suspicious, accessed, auth_hash, envelope, kdf
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', ?, ?, 0, ?, ?, ?, ?, 0, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM messages WHERE user_id = ?) < ?
        AND (SELECT COALESCE(SUM(LENGTH(CAST(encrypted_data AS BLOB))), 0) FROM messages WHERE user_id = ?) + ? <= ?
  `).bind(...values, userId, MAX_LIVE_MESSAGES_PER_USER, userId, bytes, MAX_LIVE_CHARS_PER_USER).run();
    return inserted.meta.changes ? null : quotaExceeded(c);
  } catch (err) {
    // A concurrent request claimed the same slug between our availability check and the insert
    if (/UNIQUE/i.test(String(err?.message))) {
      return c.json({ error: 'Custom slug already taken', code: 'SLUG_TAKEN' }, 409);
    }
    throw err;
  }
}

/** The expiry in minutes (a day when none is given), within the public endpoint's bounds of 1 minute to 30 days; or `{ invalid: true }`. */
function parseExpiryMinutes(requested) {
  const minutes = requested === undefined ? 1440 : Number(requested);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 30 * 24 * 60) return { invalid: true };
  return { minutes };
}

/**
 * POST /api/v1/messages
 * Create a new message programmatically
 */
router.post('/messages', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();

  const { encryptedData, iv, salt, customSlug, teamId, authTag } = body;

  const invalid = validateEncryptionFields(body);
  if (invalid) return c.json({ error: invalid.error, code: invalid.code }, invalid.status);

  const expiry = parseExpiryMinutes(body.expiresInMinutes);
  if (expiry.invalid) return c.json({ error: 'expiresInMinutes must be between 1 and 43200', code: 'INVALID_EXPIRY' }, 400);
  const expiresInMinutes = expiry.minutes;
  const maxViews = limitOrUnlimited(body.maxViews, 1);
  const maxPasswordAttempts = limitOrUnlimited(body.maxPasswordAttempts, 3);
  const requireGeoMatch = flag(body.requireGeoMatch);
  const autoBurnOnSuspicious = flag(body.autoBurnOnSuspicious);

  // Custom slug: same sanitising/validation/availability rules as the public endpoint
  const slug = await resolveCustomSlug(c, customSlug, !!authTag);
  if (slug.response) return slug.response;
  const finalSlug = slug.value;

  // An optional envelope (docs/ENVELOPE_DESIGN.md): checked like the public endpoint; a seal of your own must be the API key owner's
  const envelope = await checkEnvelope(c.env.DB, body.envelope, userId);
  if (envelope.body) return c.json(envelope.body, envelope.status);

  const teamDenied = await checkTeamRules(c, teamId, userId, authTag);
  if (teamDenied) return teamDenied;

  const bytes = new TextEncoder().encode(encryptedData).length;
  const overLimit = await checkAccountLimits(c, userId, finalSlug, bytes);
  if (overLimit) return overLimit;

  const authHash = authTag ? await sha256hex(authTag) : null;

  const token = nanoid(32);
  const creatorToken = nanoid(32);
  const createdAt = Date.now();
  const expiresAt = createdAt + (expiresInMinutes * 60 * 1000);
  const { country: creatorCountry } = readCountry(c);
  if (requireGeoMatch && !creatorCountry) {
    return c.json({
      error: 'Your country could not be determined, so a country restriction cannot be applied.',
      code: 'GEO_UNAVAILABLE'
    }, 400);
  }

  const refused = await insertWithinQuota(c, userId, bytes, [
      token,
      encryptedData,
      iv,
      salt,
      expiresAt,
      createdAt,
      finalSlug,
      userId,
      teamId ? String(teamId) : null,
      await hashCreatorToken(creatorToken),
      maxViews,
      maxPasswordAttempts,
      requireGeoMatch,
      creatorCountry,
      autoBurnOnSuspicious,
      authHash,
      envelope.value,
      body.kdf ?? 1
  ]);
  if (refused) return refused;

  // Log creation in audit log
  await c.env.DB.prepare(`
    INSERT INTO audit_logs (message_id, event_type, country, success, metadata, team_id)
    VALUES (?, 'created', ?, 1, ?, ?)
  `).bind(token, creatorCountry, JSON.stringify({ via: 'api', user_id: userId }), teamId ? String(teamId) : null).run();

  await bumpTeamStat(c.env.DB, teamId, 'messages_created');
  await emitWebhookEvent(c, userId, 'message.created', { message_id: token, expires_at: expiresAt, created_via: 'api' });

  const frontendUrl = c.env.FRONTEND_URL || 'https://noteburner.work';
  const messageUrl = finalSlug
    ? `${frontendUrl}/m/${finalSlug}`
    : `${frontendUrl}/m/${token}`;

  return c.json({
    success: true,
    token: token,
    message_id: await sha256hex(token),
    creator_token: creatorToken,
    url: messageUrl,
    expires_at: new Date(expiresAt).toISOString()
  }, 201);
});

/**
 * GET /api/v1/messages/:id
 * Get message metadata (not content)
 */
router.get('/messages/:id', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('id');

  const message = await c.env.DB.prepare(`
    SELECT token, created_at, expires_at, view_count, max_views,
           custom_slug, team_id, accessed, envelope
    FROM messages 
    WHERE token = ? AND user_id = ?
  `).bind(messageId, userId).first();

  if (!message) {
    return c.json({ error: 'Message not found', code: 'NOT_FOUND' }, 404);
  }

  return c.json({ message: { ...message, message_id: await sha256hex(message.token) } });
});

/**
 * DELETE /api/v1/messages/:id
 * Delete/burn a message
 */
router.delete('/messages/:id', async (c) => {
  const userId = c.get('userId');
  const messageId = c.req.param('id');

  // One atomic statement: two concurrent deletes cannot both succeed (and both send a burned event)
  const message = await c.env.DB.prepare(`
    DELETE FROM messages WHERE token = ? AND user_id = ? RETURNING token, team_id, media_files
  `).bind(messageId, userId).first();

  if (!message) {
    return c.json({ error: 'Message not found', code: 'NOT_FOUND' }, 404);
  }

  // Log the burn
  await c.env.DB.prepare(`
    INSERT INTO audit_logs (message_id, event_type, success, metadata, team_id)
    VALUES (?, 'burned', 1, ?, ?)
  `).bind(messageId, JSON.stringify({ via: 'api', user_id: userId }), message.team_id || null).run();

  await bumpTeamStat(c.env.DB, message.team_id, 'messages_burned');
  await emitWebhookEvent(c, userId, 'message.burned', { message_id: messageId, reason: 'api' });
  // Attachments go through the same grace-period cleanup as a web burn; without this they stay in R2 forever
  await markMediaForCleanup(c.env.DB, message.media_files);

  return c.json({ success: true, message: 'Message deleted' });
});

/**
 * GET /api/v1/stats
 * Get usage statistics
 */
router.get('/stats', async (c) => {
  const userId = c.get('userId');
  const teamId = c.req.query('team_id');

  let query = `
    SELECT 
      COUNT(*) as total_messages,
      COUNT(CASE WHEN accessed > 0 THEN 1 END) as viewed_messages,
      SUM(view_count) as total_views
    FROM messages 
    WHERE user_id = ?
  `;
  const params = [userId];

  if (teamId) {
    query += ` AND team_id = ?`;
    params.push(teamId);
  }

  const stats = await c.env.DB.prepare(query).bind(...params).first();

  return c.json({ stats });
});

/**
 * GET /api/v1/api-keys
 * List API keys for user
 */
router.get('/api-keys', async (c) => {
  const userId = c.get('userId');

  const keys = await c.env.DB.prepare(`
    SELECT id, name, created_at, last_used_at, rate_limit, active, requests_today, requests_month
    FROM api_keys 
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).bind(userId).all();

  return c.json({ api_keys: keys.results || [] });
});

// Key creation is intentionally NOT available with an API key: use POST /api/api-keys (session auth)
// so a leaked key cannot mint more keys or raise its own rate limit.

/**
 * DELETE /api/v1/api-keys/:id
 * Revoke an API key
 */
router.delete('/api-keys/:id', async (c) => {
  const userId = c.get('userId');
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
