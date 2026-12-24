/**
 * Authentication routes
 * Handles user registration, login, logout, password reset, etc.
 */

import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { 
  hashPassword, 
  verifyPassword, 
  validatePasswordStrength,
  generateResetToken,
  generateVerificationToken,
  sha256hex
} from '../utils/password.js';
import { createSession, revokeSessionById, revokeSession, revokeAllUserSessions, getUserSessions, refreshSession } from '../utils/session.js';
import { sendVerificationEmail, sendAccountExistsEmail, sendPasswordResetEmail } from '../utils/email.js';
import { requireAuth, getUserId } from '../middleware/requireAuth.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { isEmailShaped, MAX_EMAIL_LENGTH, plainName } from '../utils/strings.js';
import { overBudget } from '../utils/budget.js';
import { revokeApiAccess } from '../utils/apiAccess.js';
import { markMediaForCleanup } from '../utils/messageHelpers.js';
import { eachInOrder } from '../utils/sequence.js';
import { ipFingerprint, coarseIp } from '../utils/ipPrivacy.js';

// Hash compared against for unknown emails so response time doesn't reveal account existence.
// Computed lazily once per isolate with the real hashing helper (no hash literal in source).
let dummyHashPromise = null;
function getDummyHash() {
  dummyHashPromise ??= hashPassword(nanoid(32));
  return dummyHashPromise;
}

const LOCK_AFTER = 5;
const FIRST_LOCK_MS = 15 * 60 * 1000;
const LONGEST_LOCK_MS = 24 * 3600 * 1000;
/** 15 minutes at the 5th failure in a row, doubling every further 5, up to a day. */
const lockFor = (failures) => Math.min(FIRST_LOCK_MS * 2 ** (Math.floor(failures / LOCK_AFTER) - 1), LONGEST_LOCK_MS);

// From this moment signup refused passwords over bcrypt's 72 bytes, so a longer one cannot be a real password of
// an account made since (it would only match by sharing its first 72 bytes)
const LONG_PASSWORDS_REFUSED_SINCE = '2026-12-08 10:47:08';
const impossiblyLong = (password, user) =>
  new TextEncoder().encode(password).length > 72 && user.created_at >= LONG_PASSWORDS_REFUSED_SINCE;

/** A few mails of one kind to one address an hour, whoever asks. */
async function mailBoxFull(env, kind, email) {
  return overBudget(env, `mail-${kind}:${await sha256hex(email)}`, 3, 3600);
}

const invalidCredentials = (c) => c.json({ error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' }, 401);

/** Has this address failed for this account too often since its last successful login? */
async function addressSpent(db, email, ipAddress) {
  if (!ipAddress) return false;
  const { n } = await db.prepare(`
    SELECT COUNT(*) AS n FROM login_attempts
    WHERE email = ?1 AND ip_address = ?2 AND success = 0 AND attempted_at > datetime('now', '-1 hour')
      AND id > COALESCE((SELECT MAX(id) FROM login_attempts WHERE email = ?1 AND success = 1), 0)
  `).bind(email, ipAddress).first();
  return n >= LOCK_AFTER;
}

/** Has this account been logged in to from this address before? */
async function knownAddress(db, email, ipAddress) {
  if (!ipAddress) return false;
  return !!(await db.prepare('SELECT 1 AS known FROM login_attempts WHERE email = ? AND ip_address = ? AND success = 1 LIMIT 1')
    .bind(email, ipAddress).first());
}

/** Count a wrong password; from the 5th in a row the account locks, for longer each time round. */
async function countFailure(db, user, ipAddress) {
  const { failed_login_attempts: failures } = await db.prepare(
    'UPDATE users SET failed_login_attempts = failed_login_attempts + 1 WHERE id = ? RETURNING failed_login_attempts'
  ).bind(user.id).first();
  if (failures >= LOCK_AFTER) {
    await db.prepare('UPDATE users SET locked_until = ? WHERE id = ?')
      .bind(new Date(Date.now() + lockFor(failures)).toISOString(), user.id).run();
  }
  await db.prepare(`
    INSERT INTO login_attempts (email, ip_address, success, error_message)
    VALUES (?, ?, 0, 'Invalid password')
  `).bind(user.email, ipAddress).run();
}

const router = new Hono();

/**
 * POST /api/auth/signup
 * Register a new user
 */
router.post('/signup', rateLimitMiddleware(5, 600), async (c) => {
  try {
    const body = await c.req.json();
    const { email, password } = body;
    // Cap length and strip control characters / angle brackets (also HTML-escaped in emails)
    const displayName = typeof body.displayName === 'string'
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      ? body.displayName.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || null
      : null;

    // Validate input
    if (!email || !password) {
      return c.json({ error: 'Email and password are required', code: 'MISSING_FIELDS' }, 400);
    }

    // Validate email format
    if (!isEmailShaped(email)) {
      return c.json({ error: 'Invalid email format', code: 'INVALID_EMAIL' }, 400);
    }

    // Validate password strength
    const passwordValidation = validatePasswordStrength(password);
    if (!passwordValidation.isValid) {
      return c.json({ 
        error: 'Password does not meet requirements', 
        code: 'WEAK_PASSWORD',
        details: passwordValidation.errors 
      }, 400);
    }

    // Signup must not reveal whether an email is registered: every valid request gets the SAME
    // answer. New address -> account + verification email. Existing address -> nothing changes and the
    // owner is told by email. The password is hashed on both paths so response time doesn't leak it either.
    const normalizedEmail = email.toLowerCase();
    const passwordHash = await hashPassword(password);

    const existingUser = await c.env.DB.prepare(`
      SELECT id, display_name FROM users WHERE email = ?
    `).bind(normalizedEmail).first();

    let created = false;
    let verificationToken = null;
    if (!existingUser) {
      verificationToken = generateVerificationToken();
      try {
        await c.env.DB.prepare(`
          INSERT INTO users (id, email, password_hash, display_name, verification_token, email_verified)
          VALUES (?, ?, ?, ?, ?, 0)
        `).bind(nanoid(16), normalizedEmail, passwordHash, displayName || null, await sha256hex(verificationToken)).run();
        created = true;
      } catch (err) {
        // Two simultaneous signups with the same email both pass the check above; the UNIQUE index
        // decides, and the loser is simply treated as "already registered"
        if (!/UNIQUE/i.test(String(err?.message))) throw err;
      }
    }

    // Neither mail greets with the name typed here: whoever typed it may not own the address. An address that
    // has had a few of these gets no more for a while, and the answer stays the same
    let emailSent = true;
    if (!(await mailBoxFull(c.env, 'signup', normalizedEmail))) {
      emailSent = created
        ? await sendVerificationEmail(c.env, normalizedEmail, null, verificationToken)
        : await sendAccountExistsEmail(c.env, normalizedEmail, plainName(existingUser?.display_name));
    }

    // Fallback: log generic message if email fails (dev mode)
    if (!emailSent) {
      console.log('[DEV] Signup email not sent - check email service config');
    }

    return c.json({
      success: true,
      message: 'Almost there. Check your email to continue.'
    }, 201);
  } catch (error) {
    console.error('Signup error:', error);
    return c.json({ error: 'Failed to create account', code: 'SIGNUP_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/login
 * Login and create session
 */
router.post('/login', rateLimitMiddleware(10, 300), async (c) => {
  try {
    const body = await c.req.json();
    const { email, password, rememberMe = false } = body;

    if (!email || !password) {
      return c.json({ error: 'Email and password are required', code: 'MISSING_FIELDS' }, 400);
    }
    // Nothing longer than the signup limits can be a real credential: don't hash or store megabytes
    if (typeof email !== 'string' || email.length > MAX_EMAIL_LENGTH || typeof password !== 'string' || password.length > 1024) {
      return c.json({ error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' }, 401);
    }

    // Get user
    const user = await c.env.DB.prepare(`
      SELECT id, email, password_hash, display_name, email_verified, locked_until, created_at
      FROM users
      WHERE email = ?
    `).bind(email.toLowerCase()).first();

    // Addresses are not stored: login attempts keep a keyed hash, sessions a coarse address (see utils/ipPrivacy.js)
    const rawIp = c.req.header('CF-Connecting-IP') || null;
    const ipAddress = await ipFingerprint(c.env, rawIp);
    
    if (!user) {
      // Log failed attempt (email not found)
      await c.env.DB.prepare(`
        INSERT INTO login_attempts (email, ip_address, success, error_message)
        VALUES (?, ?, 0, 'Email not found')
      `).bind(email.toLowerCase(), ipAddress).run();
      // as many writes as a real account costs, and the same hashing: timing says nothing
      await c.env.DB.prepare('UPDATE users SET failed_login_attempts = failed_login_attempts WHERE id = ?').bind('').run();
      await verifyPassword(password, await getDummyHash());
      return invalidCredentials(c);
    }

    const passwordValid = (await verifyPassword(password, user.password_hash)) && !impossiblyLong(password, user);

    // Anyone can lock an account, or use up an address's tries, so neither may keep the real owner out: the
    // correct password from an address that has logged in to this account before still gets in. Every other
    // caller gets the same generic answer as for a wrong password (no account enumeration).
    const locked = !!user.locked_until && new Date(user.locked_until) > new Date();
    if (locked || (await addressSpent(c.env.DB, user.email, ipAddress))) {
      if (!passwordValid || !(await knownAddress(c.env.DB, user.email, ipAddress))) return invalidCredentials(c);
    } else if (!passwordValid) {
      await countFailure(c.env.DB, user, ipAddress);
      return invalidCredentials(c);
    }

    // Password correct - reset failed attempts and update last login
    await c.env.DB.prepare(`
      UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP WHERE id = ?
    `).bind(user.id).run();

    // Log successful attempt
    await c.env.DB.prepare(`
      INSERT INTO login_attempts (email, ip_address, success)
      VALUES (?, ?, 1)
    `).bind(user.email, ipAddress).run();

    // Create session
    const userAgent = c.req.header('User-Agent') || null;
    const session = await createSession(c.env.DB, user.id, {
      rememberMe,
      ipAddress: coarseIp(rawIp),
      userAgent
    });

    return c.json({
      success: true,
      message: 'Login successful',
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        emailVerified: user.email_verified === 1
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ error: 'Failed to login', code: 'LOGIN_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/logout
 * Logout current session
 */
router.post('/logout', requireAuth, async (c) => {
  try {
    const sessionToken = c.get('sessionToken');
    await revokeSession(c.env.DB, sessionToken);
    // Invalidate KV session cache so the token stops working immediately

    return c.json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('Logout error:', error);
    return c.json({ error: 'Failed to logout', code: 'LOGOUT_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/refresh
 * Refresh session token
 */
router.post('/refresh', rateLimitMiddleware(20, 300), async (c) => {
  try {
    const authHeader = c.req.header('Authorization');
    const sessionToken = authHeader?.replace('Bearer ', '') || c.req.header('X-Session-Token');

    if (!sessionToken) {
      return c.json({ error: 'Session token required', code: 'MISSING_TOKEN' }, 400);
    }

    const refreshedSession = await refreshSession(c.env.DB, sessionToken);

    if (!refreshedSession) {
      return c.json({ error: 'Invalid or expired session', code: 'INVALID_SESSION' }, 401);
    }

    return c.json({
      success: true,
      sessionToken: refreshedSession.sessionToken,
      expiresAt: refreshedSession.expiresAt
    });
  } catch (error) {
    console.error('Refresh error:', error);
    return c.json({ error: 'Failed to refresh session', code: 'REFRESH_FAILED' }, 500);
  }
});

/**
 * GET /api/auth/me
 * Get current user info
 */
router.get('/me', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);

    const user = await c.env.DB.prepare(`
      SELECT id, email, display_name, avatar_url, email_verified, created_at, last_login_at
      FROM users
      WHERE id = ?
    `).bind(userId).first();

    if (!user) {
      return c.json({ error: 'User not found', code: 'USER_NOT_FOUND' }, 404);
    }

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        avatarUrl: user.avatar_url,
        emailVerified: user.email_verified === 1,
        createdAt: user.created_at,
        lastLoginAt: user.last_login_at
      }
    });
  } catch (error) {
    console.error('Get user error:', error);
    return c.json({ error: 'Failed to get user info', code: 'GET_USER_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/resend-verification
 * A new verification link for the signed-in, still unconfirmed account (the first one lasts 24 hours).
 * Answers the same whether or not anything was sent.
 */
router.post('/resend-verification', requireAuth, rateLimitMiddleware(3, 3600), async (c) => {
  try {
    const user = await c.env.DB.prepare(
      'SELECT id, email, display_name, email_verified FROM users WHERE id = ?'
    ).bind(getUserId(c)).first();
    if (user && user.email_verified !== 1) {
      const token = generateVerificationToken();
      // created_at is what the 24 hour window counts from, so a new link starts a new window
      await c.env.DB.prepare(
        'UPDATE users SET verification_token = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).bind(await sha256hex(token), user.id).run();
      await sendVerificationEmail(c.env, user.email, null, token);
    }
    return c.json({ success: true, message: 'If your email still needs confirming, a new link has been sent.' });
  } catch (error) {
    console.error('Resend verification error:', error);
    return c.json({ error: 'Failed to send the email', code: 'RESEND_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/verify-email
 * Verify email with token
 */
router.post('/verify-email', rateLimitMiddleware(10, 300), async (c) => {
  try {
    const body = await c.req.json();
    const { token } = body;

    if (!token) {
      return c.json({ error: 'Verification token required', code: 'MISSING_TOKEN' }, 400);
    }

    const user = await c.env.DB.prepare(`
      SELECT id, email, created_at FROM users WHERE verification_token = ? AND email_verified = 0
    `).bind(await sha256hex(String(token))).first();

    // The email promises 24 hours: enforce it (created_at is UTC from SQLite CURRENT_TIMESTAMP)
    if (!user || Date.now() - new Date(`${user.created_at.replace(' ', 'T')}Z`).getTime() > 24 * 3600 * 1000) {
      return c.json({ error: 'Invalid or expired verification token', code: 'INVALID_TOKEN' }, 400);
    }

    // Mark as verified
    await c.env.DB.prepare(`
      UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = ?
    `).bind(user.id).run();

    return c.json({
      success: true,
      message: 'Email verified successfully'
    });
  } catch (error) {
    console.error('Email verification error:', error);
    return c.json({ error: 'Failed to verify email', code: 'VERIFICATION_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/forgot-password
 * Request password reset
 */
router.post('/forgot-password', rateLimitMiddleware(5, 300), async (c) => {
  try {
    const body = await c.req.json();
    const { email } = body;

    if (!email || typeof email !== 'string' || email.length > MAX_EMAIL_LENGTH) {
      return c.json({ error: 'Email is required', code: 'MISSING_EMAIL' }, 400);
    }

    const user = await c.env.DB.prepare(`
      SELECT id FROM users WHERE email = ?
    `).bind(email.toLowerCase()).first();

    const generic = () => c.json({
      success: true,
      message: 'If an account exists with this email, a password reset link has been sent'
    });

    // Always the same answer (don't reveal if email exists), and the same speed: for a real account the
    // token, the database writes and the email all happen AFTER the answer is sent, so response time says nothing
    if (!user || (await mailBoxFull(c.env, 'reset', email.toLowerCase()))) return generic();

    const sendReset = async () => {
      try {
        const resetToken = generateResetToken();
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour
        await c.env.DB.prepare(`
          INSERT INTO password_resets (id, user_id, reset_token, expires_at)
          VALUES (?, ?, ?, ?)
        `).bind(nanoid(16), user.id, await sha256hex(resetToken), expiresAt).run(); // hash only

        const userDetails = await c.env.DB.prepare(`
          SELECT display_name FROM users WHERE id = ?
        `).bind(user.id).first();

        const emailSent = await sendPasswordResetEmail(
          c.env,
          email.toLowerCase(),
          userDetails?.display_name || email.split('@')[0],
          resetToken
        );
        // Fallback: log generic message if email fails (dev mode)
        if (!emailSent) {
          console.log('[DEV] Password reset email not sent - check email service config');
        }
      } catch (err) {
        console.error('Password reset delivery failed:', err);
      }
    };

    // Run after the response where the platform allows it; otherwise (unit tests) wait for it
    try {
      c.executionCtx.waitUntil(sendReset());
    } catch {
      await sendReset();
    }
    return generic();
  } catch (error) {
    console.error('Forgot password error:', error);
    return c.json({ error: 'Failed to process request', code: 'FORGOT_PASSWORD_FAILED' }, 500);
  }
});

/**
 * POST /api/auth/reset-password
 * Reset password with token
 */
router.post('/reset-password', rateLimitMiddleware(5, 300), async (c) => {
  try {
    const body = await c.req.json();
    const { token, newPassword } = body;

    if (!token || !newPassword) {
      return c.json({ error: 'Token and new password are required', code: 'MISSING_FIELDS' }, 400);
    }

    // Validate password strength
    const passwordValidation = validatePasswordStrength(newPassword);
    if (!passwordValidation.isValid) {
      return c.json({ 
        error: 'Password does not meet requirements', 
        code: 'WEAK_PASSWORD',
        details: passwordValidation.errors 
      }, 400);
    }

    // Atomically mark the token as used — prevents race conditions where two
    // concurrent requests with the same token both pass the used=0 check
    const reset = await c.env.DB.prepare(`
      UPDATE password_resets SET used = 1
      WHERE reset_token = ? AND used = 0
      RETURNING id, user_id, expires_at
    `).bind(await sha256hex(String(token))).first();

    if (!reset) {
      return c.json({ error: 'Invalid or already-used reset token', code: 'INVALID_TOKEN' }, 400);
    }

    const expiresAt = new Date(reset.expires_at);
    if (expiresAt < new Date()) {
      return c.json({ error: 'Reset token expired', code: 'TOKEN_EXPIRED' }, 400);
    }

    // Hash new password
    const passwordHash = await hashPassword(newPassword);

    // Update password
    await c.env.DB.prepare(`
      UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?
    `).bind(passwordHash, reset.user_id).run();

    // The failures counted so far were against the old password
    await c.env.DB.prepare('DELETE FROM login_attempts WHERE success = 0 AND email = (SELECT email FROM users WHERE id = ?)')
      .bind(reset.user_id).run();

    // Revoke all existing sessions and invalidate any other outstanding reset links
    await revokeAllUserSessions(c.env.DB, reset.user_id);
    await c.env.DB.prepare(`UPDATE password_resets SET used = 1 WHERE user_id = ?`).bind(reset.user_id).run();
    // A reset is what an owner does after a compromise: keys and webhooks an intruder made must stop too
    await revokeApiAccess(c.env.DB, reset.user_id);

    return c.json({
      success: true,
      message: 'Password reset successfully. Please login with your new password.'
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return c.json({ error: 'Failed to reset password', code: 'RESET_FAILED' }, 500);
  }
});

/**
 * PUT /api/auth/profile
 * Update user profile
 */
router.put('/profile', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);
    const body = await c.req.json();
    const { displayName, avatarUrl } = body;

    const updates = [];
    const values = [];

    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || displayName.length > 100) {
        return c.json({ error: 'Display name must be 100 characters or fewer', code: 'INVALID_DISPLAY_NAME' }, 400);
      }
      updates.push('display_name = ?');
      values.push(displayName.trim());
    }

    if (avatarUrl !== undefined) {
      // Must be a valid https:// URL — no data URIs, javascript:, or private IPs
      try {
        const parsed = new URL(avatarUrl);
        if (String(avatarUrl).length > 2048) {
          return c.json({ error: 'Avatar URL is too long', code: 'INVALID_AVATAR_URL' }, 400);
        }
        if (parsed.protocol !== 'https:') {
          return c.json({ error: 'Avatar URL must use HTTPS', code: 'INVALID_AVATAR_URL' }, 400);
        }
        // Block private IP ranges
        const privatePattern = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
        if (privatePattern.test(parsed.hostname)) {
          return c.json({ error: 'Avatar URL must be a public HTTPS URL', code: 'INVALID_AVATAR_URL' }, 400);
        }
      } catch {
        return c.json({ error: 'Invalid avatar URL', code: 'INVALID_AVATAR_URL' }, 400);
      }
      updates.push('avatar_url = ?');
      values.push(avatarUrl);
    }

    if (updates.length === 0) {
      return c.json({ error: 'No fields to update', code: 'NO_UPDATES' }, 400);
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(userId);

    await c.env.DB.prepare(`
      UPDATE users SET ${updates.join(', ')} WHERE id = ?
    `).bind(...values).run();

    return c.json({
      success: true,
      message: 'Profile updated successfully'
    });
  } catch (error) {
    console.error('Update profile error:', error);
    return c.json({ error: 'Failed to update profile', code: 'UPDATE_FAILED' }, 500);
  }
});

/**
 * DELETE /api/auth/account
 * Delete user account
 */
router.delete('/account', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);
    const body = await c.req.json().catch(() => ({}));
    const { password } = body;

    if (!password) {
      return c.json({ error: 'Password is required to delete your account', code: 'PASSWORD_REQUIRED' }, 400);
    }

    // Re-authenticate before permanent deletion
    // A stolen session must not turn into unlimited password guesses
    if (await overBudget(c.env, `delete-account:${userId}`, LOCK_AFTER, FIRST_LOCK_MS / 1000)) {
      return c.json({ error: 'Too many attempts. Please try again later.', code: 'TOO_MANY_ATTEMPTS' }, 429);
    }

    const user = await c.env.DB.prepare(`SELECT email, password_hash FROM users WHERE id = ?`).bind(userId).first();
    if (!user) {
      return c.json({ error: 'User not found', code: 'USER_NOT_FOUND' }, 404);
    }
    const passwordValid = await verifyPassword(password, user.password_hash);
    if (!passwordValid) {
      return c.json({ error: 'Incorrect password', code: 'INVALID_PASSWORD' }, 403);
    }

    // the login history, and with it which addresses are trusted, must not pass to a later account on this email
    await c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(user.email).run();
    // api_keys has no FK to users, so remove them explicitly (keys must not outlive the account)
    await c.env.DB.prepare(`DELETE FROM api_keys WHERE user_id = ?`).bind(userId).run();
    // their own envelope seal goes with them, and the reports about it
    await c.env.DB.prepare(`DELETE FROM seal_reports WHERE seal_id IN (SELECT id FROM user_seals WHERE user_id = ?)`).bind(userId).run();
    await c.env.DB.prepare(`DELETE FROM user_seals WHERE user_id = ?`).bind(userId).run();
    // Messages made through the API belong to the account: they go with it, and their files are queued for removal
    // (these tables have no foreign key to users, so nothing else would ever clean them up)
    const owned = await c.env.DB.prepare('SELECT token, media_files FROM messages WHERE user_id = ? LIMIT 5000').bind(userId).all();
    await eachInOrder(owned.results || [], (m) => markMediaForCleanup(c.env.DB, m.media_files));
    await c.env.DB.prepare('DELETE FROM messages WHERE user_id = ?').bind(userId).run();
    // ...and so must webhooks (and their queued deliveries): they hold a URL and a sealed secret
    await c.env.DB.prepare(`DELETE FROM webhook_deliveries WHERE webhook_id IN (SELECT id FROM webhooks WHERE user_id = ?)`).bind(userId).run();
    await c.env.DB.prepare(`DELETE FROM webhooks WHERE user_id = ?`).bind(userId).run();

    // Delete user (CASCADE will delete sessions, password_resets, etc.)
    await c.env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(userId).run();

    return c.json({
      success: true,
      message: 'Account deleted successfully'
    });
  } catch (error) {
    console.error('Delete account error:', error);
    return c.json({ error: 'Failed to delete account', code: 'DELETE_FAILED' }, 500);
  }
});

/**
 * GET /api/auth/sessions
 * List active sessions
 */
router.get('/sessions', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);
    const sessions = await getUserSessions(c.env.DB, userId);

    return c.json({
      sessions: sessions.map(s => ({
        id: s.session_id,
        createdAt: s.created_at,
        lastAccessedAt: s.last_accessed_at,
        ipAddress: s.ip_address,
        userAgent: s.user_agent,
        rememberMe: s.remember_me === 1
      }))
    });
  } catch (error) {
    console.error('Get sessions error:', error);
    return c.json({ error: 'Failed to get sessions', code: 'GET_SESSIONS_FAILED' }, 500);
  }
});

/**
 * DELETE /api/auth/sessions
 * Logout all devices
 */
router.delete('/sessions', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);
    await revokeAllUserSessions(c.env.DB, userId);
    const revoked = await revokeApiAccess(c.env.DB, userId);

    return c.json({
      success: true,
      message: 'Logged out from all devices',
      revoked // API keys and webhooks are switched off as well: create new keys when you need them
    });
  } catch (error) {
    console.error('Delete sessions error:', error);
    return c.json({ error: 'Failed to logout all devices', code: 'DELETE_SESSIONS_FAILED' }, 500);
  }
});

/**
 * DELETE /api/auth/sessions/:sessionId
 * Logout a specific session (by opaque id from GET /sessions)
 */
router.delete('/sessions/:sessionId', requireAuth, async (c) => {
  try {
    const userId = getUserId(c);
    const revoked = await revokeSessionById(c.env.DB, userId, c.req.param('sessionId'));

    if (!revoked) {
      return c.json({ error: 'Session not found', code: 'SESSION_NOT_FOUND' }, 404);
    }

    return c.json({
      success: true,
      message: 'Session revoked successfully'
    });
  } catch (error) {
    console.error('Delete session error:', error);
    return c.json({ error: 'Failed to revoke session', code: 'DELETE_SESSION_FAILED' }, 500);
  }
});

export default router;
