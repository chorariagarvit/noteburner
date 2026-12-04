import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFestiveSeason } from '../src/festive/season.js';

test('the season runs from 7 December 2026 to the end of 10 January 2027', () => {
  assert.equal(isFestiveSeason(new Date(2026, 11, 6, 23, 59)), false);   // the day before
  assert.equal(isFestiveSeason(new Date(2026, 11, 7, 0, 0)), true);      // first moment
  assert.equal(isFestiveSeason(new Date(2026, 11, 25, 12, 0)), true);    // Christmas
  assert.equal(isFestiveSeason(new Date(2027, 0, 1, 0, 0)), true);       // New Year
  assert.equal(isFestiveSeason(new Date(2027, 0, 10, 23, 59)), true);    // last day
  assert.equal(isFestiveSeason(new Date(2027, 0, 11, 0, 0)), false);     // over
  assert.equal(isFestiveSeason(new Date(2027, 5, 1)), false);
});

test('?festive=on and ?festive=off override the dates; anything else does not', () => {
  const outside = new Date(2027, 5, 1);
  const inside = new Date(2026, 11, 25);
  assert.equal(isFestiveSeason(outside, '?festive=on'), true);
  assert.equal(isFestiveSeason(inside, '?festive=off'), false);
  assert.equal(isFestiveSeason(inside, '?festive=maybe'), true);
  assert.equal(isFestiveSeason(outside, '?other=1&festive=on'), true);
  assert.equal(isFestiveSeason(outside, ''), false);
});
