-- Undo 0020: reports are forgotten and every seal is switched on again.
DROP INDEX IF EXISTS idx_seal_reports_seal;
DROP TABLE IF EXISTS seal_reports;
ALTER TABLE user_seals DROP COLUMN hidden;
-- Forget that 0020 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0020_seal_reports.sql';
