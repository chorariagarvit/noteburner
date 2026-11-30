-- Undo 0008: the audit log and the per-message security options are removed (run 0013 and 0014's rollbacks first).
DROP INDEX IF EXISTS idx_messages_creator_token;
DROP INDEX IF EXISTS idx_messages_view_count;
DROP TABLE IF EXISTS audit_logs;
ALTER TABLE messages DROP COLUMN creator_token;
ALTER TABLE messages DROP COLUMN max_views;
ALTER TABLE messages DROP COLUMN view_count;
ALTER TABLE messages DROP COLUMN max_password_attempts;
ALTER TABLE messages DROP COLUMN password_attempts;
ALTER TABLE messages DROP COLUMN require_geo_match;
ALTER TABLE messages DROP COLUMN creator_country;
ALTER TABLE messages DROP COLUMN auto_burn_suspicious;
ALTER TABLE messages DROP COLUMN require_2fa;
ALTER TABLE messages DROP COLUMN totp_secret;
-- Forget that 0008 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0008_security_enhancements.sql';
