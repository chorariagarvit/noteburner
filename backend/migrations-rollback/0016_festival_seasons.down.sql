-- Undo 0016: the festive season dates go back to the defaults in the frontend code.
DROP INDEX IF EXISTS idx_festival_seasons_dates;
DROP TABLE IF EXISTS festival_seasons;
-- Forget that 0016 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0016_festival_seasons.sql';
