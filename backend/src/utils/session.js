/**
 * Session management utilities
 * Handles session creation, validation, and cleanup
 */

import { customAlphabet } from 'nanoid';
import { sha256hex } from './password.js';

// Session tokens are stored as SHA-256 hashes: a DB/log leak cannot be replayed as a session.
// The raw token only ever lives in the client. `sessionId` (hash prefix) identifies a session safely.
const sessionIdOf = (hash) => hash.slice(0, 16);

// Session expiration times (in milliseconds)
const SESSION_EXPIRY_SHORT = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_EXPIRY_LONG = 30 * 24 * 60 * 60 * 1000; // 30 days (remember me)

/**
 * Generate a secure opaque session token
 * @returns {string} - Opaque random session token (48 chars)
 */
export function generateSessionToken() {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const nanoid = customAlphabet(alphabet, 48);
  return nanoid();
}

/**
 * Create a new session in the database
 * @param {Object} db - D1 database connection
 * @param {string} userId - User ID
 * @param {Object} options - Session options
 * @returns {Promise<Object>} - Session data
 */
const ROTATION_GRACE_MS = 60 * 1000;
const MAX_SESSIONS_PER_USER = 30;

export async function createSession(db, userId, options = {}) {
  const {
    rememberMe = false,
    ipAddress = null,
    userAgent = null,
    familyId = crypto.randomUUID() // every session rotated out of one login shares it
  } = options;

  const sessionToken = generateSessionToken();
  const expiryMs = rememberMe ? SESSION_EXPIRY_LONG : SESSION_EXPIRY_SHORT;
  const expiresAt = new Date(Date.now() + expiryMs).toISOString();

  await db.prepare(`
    INSERT INTO sessions (session_token, user_id, expires_at, ip_address, user_agent, remember_me, family_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(await sha256hex(sessionToken), userId, expiresAt, ipAddress, userAgent, rememberMe ? 1 : 0, familyId).run();

  // no account keeps more than this many; the oldest make room
  await db.prepare(`
    DELETE FROM sessions WHERE user_id = ?1 AND rowid NOT IN (
      SELECT rowid FROM sessions WHERE user_id = ?1 ORDER BY rowid DESC LIMIT ?2)
  `).bind(userId, MAX_SESSIONS_PER_USER).run();

  return {
    sessionToken,
    userId,
    expiresAt,
    rememberMe
  };
}

/**
 * Validate a session token
 * @param {Object} db - D1 database connection
 * @param {string} sessionToken - Session token to validate
 * @returns {Promise<Object|null>} - Session data or null if invalid
 */
export async function validateSession(db, sessionToken) {
  if (!sessionToken) {
    return null;
  }

  const hashed = await sha256hex(sessionToken);
  const session = await db.prepare(`
    SELECT session_token, user_id, expires_at, remember_me, created_at
    FROM sessions
    WHERE session_token = ?
  `).bind(hashed).first();

  if (!session) {
    return null;
  }

  // Check if session has expired
  const expiresAt = new Date(session.expires_at);
  if (expiresAt < new Date()) {
    // Session expired, delete it (this one only: a rotated-out token expiring must not end its successor)
    await db.prepare('DELETE FROM sessions WHERE session_token = ?').bind(hashed).run();
    return null;
  }

  // Update last_accessed_at
  await db.prepare(`
    UPDATE sessions
    SET last_accessed_at = CURRENT_TIMESTAMP
    WHERE session_token = ?
  `).bind(hashed).run();

  return {
    sessionId: sessionIdOf(hashed),
    sessionToken, // the raw token the caller presented
    userId: session.user_id,
    expiresAt: session.expires_at,
    rememberMe: session.remember_me === 1,
    createdAt: session.created_at
  };
}

/**
 * Refresh a session (extend expiration time)
 * @param {Object} db - D1 database connection
 * @param {string} sessionToken - Session token to refresh
 * @returns {Promise<Object|null>} - Updated session data or null
 */
export async function refreshSession(db, sessionToken) {
  const session = await validateSession(db, sessionToken);

  if (!session) {
    return null;
  }

  // Refreshing ROTATES the token: a token that leaked (a log, a shared screen) stops being useful as soon as
  // the real client next refreshes. The old one keeps working for a short grace period, so two tabs that
  // refresh at the same moment, or a response that never arrived, do not sign the user out.
  const oldHash = await sha256hex(sessionToken);
  const old = await db.prepare('SELECT ip_address, user_agent, family_id FROM sessions WHERE session_token = ?').bind(oldHash).first();
  const fresh = await createSession(db, session.userId, {
    rememberMe: session.rememberMe,
    ipAddress: old?.ip_address ?? null,
    userAgent: old?.user_agent ?? null,
    familyId: old?.family_id ?? crypto.randomUUID()
  });
  // a session from before families existed joins its successor's, so logging out ends both
  await db.prepare('UPDATE sessions SET family_id = (SELECT family_id FROM sessions WHERE session_token = ?) WHERE session_token = ?')
    .bind(await sha256hex(fresh.sessionToken), oldHash).run();
  const graceUntil = new Date(Date.now() + ROTATION_GRACE_MS).toISOString();
  await db.prepare('UPDATE sessions SET expires_at = MIN(expires_at, ?) WHERE session_token = ?').bind(graceUntil, oldHash).run();

  return { ...fresh, sessionId: sessionIdOf(await sha256hex(fresh.sessionToken)) };
}

/**
 * Revoke a specific session
 * @param {Object} db - D1 database connection
 * @param {string} sessionToken - Session token to revoke
 * @returns {Promise<void>}
 */
export async function revokeSession(db, sessionToken) {
  const hashed = await sha256hex(sessionToken);
  // and every session rotated from the same login: a copy someone else refreshed ends here too
  await db.prepare(`
    DELETE FROM sessions WHERE session_token = ?1
       OR family_id = (SELECT family_id FROM sessions WHERE session_token = ?1)
  `).bind(hashed).run();
}

/**
 * Revoke one of a user's sessions by its opaque id (hash prefix). Returns true if revoked.
 */
export async function revokeSessionById(db, userId, sessionId) {
  if (!/^[0-9a-f]{16}$/.test(sessionId || '')) return false;
  const result = await db.prepare(`
    DELETE FROM sessions WHERE user_id = ?1 AND (session_token LIKE ?2 || '%'
       OR family_id IN (SELECT family_id FROM sessions WHERE user_id = ?1 AND session_token LIKE ?2 || '%'))
  `).bind(userId, sessionId).run();
  return (result.meta.changes || 0) > 0;
}

/**
 * Revoke all sessions for a user
 * @param {Object} db - D1 database connection
 * @param {string} userId - User ID
 * @returns {Promise<void>}
 */
export async function revokeAllUserSessions(db, userId) {
  await db.prepare(`
    DELETE FROM sessions WHERE user_id = ?
  `).bind(userId).run();
}

/**
 * Get all active sessions for a user
 * @param {Object} db - D1 database connection
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - List of active sessions
 */
export async function getUserSessions(db, userId) {
  const now = new Date().toISOString();
  
  const sessions = await db.prepare(`
    SELECT session_token, created_at, last_accessed_at, ip_address, user_agent, remember_me
    FROM sessions
    WHERE user_id = ? AND expires_at > ?
    ORDER BY last_accessed_at DESC
  `).bind(userId, now).all();

  return (sessions.results || []).map((row) => ({ ...row, session_id: sessionIdOf(row.session_token), session_token: undefined }));
}

/**
 * Clean up expired sessions
 * @param {Object} db - D1 database connection
 * @returns {Promise<number>} - Number of sessions deleted
 */
export async function cleanupExpiredSessions(db) {
  const now = new Date().toISOString();
  
  const result = await db.prepare(`
    DELETE FROM sessions WHERE expires_at < ?
  `).bind(now).run();

  return result.meta.changes || 0;
}
