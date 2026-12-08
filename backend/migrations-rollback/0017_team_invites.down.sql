-- Undo 0017: invitations go away; adding a team member goes back to being immediate.
DROP INDEX IF EXISTS idx_team_invites_email;
DROP INDEX IF EXISTS idx_team_invites_team;
DROP TABLE IF EXISTS team_invites;
-- Forget that 0017 was applied, so `wrangler d1 migrations apply` runs it again later
DELETE FROM d1_migrations WHERE name = '0017_team_invites.sql';
