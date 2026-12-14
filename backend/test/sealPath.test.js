// The outline of a user's own seal: nothing but drawing commands inside a 100 by 100 box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSealPath, MAX_SEAL_PATH_CHARS, MAX_SEAL_COMMANDS } from '../src/utils/sealPath.js';

test('plain move, line, curve and close commands are accepted and tidied', () => {
  assert.deepEqual(parseSealPath('M10 10L90 10L90 90Z'), { value: 'M10 10L90 10L90 90Z' });
  assert.deepEqual(parseSealPath(' M10 10 L90.5 10 L90 90.25 Z '), { value: 'M10 10L90.5 10L90 90.25Z' });
  assert.ok(parseSealPath('M0 0Q50 100 100 0').value);
  assert.ok(parseSealPath('M0 0C10 20 30 40 50 60Z').value);
  assert.ok(parseSealPath('M5,5L95,5L95,95Z').value);
});

test('anything that is not a plain path is refused', () => {
  const bad = [
    '', null, undefined, 42, {}, [],
    'L10 10', 'm10 10l5 5', 'M10 10 A 5 5 0 0 1 20 20', 'M10 10L20', 'M10 10L20 20 30', 'M10 10Z5',
    'M10 10L20 20<script>', 'M10 10L20 20;alert(1)', 'M10 10 url(x)', 'M10 10L1e2 5', 'M10 10L20 20 L',
    'M10 10L101 10Z', 'M10 10L-5 10Z', 'M10 10L10.123 10Z', 'M1000 10L10 10Z', 'M10 10L20 20 -',
  ];
  for (const input of bad) assert.ok(parseSealPath(input).error, JSON.stringify(input));
});

test('size and command limits hold', () => {
  const many = 'M1 1' + 'L2 2'.repeat(MAX_SEAL_COMMANDS);
  assert.ok(parseSealPath(many).error);
  const exactly = 'M1 1' + 'L2 2'.repeat(MAX_SEAL_COMMANDS - 1);
  assert.ok(parseSealPath(exactly).value);
  assert.ok(parseSealPath('M1 1' + ' '.repeat(MAX_SEAL_PATH_CHARS)).error);
});
