/**
 * Shared validation helpers for creating messages (used by /api/messages and /api/v1/messages),
 * so both entry points enforce identical rules.
 */

export const MAX_EXPIRY_SECONDS = 30 * 24 * 3600; // 30 days
// Anonymous callers share one database, so "no expiry" is not offered: leaving it out means the maximum.
export const DEFAULT_EXPIRY_SECONDS = MAX_EXPIRY_SECONDS;
// Group messages store the ciphertext once per recipient, so the TOTAL (size x recipients) is what is limited
export const MAX_GROUP_TOTAL_CHARS = 8 * 1024 * 1024;
// Per-account storage guard for API-created messages (the public endpoint is limited per IP instead)
export const MAX_LIVE_MESSAGES_PER_USER = 1000;
export const MAX_LIVE_CHARS_PER_USER = 50 * 1024 * 1024;
export const MAX_ACTIVE_API_KEYS = 10;
export const MAX_ENCRYPTED_CHARS = Math.floor(1.4 * 1024 * 1024); // keeps rows under D1's 2 MB limit

export const clampInt = (value, min, max, fallback) => {
  const n = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
};

// -1 means "unlimited" (the UI offers it); anything else is clamped to 1..10
export const limitOrUnlimited = (value, fallback) => {
  const n = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return n === -1 ? -1 : clampInt(value, 1, 10, fallback);
};

export const flag = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);

/** iv and salt must each be 16 bytes: 24 base64 chars (or 16 raw chars). */
export const validIvOrSalt = (v) => typeof v === 'string' && (v.length === 16 || v.length === 24);

/** Which key derivation the sender's browser used (stored so the reader's uses the same); none means the first. */
export const validKdf = (kdf) => kdf === undefined || kdf === 1 || kdf === 2;
