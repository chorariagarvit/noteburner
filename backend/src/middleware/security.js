import { consume, setRateLimitHeaders } from '../utils/rateLimitStore.js';
import { rateLimitIp } from '../utils/clientIp.js';
/**
 * Security Headers Middleware
 * Implements Content Security Policy and other security headers
 */

export const securityHeaders = () => {
  return async (c, next) => {
    await next();

    // Content Security Policy — no unsafe-inline or unsafe-eval
    const csp = [
      "default-src 'self'",
      "script-src 'self' https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: https: blob:",
      "font-src 'self' https://fonts.gstatic.com data:",
      "connect-src 'self' https://api.noteburner.work wss://api.noteburner.work",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests"
    ].join('; ');

    c.header('Content-Security-Policy', csp);

    // Additional security headers
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-XSS-Protection', '1; mode=block');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    
    // HSTS - Force HTTPS
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');

    // Prevent clickjacking
    c.header('X-Permitted-Cross-Domain-Policies', 'none');

    // Cache control for sensitive content
    if (c.req.path.includes('/api/messages/')) {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      c.header('Pragma', 'no-cache');
    }
  };
};

/**
 * Rate Limiting Middleware
 * KV-backed rate limiting — works correctly across all Cloudflare Worker isolates
 */
export const enhancedRateLimit = (options = {}) => {
  const {
    windowMs = 60000,
    maxRequests = 100,
    message = 'Too many requests'
  } = options;

  const windowSeconds = Math.ceil(windowMs / 1000);

  return async (c, next) => {
    const identifier = getClientIdentifier(c.req);
    const key = `erl:${identifier}:${maxRequests}:${windowSeconds}`;

    let result;
    try {
      result = await consume(c.env, key, maxRequests, windowSeconds);
    } catch (err) {
      console.warn('[RateLimit] store failed, request allowed:', err.message);
      await next();
      return;
    }
    if (!result) {
      console.warn('[RateLimit] no rate limit store configured, skipping');
      await next();
      return;
    }

    setRateLimitHeaders(c, result, maxRequests);
    if (!result.allowed) {
      return c.json({ error: message, retryAfter: Math.max(1, result.resetAt - Math.floor(Date.now() / 1000)) }, 429);
    }
    await next();
  };
};

/**
 * Get client identifier for rate limiting.
 * Always the client address. An X-API-Key header is never part of the bucket: it is client-supplied and
 * unchecked at this point, so keying on it let a caller pick a fresh bucket for every request.
 */
function getClientIdentifier(req) {
  return `ip:${rateLimitIp(req)}`;
}
