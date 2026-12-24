// CORS configuration - Restrict to trusted origins only
// In production, replace with your actual frontend domain
export const ALLOWED_ORIGINS = [
  'http://localhost:4173',
  'https://noteburner.pages.dev',
  'https://noteburner.work',
  'https://api.noteburner.work',
  'https://media.noteburner.work',
  'http://localhost:5173',  // Local development
  'http://127.0.0.1:5173'   // Alternative localhost
];

// NoteBurner's Chrome extension. A Firefox extension's origin differs on every install, so it cannot be listed
const CHROME_EXTENSION = 'chrome-extension://jibijfhlnoealebkcibpfpomfdllhhdc';

export const corsConfig = {
  origin: (origin, c) => {
    // No Origin header (curl, server-to-server): no CORS headers needed
    if (!origin) return null;

    if (origin.startsWith('moz-extension://')) return origin;
    if (origin.startsWith('chrome-extension://')) {
      // in production only our own; unpacked development builds have other ids
      return c?.env?.ENVIRONMENT !== 'production' || origin === CHROME_EXTENSION ? origin : null;
    }

    // localhost origins are only for non-production environments
    const isLocal = origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
    if (isLocal && c?.env?.ENVIRONMENT === 'production') return null;

    // Reject anything not explicitly allowed (no fallback origin)
    return ALLOWED_ORIGINS.includes(origin) ? origin : null;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'X-Session-Token', 'X-API-Key', 'X-Creator-Token', 'X-TOTP-Proof', 'X-App-Token', 'X-Auth-Tag', 'Authorization'],
  exposeHeaders: ['X-File-IV', 'X-File-Salt', 'X-File-Name', 'X-File-Type', 'Content-Disposition'],
  credentials: false,
};
