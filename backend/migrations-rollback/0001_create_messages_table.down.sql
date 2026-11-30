-- Undo 0001: removes the messages table. THIS DELETES EVERY STORED MESSAGE (restore with D1 Time Travel if that is not what you want).
DROP INDEX IF EXISTS idx_messages_expires_at;
DROP INDEX IF EXISTS idx_messages_token;
DROP TABLE IF EXISTS messages;
-- Forget that 0001 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0001_create_messages_table.sql';
