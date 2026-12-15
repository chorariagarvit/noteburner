import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, read, res } from './helpers.js';
import * as web from '../../frontend/src/festive/season.js';

const EXPOSED = [
  'FESTIVE_KNOWN_SEASONS', 'FESTIVE_DEFAULT_SEASONS', 'FESTIVE_STORAGE_KEY', 'FESTIVE_ICON_KEY', 'FESTIVE_REFRESH_MS', 'FESTIVE_FLAKES',
  'festiveLocalDay', 'cleanFestiveSeasons', 'festiveActiveSeason', 'readFestiveSeasons', 'refreshFestiveSeasons', 'applyFestiveIcon',
  'startFestivePopup', 'currentFestiveSeason',
];
const load = (globals = {}) => loadScripts(['festive.js'], EXPOSED, { chrome: {}, fetch: () => { throw new Error('fetch not mocked'); }, ...globals });
const festive = load();

/** chrome.storage.local, kept in memory. */
function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, get: async (key) => (key in data ? { [key]: data[key] } : {}), set: async (obj) => { Object.assign(data, obj); } };
}
const KEY = festive.FESTIVE_STORAGE_KEY;
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h, 0, 0);

test('the seasons and their default dates are the website\'s (so the popup and the site agree)', () => {
  assert.deepEqual([...festive.FESTIVE_KNOWN_SEASONS], web.KNOWN_SEASONS);
  assert.deepEqual(festive.FESTIVE_DEFAULT_SEASONS.map((s) => ({ ...s })), web.DEFAULT_SEASONS);
  assert.equal(festive.FESTIVE_REFRESH_MS, 12 * 60 * 60 * 1000);
});

test('cleaning the server\'s rows works exactly as on the website', () => {
  const inputs = [
    [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }],
    [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2026-12-07' }],
    [{ season: 'christmas', starts_on: '2027-01-10', ends_on: '2026-12-07' }],        // ends before it starts
    [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22' }],              // a look this build does not have
    [{ season: 'christmas', starts_on: '2026-02-30', ends_on: '2026-03-01' }],        // not a real day
    [{ season: 'christmas', starts_on: '2026-12-7', ends_on: '2027-01-10' }],
    [{ season: 'christmas', starts_on: 20261207, ends_on: '2027-01-10' }],
    [null, 'x', 5, [], { season: 'christmas' }],
    [], null, undefined, 'christmas', { season: 'christmas' },
    Array.from({ length: 30 }, () => ({ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' })),
  ];
  for (const input of inputs) assert.deepEqual(festive.cleanFestiveSeasons(input), web.cleanSeasons(input), JSON.stringify(input)?.slice(0, 60));
  assert.equal(festive.cleanFestiveSeasons(inputs.at(-1)).length, 12);
});

test('both days of a season count, in the user\'s own time zone, and nothing outside it', () => {
  const seasons = [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }];
  const on = (date) => festive.festiveActiveSeason(date, seasons);
  assert.equal(on(at(2026, 12, 6, 23)), null);
  assert.equal(on(at(2026, 12, 7, 0)), 'christmas');
  assert.equal(on(at(2026, 12, 25)), 'christmas');
  assert.equal(on(at(2027, 1, 10, 23)), 'christmas');
  assert.equal(on(at(2027, 1, 11, 0)), null);
  assert.equal(festive.festiveActiveSeason(at(2026, 12, 25), []), null);              // an empty list means nothing is on
  assert.equal(festive.festiveActiveSeason(at(2026, 12, 25)), 'christmas');           // the defaults cover Christmas 2026
  assert.equal(festive.festiveLocalDay(at(2026, 3, 4)), '2026-03-04');
  for (const date of [at(2026, 12, 6), at(2026, 12, 7), at(2027, 1, 10), at(2027, 1, 11), at(2026, 6, 1)]) {
    assert.equal(festive.festiveActiveSeason(date, seasons), web.activeSeason(date, seasons), String(date));
  }
});

test('the remembered dates are used when they are good, the defaults when they are missing or damaged', async () => {
  const some = [{ season: 'christmas', starts_on: '2027-12-07', ends_on: '2028-01-10' }];
  assert.deepEqual(await festive.readFestiveSeasons(memoryStorage({ [KEY]: { fetchedAt: 1, seasons: some } })), some);
  assert.deepEqual(await festive.readFestiveSeasons(memoryStorage({ [KEY]: { fetchedAt: 1, seasons: [] } })), []);     // an answer too: nothing is on
  for (const bad of [undefined, null, 'x', 5, { seasons: 'no' }, { fetchedAt: 1 }]) {
    const stored = bad === undefined ? {} : { [KEY]: bad };
    assert.deepEqual((await festive.readFestiveSeasons(memoryStorage(stored))).map((s) => ({ ...s })), web.DEFAULT_SEASONS, JSON.stringify(bad));
  }
  const broken = { get: async () => { throw new Error('storage blocked'); } };
  assert.deepEqual((await festive.readFestiveSeasons(broken)).map((s) => ({ ...s })), web.DEFAULT_SEASONS);
  assert.deepEqual(await festive.readFestiveSeasons(memoryStorage({ [KEY]: { seasons: [{ season: 'christmas', starts_on: 'x', ends_on: 'y' }] } })), []);
});

function fakeApi({ token = res(200, { token: 'signed.token' }), seasons = res(200, { seasons: [{ season: 'christmas', starts_on: '2027-12-07', ends_on: '2028-01-10' }] }) } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', headers: options.headers || {} });
    if (url.endsWith('/api/app-token')) return token;
    if (url.endsWith('/api/seasons')) return seasons;
    throw new Error(`unexpected call ${url}`);
  };
  return { calls, fetchImpl };
}

test('refreshing gets an app token first, then the dates, only from the NoteBurner API, and remembers them', async () => {
  const { calls, fetchImpl } = fakeApi();
  const storage = memoryStorage();
  assert.equal(await festive.refreshFestiveSeasons({ fetchImpl, storage, now: 1000 }), true);
  assert.deepEqual(calls.map((c) => [c.method, c.url]), [['POST', 'https://api.noteburner.work/api/app-token'], ['GET', 'https://api.noteburner.work/api/seasons']]);
  assert.equal(calls[1].headers['X-App-Token'], 'signed.token');
  assert.deepEqual(storage.data[KEY], { fetchedAt: 1000, seasons: [{ season: 'christmas', starts_on: '2027-12-07', ends_on: '2028-01-10' }] });
});

test('it asks at most every 12 hours, and a fresh answer is not asked for again', async () => {
  const { calls, fetchImpl } = fakeApi();
  const storage = memoryStorage({ [KEY]: { fetchedAt: 1000, seasons: [] } });
  assert.equal(await festive.refreshFestiveSeasons({ fetchImpl, storage, now: 1000 + festive.FESTIVE_REFRESH_MS - 1 }), false);
  assert.equal(calls.length, 0);
  assert.equal(await festive.refreshFestiveSeasons({ fetchImpl, storage, now: 1000 + festive.FESTIVE_REFRESH_MS }), true);
  assert.equal(calls.length, 2);
});

test('a failed or odd answer changes nothing, and a real "nothing is on" is kept', async () => {
  const before = { fetchedAt: 1, seasons: [{ season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' }] };
  const cases = {
    'token refused': fakeApi({ token: res(401, {}) }),
    'seasons refused': fakeApi({ seasons: res(503, {}) }),
    'not a list': fakeApi({ seasons: res(200, { seasons: 'x' }) }),
    'no body': fakeApi({ seasons: res(200, {}) }),
    'only unusable rows': fakeApi({ seasons: res(200, { seasons: [{ season: 'holi', starts_on: '2027-03-14', ends_on: '2027-03-22' }] }) }),
  };
  for (const [name, api] of Object.entries(cases)) {
    const storage = memoryStorage({ [KEY]: { ...before } });
    assert.equal(await festive.refreshFestiveSeasons({ fetchImpl: api.fetchImpl, storage, now: before.fetchedAt + festive.FESTIVE_REFRESH_MS }), false, name);
    assert.deepEqual(storage.data[KEY], before, name);
  }
  const throws = memoryStorage({ [KEY]: { ...before } });
  assert.equal(await festive.refreshFestiveSeasons({ fetchImpl: async () => { throw new Error('offline'); }, storage: throws, now: 9e12 }), false);
  assert.deepEqual(throws.data[KEY], before);

  const empty = memoryStorage();
  assert.equal(await festive.refreshFestiveSeasons({ fetchImpl: fakeApi({ seasons: res(200, { seasons: [] }) }).fetchImpl, storage: empty, now: 5 }), true);
  assert.deepEqual(empty.data[KEY], { fetchedAt: 5, seasons: [] });
});

test('the toolbar icon: the festive one in a season, the usual one back after it, and nothing when there is nothing to undo', async () => {
  const calls = [];
  const chrome = { action: { setIcon: async (arg) => { calls.push(arg); } } };
  const f = load({ chrome });
  const makeIcon = async (size) => ({ size });
  const storage = memoryStorage();

  await f.applyFestiveIcon(null, storage, makeIcon);
  assert.deepEqual(calls, [], 'no season and no festive icon before: nothing to do');

  await f.applyFestiveIcon('christmas', storage, makeIcon);
  assert.deepEqual(Object.keys(calls[0].imageData).map(Number), [16, 32, 48, 128]);
  assert.equal(storage.data[f.FESTIVE_ICON_KEY], true);

  await f.applyFestiveIcon(null, storage, makeIcon);
  assert.deepEqual(calls[1], { path: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' } });
  assert.equal(storage.data[f.FESTIVE_ICON_KEY], false);
  await f.applyFestiveIcon(null, storage, makeIcon);
  assert.equal(calls.length, 2, 'already back to the usual icon');

  // the icon is decoration: if drawing or setting it fails, nothing throws
  const failing = load({ chrome: { action: { setIcon: async () => { throw new Error('no'); } } } });
  await assert.doesNotReject(() => failing.applyFestiveIcon('christmas', memoryStorage(), makeIcon));
  await assert.doesNotReject(() => failing.applyFestiveIcon('christmas', memoryStorage(), async () => { throw new Error('canvas'); }));
});

/** The least document startFestivePopup needs. */
function fakeDocument() {
  const make = (tag) => ({ tag, className: '', attrs: {}, children: [], styles: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, style: { setProperty(k, v) { this.styles[k] = v; } } });
  const doc = {
    classes: [],
    head: make('head'),
    body: make('body'),
    createElement: (tag) => { const el = make(tag); el.style = { styles: el.styles, setProperty(k, v) { el.styles[k] = v; } }; return el; },
  };
  doc.body.classList = { add: (...names) => doc.classes.push(...names) };
  return doc;
}

test('the popup\'s festive look: classes on the body, the stylesheet, and a fixed set of snowflakes hidden from assistive technology', () => {
  const doc = fakeDocument();
  const snow = festive.startFestivePopup('christmas', doc);
  assert.deepEqual(doc.classes, ['festive', 'festive-christmas']);
  assert.equal(doc.head.children[0].href, 'festive.css');
  assert.equal(snow.attrs['aria-hidden'], 'true');
  assert.equal(snow.children.length, festive.FESTIVE_FLAKES);
  assert.ok(snow.children.every((f) => f.styles['--x'] && f.styles['--d'] && f.styles['--delay']));
  assert.equal(snow.children.filter((f) => f.className.includes('snowflake--star')).length, 8);   // every third one
  const again = festive.startFestivePopup('christmas', fakeDocument());
  assert.deepEqual(again.children.map((f) => f.styles['--x']), snow.children.map((f) => f.styles['--x']), 'the same snow every time');
});

test('the stylesheet has the hat on the logo and the snow, ignores clicks and is off for reduced motion', () => {
  const css = read('festive.css');
  assert.match(css, /\.festive-christmas \.logo \.icon::before/);
  assert.match(css, /\.snowfall\s*\{[^}]*pointer-events: none/s);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\), print\s*\{\s*\.snowfall \{ display: none; \}/);
  const all = (css.match(/url\(/g) || []).length;
  const inline = (css.match(/url\(\s*["']?data:/g) || []).length;
  assert.ok(all >= 3);
  assert.equal(inline, all, 'every picture in the stylesheet is inline: nothing is fetched');
});

test('the festive season for the popup is decided from the remembered dates, then a refresh for next time', async () => {
  const storage = memoryStorage({ [KEY]: { fetchedAt: Date.now(), seasons: [{ season: 'christmas', starts_on: '2026-01-01', ends_on: '2026-01-31' }] } });
  const f = load({ chrome: { storage: { local: storage } } });
  assert.equal(await f.currentFestiveSeason(at(2026, 1, 15)), 'christmas');
  assert.equal(await f.currentFestiveSeason(at(2026, 6, 15)), null);
});
