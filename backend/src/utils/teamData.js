import { eachInOrder, chunksOf } from './sequence.js';
import { parseFileList } from './messageHelpers.js';

/**
 * Delete a team and everything tied to it. CASCADE only covers members, branding and settings, so messages,
 * their audit logs and stored files are removed explicitly (in D1-safe chunks). A file the store would not
 * delete is queued for the hourly job before its message goes, so it is not forgotten.
 * @returns {Promise<number>} how many messages were deleted
 */
export async function purgeTeam(env, teamId) {
  const teamMessages = await env.DB.prepare('SELECT token, media_files FROM messages WHERE team_id = ?').bind(teamId).all();
  const rows = teamMessages.results || [];
  const tokens = rows.map((r) => r.token);
  const files = rows.flatMap((r) => parseFileList(r.media_files));

  const outcomes = await Promise.allSettled(files.map((id) => env.MEDIA_BUCKET.delete(id)));
  const failed = files.filter((_, i) => outcomes[i].status === 'rejected');
  const now = Date.now();
  await eachInOrder(failed, (id) => env.DB.prepare(
    'INSERT OR IGNORE INTO media_cleanup (file_id, delete_after, marked_at) VALUES (?, ?, ?)'
  ).bind(id, now, now).run());

  await eachInOrder(chunksOf(tokens, 90), async (chunk) => {
    const ph = chunk.map(() => '?').join(', ');
    await env.DB.prepare(`DELETE FROM audit_logs WHERE message_id IN (${ph})`).bind(...chunk).run();
    await env.DB.prepare(`DELETE FROM messages WHERE token IN (${ph})`).bind(...chunk).run();
  });
  await env.DB.prepare('DELETE FROM audit_logs WHERE team_id = ?').bind(teamId).run();
  await env.DB.prepare('DELETE FROM teams WHERE id = ?').bind(teamId).run();
  return tokens.length;
}
