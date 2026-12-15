// The envelope design code (docs/ENVELOPE_DESIGN.md): the browser's lists and helpers must agree with the server's.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PAPERS, PATTERNS, GLYPHS, FONTS, DEFAULT_DESIGN, parseCode, toCode, normaliseHex, paperColour, luminance, textOn, MAX_CODE_LENGTH } from '../src/envelope/choices.js';
import { excerpt } from '../src/envelope/excerpt.js';
import { sendDesign, peekDesign, clearDesign } from '../src/envelope/handoff.js';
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

test('a design sent from Studio waits for the create page, however many times it starts, until it is cleared', () => {
  assert.equal(sendDesign('sky.dots.lock.typewriter'), true);
  for (let i = 0; i < 4; i++) assert.equal(peekDesign(), 'sky.dots.lock.typewriter');   // a reload or a second mount still finds it
  clearDesign();
  assert.equal(peekDesign(), null);
});

test('only valid codes are sent, and a forged or stale hand-off is ignored', () => {
  assert.equal(sendDesign('<script>'), false);
  assert.equal(localStorage.data.size, 0);
  localStorage.setItem('nb-envelope-design', JSON.stringify({ code: '<script>', at: Date.now() }));
  assert.equal(peekDesign(), null);
  localStorage.setItem('nb-envelope-design', JSON.stringify({ code: 'sky.dots.lock.typewriter', at: Date.now() - 3 * 3600_000 }));
  assert.equal(peekDesign(), null);
  localStorage.setItem('nb-envelope-design', 'not json');
  assert.equal(peekDesign(), null);
  assert.equal(localStorage.data.size, 0);   // whatever was there is cleared
});

test('blocked storage is not a crash', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.equal(sendDesign('sky.dots.lock.typewriter'), false);
  assert.equal(peekDesign(), null);
  assert.doesNotThrow(() => clearDesign());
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

// ---- Stage 2c: tracing a picture into a seal outline ----
import { maskFromPixels, traceMask, TRACE_SIZE } from '../src/envelope/trace.js';
import { parseSealPath } from '../src/envelope/sealPath.js';
import * as serverPath from '../../backend/src/utils/sealPath.js';

const N = TRACE_SIZE;
const maskOf = (inside) => { const m = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) m[y * N + x] = inside(x + 0.5, y + 0.5) ? 1 : 0; return m; };
const rgbaOf = (pixel) => { const a = new Uint8ClampedArray(N * N * 4); for (let p = 0; p < N * N; p++) a.set(pixel(p % N, Math.floor(p / N)), p * 4); return a; };

/** Even-odd fill of a traced path (M, L, Z only) onto a grid of the seal's 100 by 100 box. */
function rasterise(d, cells = 200) {
  const loops = d.split('M').filter(Boolean).map((part) => part.replace('Z', '').split('L').map((pt) => pt.trim().split(' ').map(Number)));
  const out = new Uint8Array(cells * cells);
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const px = ((gx + 0.5) * 100) / cells; const py = ((gy + 0.5) * 100) / cells;
      let inside = false;
      for (const loop of loops) {
        for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
          const [xi, yi] = loop[i]; const [xj, yj] = loop[j];
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      out[gy * cells + gx] = inside ? 1 : 0;
    }
  }
  return out;
}
/** How alike the traced path is to the original shape once both are in the seal's box (intersection over union). */
function overlap(original, d) {
  // the original's bounding box was scaled into the 52 unit square at the centre
  let minX = N; let minY = N; let maxX = 0; let maxY = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (original[y * N + x]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x + 1); minY = Math.min(minY, y); maxY = Math.max(maxY, y + 1); }
  const scale = 52 / Math.max(maxX - minX, maxY - minY);
  const cells = 200; const traced = rasterise(d, cells);
  let both = 0; let either = 0;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const sx = (((gx + 0.5) * 100) / cells - 50) / scale + (minX + maxX) / 2;
      const sy = (((gy + 0.5) * 100) / cells - 50) / scale + (minY + maxY) / 2;
      const was = sx >= 0 && sy >= 0 && sx < N && sy < N && original[Math.floor(sy) * N + Math.floor(sx)] === 1;
      const is = traced[gy * cells + gx] === 1;
      if (was && is) both++;
      if (was || is) either++;
    }
  }
  return both / either;
}

test('the shape is the see-through part of a picture, or its dark part when nothing is see-through', () => {
  const half = (x) => (x < N / 2);
  const withAlpha = maskFromPixels(rgbaOf((x) => [255, 255, 255, half(x) ? 255 : 0]), N);
  assert.equal(withAlpha[0], 1); assert.equal(withAlpha[N - 1], 0);          // white but opaque on the left: shape, because alpha decides
  const opaque = (x) => (half(x) ? [20, 20, 20, 255] : [240, 240, 240, 255]);
  const dark = maskFromPixels(rgbaOf(opaque), N);
  assert.equal(dark[0], 1); assert.equal(dark[N - 1], 0);
  const inverted = maskFromPixels(rgbaOf(opaque), N, { invert: true });
  assert.equal(inverted[0], 0); assert.equal(inverted[N - 1], 1);
  const strict = maskFromPixels(rgbaOf(() => [100, 100, 100, 255]), N, { threshold: 50 });
  assert.equal(strict[0], 0);
  assert.equal(maskFromPixels(rgbaOf(() => [100, 100, 100, 255]), N, { threshold: 200 })[0], 1);
});

test('tracing a square gives one outline in the middle of the seal that the server accepts', () => {
  const square = maskOf((x, y) => x > 60 && x < 190 && y > 60 && y < 190);
  const { d, commands } = traceMask(square);
  assert.ok(d && commands <= 600);
  assert.ok(parseSealPath(d).value && serverPath.parseSealPath(d).value);
  assert.equal(d.split('M').length - 1, 1);
  assert.ok(overlap(square, d) > 0.97, `overlap ${overlap(square, d)}`);
  const coords = d.match(/-?\d+(\.\d)?/g).map(Number);
  assert.ok(Math.min(...coords) >= 23.9 && Math.max(...coords) <= 76.1, 'inside the ring');
});

test('the outline keeps its holes, its shape and its way up', () => {
  const ring = maskOf((x, y) => { const r = Math.hypot(x - 128, y - 128); return r < 100 && r > 55; });
  const traced = traceMask(ring);
  assert.equal(traced.d.split('M').length - 1, 2);   // outside and inside
  assert.ok(overlap(ring, traced.d) > 0.95, `ring ${overlap(ring, traced.d)}`);

  // an off-centre arrow that is not symmetric: a mirrored or shifted trace would fail
  const arrow = maskOf((x, y) => (x > 30 && x < 150 && y > 100 && y < 130) || (x >= 150 && x < 220 && Math.abs(y - 115) < (220 - x) * 0.6));
  assert.ok(overlap(arrow, traceMask(arrow).d) > 0.95);
});

test('a detailed picture is simplified to fit, never refused for its size', () => {
  let seed = 7;
  const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const blobs = Array.from({ length: 60 }, () => ({ x: random() * N, y: random() * N, r: 4 + random() * 14 }));
  const noisy = maskOf((x, y) => blobs.some((b) => Math.hypot(x - b.x, y - b.y) < b.r));
  const traced = traceMask(noisy);
  assert.ok(traced.d, JSON.stringify(traced.error));
  assert.ok(traced.commands <= 600 && traced.d.length <= 8192);
  assert.ok(serverPath.parseSealPath(traced.d).value);
});

test('nothing to draw, or everything, is reported instead of traced', () => {
  assert.equal(traceMask(new Uint8Array(N * N)).error, 'empty');
  assert.equal(traceMask(new Uint8Array(N * N).fill(1)).error, 'full');
  assert.equal(traceMask(maskOf((x, y) => x > 100 && x < 102 && y > 100 && y < 102)).error, 'empty');   // a speck
});

test('the browser and the server accept exactly the same outlines', () => {
  const inputs = ['M10 10L90 10L90 90Z', ' M10 10 L90.5 10 L90 90.25 Z ', 'M0 0Q50 100 100 0', 'M0 0C10 20 30 40 50 60Z', 'M5,5L95,5L95,95Z',
    '', 'L1 1', 'M10 10A5 5 0 0 1 20 20', 'M10 10L20', 'M10 10L101 10Z', 'M10 10L-5 10Z', 'M10 10L10.123 10Z', 'M10 10L20 20<script>',
    `M1 1${'L2 2'.repeat(700)}`, 42, null];
  for (const input of inputs) assert.deepEqual(parseSealPath(input), serverPath.parseSealPath(input), String(input).slice(0, 30));
});

test('only an outline made of drawing characters is used for a seal of your own; anything else shows the flame', () => {
  const code = 'cream.dots.seal-AbC-_9xYz0123456.classic';
  assert.equal(parseCode(code, 'M10 10L90 10L90 90Z').sealPath, 'M10 10L90 10L90 90Z');
  assert.equal(parseCode(code).seal, 'own');             // the outline is still to come
  for (const bad of ['', 'L1 1', 'M1 1<script>', 'M1 1"onload="x', `M1 1${' 2'.repeat(5000)}`, 5, {}]) {
    assert.equal(parseCode(code, bad).seal, 'flame', JSON.stringify(bad).slice(0, 30));
  }
});
