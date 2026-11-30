-- Undo 0002 (stats): removes the stats counters.
DROP INDEX IF EXISTS idx_stats_metric_period_date;
DROP TABLE IF EXISTS stats;
-- Forget that 0002 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0002_add_stats.sql';
