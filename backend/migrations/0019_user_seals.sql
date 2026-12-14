-- A user's own envelope seal (docs/ENVELOPE_DESIGN.md, "Your own seal").
-- Only a traced outline is stored (a path in a 100 by 100 box, at most 8 KB of text): never the uploaded picture and never SVG markup.
-- One seal per account (user_id is unique); a message points at it with the code `seal-<id>`.
CREATE TABLE IF NOT EXISTS user_seals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  path_d TEXT NOT NULL,
  created_at INTEGER NOT NULL,         -- ms since epoch
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
