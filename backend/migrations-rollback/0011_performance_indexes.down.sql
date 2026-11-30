-- Undo 0011: drops only the indexes 0011 created (idx_messages_expires_at and idx_messages_view_count already existed before it).
DROP INDEX IF EXISTS idx_team_messages_creator;
DROP INDEX IF EXISTS idx_password_resets_expires_used;
DROP INDEX IF EXISTS idx_sessions_expires_cleanup;
DROP INDEX IF EXISTS idx_team_stats_team_date;
DROP INDEX IF EXISTS idx_messages_accessed;
DROP INDEX IF EXISTS idx_team_messages_team_created;
-- Forget that 0011 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0011_performance_indexes.sql';
