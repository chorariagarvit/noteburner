-- Undo 0003: removes the incorrect-attempts counter from messages.
ALTER TABLE messages DROP COLUMN incorrect_attempts;
-- Forget that 0003 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0003_add_incorrect_attempts.sql';
