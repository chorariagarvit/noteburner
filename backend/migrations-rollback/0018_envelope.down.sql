-- Undo 0018: messages go back to having no envelope (the look is lost, the messages stay readable).
ALTER TABLE messages DROP COLUMN envelope;
-- Forget that 0018 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0018_envelope.sql';
