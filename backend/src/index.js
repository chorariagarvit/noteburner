import { Hono } from 'hono';
import pkg from '../package.json'; // single source of truth for the version (the bundler inlines it)
import { cors } from 'hono/cors';
import { corsConfig } from './config/cors.js';
import messagesRouter from './routes/messages.js';
import sealsRouter from './routes/seals.js';
import mediaRouter from './routes/media.js';
import statsRouter from './routes/stats.js';
import integrationsRouter from './routes/integrations.js';
import auditRouter from './routes/audit.js';
import apiV1Router from './routes/api-v1.js';
import apiKeysRouter from './routes/api-keys.js';
import teamsRouter from './routes/teams.js';
import brandingRouter from './routes/branding.js';
import complianceRouter from './routes/compliance.js';
import authRouter from './routes/auth.js';
import healthRouter from './routes/health.js';
import premiumRouter from './routes/premium.js';
import { cleanupScheduled } from './scheduled/cleanup.js';
import { retryLockedDb } from './utils/devDb.js';
import { securityHeaders, enhancedRateLimit } from './middleware/security.js';
import { detectLocale } from './middleware/locale.js';
import { apiGate } from './middleware/apiGate.js';
import { limitRequestBody } from './middleware/bodyLimit.js';
import appTokenRouter from './routes/app-token.js';
import seasonsRouter from './routes/seasons.js';

// Durable Object classes must be exported from the Worker's entry module
export { RateLimiter } from './durable/RateLimiter.js';

const app = new Hono();

// Local development only: let the D1 simulator wait for a lock instead of failing (a no-op in production)
app.use('/*', (c, next) => { retryLockedDb(c.env); return next(); });

// Security middleware (apply first)
app.use('/*', securityHeaders());
app.use('/*', detectLocale());

// CORS middleware
app.use('/*', cors(corsConfig));

// Authentication gate: every /api/* call needs a session, API key or signed app token
app.use('/api/*', apiGate);

// No route reads a body larger than it has a use for
app.use('/api/*', limitRequestBody);

// Rate limiting (different limits for different endpoints - relaxed for testing)
app.use('/api/messages/*', enhancedRateLimit({ maxRequests: 200, windowMs: 60000 }));
app.use('/api/integrations/*', enhancedRateLimit({ maxRequests: 200, windowMs: 60000 }));

// Health check
app.get('/', (c) => {
  return c.json({
    status: 'ok',
    service: 'NoteBurner API',
    version: pkg.version,
    features: ['authentication', 'enterprise', 'teams', 'api-v1', 'branding', 'compliance', 'caching', 'monitoring', 'i18n', 'premium']
  });
});

// Mount route modules
app.route('/api/app-token', appTokenRouter);
app.route('/api/health', healthRouter);
app.route('/api/messages', messagesRouter);
app.route('/api/seals', sealsRouter);
app.route('/api/media', mediaRouter);
app.route('/api/stats', statsRouter);
app.route('/api/seasons', seasonsRouter);
app.route('/api/integrations', integrationsRouter);
app.route('/api/audit', auditRouter);
app.route('/api/auth', authRouter);
app.route('/api/premium', premiumRouter);
app.route('/api/v1', apiV1Router);
app.route('/api/api-keys', apiKeysRouter);
app.route('/api/teams', teamsRouter);
app.route('/api/branding', brandingRouter);
app.route('/api/compliance', complianceRouter);

// Handle preflight OPTIONS requests
app.options('/*', (c) => {
  return c.text('', 204);
});

// 404 handler
app.notFound((c) => {
  return c.json({ error: 'Not found' }, 404);
});

// Error handler
app.onError((err, c) => {
  console.error('Error:', err);
  return c.json({ error: 'Internal server error' }, 500); // details stay in server logs
});

// Export worker with both fetch and scheduled handlers
export default {
  async fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },

  async scheduled(event, env, ctx) {
    await cleanupScheduled(retryLockedDb(env));
  }
};
