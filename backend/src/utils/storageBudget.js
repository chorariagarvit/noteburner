/**
 * How much anonymous traffic may store. Requests are rate limited elsewhere; these limit the bytes, so that
 * one client, one solved human check or everyone together cannot fill the database or the file store.
 *
 * Text lives at most 30 days, so the daily total keeps the database well under D1's 10 GB. Opening and
 * burning messages is never budgeted. STORAGE_BUDGET_SCALE (local development and tests) multiplies all.
 */
import { overBudget } from './budget.js';
import { rateLimitIp } from './clientIp.js';
import { sha256hex } from './password.js';

const MB = 1024 * 1024;
const DAY = 86_400;

export const BUDGETS = {
  text: { perClient: 50 * MB, total: 300 * MB },
  files: { perClient: 5 * 1024 * MB, total: 50 * 1024 * MB },
  createsPerAppToken: 100 // an app token lasts an hour and is not tied to an address
};

const scale = (env) => Math.max(1, Number(env.STORAGE_BUDGET_SCALE) || 1);

const refuse = (c) => c.json({
  error: 'The storage limit has been reached for now. Please try again later.',
  code: 'STORAGE_LIMIT'
}, 429);

/** Count `bytes` about to be stored (`kind`: 'text' or 'files'). Returns a 429 response, or null when it fits. */
export async function chargeStorage(c, kind, bytes) {
  const { perClient, total } = BUDGETS[kind];
  const factor = scale(c.env);
  if (await overBudget(c.env, `${kind}:ip:${rateLimitIp(c.req)}`, perClient * factor, DAY, bytes)) return refuse(c);
  if (await overBudget(c.env, `${kind}:all`, total * factor, DAY, bytes)) {
    console.error(`[storage] the daily ${kind} budget for all clients is used up`);
    return refuse(c);
  }
  return null;
}

/** One message about to be created with the caller's app token, if it uses one. */
export async function chargeAppToken(c) {
  const token = c.req.header('X-App-Token');
  if (!token) return null;
  const limit = BUDGETS.createsPerAppToken * scale(c.env);
  if (!(await overBudget(c.env, `apptoken:${await sha256hex(token)}`, limit, 3600))) return null;
  return c.json({ error: 'Too many messages for one session. Please try again later.', code: 'STORAGE_LIMIT' }, 429);
}
