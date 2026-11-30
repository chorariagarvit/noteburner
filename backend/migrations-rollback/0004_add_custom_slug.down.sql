-- Undo 0004: custom URLs stop working (the slugs are removed).
DROP INDEX IF EXISTS idx_messages_slug_lookup;
DROP INDEX IF EXISTS idx_messages_custom_slug;
ALTER TABLE messages DROP COLUMN custom_slug;
-- Forget that 0004 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0004_add_custom_slug.sql';
