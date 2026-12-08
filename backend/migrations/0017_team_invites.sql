-- Team invitations: adding someone to a team now needs their acceptance.
-- Only the SHA-256 of the invitation token is stored; the token itself goes to the invitee by email.
CREATE TABLE IF NOT EXISTS team_invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL,
  email TEXT NOT NULL,                 -- lower-case address the invitation was sent to
  role TEXT NOT NULL CHECK (role IN ('viewer', 'member', 'admin')),
  invited_by TEXT NOT NULL,            -- user id of the admin who sent it
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,         -- ms since epoch
  expires_at INTEGER NOT NULL,         -- ms since epoch
  accepted_at INTEGER,                 -- set once accepted (kept briefly for the audit trail)
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_team_invites_team ON team_invites(team_id);
CREATE INDEX IF NOT EXISTS idx_team_invites_email ON team_invites(email);
