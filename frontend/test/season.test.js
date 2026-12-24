import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_ANSWER, KNOWN_SEASONS, RULES, cleanSeasons, readSeasons, activeSeason, refreshSeasons, localDay, ruleSeasonsOn,
} from '../src/festive/season.js';

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, data };
};
const KEY = 'nb-festive-seasons';
const answer = (body, ok = true) => async () => ({ ok, json: async () => body });
const NONE = { seasons: [], off: [] };

test('the fixed seasons are Christmas and Independence Day, with their rules', () => {
  assert.deepEqual(KNOWN_SEASONS, ['christmas', 'independence']);
  assert.deepEqual(RULES, [
    { season: 'christmas', from: '12-07', to: '01-10' },
    { season: 'independence', from: '08-13', to: '08-15' },
  ]);
});

test('Christmas runs from 7 December to the end of 10 January, in every year, with no database row', () => {
  const on = (y, m, d, h = 12) => activeSeason(new Date(y, m, d, h), NONE);
  assert.equal(on(2026, 11, 6, 23), null);        // the day before
  assert.equal(on(2026, 11, 7, 0), 'christmas');  // first moment
  assert.equal(on(2026, 11, 25), 'christmas');
  assert.equal(on(2027, 0, 10, 23), 'christmas'); // last day
  assert.equal(on(2027, 0, 11, 0), null);         // over
  assert.equal(on(2027, 5, 1), null);
  assert.equal(on(2027, 11, 7), 'christmas');     // next year, again
  assert.equal(on(2028, 0, 10), 'christmas');
});

test('Independence Day runs from 13 to 15 August, every year, both days included', () => {
  const on = (y, m, d) => activeSeason(new Date(y, m, d, 12), NONE);
  assert.equal(on(2027, 7, 12), null);
  assert.equal(on(2027, 7, 13), 'independence');
  assert.equal(on(2027, 7, 14), 'independence');
  assert.equal(on(2027, 7, 15), 'independence');
  assert.equal(on(2027, 7, 16), null);
  assert.equal(on(2028, 7, 15), 'independence');
});

test('ruleSeasonsOn gives the occurrence covering the day, including one that wraps over New Year', () => {
  assert.deepEqual(ruleSeasonsOn('2026-12-25'), [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }]);
  assert.deepEqual(ruleSeasonsOn('2027-01-03'), [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }]);
  assert.deepEqual(ruleSeasonsOn('2027-08-14'), [{ season: 'independence', starts_on: '2027-08-13', ends_on: '2027-08-15' }]);
  assert.deepEqual(ruleSeasonsOn('2027-06-01'), []);
});

test('localDay is the viewer\'s own calendar day', () => {
  assert.equal(localDay(new Date(2026, 11, 7, 0, 5)), '2026-12-07');
  assert.equal(localDay(new Date(2027, 0, 1, 23, 59)), '2027-01-01');
});

test('?festive=on, ?festive=<season> and ?festive=off override the dates; anything else does not', () => {
  const outside = new Date(2027, 5, 1);
  const inside = new Date(2026, 11, 25);
  assert.equal(activeSeason(outside, NONE, '?festive=on'), 'christmas');
  assert.equal(activeSeason(outside, NONE, '?festive=christmas'), 'christmas');
  assert.equal(activeSeason(outside, NONE, '?festive=independence'), 'independence');
  assert.equal(activeSeason(inside, NONE, '?festive=off'), null);
  assert.equal(activeSeason(outside, NONE, '?festive=holi'), null);       // no look for it in this build yet
  assert.equal(activeSeason(inside, NONE, '?festive=maybe'), 'christmas');
  assert.equal(activeSeason(outside, NONE, ''), null);
});

test('a switch-off row turns off the whole occurrence of that season its dates overlap, and no other year', () => {
  const offChristmas = { seasons: [], off: [{ season: 'christmas', starts_on: '2026-12-20', ends_on: '2026-12-21' }] };
  assert.equal(activeSeason(new Date(2026, 11, 25), offChristmas), null);          // the whole 2026 season is off
  assert.equal(activeSeason(new Date(2027, 11, 25), offChristmas), 'christmas');   // next year is not overlapped: on again
  const offOneDay = { seasons: [], off: [{ season: 'independence', starts_on: '2027-08-14', ends_on: '2027-08-14' }] };
  assert.equal(activeSeason(new Date(2027, 7, 13), offOneDay), null);             // one day overlaps, so the whole 13 to 15 August is off
  assert.equal(activeSeason(new Date(2028, 7, 14), offOneDay), 'independence');   // another year is not
});

test('a database season (Holi, Diwali) without a look is not shown, even when the answer is checked by the server path', () => {
  const holi = { seasons: [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22' }], off: [] };
  assert.equal(activeSeason(new Date(2027, 2, 15), { seasons: cleanSeasons(holi.seasons), off: [] }), null);
});

test('seasons from the server are checked: unknown names, bad or impossible dates and backwards ranges are dropped', () => {
  const good = { season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' };
  const cleaned = cleanSeasons([
    good,
    { season: 'eid', starts_on: '2027-03-10', ends_on: '2027-03-12' },            // no look for it
    { season: 'christmas', starts_on: '2026-2-7', ends_on: '2027-01-10' },       // not YYYY-MM-DD
    { season: 'christmas', starts_on: '2026-02-30', ends_on: '2027-01-10' },     // no such day
    { season: 'christmas', starts_on: '2027-01-10', ends_on: '2026-12-07' },     // backwards
    { season: 'christmas', starts_on: 20261207, ends_on: '2027-01-10' },         // not text
    null, 'x', { extra: 1 },
  ]);
  assert.deepEqual(cleaned, [good]);
  assert.deepEqual(cleanSeasons('nope'), []);
  assert.deepEqual(cleanSeasons({ seasons: [] }), []);
});

test('rows keep only the three fields we use', () => {
  const [row] = cleanSeasons([{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10', note: '<script>', enabled: 1 }]);
  assert.deepEqual(Object.keys(row), ['season', 'starts_on', 'ends_on']);
});

test('nothing remembered means no database rows and no switch-offs; the rules still apply', () => {
  assert.deepEqual(readSeasons(memoryStorage()), EMPTY_ANSWER);
  assert.equal(activeSeason(new Date(2027, 7, 14), readSeasons(memoryStorage())), 'independence');   // offline, Independence Day still shows
  const saved = { fetchedAt: 1, seasons: [{ season: 'christmas', starts_on: '2026-12-01', ends_on: '2026-12-20' }], off: [] };
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: JSON.stringify(saved) })), { seasons: saved.seasons, off: [] });
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: JSON.stringify({ fetchedAt: 1, seasons: [], off: [] }) })), NONE);   // an empty answer is an answer
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: '{broken' })), EMPTY_ANSWER);
  assert.deepEqual(readSeasons({ getItem() { throw new Error('blocked'); } }), EMPTY_ANSWER);
});

test('refreshSeasons asks at most every 12 hours and remembers the cleaned rows and switch-offs', async () => {
  const storage = memoryStorage();
  let asked = 0;
  const fetchImpl = async () => { asked += 1; return { ok: true, json: async () => ({
    seasons: [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22', note: 'x' }, { season: 'bogus', starts_on: '2026-12-07', ends_on: '2027-01-12' }],
    off: [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }],
  }) }; };
  const t0 = Date.UTC(2026, 11, 7, 10);
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 }), true);
  assert.deepEqual(readSeasons(storage), {
    seasons: [],   // holi has no look yet, so its row is dropped; the switch-off is kept
    off: [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }],
  });
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 + 11 * 3600_000 }), false);
  assert.equal(asked, 1);
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 + 13 * 3600_000 }), true);
  assert.equal(asked, 2);
});

test('an answer with only rows that are not shown is stored as nothing shown, so the switch-offs still count', async () => {
  const t0 = Date.UTC(2026, 11, 7, 10);
  const junk = memoryStorage();
  assert.equal(await refreshSeasons({ url: '/x', fetchImpl: answer({ seasons: [{ season: 'bogus', starts_on: 'x', ends_on: 'y' }], off: [] }), storage: junk, now: t0 }), true);
  assert.deepEqual(readSeasons(junk), NONE);
  const empty = memoryStorage();
  assert.equal(await refreshSeasons({ url: '/x', fetchImpl: answer({ seasons: [], off: [] }), storage: empty, now: t0 }), true);
  assert.deepEqual(readSeasons(empty), NONE);
});

test('a failed or odd answer leaves what is remembered alone and never throws', async () => {
  const storage = memoryStorage();
  const t0 = Date.UTC(2026, 11, 7, 10);
  for (const fetchImpl of [answer({}, false), answer({ seasons: 'no' }), answer(null), async () => { throw new Error('offline'); }]) {
    assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 }), false);
  }
  assert.equal(storage.data.size, 0);
  assert.deepEqual(readSeasons(storage), EMPTY_ANSWER);
});
