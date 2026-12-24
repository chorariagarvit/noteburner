import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { consume } from '../utils/rateLimitStore.js';
import { rateLimitIp } from '../utils/clientIp.js';
import { incrementStat } from '../utils/stats.js';
import { bumpTeamStat } from '../utils/teamStats.js';
import { validateSlug, sanitizeSlug, isSlugAvailable } from '../utils/slugValidation.js';
import { emitWebhookEvent } from '../utils/webhooks.js';
import { getMessageByIdentifier, deleteMessageByIdentifier, deleteExpiredMessage, retireMessage, markMediaForCleanup, parseFileList } from '../utils/messageHelpers.js';
import { createGroupMessage, claimGroupView, incrementGroupAccess } from '../utils/groupMessages.js';
import { sha256hex } from '../utils/password.js';
import { readCountry } from '../utils/geo.js';
import { hashCreatorToken, matchesCreatorToken } from '../utils/creatorToken.js';
import { sealSecret, openSecret, canSealSecrets } from '../utils/secretBox.js';
import { ownSealId, withFlameSeal } from '../utils/envelope.js';
import { checkEnvelope } from '../utils/envelopeCheck.js';
import { chargeStorage, chargeAppToken } from '../utils/storageBudget.js';
import { overBudget } from '../utils/budget.js';
import { validateSession } from '../utils/session.js';
import { restrictFirst, restrictAfterProof, recordFailure } from '../utils/protections.js';
import { limitOrUnlimited, flag, validIvOrSalt, MAX_ENCRYPTED_CHARS, MAX_EXPIRY_SECONDS, DEFAULT_EXPIRY_SECONDS, MAX_GROUP_TOTAL_CHARS, validKdf } from '../utils/messageOptions.js';
import crypto from 'node:crypto';
import { generateTOTPSecret, generateTOTPUri, matchTOTPStep, createTotpProof, verifyTotpProof } from '../utils/totp.js';

const app = new Hono();

// ---- helpers -------------------------------------------------------------

/** The account the caller is signed in as, or null (anonymous creation stays anonymous: this is only read for a seal of their own). */
async function senderUserId(c) {
  const token = c.req.header('Authorization')?.replace('Bearer ', '') || c.req.header('X-Session-Token');
  if (!token) return null;
  const session = await validateSession(c.env.DB, token);
  return session?.userId ?? null;
}

/**
 * What the recipient is shown before the password: the design code, and for a custom seal its outline.
 * If the owner has since deleted or replaced the seal, the message shows the flame seal instead.
 */
async function envelopeLook(c, code) {
  const sealId = ownSealId(code);
  if (!sealId) return { code: code ?? null, sealPath: null };
  const row = await c.env.DB.prepare('SELECT path_d, hidden FROM user_seals WHERE id = ?').bind(sealId).first();
  // gone, replaced, or switched off after reports: the flame
  return row && row.hidden !== 1 ? { code, sealPath: row.path_d } : { code: withFlameSeal(code), sealPath: null };
}

function safeEqualStr(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * The envelope a create request asks for, checked: the design must be on the allow-lists, and a user's own seal is only for the
 * account that made it (so only a request that names an envelope reads the sender's login). Returns `{ value }` or `{ status, body }`.
 */
async function checkRequestEnvelope(c, requested) {
  return checkEnvelope(c.env.DB, requested, requested ? await senderUserId(c) : null);
}

/**
 * The TOTP secret and its setup link when 2FA was asked for, `{ totpSecret: null, totpUri: null }` when it was not, or the
 * `response` to send when it cannot be offered. Fails closed: without the encryption key a 2FA secret would be stored in plaintext.
 */
function startTwoFactor(c, token, wanted) {
  if (!wanted) return { totpSecret: null, totpUri: null };
  if (!canSealSecrets(c.env)) {
    return { response: c.json({ error: 'Two-factor protection is temporarily unavailable. Please try again later.', code: 'TWO_FACTOR_UNAVAILABLE' }, 503) };
  }
  const totpSecret = generateTOTPSecret();
  // the label carries a short message ID for identification
  return { totpSecret, totpUri: generateTOTPUri(totpSecret, `Message:${token.substring(0, 8)}`, 'NoteBurner') };
}

/**
 * Budget for the things only a guesser does: opening identifiers that do not exist, and sending wrong password
 * proofs. Custom slugs are short and chosen by people, so without this a script could list which slugs are in
 * use and then burn those messages with a few wrong proofs. Returns a 429 response when the budget is spent.
 * A store outage never blocks anyone.
 */
async function overGuessBudget(c, kind, limit, windowSeconds) {
  try {
    const result = await consume(c.env, `guess:${kind}:${rateLimitIp(c.req)}`, limit, windowSeconds);
    if (result && !result.allowed) {
      const retryAfter = Math.max(1, result.resetAt - Math.floor(Date.now() / 1000));
      c.header('Retry-After', String(retryAfter));
      return c.json({ error: 'Too many failed attempts. Please try again later.', code: 'TOO_MANY_GUESSES', retryAfter }, 429);
    }
  } catch (err) {
    console.warn('[RateLimit] guess budget store failed, request allowed:', err.message);
  }
  return null;
}

const SLUG_WINDOW = 3600;
const SLUG_GUESSES_PER_MESSAGE = 50; // from everyone together, per window

/** Guesses one address gets at one custom-URL message: the sender's limit (10 when unlimited). */
const slugGuessLimit = (message) => (message.max_password_attempts < 0 ? 10 : message.max_password_attempts || 3);

const lockedOut = (c) => c.json({ error: 'Too many incorrect attempts. Please try again in an hour.', code: 'TOO_MANY_GUESSES' }, 429);

/** Before a right password is honoured: an address that used up its guesses gets no more tries at all. */
async function slugGuessesLeft(c, message) {
  // cost 0 reads the budget without spending it
  const spent = await overBudget(c.env, `slug-try:${message.token}:${rateLimitIp(c.req)}`, slugGuessLimit(message) - 1, SLUG_WINDOW, 0);
  return spent ? lockedOut(c) : null;
}

/**
 * A wrong password on a custom-URL message. It is never destroyed for this: anyone can find such a URL, and
 * destroying would let a stranger delete other people's messages. The guesser is locked out instead.
 */
async function throttleSlugGuess(c, message) {
  const tooMany = await overGuessBudget(c, 'badtag', 20, 600);
  if (tooMany) return tooMany;
  const limit = slugGuessLimit(message);
  if (await overBudget(c.env, `slug-try:${message.token}:${rateLimitIp(c.req)}`, limit, SLUG_WINDOW)) return lockedOut(c);
  if (await overBudget(c.env, `slug-try:${message.token}`, SLUG_GUESSES_PER_MESSAGE, SLUG_WINDOW)) return lockedOut(c);
  const suspicious = await recordFailure(c, message, 'password'); // destroys only if the sender asked for that
  return suspicious || c.json({ error: 'Incorrect password.', code: 'BAD_AUTH_TAG' }, 401);
}

/**
 * Enforce the password-derived auth tag server-side.
 * Wrong tags count against max_password_attempts (atomic D1 increment); the message is
 * destroyed once the limit is reached. Returns a Response to send, or null if OK.
 * Messages without auth_hash (legacy ones, and API-created groups sent without a tag) are not checked.
 */
async function enforceAuthTag(c, message) {
  if (!message.auth_hash) return null;
  const tag = c.req.header('X-Auth-Tag');
  // No tag at all is "not authenticated" (401), not a password guess: it must not burn the message
  if (!tag) {
    return c.json({ error: 'Password proof required', code: 'AUTH_TAG_REQUIRED' }, 401);
  }
  const matches = safeEqualStr(await sha256hex(tag), message.auth_hash);
  // A custom URL can be guessed, so its message must survive strangers: see throttleSlugGuess
  if (message.custom_slug) return matches ? slugGuessesLeft(c, message) : throttleSlugGuess(c, message);
  if (matches) return null;

  return countWrongPassword(c, message);
}

/** A wrong password on a random-token link: counted against the message, which is destroyed at its limit. */
async function countWrongPassword(c, message) {
  const tooMany = await overGuessBudget(c, 'badtag', 20, 600);
  if (tooMany) return tooMany;

  const row = await c.env.DB.prepare(
    `UPDATE messages SET password_attempts = password_attempts + 1
     WHERE token = ? AND accessed = 0
     RETURNING password_attempts, max_password_attempts`
  ).bind(message.token).first();
  if (!row) {
    // Burned (or consumed) by a concurrent request between our lookup and this update
    return c.json({ error: 'Message not found or already accessed' }, 404);
  }
  const configured = row?.max_password_attempts;
  const unlimited = configured < 0;
  const max = configured || 3;
  if (!unlimited && row.password_attempts > max) {
    // Another request already crossed the limit and burned it: don't burn (or count) it twice
    return c.json({ error: 'Message not found or already accessed' }, 404);
  }
  if (!unlimited && row.password_attempts === max) {
    const burned = await deleteExpiredMessage(c.env.DB, c.env.MEDIA_BUCKET, message.token, message);
    await incrementStat(c.env.DB, 'messages_burned');
    await bumpTeamStat(c.env.DB, message.team_id, 'messages_burned');
    if (burned) await emitWebhookEvent(c, message.user_id, 'message.burned', { message_id: message.token, reason: 'password_attempts' });
    return c.json({ error: 'Too many incorrect attempts. The message has been destroyed.', code: 'BURNED_ATTEMPTS' }, 410);
  }
  const suspicious = await recordFailure(c, message, 'password');
  if (suspicious) return suspicious;
  return c.json({
    error: unlimited
      ? 'Incorrect password.'
      : `Incorrect password. ${Math.max(0, max - (row?.password_attempts || 0))} attempt(s) remaining.`,
    code: 'BAD_AUTH_TAG'
  }, 401);
}

// Check if custom slug is available
app.get('/check-slug/:slug', rateLimitMiddleware(30, 60), async (c) => {
  try {
    const slug = c.req.param('slug');
    
    // Sanitize and validate
    const sanitized = sanitizeSlug(slug);
    const validation = validateSlug(sanitized);
    
    if (!validation.valid) {
      return c.json({ 
        available: false, 
        error: validation.error 
      });
    }
    
    // It says whether a URL is in use, so asking is rationed like any other guess
    const tooMany = await overGuessBudget(c, 'slugcheck', 60, 600);
    if (tooMany) return tooMany;

    // Check availability
    const available = await isSlugAvailable(c.env.DB, sanitized);
    
    return c.json({
      available,
      slug: sanitized,
      error: available ? null : 'This custom URL is already taken'
    });
  } catch (error) {
    console.error('Error checking slug:', error);
    return c.json({ error: 'Failed to check slug availability' }, 500);
  }
});

/** Validate the body of a create-message request; returns { status, error } or null. */
function validateCreatePayload({ encryptedData, iv, salt, expiresIn, authTag, kdf }) {
  if (!validKdf(kdf)) return { status: 400, error: 'Invalid kdf' };
  if (typeof encryptedData !== 'string' || typeof iv !== 'string' || typeof salt !== 'string' || !encryptedData || !iv || !salt) {
    return { status: 400, error: 'Missing required fields' };
  }
  if (authTag !== undefined && (typeof authTag !== 'string' || authTag.length < 32 || authTag.length > 128)) {
    return { status: 400, error: 'Invalid auth tag' };
  }
  if (expiresIn !== undefined && expiresIn !== null &&
      (!Number.isFinite(Number(expiresIn)) || Number(expiresIn) <= 0 || Number(expiresIn) > MAX_EXPIRY_SECONDS)) {
    return { status: 400, error: 'expiresIn must be between 1 second and 30 days' };
  }
  // iv and salt must each be exactly 16 bytes = 24 base64 chars (or 16 raw chars)
  if (iv.length !== 16 && iv.length !== 24) {
    return { status: 400, error: 'Invalid iv length' };
  }
  if (salt.length !== 16 && salt.length !== 24) {
    return { status: 400, error: 'Invalid salt length' };
  }
  // keep under D1's 2 MB row limit
  if (encryptedData.length > 1.4 * 1024 * 1024) {
    return { status: 413, error: 'Message too large' };
  }
  return null;
}

/** Sanitise, validate and check availability of an optional custom slug. */
async function resolveCustomSlug(db, customSlug, hasPassword) {
  if (!customSlug?.trim()) return { slug: null };
  // A chosen URL is far easier to guess than a random token, so on its own it must not be the only secret
  if (!hasPassword) {
    return { status: 400, error: 'A custom URL needs a password: without one, anyone who guesses the URL can read the message', code: 'SLUG_NEEDS_PASSWORD' };
  }
  const sanitized = sanitizeSlug(customSlug);
  const validation = validateSlug(sanitized);
  if (!validation.valid) {
    return { status: 400, error: validation.error };
  }
  if (!(await isSlugAvailable(db, sanitized))) {
    return { status: 409, error: 'This custom URL is already taken' };
  }
  return { slug: sanitized };
}

// Create encrypted message
app.post('/', rateLimitMiddleware(10, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { 
      encryptedData, 
      iv, 
      salt, 
      expiresIn, 
      customSlug,
      authTag
    } = body;
    const maxViews = limitOrUnlimited(body.maxViews, 1);
    const maxPasswordAttempts = limitOrUnlimited(body.maxPasswordAttempts, 3);
    const requireGeoMatch = flag(body.requireGeoMatch);
    const autoBurnOnSuspicious = flag(body.autoBurnOnSuspicious);
    const require2FA = flag(body.require2FA);

    const invalid = validateCreatePayload({ encryptedData, iv, salt, expiresIn, authTag, kdf: body.kdf });
    if (invalid) {
      return c.json({ error: invalid.error }, invalid.status);
    }
    const envelope = await checkRequestEnvelope(c, body.envelope);
    if (envelope.body) return c.json(envelope.body, envelope.status);
    const overLimit = (await chargeAppToken(c)) || (await chargeStorage(c, 'text', encryptedData.length));
    if (overLimit) return overLimit;

    // Generate unique token and creator token
    const token = nanoid(32);
    const creatorToken = nanoid(32);
    const createdAt = Date.now();
    // expiresIn is in seconds, convert to milliseconds
    const expiresAt = createdAt + (Number(expiresIn || DEFAULT_EXPIRY_SECONDS) * 1000);
    const authHash = authTag ? await sha256hex(authTag) : null;

    // Get creator's country from CF headers (for geo-matching)
    const { country: creatorCountry } = readCountry(c);
    if (requireGeoMatch && !creatorCountry) {
      return c.json({
        error: 'Your country could not be determined, so a country restriction cannot be applied. Turn it off or try again without a VPN/Tor.',
        code: 'GEO_UNAVAILABLE'
      }, 400);
    }

    // Generate TOTP secret if 2FA is required
    const twoFactor = startTwoFactor(c, token, require2FA);
    if (twoFactor.response) return twoFactor.response;
    const { totpSecret, totpUri } = twoFactor;

    // Handle custom slug if provided
    const slugResult = await resolveCustomSlug(c.env.DB, customSlug, !!authTag);
    if (slugResult.error) {
      return c.json({ error: slugResult.error, code: slugResult.code }, slugResult.status);
    }
    const finalSlug = slugResult.slug;

    // Store in D1 with security options. Two requests can pass the slug-availability check at the same
    // time; the UNIQUE index decides, so answer 409 (not 500) to the loser.
    try {
      await c.env.DB.prepare(
        `INSERT INTO messages (
          token, encrypted_data, iv, salt, created_at, expires_at, accessed, custom_slug,
          creator_token, max_views, view_count, max_password_attempts, password_attempts,
          require_geo_match, creator_country, auto_burn_suspicious, require_2fa, totp_secret, auth_hash, envelope, kdf
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        token, encryptedData, iv, salt, createdAt, expiresAt, finalSlug,
        await hashCreatorToken(creatorToken), maxViews, maxPasswordAttempts, requireGeoMatch, 
        creatorCountry, autoBurnOnSuspicious, require2FA, await sealSecret(c.env, totpSecret, token), authHash, envelope.value, body.kdf ?? 1
      ).run();
    } catch (err) {
      if (/UNIQUE/i.test(String(err?.message))) {
        return c.json({ error: 'This custom URL is already taken' }, 409);
      }
      throw err;
    }

    // Log creation event
    await c.env.DB.prepare(
      `INSERT INTO audit_logs (message_id, event_type, country, success, metadata)
       VALUES (?, 'created', ?, 1, ?)`
    ).bind(
      token, 
      creatorCountry,
      JSON.stringify({ maxViews, maxPasswordAttempts, requireGeoMatch, autoBurnOnSuspicious })
    ).run();

    // Increment stats
    await incrementStat(c.env.DB, 'messages_created');

    // Use FRONTEND_URL from environment or fallback to request origin
    const frontendUrl = c.env.FRONTEND_URL || new URL(c.req.url).origin;

    // Both custom slugs and tokens use /m/ prefix
    const urlPath = `/m/${finalSlug || token}`;

    const response = {
      success: true,
      token,
      creatorToken,
      slug: finalSlug,
      url: `${frontendUrl}${urlPath}`
    };

    // Include TOTP info if 2FA is enabled — QR code generated client-side from the URI
    if (require2FA && totpUri) {
      response.totp = {
        secret: totpSecret,
        uri: totpUri
      };
    }

    return c.json(response, 201);
  } catch (error) {
    console.error('Error creating message:', error);
    return c.json({ error: 'Failed to create message' }, 500);
  }
});

/** Validate a group-create request. Returns { status, body } to send back, or null when it is fine. */
function validateGroupPayload({ encryptedData, iv, salt, expiresIn, authTag, recipientCount, maxViews }) {
  const reject = (status, error, code) => ({ status, body: code ? { error, code } : { error } });
  // Same rules as a single message; the ciphertext is stored once per recipient, so the size limit matters more here
  if (typeof encryptedData !== 'string' || !encryptedData || !iv || !salt) return reject(400, 'Missing required fields');
  if (!validIvOrSalt(iv) || !validIvOrSalt(salt)) return reject(400, 'iv and salt must be 16 bytes (24 base64 characters)');
  if (encryptedData.length > MAX_ENCRYPTED_CHARS) return reject(413, 'Message too large');
  if (!Number.isInteger(recipientCount) || recipientCount < 1 || recipientCount > 100) {
    return reject(400, 'Recipient count must be a whole number between 1 and 100');
  }
  if (authTag !== undefined && authTag !== null && (typeof authTag !== 'string' || authTag.length < 32 || authTag.length > 128)) {
    return reject(400, 'Invalid auth tag');
  }
  if (encryptedData.length * recipientCount > MAX_GROUP_TOTAL_CHARS) {
    return reject(413, 'Message too large for this many recipients', 'GROUP_TOO_LARGE');
  }
  if (maxViews !== null && (!Number.isInteger(maxViews) || maxViews < 1 || maxViews > 100)) {
    return reject(400, 'maxViews must be a whole number between 1 and 100');
  }
  if (expiresIn !== undefined && expiresIn !== null &&
      (!Number.isFinite(Number(expiresIn)) || Number(expiresIn) <= 0 || Number(expiresIn) > MAX_EXPIRY_SECONDS)) {
    return reject(400, 'expiresIn must be between 1 second and 30 days');
  }
  return null;
}

// Create group message (1-to-many)
app.post('/group', rateLimitMiddleware(5, 60), async (c) => {
  try {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return c.json({ error: 'Request body must be a JSON object' }, 400);
    }
    const { encryptedData, iv, salt, expiresIn, authTag } = body;
    const recipientCount = body.recipientCount === undefined ? 1 : body.recipientCount;
    const maxViews = body.maxViews === undefined ? null : body.maxViews;
    const burnOnFirstView = flag(body.burnOnFirstView) === 1;

    if (!validKdf(body.kdf)) return c.json({ error: 'Invalid kdf' }, 400);
    const invalid = validateGroupPayload({ encryptedData, iv, salt, expiresIn, authTag, recipientCount, maxViews });
    if (invalid) return c.json(invalid.body, invalid.status);
    // every link of the group carries the same envelope
    const envelope = await checkRequestEnvelope(c, body.envelope);
    if (envelope.body) return c.json(envelope.body, envelope.status);

    const overLimit = (await chargeAppToken(c)) || (await chargeStorage(c, 'text', encryptedData.length * recipientCount));
    if (overLimit) return overLimit;

    // Create group message with multiple links
    const groupData = await createGroupMessage(
      c.env.DB,
      { encryptedData, iv, salt, expiresIn: expiresIn ? Number(expiresIn) : null, authHash: authTag ? await sha256hex(authTag) : null, envelope: envelope.value, kdf: body.kdf ?? 1 },
      { recipientCount, maxViews, burnOnFirstView }
    );

    // Increment stats for group message creation
    await incrementStat(c.env.DB, 'messages_created');

    // Use FRONTEND_URL from environment or fallback to request origin
    const frontendUrl = c.env.FRONTEND_URL || new URL(c.req.url).origin;

    // Generate URLs for all recipient links
    const recipientUrls = groupData.links.map(link => ({
      recipientIndex: link.recipientIndex,
      token: link.token,
      url: `${frontendUrl}/m/${link.token}`
    }));

    return c.json({
      success: true,
      groupId: groupData.groupId,
      recipientCount: groupData.recipientCount,
      links: recipientUrls,
      expiresAt: groupData.expiresAt,
      burnOnFirstView: groupData.burnOnFirstView,
      maxViews: groupData.maxViews
    }, 201);
  } catch (error) {
    console.error('Error creating group message:', error);
    return c.json({ error: 'Failed to create group message' }, 500);
  }
});

// Public metadata needed to start decryption (no ciphertext): salt for key derivation,
// expiry, and which protections apply. Never reveals secrets or the auth hash.
// Rate limited per client: a link is looked up once per page view, and probing random identifiers must not be quick
app.get('/:identifier/meta', rateLimitMiddleware(60, 60), async (c) => {
  try {
    const identifier = c.req.param('identifier');
    const result = await getMessageByIdentifier(c.env.DB, identifier, { includeSecrets: true });
    if (!result) {
      return (await overGuessBudget(c, 'miss', 30, 600)) || c.json({ error: 'Message not found or already accessed' }, 404);
    }
    if (result.expires_at && Date.now() > result.expires_at) {
      await deleteExpiredMessage(c.env.DB, c.env.MEDIA_BUCKET, identifier, result);
      return c.json({ error: 'Message has expired' }, 410);
    }
    // A message whose views are used up is destroyed: the ciphertext is never released again (same rule as the
    // claim below), so the link must stop looking alive even before the reader's browser deletes the row
    if (result.max_views >= 0 && result.view_count >= (result.max_views || 1)) {
      return c.json({ error: 'This message has already been viewed and is destroyed.', code: 'ALREADY_VIEWED' }, 410);
    }
    const look = await envelopeLook(c, result.envelope);
    return c.json({
      salt: result.salt,
      kdf: result.kdf ?? 1,
      expiresAt: result.expires_at,
      createdAt: result.created_at,
      totpRequired: result.require_2fa === 1,
      authRequired: !!result.auth_hash,
      geoRestricted: result.require_geo_match === 1,
      autoBurn: result.auto_burn_suspicious === 1,
      envelope: look.code,
      sealPath: look.sealPath,
      // Only an envelope shows it (a paper clip and a count on the closed envelope); names and sizes stay inside the encrypted letter
      attachments: result.envelope ? parseFileList(result.media_files).length : 0
    });
  } catch (error) {
    console.error('Error retrieving message metadata:', error);
    return c.json({ error: 'Failed to retrieve message' }, 500);
  }
});

// Get and delete message (one-time access) - supports both token and custom slug
app.get('/:identifier', async (c) => {
  try {
    const identifier = c.req.param('identifier');

    if (!identifier) {
      return c.json({ error: 'Invalid identifier' }, 400);
    }

    // Retrieve message without marking as accessed yet
    const result = await getMessageByIdentifier(c.env.DB, identifier, { includeSecrets: true });

    if (!result) {
      // Message either doesn't exist or was already accessed. Many misses from one address is slug guessing.
      return (await overGuessBudget(c, 'miss', 30, 600)) || c.json({ error: 'Message not found or already accessed' }, 404);
    }

    // Check expiration
    if (result.expires_at && Date.now() > result.expires_at) {
      // Delete expired message and media files
      await deleteExpiredMessage(c.env.DB, c.env.MEDIA_BUCKET, identifier, result);
      return c.json({ error: 'Message has expired' }, 410);
    }

    // Auto-burn messages: country and Tor are checked before anything else
    const restricted = await restrictFirst(c, result);
    if (restricted) return restricted;

    // 2FA-protected: only reveal ciphertext to callers holding a valid TOTP proof
    if (result.require_2fa === 1) {
      const proof = c.req.header('X-TOTP-Proof');
      if (!verifyTotpProof(proof, await openSecret(c.env, result.totp_secret, result.token), identifier)) {
        return c.json({
          totpRequired: true,
          expiresAt: result.expires_at,
          createdAt: result.created_at
        });
      }
    }

    // Password proof (server-enforced): wrong tags count toward max_password_attempts
    // Country restriction, only after the proof (and before anything is released): see restrictAfterProof
    const refused = (await enforceAuthTag(c, result)) || (await restrictAfterProof(c, result));
    if (refused) return refused;

    // Atomically claim a view. Once max_views is used up the ciphertext is never released
    // again, so link scanners/unfurlers cannot silently re-fetch it. The password-attempt budget is part of
    // the same statement: a burst of parallel guesses can all pass the check above before any wrong guess is
    // counted, and the right one must not slip through after the budget is spent.
    const claimed = await c.env.DB.prepare(
      `UPDATE messages SET view_count = view_count + 1
       WHERE token = ? AND accessed = 0
         AND (max_views < 0 OR view_count < COALESCE(NULLIF(max_views, 0), 1))
         AND (max_password_attempts < 0 OR password_attempts < COALESCE(NULLIF(max_password_attempts, 0), 3))
       RETURNING token, view_count, max_views`
    ).bind(result.token).first();
    // A group link also needs one of the group's views
    if (!claimed || (result.group_id && !(await claimGroupView(c.env.DB, result.group_id, result.token)))) {
      // the reader who used the views up may still be downloading: the files get the usual grace period
      if (await retireMessage(c.env.DB, result)) {
        await emitWebhookEvent(c, result.user_id, 'message.burned', { message_id: result.token, reason: 'views_exhausted' });
      }
      return c.json({ error: 'This message has already been viewed and is destroyed.', code: 'ALREADY_VIEWED' }, 410);
    }

    await bumpTeamStat(c.env.DB, result.team_id, 'messages_viewed');

    // How many views remain after this one (null = unlimited). The client burns only when 0.
    const viewsRemaining = claimed.max_views < 0
      ? null
      : Math.max(0, (claimed.max_views || 1) - claimed.view_count);
    await emitWebhookEvent(c, result.user_id, 'message.viewed', {
      message_id: result.token, view_count: claimed.view_count, views_remaining: viewsRemaining
    });

    // Return message data for decryption attempt
    const response = {
      viewsRemaining,
      encryptedData: result.encrypted_data,
      iv: result.iv,
      salt: result.salt,
      mediaFiles: parseFileList(result.media_files),
      createdAt: result.created_at,
      expiresAt: result.expires_at,
      totpRequired: result.require_2fa === 1
    };

    return c.json(response);
  } catch (error) {
    console.error('Error retrieving message:', error);
    return c.json({ error: 'Failed to retrieve message' }, 500);
  }
});

// Too many 2FA guesses across all IPs: destroy the message and tell the integrator's webhook
async function burnForTotpGuesses(c, identifier, result) {
  if (await deleteExpiredMessage(c.env.DB, c.env.MEDIA_BUCKET, identifier, result)) {
    await emitWebhookEvent(c, result.user_id, 'message.burned', { message_id: result.token, reason: 'totp_attempts' });
  }
  return c.json({ error: 'Too many 2FA attempts. The message has been destroyed.', code: 'BURNED_2FA' }, 410);
}

// A wrong (or already used) 2FA code
async function rejectTotpGuess(c, result) {
  const suspicious = await recordFailure(c, result, 'totp');
  return suspicious || c.json({ error: 'Invalid or expired code. Please try again.' }, 401);
}

/**
 * Count one 2FA guess, before the code is looked at. Returns a Response when no guess is left, else null.
 * Random-token links are destroyed after 10 guesses in all. A custom URL can be found by strangers, so its
 * message is only locked for a while.
 */
async function spendTotpGuess(c, identifier, result) {
  const slow = () => c.json({ error: 'Too many attempts. Please try again later.' }, 429);
  // per address (an IPv6 /64 counts as one), counted atomically
  if (await overBudget(c.env, `totp:${result.token}:${rateLimitIp(c.req)}`, 5, 300)) return slow();
  if (result.custom_slug) {
    return (await overBudget(c.env, `totp:${result.token}`, 20, 3600)) ? slow() : null;
  }
  const counted = await c.env.DB.prepare(
    `UPDATE messages SET totp_attempts = totp_attempts + 1
     WHERE token = ? AND accessed = 0 RETURNING totp_attempts`
  ).bind(result.token).first();
  return counted && counted.totp_attempts > 10 ? burnForTotpGuesses(c, identifier, result) : null;
}

// Verify TOTP code for 2FA-protected messages
app.post('/:identifier/verify-totp', async (c) => {
  try {
    const identifier = c.req.param('identifier');
    const { code } = await c.req.json();

    if (!identifier || !code) {
      return c.json({ error: 'Identifier and code are required' }, 400);
    }

    // Validate code format (6 digits)
    if (!/^\d{6}$/.test(code)) {
      return c.json({ error: 'Invalid code format. Must be 6 digits.' }, 400);
    }

    // Retrieve message
    const result = await getMessageByIdentifier(c.env.DB, identifier, { includeSecrets: true });

    if (!result) {
      return c.json({ error: 'Message not found' }, 404);
    }

    // Check if 2FA is required
    if (!result.require_2fa || !result.totp_secret) {
      return c.json({ error: 'This message does not require 2FA' }, 400);
    }

    // Auto-burn messages: a caller from outside destroys it before any code is looked at
    const restricted = await restrictFirst(c, result);
    if (restricted) return restricted;

    const spent = await spendTotpGuess(c, identifier, result);
    if (spent) return spent;

    // Verify TOTP code, one window of drift either way (±30s). A code works once: its time step is remembered
    const totpSecret = await openSecret(c.env, result.totp_secret, result.token);
    const step = matchTOTPStep(code, totpSecret, 1);
    if (step === null) return rejectTotpGuess(c, result);
    // a right code from the wrong country is turned away before it is marked as used
    const elsewhere = await restrictAfterProof(c, result);
    if (elsewhere) return elsewhere;
    const fresh = await c.env.DB.prepare(
      `UPDATE messages SET totp_last_step = ?1 WHERE token = ?2 AND (totp_last_step IS NULL OR totp_last_step < ?1) RETURNING token`
    ).bind(step, result.token).first();
    if (!fresh) return rejectTotpGuess(c, result);

    return c.json({
      success: true,
      message: 'TOTP verified successfully',
      proof: createTotpProof(totpSecret, identifier)
    });
  } catch (error) {
    console.error('Error verifying TOTP:', error);
    return c.json({ error: 'Failed to verify TOTP code' }, 500);
  }
});

// Delete message after successful decryption (called by frontend)
// Optionally accepts X-Creator-Token for creator-initiated early burns.
// Recipient burns after decryption must present the password-derived X-Auth-Tag (and TOTP proof if 2FA).
app.delete('/:identifier', async (c) => {
  try {
    const identifier = c.req.param('identifier');

    if (!identifier) {
      return c.json({ error: 'Invalid identifier' }, 400);
    }

    const denied = await authorizeBurn(c, identifier);
    if (denied) return denied;

    // An expired message is already gone: its files do not get the grace period a reader's burn gives them
    const stored = await getMessageByIdentifier(c.env.DB, identifier);
    if (stored?.expires_at && Date.now() > stored.expires_at) {
      await deleteExpiredMessage(c.env.DB, c.env.MEDIA_BUCKET, identifier, stored);
      return c.json({ error: 'Message has expired' }, 410);
    }

    // Atomically mark as accessed and get message to prevent race condition
    const result = await deleteMessageByIdentifier(c.env.DB, identifier);

    if (!result) {
      // Message either doesn't exist or was already deleted
      return c.json({ error: 'Message not found or already deleted' }, 404);
    }

    // A group link burned without ever being opened counts towards the group's rule (an opened one already did, on GET)
    if (result.group_id && !result.view_count) {
      // Increment group access count and check if all should burn
      const shouldBurnAll = await incrementGroupAccess(c.env.DB, result.group_id);
      
      if (shouldBurnAll) {
        // All messages in the group were already deleted by incrementGroupAccess
        console.log('Group message burned:', { groupId: result.group_id, burnOnFirstView: true });
        
        // Increment stats for all burned messages
        await incrementStat(c.env.DB, 'messages_burned');
        
        return c.json({ 
          success: true, 
          groupBurned: true,
          groupId: result.group_id
        });
      }
    }

    // Delete individual message from database using token
    await c.env.DB.prepare(`DELETE FROM messages WHERE token = ?`).bind(result.token).run();

    // Increment stats
    await incrementStat(c.env.DB, 'messages_burned');
    await bumpTeamStat(c.env.DB, result.team_id, 'messages_burned');
    await emitWebhookEvent(c, result.user_id, 'message.burned', { message_id: result.token, reason: 'deleted' });

    const markedMediaCount = await markMediaForCleanup(c.env.DB, result.media_files, result.auth_hash);

    // never the token or the custom URL: logs are kept, and either one is the link
    console.log('Message deleted:', { markedMediaCount });
    return c.json({ success: true, markedMedia: markedMediaCount });
  } catch (error) {
    console.error('Error deleting message:', error);
    return c.json({ error: 'Failed to delete message' }, 500);
  }
});

/**
 * Decide whether the caller may burn a message. Returns an error Response, or null when allowed.
 * Creators prove themselves with X-Creator-Token; everyone else needs the TOTP proof (if 2FA) and auth tag.
 */
async function authorizeBurn(c, identifier) {
  // If a creator token is provided, verify it before allowing deletion.
  // This supports creator-initiated early burns. If not provided, allow
  // the normal self-destruct flow (recipient burns after decryption).
  const creatorToken = c.req.header('X-Creator-Token');
  if (creatorToken) {
    const message = await c.env.DB.prepare(
      `SELECT creator_token FROM messages WHERE token = ? OR custom_slug = ?`
    ).bind(identifier, identifier).first();

    if (!message) {
      return c.json({ error: 'Message not found or already deleted' }, 404);
    }
    if (!(await matchesCreatorToken(message.creator_token, creatorToken)).ok) {
      return c.json({ error: 'Invalid creator token', code: 'INVALID_CREATOR_TOKEN' }, 403);
    }
    return null;
  }

  // 2FA-protected messages can only be burned by the creator or with a valid TOTP proof
  const protectedMsg = await getMessageByIdentifier(c.env.DB, identifier, { includeSecrets: true });
  if (!protectedMsg) return null;

  const restricted = await restrictFirst(c, protectedMsg);
  if (restricted) return restricted;
  if (protectedMsg.require_2fa === 1 &&
      !verifyTotpProof(c.req.header('X-TOTP-Proof'), await openSecret(c.env, protectedMsg.totp_secret, protectedMsg.token), identifier)) {
    return c.json({ error: 'TOTP verification required', code: 'TOTP_REQUIRED' }, 403);
  }
  // Burning without being the creator requires proof of the password (auth tag),
  // so holders of only the link cannot destroy the message.
  return (await enforceAuthTag(c, protectedMsg)) || restrictAfterProof(c, protectedMsg);
}

export default app;
