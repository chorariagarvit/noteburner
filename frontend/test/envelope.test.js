// The envelope design code (docs/ENVELOPE_DESIGN.md): the browser's lists and helpers must agree with the server's.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PAPERS, PATTERNS, GLYPHS, FONTS, DEFAULT_DESIGN, parseCode, toCode, normaliseHex, paperColour, luminance, textOn, MAX_CODE_LENGTH } from '../src/envelope/choices.js';
import { excerpt } from '../src/envelope/excerpt.js';
import { sendDesign, takeDesign } from '../src/envelope/handoff.js';
import * as server from '../../backend/src/utils/envelope.js';

test('the lists are the server\'s lists, in the same order', () => {
  assert.deepEqual(Object.keys(PAPERS), server.PAPERS);
  assert.deepEqual(Object.keys(PATTERNS), server.PATTERNS);
  assert.deepEqual(Object.keys(GLYPHS), server.SEALS);
  assert.deepEqual(Object.keys(FONTS), server.TYPEFACES);
  assert.equal(MAX_CODE_LENGTH, server.MAX_ENVELOPE_LENGTH);
});

test('every paper is a six-digit hex colour and every pattern has a CSS value', () => {
  for (const [id, hex] of Object.entries(PAPERS)) assert.match(hex, /^#[0-9a-f]{6}$/, id);
  for (const [id, p] of Object.entries(PATTERNS)) assert.equal(typeof p.v, 'string', id);
});

test('every seal except the initial has a drawing', () => {
  for (const [id, d] of Object.entries(GLYPHS)) if (id !== 'initial') assert.match(d, /^M[\d. -]+[A-Za-z]/, id);
});

test('a design becomes a code the server accepts, and back', () => {
  const designs = [
    { ...DEFAULT_DESIGN },
    { ...DEFAULT_DESIGN, paper: 'plum', pattern: 'aurora', seal: 'lock', font: 'slab' },
    { ...DEFAULT_DESIGN, paper: 'custom', custom: '#C9A27A', seal: 'initial', letter: 'M', font: 'handwritten' },
  ];
  for (const d of designs) {
    const code = toCode(d);
    assert.deepEqual(server.parseEnvelope(code), { value: code }, code);
    const back = parseCode(code);
    assert.equal(toCode(back), code);
  }
  assert.equal(toCode(designs[2]), 'custom-c9a27a.linen.initial-M.handwritten');
});

test('every single choice yields a code the server accepts', () => {
  for (const paper of Object.keys(PAPERS)) assert.ok(server.parseEnvelope(toCode({ ...DEFAULT_DESIGN, paper })).value, paper);
  for (const pattern of Object.keys(PATTERNS)) assert.ok(server.parseEnvelope(toCode({ ...DEFAULT_DESIGN, pattern })).value, pattern);
  for (const seal of Object.keys(GLYPHS)) assert.ok(server.parseEnvelope(toCode({ ...DEFAULT_DESIGN, seal })).value, seal);
  for (const font of Object.keys(FONTS)) assert.ok(server.parseEnvelope(toCode({ ...DEFAULT_DESIGN, font })).value, font);
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') assert.ok(server.parseEnvelope(toCode({ ...DEFAULT_DESIGN, seal: 'initial', letter })).value, letter);
});

test('a bad letter or colour is replaced by a safe default rather than written into the code', () => {
  assert.equal(toCode({ ...DEFAULT_DESIGN, seal: 'initial', letter: 'q' }), 'kraft.linen.initial-A.classic');
  assert.equal(toCode({ ...DEFAULT_DESIGN, paper: 'custom', custom: 'nonsense' }), 'custom-c9a27a.linen.flame.classic');
});

test('the browser and the server refuse the same codes', () => {
  const bad = ['', 'kraft.linen.flame', 'nope.linen.flame.classic', 'kraft.nope.flame.classic', 'kraft.linen.nope.classic', 'kraft.linen.flame.nope',
    'custom-C9A27A.linen.flame.classic', 'custom-c9a27.linen.flame.classic', 'kraft.linen.initial-m.classic', 'kraft.linen.initial.classic',
    'kraft.linen.seal-abc.classic', '<script>', 'kraft.linen.flame.classic.extra', 'x'.repeat(65), 42, null, undefined, {}];
  for (const code of bad) {
    assert.equal(parseCode(code), null, JSON.stringify(code));
    if (code !== '' && code != null) assert.ok(server.parseEnvelope(code).error, JSON.stringify(code));
  }
});

test('normaliseHex accepts three or six digits with or without the hash, and nothing else', () => {
  assert.equal(normaliseHex('#C9A27A'), '#c9a27a');
  assert.equal(normaliseHex('c9a27a'), '#c9a27a');
  assert.equal(normaliseHex('#abc'), '#aabbcc');
  assert.equal(normaliseHex(' ABC '), '#aabbcc');
  for (const bad of ['', '#12', '#12345', '#1234567', '#ggg', 'rgb(1,2,3)', null, undefined]) assert.equal(normaliseHex(bad), null, String(bad));
});

test('paperColour gives the swatch for a named paper and the typed colour for a custom one', () => {
  assert.equal(paperColour({ ...DEFAULT_DESIGN, paper: 'sky' }), PAPERS.sky);
  assert.equal(paperColour({ ...DEFAULT_DESIGN, paper: 'custom', custom: '#ABCDEF' }), '#abcdef');
  assert.equal(paperColour({ ...DEFAULT_DESIGN, paper: 'custom', custom: 'zzz' }), '#c9a27a');
});

test('label text on every paper has at least 4.5 to 1 contrast (WCAG AA)', () => {
  const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  for (const [id, hex] of Object.entries(PAPERS)) assert.ok(ratio(hex, textOn(hex)) >= 4.5, `${id}: ${ratio(hex, textOn(hex)).toFixed(2)}`);
  assert.equal(textOn('#ffffff'), '#000000');
  assert.equal(textOn('#000000'), '#ffffff');
});

test('the letter excerpt flattens whitespace and cuts long text', () => {
  assert.equal(excerpt('  Hi\n\nthere   you  '), 'Hi there you');
  assert.equal(excerpt(''), '');
  assert.equal(excerpt(null), '');
  const long = excerpt('word '.repeat(100));
  assert.ok(long.length <= 151 && long.endsWith('…'), long.length);
});

// ---- the hand-off between Envelope Studio and the create page (a stand-in for localStorage) ----
function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}
beforeEach(() => { Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: fakeStorage() }); });

test('a design sent from Studio is taken once by the create page', () => {
  assert.equal(sendDesign('sky.dots.lock.typewriter'), true);
  assert.equal(takeDesign(), 'sky.dots.lock.typewriter');
  assert.equal(takeDesign(), null);
});

test('only valid codes are sent, and a forged or stale hand-off is ignored', () => {
  assert.equal(sendDesign('<script>'), false);
  assert.equal(localStorage.data.size, 0);
  localStorage.setItem('nb-envelope-design', JSON.stringify({ code: '<script>', at: Date.now() }));
  assert.equal(takeDesign(), null);
  localStorage.setItem('nb-envelope-design', JSON.stringify({ code: 'sky.dots.lock.typewriter', at: Date.now() - 3 * 3600_000 }));
  assert.equal(takeDesign(), null);
  localStorage.setItem('nb-envelope-design', 'not json');
  assert.equal(takeDesign(), null);
  assert.equal(localStorage.data.size, 0);   // whatever was there is cleared
});

test('blocked storage is not a crash', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.equal(sendDesign('sky.dots.lock.typewriter'), false);
  assert.equal(takeDesign(), null);
});

// ---- Stage 2b: the letter with its file names ----
import { packLetter, unpackLetter, fileSize } from '../src/envelope/letter.js';

test('a plain message, or an envelope without files, is not changed by packing', () => {
  assert.equal(packLetter('hello', [{ name: 'a.pdf' }], false), 'hello');
  assert.equal(packLetter('hello', [], true), 'hello');
  assert.deepEqual(unpackLetter('hello'), { text: 'hello', files: [] });
});

test('packing carries the text and each file name, type and size through', () => {
  const packed = packLetter('see attached', [{ name: 'plan.pdf', type: 'application/pdf', size: 2048 }, { name: 'a.png', type: 'image/png', size: 10 }], true);
  assert.deepEqual(unpackLetter(packed), {
    text: 'see attached',
    files: [{ name: 'plan.pdf', type: 'application/pdf', size: 2048 }, { name: 'a.png', type: 'image/png', size: 10 }]
  });
});

test('a letter that only looks like a packed one is shown as it is', () => {
  for (const odd of ['{"nbLetter":1,', '{"nbLetter":1,"text":5,"files":[]}', '{"nbLetter":1,"text":"x"}']) {
    assert.deepEqual(unpackLetter(odd), { text: odd, files: [] });
  }
});

test('file sizes read as people write them', () => {
  assert.equal(fileSize(12), '12 B');
  assert.equal(fileSize(310 * 1024), '310 KB');
  assert.equal(fileSize(2.4 * 1024 * 1024), '2.4 MB');
});
