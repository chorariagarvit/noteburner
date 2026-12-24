-- Undo 0021: back to the table without 'independence' (its rows are removed first, the CHECK would reject them).
DELETE FROM festival_seasons WHERE season = 'independence';
CREATE TABLE festival_seasons_old (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season TEXT NOT NULL CHECK (season IN ('christmas', 'holi', 'diwali')),
  starts_on TEXT NOT NULL CHECK (starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ends_on TEXT NOT NULL CHECK (ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (ends_on >= starts_on)
);
INSERT INTO festival_seasons_old (id, season, starts_on, ends_on, enabled, note, updated_at)
  SELECT id, season, starts_on, ends_on, enabled, note, updated_at FROM festival_seasons;
DROP TABLE festival_seasons;
ALTER TABLE festival_seasons_old RENAME TO festival_seasons;
CREATE INDEX IF NOT EXISTS idx_festival_seasons_dates ON festival_seasons(ends_on, starts_on);
DELETE FROM d1_migrations WHERE name = '0021_festival_independence.sql';
