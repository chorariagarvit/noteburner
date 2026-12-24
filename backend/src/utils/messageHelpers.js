import { eachInOrder } from './sequence.js';
/**
 * Utility functions for message route operations
 */

// Explicit column list — intentionally excludes totp_secret to prevent accidental exposure
const MESSAGE_COLUMNS = `
  token, encrypted_data, iv, salt, expires_at, created_at, accessed,
  custom_slug, creator_token, max_views, view_count, max_password_attempts,
  require_2fa, require_geo_match, creator_country, auto_burn_suspicious,
  media_files, group_id, team_id, user_id, envelope, kdf
`;

/**
 * Get message by identifier (token or slug)
 * Always tries token lookup first, then falls back to slug — avoids misrouting
 * 32-char slugs that would previously be treated as tokens.
 * @param {Object} db - Database instance
 * @param {string} identifier - Token or custom slug
 * @returns {Promise<Object|null>} - Message object or null
 */
export async function getMessageByIdentifier(db, identifier, { includeSecrets = false } = {}) {
  // Secrets (TOTP secret, auth hash) are opt-in: only verification paths may read them
  const columns = includeSecrets ? `${MESSAGE_COLUMNS}, totp_secret, auth_hash, totp_attempts` : MESSAGE_COLUMNS;
  // Try token lookup first
  const byToken = await db.prepare(
    `SELECT ${columns} FROM messages WHERE token = ? AND accessed = 0`
  ).bind(identifier).first();

  if (byToken) return byToken;

  // Fall back to slug lookup
  return await db.prepare(
    `SELECT ${columns} FROM messages WHERE custom_slug = ? AND accessed = 0`
  ).bind(identifier).first();
}

/**
 * Delete message by identifier (atomically marks as accessed)
 * @param {Object} db - Database instance
 * @param {string} identifier - Token or custom slug
 * @returns {Promise<Object|null>} - Deleted message info or null
 */
export async function deleteMessageByIdentifier(db, identifier) {
  // Try token first
  const byToken = await db.prepare(
    `UPDATE messages SET accessed = 1 WHERE token = ? AND accessed = 0 RETURNING media_files, token, group_id, team_id, user_id, view_count, auth_hash`
  ).bind(identifier).first();

  if (byToken) return byToken;

  // Fall back to slug
  return await db.prepare(
    `UPDATE messages SET accessed = 1 WHERE custom_slug = ? AND accessed = 0 RETURNING media_files, token, group_id, team_id, user_id, view_count, auth_hash`
  ).bind(identifier).first();
}

/**
 * Delete expired message and its media files
 * @param {Object} db - Database instance
 * @param {Object} mediaBucket - R2 bucket instance
 * @param {string} identifier - Token or custom slug
 * @param {Object} message - Message object (must have token and media_files)
 * @returns {Promise<boolean>} true when this call deleted the row
 */
export async function deleteExpiredMessage(db, mediaBucket, identifier, message) {
  const deleted = await db.prepare(`DELETE FROM messages WHERE token = ?`).bind(message.token).run();

  const mediaFiles = parseFileList(message.media_files);
  if (mediaFiles.length > 0) {
    await Promise.allSettled(mediaFiles.map(fileId => mediaBucket.delete(fileId)));
  }
  // Did this call remove the row? (false when a concurrent request already did: no second "burned" event)
  return (deleted?.meta?.changes ?? 1) > 0;
}

/**
 * Remove a message whose views are used up. Its files are queued, not deleted: whoever opened it last may still
 * be downloading them. @returns {Promise<boolean>} true when this call removed the row
 */
export async function retireMessage(db, message) {
  const deleted = await db.prepare(`DELETE FROM messages WHERE token = ?`).bind(message.token).run();
  if ((deleted?.meta?.changes ?? 1) === 0) return false;
  await markMediaForCleanup(db, message.media_files, message.auth_hash);
  return true;
}

/**
 * DON'T delete media files immediately - allow grace period for large file downloads.
 * Track files in D1 for cleanup after 24 hours (avoids re-uploading large files to R2).
 * @returns {Promise<number>} number of files marked
 */
export async function markMediaForCleanup(db, mediaFilesJson, authHash = null) {
  const mediaFiles = parseFileList(mediaFilesJson);
  if (mediaFiles.length === 0) return 0;
  const deleteAfter = Date.now() + (24 * 60 * 60 * 1000); // 24 hours from now
  const markedAt = Date.now();
  let marked = 0;

  await eachInOrder(mediaFiles, async (fileId) => {
    try {
      // Insert into media_cleanup table (lightweight D1 operation)
      await db.prepare(
        `INSERT OR IGNORE INTO media_cleanup (file_id, delete_after, marked_at, auth_hash) VALUES (?, ?, ?, ?)`
      ).bind(fileId, deleteAfter, markedAt, authHash).run();
      marked++;
    } catch (err) {
      console.error('Failed to mark media file:', { fileId, error: err });
    }
  });
  return marked;
}

/** A message's stored list of file ids. One malformed row must never stop a burn or the hourly job. */
export function parseFileList(json) {
  try {
    const list = json ? JSON.parse(json) : [];
    return Array.isArray(list) ? list.filter((f) => typeof f === 'string') : [];
  } catch {
    return [];
  }
}
