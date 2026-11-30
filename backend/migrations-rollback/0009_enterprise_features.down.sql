-- Undo 0009: teams, branding, compliance settings and team statistics are removed.
-- The three usage columns 0009 added to api_keys are kept: SQLite cannot add last_reset_at back to a table that has rows
-- (non-constant default), so dropping them would make re-applying 0009 fail. They are harmless.
DROP INDEX IF EXISTS idx_messages_team;
ALTER TABLE messages DROP COLUMN team_id;
DROP TABLE IF EXISTS team_stats;
DROP TABLE IF EXISTS compliance_settings;
DROP TABLE IF EXISTS branding_config;
DROP TABLE IF EXISTS team_messages;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS teams;
-- Forget that 0009 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0009_enterprise_features.sql';
