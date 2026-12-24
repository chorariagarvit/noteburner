/** The tab icon for Christmas: the usual flame with a small Santa hat. Other seasons keep the usual icon (no flag is drawn: the national flag is never reproduced here). */
const CHRISTMAS_ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ef4444' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z'/%3E%3Cg transform='translate%28-1.5 -1.5%29 scale%28.55%29'%3E%3Cpath d='M4 22C5 10 12 3 24 4C22 9 24 16 29 22Z' fill='%23dc2626'/%3E%3Crect x='2' y='20' width='29' height='7' rx='3.5' fill='%23fff' stroke='%23d1d5db' stroke-width='1'/%3E%3Ccircle cx='25.5' cy='4.5' r='3.4' fill='%23fff' stroke='%23d1d5db' stroke-width='1'/%3E%3C/g%3E%3C/svg%3E";

/** The tab icon for `season` during the season. Returns a function that puts the old icon back. */
export function swapFavicon(season = 'christmas') {
  if (season !== 'christmas') return () => {};   // no change of icon for other seasons
  const links = [...document.querySelectorAll('link[rel~="icon"]')];
  const original = links.map((link) => link.getAttribute('href'));
  for (const link of links) link.setAttribute('href', CHRISTMAS_ICON);
  return () => links.forEach((link, i) => link.setAttribute('href', original[i]));
}
