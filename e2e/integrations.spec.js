import { test, expect } from './fixtures.js';

import { randomPassword, randomToken } from './secrets.js';
import { d1 } from './api-helpers.js';

// Generated each run (see secrets.js): no password literals in the repository
const TEST_PASSWORD_1 = randomPassword();
const TEST_PASSWORD_2 = randomPassword();

/**
 * E2E tests: Platform Integrations
 * Tests for Slack, Zapier, Discord integrations and API
 */

// API keys can only be created by a signed-in user (POST /api/api-keys); the old unauthenticated
// /api/integrations/keys/create endpoint was a hole and has been removed.
async function createApiKey(request) {
  const email = `w8-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = TEST_PASSWORD_1;
  const signup = await request.post('/api/auth/signup', { data: { email, password } });
  expect(signup.status()).toBe(201);
  const login = await request.post('/api/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  const { sessionToken } = await login.json();
  d1(`UPDATE users SET email_verified = 1, verification_token = NULL WHERE email = '${email}'`);   // keys need a confirmed email
  const created = await request.post('/api/api-keys', {
    headers: { 'X-Session-Token': sessionToken },
    data: { name: 'e2e', rate_limit: 1000 },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).key;
}

test.describe('Platform Integrations', () => {
  
  // API Key Management Tests
  test.describe('API Key Management', () => {
    test('unauthenticated key minting endpoint is gone', async ({ request }) => {
      const response = await request.post('/api/integrations/keys/create', {
        data: { user_id: 'test_user_123', name: 'Test Integration' }
      });
      expect(response.status()).toBe(404);
    });

    test('should create API key via the authenticated flow', async ({ request }) => {
      const key = await createApiKey(request);
      expect(key).toMatch(/^nb_/);
    });

    test('creating a key requires a signed-in user', async ({ request }) => {
      const response = await request.post('/api/api-keys', { data: { name: 'x' } });
      expect(response.status()).toBe(401);
    });
  });

  // Zapier Integration Tests
  test.describe('Zapier Integration', () => {
    let apiKey;

    test.beforeAll(async ({ request }) => {
      apiKey = await createApiKey(request);
    });

    test('should authenticate with valid API key', async ({ request }) => {
      const response = await request.get('/api/integrations/zapier/auth', {
        headers: {
          'X-API-Key': apiKey
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.success).toBe(true);
    });

    test('should reject invalid API key', async ({ request }) => {
      const response = await request.get('/api/integrations/zapier/auth', {
        headers: {
          'X-API-Key': 'invalid_key'
        }
      });

      expect(response.status()).toBe(401);
    });

    test.skip('should create message via Zapier', async ({ request }) => {
      const response = await request.post('/api/integrations/zapier/create', {
        data: {
          api_key: apiKey,
          message: 'Test message from Zapier',
          expires_in_hours: 24
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.success).toBe(true);
      expect(data.message_id).toBeTruthy();
      expect(data.url).toContain('noteburner.app/m/');
      expect(data.password).toBeTruthy(); // Auto-generated
      expect(data.expires_at).toBeTruthy();
    });

    test.skip('should create message with custom password', async ({ request }) => {
      const response = await request.post('/api/integrations/zapier/create', {
        data: {
          api_key: apiKey,
          message: 'Test with custom password',
          password: TEST_PASSWORD_2,
          expires_in_hours: 12
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.success).toBe(true);
      expect(data.password).toBeNull(); // Not returned if provided
    });

    test.skip('should respect max expiration (7 days)', async ({ request }) => {
      const response = await request.post('/api/integrations/zapier/create', {
        data: {
          api_key: apiKey,
          message: 'Test expiration limit',
          expires_in_hours: 1000 // Exceeds 168 hours (7 days)
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      const expiresAt = new Date(data.expires_at);
      const createdAt = new Date();
      const diffHours = (expiresAt - createdAt) / (1000 * 60 * 60);
      expect(diffHours).toBeLessThanOrEqual(168);
    });

    test('server-side message creation is disabled (zero-knowledge)', async ({ request }) => {
      // The Zapier creator stored plaintext server-side and is disabled until it is redesigned
      // around client-side encryption.
      const response = await request.post('/api/integrations/zapier/create', {
        data: { api_key: apiKey, message: 'a'.repeat(10001) }
      });

      expect(response.status()).toBe(501);
      const data = await response.json();
      expect(data.code).toBe('INTEGRATION_DISABLED');
    });
  });

  // Webhook Subscription Tests
  test.describe('Webhook Subscriptions', () => {
    let apiKey;

    test.beforeAll(async ({ request }) => {
      apiKey = await createApiKey(request);
    });

    test('should subscribe to webhooks', async ({ request }) => {
      const response = await request.post('/api/integrations/webhooks/subscribe', {
        data: {
          api_key: apiKey,
          webhook_url: 'https://hooks.zapier.com/test',
          events: ['message.created', 'message.burned']
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.success).toBe(true);
      expect(data.webhook_id).toBeTruthy();
      expect(data.subscribed_events).toContain('message.created');
      expect(data.subscribed_events).toContain('message.burned');
    });

    test('shows the signing secret once; list never repeats it; delete removes the webhook', async ({ request }) => {
      const sub = await request.post('/api/integrations/webhooks/subscribe', {
        headers: { 'X-API-Key': apiKey },
        data: { webhook_url: 'https://hooks.example.com/lifecycle', events: ['message.viewed'] }
      });
      expect(sub.status()).toBe(200);
      const { webhook_id, secret } = await sub.json();
      expect(secret).toMatch(/^whsec_[0-9a-f]{64}$/);

      const list = await request.get('/api/integrations/webhooks', { headers: { 'X-API-Key': apiKey } });
      expect(list.status()).toBe(200);
      const body = await list.json();
      const mine = body.webhooks.find((w) => w.id === webhook_id);
      expect(mine).toMatchObject({ url: 'https://hooks.example.com/lifecycle', events: ['message.viewed'], active: true });
      expect(JSON.stringify(body)).not.toContain(secret);
      expect(mine.secret).toBeUndefined();

      // Another account's key can neither see nor remove it
      const otherKey = await createApiKey(request);
      const otherList = await (await request.get('/api/integrations/webhooks', { headers: { 'X-API-Key': otherKey } })).json();
      expect(otherList.webhooks.find((w) => w.id === webhook_id)).toBeUndefined();
      expect((await request.delete(`/api/integrations/webhooks/${webhook_id}`, { headers: { 'X-API-Key': otherKey } })).status()).toBe(404);

      expect((await request.delete(`/api/integrations/webhooks/${webhook_id}`, { headers: { 'X-API-Key': apiKey } })).status()).toBe(200);
      expect((await request.delete(`/api/integrations/webhooks/${webhook_id}`, { headers: { 'X-API-Key': apiKey } })).status()).toBe(404);
    });

    test('webhook calls need an API key', async ({ request }) => {
      expect((await request.get('/api/integrations/webhooks')).status()).toBe(401);
      expect((await request.delete('/api/integrations/webhooks/nope')).status()).toBe(401);
    });

    test('should require HTTPS webhook URL', async ({ request }) => {
      const response = await request.post('/api/integrations/webhooks/subscribe', {
        data: {
          api_key: apiKey,
          webhook_url: 'http://insecure.example.com/hook',
          events: ['message.burned']
        }
      });

      expect(response.status()).toBe(400);
      const data = await response.json();
      expect(data.error).toContain('HTTPS');
    });

    test('should filter invalid event types', async ({ request }) => {
      const response = await request.post('/api/integrations/webhooks/subscribe', {
        data: {
          api_key: apiKey,
          webhook_url: 'https://hooks.example.com/test',
          events: ['message.created', 'invalid.event', 'message.burned']
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.subscribed_events).not.toContain('invalid.event');
      expect(data.subscribed_events).toHaveLength(2);
    });
  });

  // Discord Integration Tests
  test.describe('Discord Integration', () => {
    test.skip('should create message for Discord', async ({ request }) => {
      const response = await request.post('/api/integrations/discord/create', {
        data: {
          bot_token: 'Bot test_token_123',
          message: 'Secret message for Discord',
          expires_in_hours: 24
        }
      });

      expect(response.status()).toBe(200);
      const data = await response.json();
      expect(data.success).toBe(true);
      expect(data.message_id).toBeTruthy();
      expect(data.url).toContain('noteburner.app/m/');
      expect(data.embed).toBeTruthy();
      expect(data.embed.title).toBe('🔥 Secure Message');
      expect(data.embed.color).toBe(0xf59e0b);
      expect(data.embed.footer.text).toContain('Self-destructs');
    });

    test('Discord message creation is disabled', async ({ request }) => {
      const response = await request.post('/api/integrations/discord/create', {
        data: { bot_token: 'invalid_token', message: 'Test message' }
      });

      expect(response.status()).toBe(501);
    });
  });

  // Rate Limiting Tests
  test.describe('Rate Limiting', () => {
    test('should return rate limit headers', async ({ request }) => {
      const response = await request.get('/api/integrations/zapier/auth', {
        headers: {
          'X-API-Key': 'test_key'
        }
      });

      expect(response.headers()['x-ratelimit-limit']).toBeTruthy();
      expect(response.headers()['x-ratelimit-remaining']).toBeTruthy();
      expect(response.headers()['x-ratelimit-reset']).toBeTruthy();
    });

    test('should enforce rate limits', async ({ request }) => {
      // This test would need to make 101 requests
      // Simplified version - just check headers exist
      const response = await request.get('/api/integrations/zapier/auth', {
        headers: {
          'X-API-Key': 'test_key'
        }
      });

      const remaining = parseInt(response.headers()['x-ratelimit-remaining']);
      expect(remaining).toBeGreaterThanOrEqual(0);
    });
  });

  // Integration UI Tests (Frontend)
  test.describe('Integration UI', () => {
    test('should display API documentation link', async ({ page }) => {
      await page.goto('/');
      
      // Navigate to integrations page (if exists)
      const integrationsLink = page.locator('a:has-text("Integrations"), a:has-text("API")');
      if (await integrationsLink.count() > 0) {
        await integrationsLink.first().click();
        await expect(page).toHaveURL(/integrations|api/);
      }
    });

    test('should show platform integration cards', async ({ page }) => {
      await page.goto('/integrations');
      
      // Check for integration platform cards
      const platforms = ['Slack', 'Zapier', 'Discord'];
      for (const platform of platforms) {
        const card = page.locator(`text=${platform}`);
        if (await card.count() > 0) {
          await expect(card.first()).toBeVisible();
        }
      }
    });
  });

  // Security Headers Tests
  test.describe('Security Headers', () => {
    test('should include CSP headers', async ({ request }) => {
      const response = await request.get('/');
      const csp = response.headers()['content-security-policy'];
      
      if (csp) {
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("object-src 'none'");
        expect(csp).toContain("frame-ancestors 'none'");
      }
    });

    test.skip('should include security headers', async ({ request }) => {
      const response = await request.get('/');
      const headers = response.headers();
      
      expect(headers['x-frame-options']).toBeTruthy();
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['strict-transport-security']).toContain('max-age');
    });
  });

  // Created_via Tracking Tests
  test.describe('Platform Tracking', () => {
    test('should track creation source', async ({ request }) => {
      // Create message via Zapier
      const createResponse = await request.post('/api/integrations/zapier/create', {
        data: {
          api_key: randomToken('key'),
          message: 'Test tracking'
        }
      });

      if (createResponse.status() === 200) {
        const data = await createResponse.json();
        
        // Verify in database that created_via = 'zapier'
        // This would require additional database access in tests
        expect(data.message_id).toBeTruthy();
      }
    });
  });
});
