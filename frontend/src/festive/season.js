/**
 * Which festive season is on. Two seasons are fixed in this file, every year: Christmas (7 Dec to 10 Jan) and
 * Independence Day of India (13 to 15 Aug). Lunar seasons (Holi, Diwali) and the switch-off rows come from the database
 * (table festival_seasons, read through GET /api/seasons). The rules work with no server at all.
 *
 * A row in the table with `enabled = 0` for one of the fixed seasons switches that year's season off when its dates
 * overlap the season's dates (the server sends those as `off`).
 *
 * Both days of a season are INCLUSIVE and are calendar days in the visitor's own time zone.
 * `?festive=on` (the first look), `?festive=<season>` or `?festive=off` in the address forces it, to preview or to
 * hide it. Nothing is stored for that.
 */

// The seasons this build has a look for. Add a name here when its look is added (and to the database's CHECK).
export const KNOWN_SEASONS = ['christmas', 'independence'];

// Every year, by calendar day. A range that starts later in the year than it ends wraps over New Year.
export const RULES = [
  { season: 'christmas', from: '12-07', to: '01-10' },
  { season: 'independence', from: '08-13', to: '08-15' },
];

// Nothing from the server yet: no database rows, nothing switched off.
export const EMPTY_ANSWER = Object.freeze({ seasons: [], off: [] });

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

/** The fixed seasons' dates for the year containing `today`: one per rule, for the occurrence that covers today (or none). */
export function ruleSeasonsOn(today) {
  const year = Number(today.slice(0, 4));
  const found = [];
  for (const rule of RULES) {
    for (const startYear of [year - 1, year]) {
      const starts_on = `${startYear}-${rule.from}`;
      const endYear = rule.to < rule.from ? startYear + 1 : startYear;
      const ends_on = `${endYear}-${rule.to}`;
      if (starts_on <= today && today <= ends_on) found.push({ season: rule.season, starts_on, ends_on });
    }
  }
  return found;
}

/** The remembered answer from the server's last visit, or nothing when there is none. */
export function readSeasons(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (saved && Array.isArray(saved.seasons)) {
      return { seasons: cleanSeasons(saved.seasons), off: cleanSeasons(saved.off) };   // an empty list is an answer too
    }
  } catch { /* blocked or damaged storage: the rules still apply */ }
  return EMPTY_ANSWER;
}

/** The name of the season that is on at `now`, or null. `answer` is { seasons, off } from the server (or EMPTY_ANSWER). */
export function activeSeason(now = new Date(), answer = EMPTY_ANSWER, search = '') {
  const forced = new URLSearchParams(search).get('festive');
  if (forced === 'off') return null;
  if (forced === 'on') return KNOWN_SEASONS[0];
  if (KNOWN_SEASONS.includes(forced)) return forced;
  const today = localDay(now);
  const seasons = answer?.seasons ?? [];
  const off = answer?.off ?? [];
  const fromDatabase = seasons.find((s) => s.starts_on <= today && today <= s.ends_on);
  if (fromDatabase) return fromDatabase.season;
  const overlapsOff = (rule) => off.some((o) => o.season === rule.season
    && o.starts_on <= rule.ends_on && rule.starts_on <= o.ends_on);
  return ruleSeasonsOn(today).find((rule) => !overlapsOff(rule))?.season ?? null;
}

/**
 * Ask the server for the database rows and the switch-offs, at most every 12 hours, and remember the answer for the next visit.
 * Never throws: a failed request leaves what is remembered (or nothing) as it was.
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
    const seasons = cleanSeasons(body.seasons);   // rows without a look (Holi, Diwali for now) are simply not shown
    const off = cleanSeasons(Array.isArray(body.off) ? body.off : []);
    storage?.setItem(STORAGE_KEY, JSON.stringify({ fetchedAt: now, seasons, off }));
    return true;
  } catch {
    return false;
  }
}

let decided;
/** The season for the page being shown, decided once per page load so the logo hat, the snow and the icon always agree. */
export const festiveNow = () => (decided ??= activeSeason(new Date(), readSeasons(), globalThis.location?.search ?? ''));
