// Scheduled cleanup handler for cron jobs
// Processes at most 500 items per run to stay within Worker CPU/time limits
import { migrateLegacyCreatorTokens } from '../utils/creatorToken.js';
import { migrateLegacyTotpSecrets } from '../utils/secretBox.js';
import { cleanupExpiredGroups } from '../utils/groupMessages.js';
import { retryDueDeliveries } from '../utils/webhooks.js';
import { eachInOrder, chunksOf } from '../utils/sequence.js';
import { parseFileList } from '../utils/messageHelpers.js';

const BATCH_LIMIT = 500;
const R2_KEYS_PER_CALL = 1000;  // R2 accepts up to 1000 keys in one delete
const R2_KEYS_PER_RUN = 1000;   // total files one run will remove, however the messages are spread
// D1 allows at most 100 bound parameters per statement: delete in chunks well under that
const D1_CHUNK = 90;

const MAX_BATCHES = 10;
const EXPIRY_TIME_BUDGET_MS = 15_000;
const STALE_UPLOAD_MS = 24 * 3600 * 1000;

async function deleteIn(db, table, column, values) {
  await eachInOrder(chunksOf(values, D1_CHUNK), (chunk) =>
    db.prepare(`DELETE FROM ${table} WHERE ${column} IN (${chunk.map(() => '?').join(', ')})`)
      .bind(...chunk).run());
}

/** One batch of expired messages and their files. Returns true when a further batch is likely to find more. */
async function removeExpiredBatch(env, now) {
  // Find expired messages (bounded to BATCH_LIMIT, oldest first so none is starved)
  const messagesToDelete = await env.DB.prepare(
    `SELECT token, media_files FROM messages
     WHERE expires_at IS NOT NULL AND expires_at < ?
     ORDER BY expires_at
     LIMIT ?`
  ).bind(now, BATCH_LIMIT).all();
  const found = messagesToDelete.results || [];

  // Bound the R2 work too, not just the message count: a batch only takes as many messages as fit in the
  // key budget (always at least one), so one message with a huge file list cannot use up a whole run
  const batch = [];
  let keyCount = 0;
  for (const m of found) {
    const files = parseFileList(m.media_files);
    if (batch.length > 0 && keyCount + files.length > R2_KEYS_PER_RUN) break;
    batch.push({ token: m.token, files });
    keyCount += files.length;
  }
  if (batch.length === 0) return false;

  // R2 deletes many keys per call. A message's row is removed only once ALL its files are confirmed gone;
  // otherwise it stays and the next run tries again (its files would be unreachable once the row is gone)
  const failed = new Set();
  await eachInOrder(chunksOf(batch.flatMap((b) => b.files), R2_KEYS_PER_CALL), async (keys) => {
    try {
      await env.MEDIA_BUCKET.delete(keys);
    } catch (err) {
      console.error('R2 delete failed, will retry next run:', err.message);
      for (const key of keys) failed.add(key);
    }
  });
  const removable = batch.filter((b) => !b.files.some((f) => failed.has(f)));
  await deleteIn(env.DB, 'messages', 'token', removable.map((b) => b.token));
  // a failed delete would be found again at once: leave it to the next run
  return failed.size === 0 && (found.length === BATCH_LIMIT || batch.length < found.length);
}

/** Abort uploads nobody completed, so their parts stop taking storage. */
async function abortStaleUploads(env) {
  const { results } = await env.DB.prepare('SELECT file_id, upload_id FROM uploads WHERE created_at < ? LIMIT 100')
    .bind(Date.now() - STALE_UPLOAD_MS).all();
  await eachInOrder(results || [], async (upload) => {
    try {
      await env.MEDIA_BUCKET.resumeMultipartUpload(upload.file_id, upload.upload_id).abort();
    } catch (err) {
      // already completed or aborted by R2 itself: nothing is left to free
      console.warn('Abort of a stale upload failed:', err.message);
    }
    await env.DB.prepare('DELETE FROM uploads WHERE file_id = ?').bind(upload.file_id).run();
  });
  return (results || []).length;
}

export async function cleanupScheduled(env) {
  console.log('Running scheduled cleanup job...');

  try {
    const now = Date.now();
    const today = new Date().toISOString().split('T')[0];

    // Reset old daily stats
    await env.DB.prepare(
      `DELETE FROM stats WHERE period = 'today' AND date < ?`
    ).bind(today).run();

    // Reset old weekly stats
    const nowDate = new Date();
    const weekStart = new Date(nowDate);
    weekStart.setDate(nowDate.getDate() - nowDate.getDay());
    const weekDate = weekStart.toISOString().split('T')[0];
    await env.DB.prepare(
      `DELETE FROM stats WHERE period = 'this_week' AND date < ?`
    ).bind(weekDate).run();

    // 0. Team data retention: a team that turned on auto-delete has its messages expire once they are
    //    older than its retention period. They are only marked here; step 1 below removes them and
    //    their stored files the same way as any other expired message.
    await env.DB.prepare(
      `UPDATE messages SET expires_at = ?1
       WHERE accessed = 0 AND team_id IS NOT NULL AND (expires_at IS NULL OR expires_at > ?1)
         AND EXISTS (
           SELECT 1 FROM compliance_settings cs
           WHERE cs.team_id = messages.team_id AND cs.auto_delete_enabled = 1
             AND messages.created_at < ?1 - cs.data_retention_days * 86400000
         )`
    ).bind(now).run();

    // 1. Remove expired messages, batch after batch while there is time: one batch an hour would fall
    //    behind what can be created in an hour
    const startedAt = Date.now();
    let more = true;
    for (let round = 0; more && round < MAX_BATCHES && Date.now() - startedAt < EXPIRY_TIME_BUDGET_MS; round++) {
      more = await removeExpiredBatch(env, now);
    }

    // 2. Find media files marked for deletion (bounded per run)
    const mediaToDelete = await env.DB.prepare(
      `SELECT file_id FROM media_cleanup WHERE delete_after < ? ORDER BY delete_after LIMIT ?`
    ).bind(now, R2_KEYS_PER_RUN).all();

    const fileIds = (mediaToDelete.results || []).map(r => r.file_id);

    if (fileIds.length > 0) {
      const failed = new Set();
      try {
        await env.MEDIA_BUCKET.delete(fileIds);
      } catch (err) {
        console.error('R2 delete failed, will retry next run:', err.message);
        fileIds.forEach((id) => failed.add(id));
      }
      // Forget a file only once R2 has confirmed it is gone
      await deleteIn(env.DB, 'media_cleanup', 'file_id', fileIds.filter((id) => !failed.has(id)));
    }

    // 3. Housekeeping for tables that otherwise grow forever (each isolated so one failure
    //    doesn't stop the others)
    const nowIso = new Date().toISOString();
    const monthAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const housekeeping = [
      ['expired sessions', `DELETE FROM sessions WHERE expires_at < ?`, [nowIso]],
      ['used/expired password resets', `DELETE FROM password_resets WHERE used = 1 OR expires_at < ?`, [nowIso]],
      ['audit logs older than 30 days', `DELETE FROM audit_logs WHERE timestamp < datetime('now', '-30 days')`, []],
      // Signups nobody confirmed and nobody used: no login ever, owning no keys, teams or memberships
      ['unverified, unused accounts older than 7 days', `DELETE FROM users WHERE email_verified = 0 AND last_login_at IS NULL
        AND created_at < datetime('now', '-7 days')
        AND NOT EXISTS (SELECT 1 FROM api_keys k WHERE k.user_id = users.id)
        AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.user_id = users.id)
        AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.owner_id = users.id)`, []],
      ['expired and accepted team invitations', `DELETE FROM team_invites WHERE expires_at < ? OR (accepted_at IS NOT NULL AND accepted_at < ?)`, [Date.now() - 24 * 3600 * 1000, Date.now() - 30 * 24 * 3600 * 1000]],
      ['api keys of deleted accounts', `DELETE FROM api_keys WHERE user_id NOT IN (SELECT id FROM users)`, []],
      ['webhooks of deleted accounts', `DELETE FROM webhooks WHERE user_id NOT IN (SELECT id FROM users)`, []],
      ['old login attempts', `DELETE FROM login_attempts WHERE attempted_at < ?`, [monthAgo]],
      ['accessed messages', `DELETE FROM messages WHERE accessed = 1 AND created_at < ?`, [Date.now() - 7 * 24 * 3600 * 1000]],
    ];
    // Secrets stored before hashing/encryption existed are converted a batch at a time
    await eachInOrder([
      ['legacy creator tokens', () => migrateLegacyCreatorTokens(env.DB)],
      ['legacy TOTP secrets', () => migrateLegacyTotpSecrets(env)],
      ['webhook deliveries', () => retryDueDeliveries(env)],
      ['expired group records', () => cleanupExpiredGroups(env.DB)],
      ['abandoned uploads', () => abortStaleUploads(env)],
    ], async ([label, run]) => {
      try {
        const n = await run();
        if (n) console.log(`Cleanup step (${label}): ${n}`);
      } catch (err) {
        console.error(`Cleanup step failed (${label}):`, err.message);
      }
    });

    await eachInOrder(housekeeping, async ([label, sql, params]) => {
      try {
        await env.DB.prepare(sql).bind(...params).run();
      } catch (err) {
        console.error(`Cleanup step failed (${label}):`, err.message);
      }
    });

    console.log('Cleanup completed');
  } catch (error) {
    console.error('Scheduled cleanup error:', error);
  }
}
