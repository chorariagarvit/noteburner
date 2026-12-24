/**
 * Health Check and Monitoring Routes
 * Scaling & Performance
 */

import { Hono } from 'hono';
import { healthCheck, getPerformanceStats } from '../utils/monitoring.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { cacheAside } from '../utils/cache.js';

const app = new Hono();

/**
 * GET /
 * Health check endpoint for uptime monitoring
 */
app.get('/', rateLimitMiddleware(30, 60), async (c) => {
  const health = await healthCheck(c.env);
  
  const statusCode = ({ healthy: 200, degraded: 503 })[health.status] ?? 500;
  
  return c.json(health, statusCode);
});

/**
 * GET /deep
 * Deep health check with usage figures, for a signed-in caller
 */
app.get('/deep', rateLimitMiddleware(10, 60), requireAuth, async (c) => {
  // The figures scan the messages table, so they are computed at most once a minute for everyone
  const stats = c.env.CACHE
    ? await cacheAside(c.env.CACHE, 'health:deep', () => getPerformanceStats(c.env), 60)
    : await getPerformanceStats(c.env);
  return c.json(stats);
});

/**
 * GET /ping
 * Simple ping endpoint for basic uptime monitoring
 */
app.get('/ping', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'noteburner-api'
  });
});

export default app;
