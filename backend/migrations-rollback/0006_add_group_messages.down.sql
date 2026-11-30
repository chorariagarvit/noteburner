-- Undo 0006: group messages are removed.
DROP INDEX IF EXISTS idx_message_groups_expires_at;
DROP INDEX IF EXISTS idx_message_groups_group_id;
DROP TABLE IF EXISTS message_groups;
DROP INDEX IF EXISTS idx_messages_group_id;
ALTER TABLE messages DROP COLUMN group_id;
-- Forget that 0006 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0006_add_group_messages.sql';
