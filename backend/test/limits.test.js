import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainName } from '../src/utils/strings.js';
import { overBudget } from '../src/utils/budget.js';
import { isPublicHttpsUrl } from '../src/utils/webhooks.js';

test('a name put in an email carries no link or address and is short', () => {
  assert.equal(plainName('Visit https://evil.example/login now'), 'Visit https evil example login now');
  assert.equal(plainName('mail me@evil.com\r\nBcc: x'), 'mail me evil com Bcc x');
  assert.equal(plainName('a'.repeat(500)).length, 60);
  assert.equal(plainName(null), '');
  assert.equal(plainName('Design team'), 'Design team');
});

test('a budget counts the cost spent and refuses what does not fit', async () => {
  const data = new Map();
  const env = { CACHE: { get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); } } };
  assert.equal(await overBudget(env, 'k', 100, 60, 60), false);
  assert.equal(await overBudget(env, 'k', 100, 60, 60), true, '60 + 60 does not fit in 100');
  assert.equal(await overBudget(env, 'k', 100, 60, 40), false, 'the refused spend took nothing');
  assert.equal(await overBudget(env, 'k', 100, 60, 1), true);
  assert.equal(await overBudget({}, 'k', 1, 60, 5), false, 'no store: nothing is limited');
});

test('an over-long webhook URL is refused', () => {
  assert.equal(isPublicHttpsUrl('https://example.com/' + 'a'.repeat(100)), true);
  assert.equal(isPublicHttpsUrl('https://example.com/' + 'a'.repeat(3000)), false);
});
