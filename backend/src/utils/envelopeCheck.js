import { parseEnvelope, ownSealId } from './envelope.js';

/**
 * The envelope a request asks for, checked the same way by every route that creates a message (the public endpoint, group
 * messages and the API v1): the design code must be on the allow-lists, and a user's own seal (`seal-<id>`) is only for the
 * account that made it. `userId` is who is asking (a signed-in session or an API key's owner), or null.
 * Returns `{ value }` (the accepted code, or null for no envelope) or `{ status, body }` to send back.
 */
export async function checkEnvelope(db, input, userId) {
  const parsed = parseEnvelope(input);
  if (parsed.error) return { status: 400, body: { error: parsed.error, code: 'INVALID_ENVELOPE' } };
  const sealId = ownSealId(parsed.value);
  if (sealId) {
    const mine = userId ? await db.prepare('SELECT hidden FROM user_seals WHERE id = ? AND user_id = ?').bind(sealId, userId).first() : null;
    if (!mine) {
      return { status: 403, body: { error: 'That seal is not yours, or it no longer exists. Sign in and choose it again.', code: 'SEAL_NOT_YOURS' } };
    }
    if (mine.hidden === 1) {
      return { status: 403, body: { error: 'That seal was reported by several people and is switched off. Delete it and upload a different one.', code: 'SEAL_HIDDEN' } };
    }
  }
  return { value: parsed.value };
}
