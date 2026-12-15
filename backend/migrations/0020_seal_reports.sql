-- Reports of a user's own envelope seal (docs/ENVELOPE_DESIGN.md, "Your own seal").
-- A recipient can report a seal; when enough different people have, the seal is switched off (`hidden`): messages that
-- carry it show the flame, and it cannot be used for new messages. Only a keyed hash of the reporter's address is kept
-- (never the address), so one person reporting twice counts once.
ALTER TABLE user_seals ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS seal_reports (
  id TEXT PRIMARY KEY,
  seal_id TEXT NOT NULL,
  reporter TEXT NOT NULL,              -- keyed hash of the reporter's address
  reason TEXT,                         -- free text, at most 200 characters, optional
  created_at INTEGER NOT NULL,         -- ms since epoch
  UNIQUE (seal_id, reporter)
);

CREATE INDEX IF NOT EXISTS idx_seal_reports_seal ON seal_reports(seal_id);
