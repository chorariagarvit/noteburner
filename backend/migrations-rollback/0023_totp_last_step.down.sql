ALTER TABLE messages DROP COLUMN totp_last_step;
DELETE FROM d1_migrations WHERE name = '0023_totp_last_step.sql';
