-- Sessions rotated out of one login share a family, so logging out ends all of them
ALTER TABLE sessions ADD COLUMN family_id TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions(family_id);
