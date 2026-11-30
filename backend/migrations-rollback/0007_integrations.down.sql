-- Undo 0007: API keys and webhooks are removed (run 0015's rollback first).
DROP INDEX IF EXISTS idx_messages_user_id;
DROP INDEX IF EXISTS idx_messages_created_via;
ALTER TABLE messages DROP COLUMN user_id;
ALTER TABLE messages DROP COLUMN created_via;
DROP TABLE IF EXISTS webhooks;
DROP TABLE IF EXISTS api_keys;
-- Forget that 0007 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0007_integrations.sql';
