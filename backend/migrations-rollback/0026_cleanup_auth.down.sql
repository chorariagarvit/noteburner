ALTER TABLE media_cleanup DROP COLUMN auth_hash;
DELETE FROM d1_migrations WHERE name = '0026_cleanup_auth.sql';
