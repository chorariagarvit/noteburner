-- Undo 0002 (media cleanup): removes the queue of files to delete. Files still listed in it stay in R2 until removed by hand.
DROP INDEX IF EXISTS idx_delete_after;
DROP TABLE IF EXISTS media_cleanup;
-- Forget that 0002 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0002_create_media_cleanup_table.sql';
