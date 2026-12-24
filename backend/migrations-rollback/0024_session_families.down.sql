DROP INDEX IF EXISTS idx_sessions_family;
ALTER TABLE sessions DROP COLUMN family_id;
DELETE FROM d1_migrations WHERE name = '0024_session_families.sql';
