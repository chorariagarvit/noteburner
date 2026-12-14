-- Undo 0019: custom seals go away; a message that pointed at one shows the flame seal (the server already falls back).
DROP TABLE IF EXISTS user_seals;
-- Forget that 0019 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0019_user_seals.sql';
