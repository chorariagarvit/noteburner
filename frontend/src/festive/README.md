# Festive seasons

Two looks, one season each year, by rule:

- **Christmas** (7 Dec to 10 Jan): a Santa hat on the logo and the tab icon, and falling snow.
- **Independence Day of India** (13 to 15 Aug): the season is on, but no look is drawn yet, and no snow. The national flag is never reproduced in the look (its emblem and proportions must stay exact).

The Holi and Diwali looks are planned (see ROADMAP.md). All the drawing lives in this folder; the app needs one line,
`<Festive />` in `frontend/src/App.jsx`.

## Where the dates come from

- **The fixed seasons are rules in `season.js`** (`RULES`): Christmas from 12-07 to 01-10 and Independence Day from 08-13 to 08-15,
  every year, with no database rows. They work offline too.
- **Lunar seasons (Holi, Diwali) are rows** in the table `festival_seasons` (migrations `0016` and `0021`), read through
  `GET /api/seasons` (`backend/src/routes/seasons.js`). A row for a season without a look in this build is stored but not shown.
- **Switch-offs are rows too:** a row with `enabled = 0` for Christmas or Independence Day switches that season off for the
  occurrence its dates overlap. Next year is not affected.

Both days of a season are inclusive and are calendar days in the visitor's own time zone.

How fresh is a change? The Worker remembers its answer for 10 minutes, a browser asks at most every 12 hours and
uses the answer from its next visit on, so expect a change within about half a day. The cost is one tiny request per
browser per 12 hours.

## Change a date or switch a season off (SQL, in the D1 console or `wrangler d1 execute noteburner-db --remote --command "..."`)

```sql
SELECT id, season, starts_on, ends_on, enabled, note FROM festival_seasons ORDER BY starts_on;

-- move the end of Holi 2027 by a day
UPDATE festival_seasons SET ends_on = '2027-03-23', updated_at = datetime('now') WHERE season = 'holi' AND starts_on = '2027-03-14';

-- switch Christmas off for this year (a row with enabled = 0 covering its dates)
INSERT INTO festival_seasons (season, starts_on, ends_on, enabled, note) VALUES ('christmas', '2026-12-07', '2027-01-10', 0, 'Christmas switched off');

-- switch it back on: delete that row
DELETE FROM festival_seasons WHERE season = 'christmas' AND enabled = 0 AND starts_on = '2026-12-07';
```

The table rejects a typo: dates must be `YYYY-MM-DD`, the end cannot be before the start, and the name must be
`christmas`, `independence`, `holi` or `diwali`. If the server's answer is empty, or has only rows this build does not show,
the browser keeps the rules.

## Preview

`?festive=on` (or `?festive=christmas`, `?festive=independence`) in the address shows the look whatever the date; `?festive=off` hides it. Nothing is stored.

## Add a season

1. Add its name to `KNOWN_SEASONS` and, if it is a fixed season, to `RULES` in `season.js`. Add the same to `FESTIVE_KNOWN_SEASONS` and `FESTIVE_RULES` in `extension/festive.js`.
   For a lunar season, add it to the `CHECK` in a new migration (SQLite cannot change a `CHECK`, so the migration rebuilds the table; see migration `0021`) and add its rows.
2. Add its look in this folder (its CSS under a `.festive-<name>` selector; `FestiveLayer.jsx` adds that class to `<html>`), and its tab icon in `favicon.js`.
3. Add a test for the look in `e2e/festive.spec.js`, and keep the rules: CSS only, ignores clicks, hidden from assistive technology, still with reduced motion, few elements.

## The browser extension

The extension has the same looks: `extension/festive.js` and `extension/festive.css`. The popup shows the hat on its logo for Christmas,
and snow for Christmas only. The toolbar icon changes for Christmas only.
It keeps the same rules as `season.js` here, and a test (`extension/test/festive.test.js`) fails if the two drift apart.
It reads the rows and switch-offs from the same `GET /api/seasons` (at most every 12 hours, remembered in `chrome.storage.local`).

A change of the rules or of a look reaches users only with an extension release. A change of database rows needs no release.

## Remove all of it

Delete this folder, the two lines for it in `frontend/src/App.jsx`, `e2e/festive.spec.js` and `frontend/test/season.test.js`,
and then the route (`backend/src/routes/seasons.js` and its line in `backend/src/index.js`), the OpenAPI entry for `/seasons`
(and its line in `scripts/openapi.test.mjs`), and the table: apply `backend/migrations-rollback/0021_festival_independence.down.sql`
and then `backend/migrations-rollback/0016_festival_seasons.down.sql`.
