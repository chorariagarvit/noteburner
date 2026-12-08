import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SEASONS, cleanSeasons, readSeasons, activeSeason, refreshSeasons, localDay,
} from '../src/festive/season.js';

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, data };
};
const KEY = 'nb-festive-seasons';
const answer = (body, ok = true) => async () => ({ ok, json: async () => body });

test('the default Christmas season runs from 7 December 2026 to the end of 10 January 2027', () => {
  const on = (y, m, d, h = 12) => activeSeason(new Date(y, m, d, h), DEFAULT_SEASONS);
  assert.equal(on(2026, 11, 6, 23), null);        // the day before
  assert.equal(on(2026, 11, 7, 0), 'christmas');  // first moment
  assert.equal(on(2026, 11, 25), 'christmas');
  assert.equal(on(2027, 0, 10, 23), 'christmas'); // last day
  assert.equal(on(2027, 0, 11, 0), null);         // over
  assert.equal(on(2027, 5, 1), null);
});

test('localDay is the viewer\'s own calendar day', () => {
  assert.equal(localDay(new Date(2026, 11, 7, 0, 5)), '2026-12-07');
  assert.equal(localDay(new Date(2027, 0, 1, 23, 59)), '2027-01-01');
});

test('?festive=on, ?festive=<season> and ?festive=off override the dates; anything else does not', () => {
  const outside = new Date(2027, 5, 1);
  const inside = new Date(2026, 11, 25);
  assert.equal(activeSeason(outside, DEFAULT_SEASONS, '?festive=on'), 'christmas');
  assert.equal(activeSeason(outside, DEFAULT_SEASONS, '?festive=christmas'), 'christmas');
  assert.equal(activeSeason(inside, DEFAULT_SEASONS, '?festive=off'), null);
  assert.equal(activeSeason(outside, DEFAULT_SEASONS, '?festive=holi'), null);       // no look for it in this build yet
  assert.equal(activeSeason(inside, DEFAULT_SEASONS, '?festive=maybe'), 'christmas');
  assert.equal(activeSeason(outside, DEFAULT_SEASONS, ''), null);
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

test('nothing remembered means the defaults; a remembered answer wins, even an empty one', () => {
  assert.deepEqual(readSeasons(memoryStorage()), DEFAULT_SEASONS);
  const saved = [{ season: 'christmas', starts_on: '2026-12-01', ends_on: '2026-12-20' }];
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: JSON.stringify({ fetchedAt: 1, seasons: saved }) })), saved);
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: JSON.stringify({ fetchedAt: 1, seasons: [] }) })), []);   // switched off
  assert.deepEqual(readSeasons(memoryStorage({ [KEY]: '{broken' })), DEFAULT_SEASONS);
  assert.deepEqual(readSeasons({ getItem() { throw new Error('blocked'); } }), DEFAULT_SEASONS);
});

test('refreshSeasons asks at most every 12 hours and remembers the cleaned answer', async () => {
  const storage = memoryStorage();
  let asked = 0;
  const fetchImpl = async () => { asked += 1; return { ok: true, json: async () => ({ seasons: [
    { season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-12', note: 'x' }, { season: 'bogus', starts_on: '2026-12-07', ends_on: '2027-01-12' },
  ] }) }; };
  const t0 = Date.UTC(2026, 11, 7, 10);
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 }), true);
  assert.deepEqual(readSeasons(storage), [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-12' }]);
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 + 11 * 3600_000 }), false);
  assert.equal(asked, 1);
  assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 + 13 * 3600_000 }), true);
  assert.equal(asked, 2);
});

test('an answer with only unusable rows is ignored, but an empty list is a real answer', async () => {
  const t0 = Date.UTC(2026, 11, 7, 10);
  const junk = memoryStorage();
  assert.equal(await refreshSeasons({ url: '/x', fetchImpl: answer({ seasons: [{ season: 'bogus', starts_on: 'x', ends_on: 'y' }] }), storage: junk, now: t0 }), false);
  assert.equal(junk.data.size, 0);
  const empty = memoryStorage();
  assert.equal(await refreshSeasons({ url: '/x', fetchImpl: answer({ seasons: [] }), storage: empty, now: t0 }), true);
  assert.deepEqual(readSeasons(empty), []);
});

test('a failed or odd answer leaves what is remembered alone and never throws', async () => {
  const storage = memoryStorage();
  const t0 = Date.UTC(2026, 11, 7, 10);
  for (const fetchImpl of [answer({}, false), answer({ seasons: 'no' }), answer(null), async () => { throw new Error('offline'); }]) {
    assert.equal(await refreshSeasons({ url: '/api/seasons', fetchImpl, storage, now: t0 }), false);
  }
  assert.equal(storage.data.size, 0);
  assert.deepEqual(readSeasons(storage), DEFAULT_SEASONS);
});
