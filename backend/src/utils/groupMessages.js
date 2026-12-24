import { nanoid } from 'nanoid';
import { eachInOrder } from './sequence.js';
import { DEFAULT_EXPIRY_SECONDS } from './messageOptions.js';

/**
 * Create a group message with multiple recipient links
 * @param {Object} db - D1 database instance
 * @param {Object} messageData - Message data (encryptedData, iv, salt, etc.)
 * @param {Object} groupOptions - Group options (recipientCount, maxViews, burnOnFirstView)
 * @returns {Promise<Object>} - Group details with all recipient links
 */
export async function createGroupMessage(db, messageData, groupOptions) {
  const {
    encryptedData,
    iv,
    salt,
    expiresIn,
    authHash = null,
    envelope = null,
    recipientCount = 1,
    maxViews = null,
    burnOnFirstView = false
  } = { ...messageData, ...groupOptions };

  if (recipientCount < 1 || recipientCount > 100) {
    throw new Error('Recipient count must be between 1 and 100');
  }

  const groupId = nanoid(16);
  const createdAt = Date.now();
  // expiresIn is in seconds, convert to milliseconds
  const expiresAt = createdAt + ((expiresIn || DEFAULT_EXPIRY_SECONDS) * 1000);

  // Create group metadata
  await db.prepare(
    `INSERT INTO message_groups (group_id, created_at, total_links, accessed_count, max_views, burn_on_first_view, expires_at)
     VALUES (?, ?, ?, 0, ?, ?, ?)`
  ).bind(
    groupId,
    createdAt,
    recipientCount,
    maxViews,
    burnOnFirstView ? 1 : 0,
    expiresAt
  ).run();

  // Generate unique tokens for each recipient
  const recipientLinks = [];

  try {
    await eachInOrder(Array.from({ length: recipientCount }, (_, i) => i), async (i) => {
      const token = nanoid(32);

      // Create individual message with group_id reference
      await db.prepare(
        `INSERT INTO messages (token, encrypted_data, iv, salt, created_at, expires_at, accessed, group_id, auth_hash, envelope)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      ).bind(token, encryptedData, iv, salt, createdAt, expiresAt, groupId, authHash, envelope).run();

      recipientLinks.push({
        recipientIndex: i + 1,
        token
      });
    });
  } catch (err) {
    // Nobody holds links to a half-made group, so nothing would ever clean it up: remove it now
    await db.prepare('DELETE FROM messages WHERE group_id = ?').bind(groupId).run().catch(() => {});
    await db.prepare('DELETE FROM message_groups WHERE group_id = ?').bind(groupId).run().catch(() => {});
    throw err;
  }

  return {
    groupId,
    recipientCount,
    links: recipientLinks,
    expiresAt,
    burnOnFirstView,
    maxViews
  };
}

/**
 * Get group message info
 * @param {Object} db - D1 database instance
 * @param {string} groupId - Group ID
 * @returns {Promise<Object|null>} - Group info or null
 */
export async function getGroupInfo(db, groupId) {
  const result = await db.prepare(
    'SELECT * FROM message_groups WHERE group_id = ?'
  ).bind(groupId).first();

  return result;
}

/**
 * Increment group access count and check if all messages should burn
 * @param {Object} db - D1 database instance
 * @param {string} groupId - Group ID
 * @returns {Promise<boolean>} - True if all group messages should be deleted
 */
export async function incrementGroupAccess(db, groupId) {
  const group = await getGroupInfo(db, groupId);
  
  if (!group) {
    return false;
  }

  // Atomic increment (read-modify-write lost updates under concurrent burns)
  const updated = await db.prepare(
    'UPDATE message_groups SET accessed_count = accessed_count + 1 WHERE group_id = ? RETURNING accessed_count'
  ).bind(groupId).first();
  const newAccessCount = updated?.accessed_count ?? group.accessed_count + 1;

  // Check if we should burn all messages
  const shouldBurn = 
    group.burn_on_first_view === 1 || 
    (group.max_views && newAccessCount >= group.max_views);

  if (shouldBurn) await burnGroup(db, groupId);

  return shouldBurn;
}

/** Delete a group's links (all but `keepToken`, when given) and its record. */
async function burnGroup(db, groupId, keepToken = null) {
  await db.prepare('DELETE FROM messages WHERE group_id = ? AND token IS NOT ?').bind(groupId, keepToken).run();
  await db.prepare('DELETE FROM message_groups WHERE group_id = ?').bind(groupId).run();
}

/**
 * Take one of the group's views for the link `token`, which is about to be handed its content. The group rule
 * (burn on first view, or burn after `max_views` links) is enforced here, so it does not depend on the reader
 * sending a burn request afterwards. One statement, so recipients opening at the same moment cannot both take
 * the last view. The link that takes it keeps its own (used up) row for its reader to burn; the rest go now.
 * @returns {Promise<boolean>} false when the group has no view left to give, so nothing may be released
 */
export async function claimGroupView(db, groupId, token) {
  const group = await db.prepare(
    `UPDATE message_groups SET accessed_count = accessed_count + 1
     WHERE group_id = ?
       AND (CASE WHEN burn_on_first_view = 1 THEN accessed_count < 1
                 ELSE max_views IS NULL OR accessed_count < max_views END)
     RETURNING accessed_count, max_views, burn_on_first_view`
  ).bind(groupId).first();
  if (!group) return false;
  const last = group.burn_on_first_view === 1 || (group.max_views && group.accessed_count >= group.max_views);
  if (last) await burnGroup(db, groupId, token);
  return true;
}

/**
 * Cleanup expired group messages
 * @param {Object} db - D1 database instance
 * @returns {Promise<number>} - Number of groups cleaned up
 */
export async function cleanupExpiredGroups(db) {
  const now = Date.now();
  
  // Get expired groups
  const expiredGroups = await db.prepare(
    'SELECT group_id FROM message_groups WHERE expires_at IS NOT NULL AND expires_at <= ?'
  ).bind(now).all();

  if (!expiredGroups.results || expiredGroups.results.length === 0) {
    return 0;
  }

  // Delete messages for each expired group
  await eachInOrder(expiredGroups.results, (group) => db.prepare(
    'DELETE FROM messages WHERE group_id = ?'
  ).bind(group.group_id).run());

  // Delete expired group metadata
  const result = await db.prepare(
    'DELETE FROM message_groups WHERE expires_at IS NOT NULL AND expires_at <= ?'
  ).bind(now).run();

  return result.changes || 0;
}
