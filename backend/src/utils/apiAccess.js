/**
 * Cutting off programmatic access.
 *
 * API keys and webhooks are separate credentials from a login session: signing a user out does not stop a key
 * (or a webhook that sends the user's message events to someone else's URL) that an intruder created while they
 * held a session. Recovery actions (password reset, "log out everywhere") therefore turn them off too.
 */

/** Deactivate every API key and webhook of a user. Returns how many of each were switched off. */
export async function revokeApiAccess(db, userId) {
  const keys = await db.prepare('UPDATE api_keys SET active = 0 WHERE user_id = ? AND active = 1').bind(userId).run();
  const hooks = await db.prepare('UPDATE webhooks SET active = 0 WHERE user_id = ? AND active = 1').bind(userId).run();
  return { keys: keys?.meta?.changes ?? 0, webhooks: hooks?.meta?.changes ?? 0 };
}

/** After a key is revoked: if the user has no active key left, nothing can manage their webhooks any more, so stop them. */
export async function stopWebhooksIfNoKeys(db, userId) {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND active = 1').bind(userId).first();
  if (n > 0) return 0;
  const hooks = await db.prepare('UPDATE webhooks SET active = 0 WHERE user_id = ? AND active = 1').bind(userId).run();
  return hooks?.meta?.changes ?? 0;
}
