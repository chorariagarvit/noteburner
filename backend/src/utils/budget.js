/**
 * Budgets on things other than "requests per address": per account, per recipient, per byte.
 * Like every limit here, a store outage lets the request through.
 */
import { consume } from './rateLimitStore.js';

/** Spend `cost` of the budget `key`. Returns true when it is used up (nothing was spent). */
export async function overBudget(env, key, limit, windowSeconds, cost = 1) {
  try {
    const result = await consume(env, `budget:${key}`, limit, windowSeconds, cost);
    return !!result && !result.allowed;
  } catch (err) {
    console.warn('[RateLimit] budget store failed, request allowed:', err.message);
    return false;
  }
}
