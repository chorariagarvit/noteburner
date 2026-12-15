import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScripts, read } from './helpers.js';
import * as server from '../../backend/src/utils/envelope.js';
import { PAPERS } from '../../frontend/src/envelope/choices.js';

const env = loadScripts(['envelope.js'], [
  'ENVELOPE_PAPERS', 'ENVELOPE_PATTERNS', 'ENVELOPE_SEALS', 'ENVELOPE_FONTS', 'ENVELOPE_DEFAULT', 'envelopeCode', 'envelopeLabel', 'readEnvelopeChoice',
]);

test('the lists are the website\'s: the same papers (and colours), patterns, built-in seals and typefaces', () => {
  assert.deepEqual(Object.keys(env.ENVELOPE_PAPERS), server.PAPERS);
  assert.deepEqual({ ...env.ENVELOPE_PAPERS }, { ...PAPERS });                       // the same colours as the picture the recipient sees
  assert.deepEqual([...env.ENVELOPE_PATTERNS], server.PATTERNS);
  assert.deepEqual([...env.ENVELOPE_SEALS], server.SEALS.filter((s) => s !== 'initial'));   // a letter on the seal needs Envelope Studio
  assert.deepEqual([...env.ENVELOPE_FONTS], server.TYPEFACES);
});

test('every combination the popup can make is a code the server accepts', () => {
  let count = 0;
  for (const paper of Object.keys(env.ENVELOPE_PAPERS)) {
    for (const pattern of env.ENVELOPE_PATTERNS) {
      for (const seal of env.ENVELOPE_SEALS) {
        for (const font of env.ENVELOPE_FONTS) {
          const code = env.envelopeCode({ paper, pattern, seal, font });
          assert.equal(code, `${paper}.${pattern}.${seal}.${font}`);
          assert.deepEqual(server.parseEnvelope(code), { value: code });
          count += 1;
        }
      }
    }
  }
  assert.equal(count, 28 * 17 * 5 * 6);
});

test('anything that is not on the lists makes no code, so nothing odd is ever sent', () => {
  const good = { paper: 'kraft', pattern: 'linen', seal: 'flame', font: 'classic' };
  assert.equal(env.envelopeCode(good), 'kraft.linen.flame.classic');
  for (const part of ['paper', 'pattern', 'seal', 'font']) {
    for (const bad of ['', 'nope', 'KRAFT', 'kraft.linen', '__proto__', 'constructor', 'toString', undefined, null, 5, {}, ['kraft']]) {
      assert.equal(env.envelopeCode({ ...good, [part]: bad }), null, `${part}: ${JSON.stringify(bad)}`);
    }
  }
  assert.equal(env.envelopeCode('kraft.linen.flame.classic'), null);
  assert.equal(env.envelopeCode(null), null);
  assert.equal(env.envelopeCode(undefined), null);
  assert.equal(env.envelopeCode({ ...good, seal: 'initial' }), null);   // not offered here
});

test('what the browser stored is checked part by part, with defaults for the rest', () => {
  assert.deepEqual({ ...env.readEnvelopeChoice({}) }, { on: false, ...env.ENVELOPE_DEFAULT });
  assert.deepEqual({ ...env.readEnvelopeChoice() }, { on: false, ...env.ENVELOPE_DEFAULT });
  assert.deepEqual({ ...env.readEnvelopeChoice({ envelope: { on: true, paper: 'sky', pattern: 'dots', seal: 'lock', font: 'slab' } }) }, { on: true, paper: 'sky', pattern: 'dots', seal: 'lock', font: 'slab' });
  const mixed = env.readEnvelopeChoice({ envelope: { on: 'yes', paper: 'sky', pattern: 'nope', seal: { x: 1 }, font: 'elegant' } });
  assert.deepEqual({ ...mixed }, { on: false, paper: 'sky', pattern: env.ENVELOPE_DEFAULT.pattern, seal: env.ENVELOPE_DEFAULT.seal, font: 'elegant' });
  for (const junk of [null, 'text', 7, []]) assert.equal(env.readEnvelopeChoice({ envelope: junk }).on, false);
});

test('names shown in the popup are the ids with a capital', () => {
  assert.equal(env.envelopeLabel('kraft'), 'Kraft');
  assert.equal(env.envelopeLabel('typewriter'), 'Typewriter');
});

test('the popup loads the envelope lists before its own script, and the picker has its four lists and a way to Studio', () => {
  const html = read('popup.html');
  assert.ok(html.indexOf('envelope.js') < html.indexOf('popup.js'), 'envelope.js before popup.js');
  for (const id of ['envelopeOn', 'envelopeOptions', 'envelopePaper', 'envelopePattern', 'envelopeSeal', 'envelopeFont', 'envelopePreview', 'resultEnvelope']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /href="https:\/\/noteburner\.work\/studio\/"/);
  assert.match(read('popup.js'), /envelopeCode\(currentEnvelopeChoice\(\)\)/);
  assert.match(read('popup.js'), /createSecureMessage\(message, password, expiresIn, envelope\)/);
});
