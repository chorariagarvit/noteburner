import { Hono } from 'hono';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';

const app = new Hono();

const MEMORY_MS = 10 * 60 * 1000; // the answer is kept in the Worker for ten minutes: no database read for every visit
const SECONDS_BROWSER = 600;

let remembered = { at: 0, day: '', seasons: null };

/** Test hook: forget the remembered answer. */
export const forgetSeasons = () => { remembered = { at: 0, day: '', seasons: null }; };

/**
 * The seasons that are on now or start within the next 60 days (and ended at most two days ago, for visitors
 * in time zones behind UTC). Only what the frontend needs; disabled seasons are left out.
 */
export async function loadSeasons(db, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (remembered.seasons && remembered.day === day && now - remembered.at < MEMORY_MS) return remembered.seasons;
  const { results } = await db.prepare(
    `SELECT season, starts_on, ends_on FROM festival_seasons
     WHERE enabled = 1 AND ends_on >= date(?, '-2 days') AND starts_on <= date(?, '+60 days')
     ORDER BY starts_on`
  ).bind(day, day).all();
  remembered = { at: now, day, seasons: results || [] };
  return remembered.seasons;
}

/** GET /api/seasons: when the festive looks are on. Read only; the dates are changed in the database. */
app.get('/', rateLimitMiddleware(60, 60), async (c) => {
  try {
    const seasons = await loadSeasons(c.env.DB);
    c.header('Cache-Control', `public, max-age=${SECONDS_BROWSER}`);
    return c.json({ seasons });
  } catch (err) {
    console.error('Seasons error:', err.message);
    return c.json({ error: 'Seasons are not available', code: 'SEASONS_UNAVAILABLE' }, 503);
  }
});

export default app;
