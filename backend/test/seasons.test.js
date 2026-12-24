import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import seasonsRoute, { loadSeasons, forgetSeasons } from '../src/routes/seasons.js';

// A D1 stand-in that counts its reads and answers with `rows`
function fakeDb(rows) {
  const db = { reads: 0, binds: null };
  db.prepare = (sql) => ({
    bind: (...args) => { db.binds = args; return { all: async () => { db.reads += 1; db.sql = sql; return { results: rows }; } }; },
  });
  return db;
}
const ROWS = [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22', enabled: 1 }];
const OFF = [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10', enabled: 0 }];
const ANSWER = { seasons: [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22' }], off: [] };
const DAY = Date.UTC(2026, 11, 20, 12, 0);

beforeEach(forgetSeasons);

test('it reads the rows that are on now or start within 60 days, and splits them into seasons and switch-offs', async () => {
  const db = fakeDb([...ROWS, ...OFF]);
  assert.deepEqual(await loadSeasons(db, DAY), { seasons: ANSWER.seasons, off: [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }] });
  assert.doesNotMatch(db.sql, /enabled = 1/);
  assert.match(db.sql, /ends_on >= date\(\?, '-2 days'\)/);
  assert.match(db.sql, /starts_on <= date\(\?, '\+60 days'\)/);
  assert.deepEqual(db.binds, ['2026-12-20', '2026-12-20']);
});

test('the answer is remembered for ten minutes, so visits do not read the database', async () => {
  const db = fakeDb(ROWS);
  await loadSeasons(db, DAY);
  await loadSeasons(db, DAY + 9 * 60 * 1000);
  assert.equal(db.reads, 1);
  await loadSeasons(db, DAY + 11 * 60 * 1000);   // more than ten minutes later
  assert.equal(db.reads, 2);
});

test('a new day is never answered from yesterday\'s memory', async () => {
  const db = fakeDb(ROWS);
  await loadSeasons(db, DAY);
  await loadSeasons(db, DAY + 24 * 60 * 60 * 1000);
  assert.equal(db.reads, 2);
});

test('GET / answers with the rows and lets the browser keep them for ten minutes', async () => {
  const res = await seasonsRoute.request('/', {}, { DB: fakeDb(ROWS) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=600');
  assert.deepEqual(await res.json(), ANSWER);
});

test('when the database cannot be read the answer is a 503 the frontend ignores', async () => {
  const broken = { prepare: () => { throw new Error('no such table: festival_seasons'); } };
  const res = await seasonsRoute.request('/', {}, { DB: broken });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'SEASONS_UNAVAILABLE');
});
