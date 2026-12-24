import { Hono } from 'hono';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';

const app = new Hono();

const MEMORY_MS = 10 * 60 * 1000; // the answer is kept in the Worker for ten minutes: no database read for every visit
const SECONDS_BROWSER = 600;

let remembered = { at: 0, day: '', seasons: null };

/** Test hook: forget the remembered answer. */
export const forgetSeasons = () => { remembered = { at: 0, day: '', seasons: null }; };

/**
 * The rows that are on now or start within the next 60 days (and ended at most two days ago, for visitors
 * in time zones behind UTC): `seasons` are the enabled ones, `off` are the disabled ones, which switch the
 * fixed Christmas and Independence Day seasons off for their dates (the rules are in the frontend).
 */
export async function loadSeasons(db, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (remembered.answer && remembered.day === day && now - remembered.at < MEMORY_MS) return remembered.answer;
  const { results } = await db.prepare(
    `SELECT season, starts_on, ends_on, enabled FROM festival_seasons
     WHERE ends_on >= date(?, '-2 days') AND starts_on <= date(?, '+60 days')
     ORDER BY starts_on`
  ).bind(day, day).all();
  const rows = results || [];
  const answer = {
    seasons: rows.filter((r) => r.enabled === 1).map(({ season, starts_on, ends_on }) => ({ season, starts_on, ends_on })),
    off: rows.filter((r) => r.enabled === 0).map(({ season, starts_on, ends_on }) => ({ season, starts_on, ends_on })),
  };
  remembered = { at: now, day, answer };
  return answer;
}

/** GET /api/seasons: when the festive looks are on. Read only; the dates are changed in the database. */
app.get('/', rateLimitMiddleware(60, 60), async (c) => {
  try {
    const answer = await loadSeasons(c.env.DB);
    c.header('Cache-Control', `public, max-age=${SECONDS_BROWSER}`);
    return c.json(answer);
  } catch (err) {
    console.error('Seasons error:', err.message);
    return c.json({ error: 'Seasons are not available', code: 'SEASONS_UNAVAILABLE' }, 503);
  }
});

export default app;
