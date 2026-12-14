import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvelope, PAPERS, PATTERNS, SEALS, TYPEFACES, MAX_ENVELOPE_LENGTH } from '../src/utils/envelope.js';

test('no envelope is fine: undefined, null and empty string all mean none', () => {
  for (const v of [undefined, null, '']) assert.deepEqual(parseEnvelope(v), { value: null });
});

test('every allowed paper, pattern, seal and typeface is accepted', () => {
  for (const p of PAPERS) assert.equal(parseEnvelope(`${p}.plain.flame.classic`).value, `${p}.plain.flame.classic`);
  for (const p of PATTERNS) assert.ok(parseEnvelope(`kraft.${p}.flame.classic`).value);
  for (const s of SEALS.filter((x) => x !== 'initial')) assert.ok(parseEnvelope(`kraft.linen.${s}.classic`).value);
  for (const t of TYPEFACES) assert.ok(parseEnvelope(`kraft.linen.flame.${t}`).value);
});

test('the lists have the sizes of the final build', () => {
  assert.equal(PAPERS.length, 28);
  assert.equal(PATTERNS.length, 17);
  assert.equal(SEALS.length, 6);
  assert.equal(TYPEFACES.length, 6);
});

test('a custom paper colour is exactly custom- plus six lower-case hex digits', () => {
  assert.ok(parseEnvelope('custom-c9a27a.holo.flame.classic').value);
  for (const bad of ['custom-C9A27A', 'custom-c9a27', 'custom-c9a27a0', 'custom-#c9a27a', 'custom-zzzzzz', 'custom-', 'custom']) {
    assert.ok(parseEnvelope(`${bad}.holo.flame.classic`).error, bad);
  }
});

test('the initial seal needs one capital letter A to Z', () => {
  assert.ok(parseEnvelope('kraft.linen.initial-M.slab').value);
  for (const bad of ['initial', 'initial-', 'initial-m', 'initial-MM', 'initial-1', 'initial-<', 'initial-É']) {
    assert.ok(parseEnvelope(`kraft.linen.${bad}.slab`).error, bad);
  }
});

test('a letter is not a valid seal for the other designs', () => {
  assert.ok(parseEnvelope('kraft.linen.flame-M.slab').error);
});

test('unknown ids, wrong shapes and non-strings are refused', () => {
  const bad = [
    'kraft.linen.flame', 'kraft.linen.flame.classic.extra', 'nope.linen.flame.classic', 'kraft.nope.flame.classic',
    'kraft.linen.nope.classic', 'kraft.linen.flame.nope', 'KRAFT.linen.flame.classic', 'kraft.linen.flame.classic ',
    '<script>', '..', '...', 'kraft.linen.seal-abc123.classic', 42, {}, [], true, ['kraft.linen.flame.classic']
  ];
  for (const v of bad) assert.ok(parseEnvelope(v).error, JSON.stringify(v));
});

test('a code longer than the limit is refused', () => {
  assert.ok(parseEnvelope('kraft.linen.flame.classic' + 'x'.repeat(MAX_ENVELOPE_LENGTH)).error);
});

test('a number or object is never turned into a code', () => {
  assert.ok(parseEnvelope(0).error);
  assert.ok(parseEnvelope(false).error);
});

// ---- Stage 2c: a user's own seal ----
import { ownSealId, withFlameSeal } from '../src/utils/envelope.js';

test('an own-seal code has the right shape: seal- and a 16 character id', () => {
  const id = 'AbC-_9xYz0123456';
  assert.deepEqual(parseEnvelope(`kraft.linen.seal-${id}.classic`), { value: `kraft.linen.seal-${id}.classic` });
  for (const bad of ['seal-short', `seal-${id}x`, 'seal-AbC.9xYz0123456', 'seal-AbC 9xYz0123456', 'seal-']) {
    assert.ok(parseEnvelope(`kraft.linen.${bad}.classic`).error, bad);
  }
});

test('the id is read from a code, and a deleted seal falls back to the flame', () => {
  const id = 'AbC-_9xYz0123456';
  assert.equal(ownSealId(`cream.dots.seal-${id}.slab`), id);
  assert.equal(ownSealId('cream.dots.flame.slab'), null);
  assert.equal(ownSealId(null), null);
  assert.equal(withFlameSeal(`cream.dots.seal-${id}.slab`), 'cream.dots.flame.slab');
});
