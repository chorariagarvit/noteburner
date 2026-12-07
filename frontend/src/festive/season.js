/**
 * Which festive season is on. The dates live in the database (table festival_seasons, read through
 * GET /api/seasons); this file keeps default dates so the site still works when the request fails, and checks
 * everything it is given, so nothing odd in the table can change the page.
 *
 * Both days of a season are INCLUSIVE and are calendar days in the visitor's own time zone.
 * `?festive=on` (the first look), `?festive=<season>` or `?festive=off` in the address forces it, to preview or to
 * hide it. Nothing is stored for that.
 */

// The seasons this build has a look for. Add a name here when its look is added (and to the database's CHECK).
export const KNOWN_SEASONS = ['christmas'];

// Used until the database has answered, and when it cannot be reached.
export const DEFAULT_SEASONS = [
  { season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' },
];

const STORAGE_KEY = 'nb-festive-seasons';
const REFRESH_MS = 12 * 60 * 60 * 1000;   // ask the server at most twice a day
const MAX_SEASONS = 12;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day of a Date in the viewer's own time zone, as YYYY-MM-DD. */
export function localDay(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function realDay(text) {
  if (typeof text !== 'string' || !DAY.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Keep only well-formed rows for seasons we know; anything else is dropped without a fuss. */
export function cleanSeasons(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((row) => row && typeof row === 'object'
      && KNOWN_SEASONS.includes(row.season)
      && realDay(row.starts_on) && realDay(row.ends_on) && row.ends_on >= row.starts_on)
    .slice(0, MAX_SEASONS)
    .map(({ season, starts_on, ends_on }) => ({ season, starts_on, ends_on }));
}

/** The seasons remembered from the server's last answer, or the defaults when there is none. */
export function readSeasons(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (saved && Array.isArray(saved.seasons)) return cleanSeasons(saved.seasons);   // an empty list is an answer too: nothing is on
  } catch { /* blocked or damaged storage: use the defaults */ }
  return DEFAULT_SEASONS;
}

/** The name of the season that is on at `now`, or null. */
export function activeSeason(now = new Date(), seasons = DEFAULT_SEASONS, search = '') {
  const forced = new URLSearchParams(search).get('festive');
  if (forced === 'off') return null;
  if (forced === 'on') return KNOWN_SEASONS[0];
  if (KNOWN_SEASONS.includes(forced)) return forced;
  const today = localDay(now);
  return seasons.find((s) => s.starts_on <= today && today <= s.ends_on)?.season ?? null;
}

/**
 * Ask the server for the season dates, at most every 12 hours, and remember the answer for the next visit.
 * Never throws: a failed request leaves what is remembered (or the defaults) as it was.
 */
export async function refreshSeasons({ url, fetchImpl = globalThis.fetch, storage = globalThis.localStorage, now = Date.now() } = {}) {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (saved && now - saved.fetchedAt < REFRESH_MS) return false;
  } catch { /* damaged entry: ask again */ }
  try {
    const res = await fetchImpl(url);
    if (!res.ok) return false;
    const body = await res.json();
    if (!Array.isArray(body?.seasons)) return false;
    const seasons = cleanSeasons(body.seasons);
    if (body.seasons.length > 0 && seasons.length === 0) return false;   // only unusable rows: ignore the answer; an empty list is a real "nothing is on"
    storage?.setItem(STORAGE_KEY, JSON.stringify({ fetchedAt: now, seasons }));
    return true;
  } catch {
    return false;
  }
}

let decided;
/** The season for the page being shown, decided once per page load so the logo hat, the snow and the icon always agree. */
export const festiveNow = () => (decided ??= activeSeason(new Date(), readSeasons(), globalThis.location?.search ?? ''));
