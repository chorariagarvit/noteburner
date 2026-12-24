-- Christmas (7 Dec to 10 Jan) and Independence Day of India (13 to 15 Aug) are now rules in the code
-- (frontend/src/festive/season.js and extension/festive.js). They come back every year with no rows.
-- This table keeps the lunar seasons (Holi, Diwali) and the switch-off rows: a row with enabled = 0 for the same
-- season whose dates overlap a rule's dates switches that year's rule off.
-- The table is rebuilt so the season names allow 'independence' (SQLite cannot change a CHECK in place).
CREATE TABLE festival_seasons_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season TEXT NOT NULL CHECK (season IN ('christmas', 'holi', 'diwali', 'independence')),
  starts_on TEXT NOT NULL CHECK (starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ends_on TEXT NOT NULL CHECK (ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (ends_on >= starts_on)
);

INSERT INTO festival_seasons_new (id, season, starts_on, ends_on, enabled, note, updated_at)
  SELECT id, season, starts_on, ends_on, enabled, note, updated_at FROM festival_seasons;

DROP TABLE festival_seasons;
ALTER TABLE festival_seasons_new RENAME TO festival_seasons;
CREATE INDEX IF NOT EXISTS idx_festival_seasons_dates ON festival_seasons(ends_on, starts_on);
