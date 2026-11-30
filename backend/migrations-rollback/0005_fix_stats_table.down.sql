-- Undo 0005: 0005 only merged duplicate counters into one table, and the merge cannot be reversed, so there is nothing to undo
-- except the record that it ran.
-- Forget that 0005 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0005_fix_stats_table.sql';
