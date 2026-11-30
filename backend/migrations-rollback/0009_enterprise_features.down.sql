-- Undo 0009: teams, branding, compliance settings and team statistics are removed.
DROP INDEX IF EXISTS idx_messages_team;
ALTER TABLE messages DROP COLUMN team_id;
ALTER TABLE api_keys DROP COLUMN last_reset_at;
ALTER TABLE api_keys DROP COLUMN requests_month;
ALTER TABLE api_keys DROP COLUMN requests_today;
DROP TABLE IF EXISTS team_stats;
DROP TABLE IF EXISTS compliance_settings;
DROP TABLE IF EXISTS branding_config;
DROP TABLE IF EXISTS team_messages;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS teams;
-- Forget that 0009 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0009_enterprise_features.sql';
