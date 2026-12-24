ALTER TABLE messages DROP COLUMN kdf;
DELETE FROM d1_migrations WHERE name = '0027_message_kdf.sql';
