import { Hono } from 'hono';
import crypto from 'node:crypto';
import { findActiveApiKey } from '../utils/apiKeys.js';
import { verifySlackSignature } from '../utils/slackSignature.js';
import { WEBHOOK_EVENTS, MAX_WEBHOOKS_PER_USER, isPublicHttpsUrl, createWebhook, webhookRefusal } from '../utils/webhooks.js';

const router = new Hono();

// Slack requests are authenticated by HMAC signature (fails closed if SLACK_SIGNING_SECRET unset)
router.use('/slack/*', async (c, next) => {
  const rawBody = await c.req.raw.clone().text();
  const ok = verifySlackSignature({
    secret: c.env.SLACK_SIGNING_SECRET,
    timestamp: c.req.header('X-Slack-Request-Timestamp'),
    signature: c.req.header('X-Slack-Signature'),
    rawBody
  });
  if (!ok) return c.json({ error: 'Invalid Slack signature' }, 401);
  await next();
});

/**
 * Slack Integration
 * POST /api/integrations/slack/command
 * Handle /noteburner slash command
 */
router.post('/slack/command', async (c) => {
  // These integrations inserted plaintext into non-existent columns (always 500) and put the
  // password in the link, which breaks the zero-knowledge model. Disabled until redesigned
  // around client-side encryption.
  return c.json({
    error: 'This integration is temporarily disabled.',
    code: 'INTEGRATION_DISABLED'
  }, 501);
});

/**
 * Slack Interactive Actions
 * POST /api/integrations/slack/actions
 * Handle button clicks (Share in Channel)
 */
router.post('/slack/actions', async (c) => {
  // These integrations inserted plaintext into non-existent columns (always 500) and put the
  // password in the link, which breaks the zero-knowledge model. Disabled until redesigned
  // around client-side encryption.
  return c.json({
    error: 'This integration is temporarily disabled.',
    code: 'INTEGRATION_DISABLED'
  }, 501);
});

/**
 * Zapier Webhook Integration
 * POST /api/integrations/zapier/create
 * Create message via Zapier
 */
router.post('/zapier/create', async (c) => {
  // These integrations inserted plaintext into non-existent columns (always 500) and put the
  // password in the link, which breaks the zero-knowledge model. Disabled until redesigned
  // around client-side encryption.
  return c.json({
    error: 'This integration is temporarily disabled.',
    code: 'INTEGRATION_DISABLED'
  }, 501);
});

/**
 * Zapier Authentication Test
 * GET /api/integrations/zapier/auth
 */
router.get('/zapier/auth', async (c) => {
  try {
    const apiKey = c.req.header('X-API-Key');

    if (!apiKey) {
      return c.json({ error: 'API key required' }, 401);
    }

    const validKey = await findActiveApiKey(c.env.DB, apiKey);

    if (!validKey) {
      return c.json({ error: 'Invalid API key' }, 401);
    }

    return c.json({ 
      success: true,
      message: 'Authentication successful'
    });

  } catch (error) {
    return c.json({ error: 'Authentication failed' }, 401);
  }
});

/**
 * Webhooks
 *   POST   /api/integrations/webhooks/subscribe   { webhook_url, events } -> { webhook_id, secret }
 *   GET    /api/integrations/webhooks             list your webhooks (no secrets)
 *   DELETE /api/integrations/webhooks/:id         remove one
 * Authenticated with an API key (X-API-Key header). The signing secret is shown once, on subscribe.
 * Events are sent for messages created through the API: see docs/API.md.
 */
async function apiKeyOwner(c, bodyKey) {
  return findActiveApiKey(c.env.DB, c.req.header('X-API-Key') || bodyKey);
}

router.post('/webhooks/subscribe', async (c) => {
  try {
    const { api_key, webhook_url, events } = await c.req.json();

    const validKey = await apiKeyOwner(c, api_key);
    if (!validKey) {
      return c.json({ error: 'Invalid API key' }, 401);
    }

    if (typeof webhook_url !== 'string' || !isPublicHttpsUrl(webhook_url)) {
      return c.json({ error: 'Valid public HTTPS webhook URL required' }, 400);
    }

    const requested = Array.isArray(events) ? events.filter((e) => WEBHOOK_EVENTS.includes(e)) : [];
    const subscribedEvents = requested.length ? [...new Set(requested)] : ['message.burned'];

    // One atomic insert enforces both the per-account cap and "one subscription per URL"
    const created = await createWebhook(c.env, { userId: validKey.user_id, url: webhook_url, events: subscribedEvents });
    if (!created) {
      if ((await webhookRefusal(c.env, { userId: validKey.user_id, url: webhook_url })) === 'duplicate') {
        return c.json({ error: 'This URL is already subscribed. Delete the existing webhook first.', code: 'WEBHOOK_EXISTS' }, 409);
      }
      return c.json({ error: `At most ${MAX_WEBHOOKS_PER_USER} webhooks per account`, code: 'WEBHOOK_LIMIT' }, 400);
    }
    const { id, secret } = created;

    return c.json({
      success: true,
      webhook_id: id,
      subscribed_events: subscribedEvents,
      secret // shown once: use it to verify the X-NoteBurner-Signature header
    });

  } catch (error) {
    console.error('Webhook subscribe error:', error);
    return c.json({ error: 'Failed to subscribe webhook' }, 500);
  }
});

router.get('/webhooks', async (c) => {
  const owner = await apiKeyOwner(c);
  if (!owner) return c.json({ error: 'Invalid API key' }, 401);
  const { results } = await c.env.DB.prepare(
    `SELECT id, url, events, active, created_at, last_triggered_at, failure_count
     FROM webhooks WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`
  ).bind(owner.user_id).all();
  return c.json({
    webhooks: (results || []).map((w) => {
      let events = [];
      try { events = JSON.parse(w.events); } catch { /* a malformed row lists no events instead of failing the whole list */ }
      return { ...w, events, active: w.active === 1 };
    })
  });
});

router.delete('/webhooks/:id', async (c) => {
  const owner = await apiKeyOwner(c);
  if (!owner) return c.json({ error: 'Invalid API key' }, 401);
  const gone = await c.env.DB.prepare(`DELETE FROM webhooks WHERE id = ? AND user_id = ? RETURNING id`)
    .bind(c.req.param('id'), owner.user_id).first();
  if (!gone) return c.json({ error: 'Webhook not found' }, 404);
  await c.env.DB.prepare(`DELETE FROM webhook_deliveries WHERE webhook_id = ?`).bind(gone.id).run();
  return c.json({ success: true });
});

/**
 * Discord Bot Integration
 * POST /api/integrations/discord/create
 */
router.post('/discord/create', async (c) => {
  // These integrations inserted plaintext into non-existent columns (always 500) and put the
  // password in the link, which breaks the zero-knowledge model. Disabled until redesigned
  // around client-side encryption.
  return c.json({
    error: 'This integration is temporarily disabled.',
    code: 'INTEGRATION_DISABLED'
  }, 501);
});


// Helper function to hash password
async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export default router;
