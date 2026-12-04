/**
 * The festive season: a Santa hat on the logo and falling snow over the site, from 7 December 2026 until
 * the end of 10 January 2027 (local time of the visitor). Purely decorative; outside the dates nothing is
 * drawn. To run it again another year, change the two dates.
 *
 * `?festive=on` or `?festive=off` in the address forces it, so the look can be previewed before the season
 * starts and switched off for a screenshot. Nothing is stored.
 */
export const FESTIVE_START = new Date(2026, 11, 7);  // 7 Dec 2026, 00:00
export const FESTIVE_END = new Date(2027, 0, 11);     // 11 Jan 2027, 00:00 (exclusive: 10 Jan is the last day)

/** @param {Date} [now] @param {string} [search] the address's query string, such as "?festive=on" */
export function isFestiveSeason(now = new Date(), search = '') {
  const forced = new URLSearchParams(search).get('festive');
  if (forced === 'on') return true;
  if (forced === 'off') return false;
  return now >= FESTIVE_START && now < FESTIVE_END;
}

let decided;
/** The season check for the page being shown, made once per page load so the hat and the snow always agree. */
export const festiveNow = () => (decided ??= isFestiveSeason(new Date(), globalThis.location?.search ?? ''));
