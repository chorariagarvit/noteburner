-- Festive seasons shown on the site (a Santa hat and snow now; lamps and colours later): when each one starts
-- and ends, so the dates can be changed with one SQL line and no deploy.
--
-- One row per occurrence, so next year's dates can wait in the table. Both days are INCLUSIVE and are calendar
-- days in the visitor's own time zone. `enabled = 0` switches a season off at once. The season names are the
-- ones the frontend has a look for (frontend/src/festive); the checks reject a typo when you edit the table.
--
-- Change a date:   UPDATE festival_seasons SET ends_on = '2027-03-23', updated_at = datetime('now') WHERE season = 'holi' AND starts_on = '2027-03-14';
-- Switch one off:  UPDATE festival_seasons SET enabled = 0, updated_at = datetime('now') WHERE season = 'christmas';
CREATE TABLE IF NOT EXISTS festival_seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season TEXT NOT NULL CHECK (season IN ('christmas', 'holi', 'diwali')),
  starts_on TEXT NOT NULL CHECK (starts_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ends_on TEXT NOT NULL CHECK (ends_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (ends_on >= starts_on)
);

CREATE INDEX IF NOT EXISTS idx_festival_seasons_dates ON festival_seasons(ends_on, starts_on);

INSERT INTO festival_seasons (season, starts_on, ends_on, note) VALUES
  ('christmas', '2026-12-07', '2027-01-10', 'Santa hat and snow'),
  ('holi',      '2027-03-14', '2027-03-22', 'One week before Holika Dahan (21 Mar) until Dhuleti (22 Mar)'),
  ('diwali',    '2027-10-14', '2027-11-03', '15 days before Diwali (29 Oct) until Labh Pancham (3 Nov)');
