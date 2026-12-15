/**
 * Festive seasons in the extension: a Santa hat on the popup's logo and on the toolbar icon, and falling snow in the popup,
 * during a season (docs: frontend/src/festive/README.md has the website's side of this).
 *
 * The dates live in the website's database (GET /api/seasons). This file keeps default dates for when the request fails, checks
 * everything it is given, and asks the server at most every 12 hours, remembering the answer in chrome.storage.local.
 * Both days of a season are INCLUSIVE and are calendar days in the user's own time zone.
 *
 * A classic browser script (like crypto.js), loaded by the popup and by the background script: top-level functions, no exports.
 */

// The seasons this build has a look for (the website's list; a test keeps the two equal).
const FESTIVE_KNOWN_SEASONS = new Set(['christmas']);

// Used until the server has answered, and whenever it cannot be reached.
const FESTIVE_DEFAULT_SEASONS = [
  { season: 'christmas', starts_on: '2026-12-07', ends_on: '2027-01-10' },
];

const FESTIVE_STORAGE_KEY = 'nb-festive-seasons';
const FESTIVE_ICON_KEY = 'nb-festive-icon-on';
const FESTIVE_REFRESH_MS = 12 * 60 * 60 * 1000;   // ask the server at most twice a day
const FESTIVE_API = 'https://api.noteburner.work';
const FESTIVE_MAX_SEASONS = 12;
const FESTIVE_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar day of a Date in the user's own time zone, as YYYY-MM-DD. */
function festiveLocalDay(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function festiveRealDay(text) {
  if (typeof text !== 'string' || !FESTIVE_DAY.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Keep only well-formed rows for seasons we know; anything else is dropped without a fuss. */
function cleanFestiveSeasons(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((row) => row && typeof row === 'object'
      && FESTIVE_KNOWN_SEASONS.has(row.season)
      && festiveRealDay(row.starts_on) && festiveRealDay(row.ends_on) && row.ends_on >= row.starts_on)
    .slice(0, FESTIVE_MAX_SEASONS)
    .map(({ season, starts_on, ends_on }) => ({ season, starts_on, ends_on }));
}

/** The name of the season that is on at `now`, or null. */
function festiveActiveSeason(now = new Date(), seasons = FESTIVE_DEFAULT_SEASONS) {
  const today = festiveLocalDay(now);
  return seasons.find((s) => s.starts_on <= today && today <= s.ends_on)?.season ?? null;
}

/** The seasons remembered from the server's last answer, or the defaults when there is none. `storage` is chrome.storage.local. */
async function readFestiveSeasons(storage = chrome.storage.local) {
  try {
    const saved = (await storage.get(FESTIVE_STORAGE_KEY))?.[FESTIVE_STORAGE_KEY];
    if (saved && Array.isArray(saved.seasons)) return cleanFestiveSeasons(saved.seasons);   // an empty list is an answer too: nothing is on
  } catch { /* storage unavailable or damaged: use the defaults */ }
  return FESTIVE_DEFAULT_SEASONS;
}

/**
 * Ask the server for the season dates, at most every 12 hours, and remember the answer for next time.
 * The API wants a signed app token on every call, so one is fetched first. Never throws: a failed request leaves what is
 * remembered (or the defaults) as it was. Returns true when a fresh answer was stored.
 */
async function refreshFestiveSeasons({ fetchImpl = fetch, storage = chrome.storage.local, now = Date.now() } = {}) {
  try {
    const saved = (await storage.get(FESTIVE_STORAGE_KEY))?.[FESTIVE_STORAGE_KEY];
    if (saved && now - saved.fetchedAt < FESTIVE_REFRESH_MS) return false;
  } catch { /* damaged entry: ask again */ }
  try {
    const tokenRes = await fetchImpl(`${FESTIVE_API}/api/app-token`, { method: 'POST', signal: AbortSignal.timeout(6000) });
    if (!tokenRes.ok) return false;
    const { token } = await tokenRes.json();
    const res = await fetchImpl(`${FESTIVE_API}/api/seasons`, { headers: { 'X-App-Token': token }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return false;
    const body = await res.json();
    if (!Array.isArray(body?.seasons)) return false;
    const seasons = cleanFestiveSeasons(body.seasons);
    if (body.seasons.length > 0 && seasons.length === 0) return false;   // only unusable rows: ignore the answer; an empty list is a real "nothing is on"
    await storage.set({ [FESTIVE_STORAGE_KEY]: { fetchedAt: now, seasons } });
    return true;
  } catch {
    return false;
  }
}

// ---- the toolbar icon: the usual icon with a small Santa hat, drawn here so no extra picture ships ----

const FESTIVE_ICON_SIZES = [16, 32, 48, 128];

/** The icon at `size` px with the hat drawn on its top left corner. */
async function festiveIconData(size) {
  let source = 16;
  if (size > 48) source = 128;
  else if (size > 16) source = 48;
  const blob = await (await fetch(chrome.runtime.getURL(`icons/icon${source}.png`))).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, size, size);
  // the hat is drawn in a 32 by 28 box (the website's picture), tilted a little, over the top left of the icon
  ctx.save();
  ctx.translate(size * 0.02, size * 0.12);
  ctx.rotate(-0.3);
  ctx.scale((size * 0.66) / 32, (size * 0.66) / 32);
  // the toolbar icon is red too, so the red cap gets a dark red edge and a soft shadow to stand out from it
  ctx.shadowColor = 'rgba(60, 0, 0, 0.45)';
  ctx.shadowBlur = size * 0.06;
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 1.8;
  const cap = new Path2D('M4 22C5 10 12 3 24 4C22 9 24 16 29 22Z');
  ctx.fill(cap);
  ctx.stroke(cap);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 1.2;
  const band = new Path2D();
  band.roundRect ? band.roundRect(2, 20, 29, 7, 3.5) : band.rect(2, 20, 29, 7);
  ctx.fill(band);
  ctx.stroke(band);
  const pom = new Path2D();
  pom.arc(25.5, 4.5, 3.4, 0, Math.PI * 2);
  ctx.fill(pom);
  ctx.stroke(pom);
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

/** Put the festive icon on the toolbar during a season, and the usual one back after it. Never throws. */
async function applyFestiveIcon(season, storage = chrome.storage.local, makeIcon = festiveIconData) {
  try {
    const wasOn = (await storage.get(FESTIVE_ICON_KEY))?.[FESTIVE_ICON_KEY] === true;
    if (season) {
      const imageData = {};
      for (const size of FESTIVE_ICON_SIZES) imageData[size] = await makeIcon(size);
      await chrome.action.setIcon({ imageData });
      if (!wasOn) await storage.set({ [FESTIVE_ICON_KEY]: true });
    } else if (wasOn) {
      await chrome.action.setIcon({ path: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' } });
      await storage.set({ [FESTIVE_ICON_KEY]: false });
    }
  } catch { /* the icon is decoration: if it cannot be changed, leave it */ }
}

// ---- the popup: a hat on the logo and falling snow ----

const FESTIVE_FLAKES = 24;

/** Switch the popup's festive look on: classes on <body>, the stylesheet (loaded only now) and the snow. */
function startFestivePopup(season, doc = document) {
  doc.body.classList.add('festive', `festive-${season}`);
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'festive.css';
  doc.head.append(link);

  const snow = doc.createElement('div');
  snow.className = 'snowfall';
  snow.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < FESTIVE_FLAKES; i += 1) {
    const flake = doc.createElement('span');
    flake.className = i % 3 === 0 ? 'snowflake snowflake--star' : 'snowflake';
    // spread evenly with a fixed pattern: the same snow every time, no random numbers to explain
    const style = {
      '--x': `${(i * 100) / FESTIVE_FLAKES + ((i * 7) % 5)}%`,
      '--s': `${3 + ((i * 5) % 5)}px`,
      '--o': (0.55 + ((i * 3) % 4) / 10).toFixed(2),
      '--d': `${9 + ((i * 7) % 9)}s`,
      '--delay': `-${(i * 13) % 17}s`,
      '--drift': `${((i % 2) * 2 - 1) * (20 + ((i * 11) % 40))}px`,
    };
    for (const [name, value] of Object.entries(style)) flake.style.setProperty(name, value);
    snow.append(flake);
  }
  doc.body.append(snow);
  return snow;
}

/** The season for right now: the remembered dates (or the defaults), then a quiet refresh for next time. */
async function currentFestiveSeason(now = new Date()) {
  const season = festiveActiveSeason(now, await readFestiveSeasons());
  void refreshFestiveSeasons();   // for the next time: a failure changes nothing
  return season;
}
