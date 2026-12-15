# Festive seasons

A Santa hat on the logo and the tab icon, and falling snow, during a season. The Holi and Diwali looks are planned (see ROADMAP.md).
All the drawing lives in this folder; the app needs one line, `<Festive />` in `frontend/src/App.jsx`.

## Where the dates come from

The database table `festival_seasons` (migration `0016`), read through `GET /api/seasons` (`backend/src/routes/seasons.js`).
The code keeps default dates in `season.js`, used until the server has answered and whenever it cannot be reached.
Both days of a season are inclusive and are calendar days in the visitor's own time zone.

How fresh is a change? The Worker remembers its answer for 10 minutes, a browser asks at most every 12 hours and
uses the answer from its next visit on, so expect a change within about half a day. The cost is one tiny request per
browser per 12 hours.

## Change a date or switch a season off (SQL, in the D1 console or `wrangler d1 execute noteburner-db --remote --command "..."`)

```sql
SELECT id, season, starts_on, ends_on, enabled, note FROM festival_seasons ORDER BY starts_on;

-- move the end of Holi 2027 by a day
UPDATE festival_seasons SET ends_on = '2027-03-23', updated_at = datetime('now') WHERE season = 'holi' AND starts_on = '2027-03-14';

-- switch a season off at once (1 switches it back on)
UPDATE festival_seasons SET enabled = 0, updated_at = datetime('now') WHERE season = 'christmas';

-- next year's Christmas
INSERT INTO festival_seasons (season, starts_on, ends_on, note) VALUES ('christmas', '2027-12-07', '2028-01-10', 'Santa hat and snow');
```

The table rejects a typo: dates must be `YYYY-MM-DD`, the end cannot be before the start, and the name must be
`christmas`, `holi` or `diwali`. A season whose look is not in this build yet (today: holi and diwali) is stored but not shown.
If the server's answer contains only unusable rows the browser ignores it; an empty list means "nothing is on".

## Preview

`?festive=on` (or `?festive=christmas`) in the address shows the look whatever the date; `?festive=off` hides it. Nothing is stored.

## Add a season

1. Add its name to `KNOWN_SEASONS` in `season.js` and to the `CHECK` in a new migration (SQLite cannot change a `CHECK`, so the migration recreates the table or adds a table swap).
2. Add its look in this folder (its CSS under a `.festive-<name>` selector; `FestiveLayer.jsx` adds that class to `<html>`).
3. Add its rows to `festival_seasons`, a test for the look in `e2e/festive.spec.js`, and keep the rules: CSS only, ignores clicks, hidden from assistive technology, still with reduced motion, few elements.

## The browser extension

The extension has the same look (a hat on the popup's logo and on the toolbar icon, and snow in the popup): `extension/festive.js` and `extension/festive.css`.
It keeps the same default dates and rules as `season.js` here, and a test (`extension/test/festive.test.js`) fails if the two drift apart:
when you add a season here, add it to `FESTIVE_KNOWN_SEASONS` there too. It reads the dates from the same `GET /api/seasons` (at most every 12 hours, remembered in `chrome.storage.local`),
and draws the hat onto the toolbar icon at run time. A change reaches users with the next extension release only if the season list or the look changes; a change of dates needs no release.

## Remove all of it

Delete this folder, the two lines for it in `frontend/src/App.jsx`, `e2e/festive.spec.js` and `frontend/test/season.test.js`,
and then the route (`backend/src/routes/seasons.js` and its line in `backend/src/index.js`), the OpenAPI entry for `/seasons`
(and its line in `scripts/openapi.test.mjs`), and the table: apply `backend/migrations-rollback/0016_festival_seasons.down.sql`.
