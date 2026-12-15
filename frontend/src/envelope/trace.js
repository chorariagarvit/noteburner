// Turns the picture a user chose for their seal into one outline (docs/ENVELOPE_DESIGN.md, "Your own seal").
// Pure functions on pixel data, so they can be tested without a browser. The picture itself is never sent anywhere:
// only the path this produces is, and the server checks it again.
import { MAX_SEAL_COMMANDS, MAX_SEAL_PATH_CHARS, parseSealPath } from './sealPath.js';

export const TRACE_SIZE = 256;
const FIT = 52;                       // the mark fills a square this wide, centred in the seal's 100 by 100 box (inside the pressed ring)
const MIN_LOOP_EDGES = 12;            // specks smaller than this are dropped

/**
 * Which pixels are the shape. A picture with see-through parts uses them (opaque is the shape); any other picture
 * uses brightness (darker than `threshold`, 0 to 255, is the shape). `invert` swaps the two.
 */
export function maskFromPixels(rgba, size, { threshold = 128, invert = false } = {}) {
  const mask = new Uint8Array(size * size);
  const seeThrough = hasSeeThroughPixels(rgba);
  for (let p = 0; p < size * size; p++) {
    const on = isShape(rgba, p * 4, seeThrough, threshold);
    mask[p] = on === !invert ? 1 : 0;
  }
  return mask;
}

function hasSeeThroughPixels(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 250) return true;
  return false;
}

function isShape(rgba, at, seeThrough, threshold) {
  if (seeThrough) return rgba[at + 3] >= 128;
  return 0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2] < threshold;
}

// ---- outlines of the shape on the pixel grid ----

const vertexKey = (x, y, size) => y * (size + 1) + x;

/** The four sides of a shape pixel, clockwise, each with the neighbour that would have to be empty for it to be an edge. */
const SIDES = [
  { nx: 0, ny: -1, from: [0, 0], to: [1, 0] },
  { nx: 1, ny: 0, from: [1, 0], to: [1, 1] },
  { nx: 0, ny: 1, from: [1, 1], to: [0, 1] },
  { nx: -1, ny: 0, from: [0, 1], to: [0, 0] },
];

/** Record the open sides of the shape pixel at (x, y) as directed edges, keyed by their start vertex. */
function addOpenSides(out, x, y, on, size) {
  for (const side of SIDES) {
    if (on(x + side.nx, y + side.ny)) continue;
    const from = [x + side.from[0], y + side.from[1]];
    const to = [x + side.to[0], y + side.to[1]];
    const k = vertexKey(from[0], from[1], size);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push({ from, x: to[0], y: to[1], dx: to[0] - from[0], dy: to[1] - from[1], used: false });
  }
}

/** Every pixel edge that has shape on one side and none on the other, clockwise around the shape, by start vertex. */
function boundaryEdges(mask, size) {
  const out = new Map();
  const on = (x, y) => x >= 0 && y >= 0 && x < size && y < size && mask[y * size + x] === 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (on(x, y)) addOpenSides(out, x, y, on, size);
  }
  return out;
}

/** Cross product of two steps: positive is a clockwise (right) turn on screen. */
function turn(a, b) { return a.dx * b.dy - a.dy * b.dx; }

/** Follow edges from `first` until none is left to take. Every vertex has as many edges in as out, so this ends where it began. */
function walkLoop(out, first, size) {
  const loop = [];
  let edge = first;
  while (edge) {
    edge.used = true;
    loop.push(edge.from);
    const next = (out.get(vertexKey(edge.x, edge.y, size)) ?? []).filter((e) => !e.used);
    // at a pinch point take the sharpest right turn, so blobs that only touch stay apart where they can
    edge = next.length > 1 ? next.reduce((best, e) => (turn(edge, e) > turn(edge, best) ? e : best)) : next[0];
  }
  return loop;
}

/** Closed loops of vertices [[x, y], ...] around every blob and hole. */
function boundaryLoops(mask, size) {
  const out = boundaryEdges(mask, size);
  const loops = [];
  for (const edges of out.values()) {
    for (const first of edges) {
      if (first.used) continue;
      const loop = walkLoop(out, first, size);
      if (loop.length >= MIN_LOOP_EDGES) loops.push(loop);
    }
  }
  return loops;
}

// ---- simplifying ----

function distToSegment(p, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(points, tolerance) {
  if (points.length < 3) return points;
  let index = 0; let max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], points[0], points[points.length - 1]);
    if (d > max) { max = d; index = i; }
  }
  if (max <= tolerance) return [points[0], points[points.length - 1]];
  const left = douglasPeucker(points.slice(0, index + 1), tolerance);
  return [...left.slice(0, -1), ...douglasPeucker(points.slice(index), tolerance)];
}

/** A closed loop, simplified: split at the point furthest from the start so both halves are open runs. */
function simplifyLoop(loop, tolerance) {
  let far = 0; let best = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > best) { best = d; far = i; }
  }
  const a = douglasPeucker(loop.slice(0, far + 1), tolerance);
  const b = douglasPeucker([...loop.slice(far), loop[0]], tolerance);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

const round = (n) => Math.round(n * 10) / 10;

/** How to move the traced loops into the seal's box: one scale and offset for the whole drawing, so it keeps its proportions. */
function fitToBox(loops) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const loop of loops) {
    for (const [x, y] of loop) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  }
  const scale = FIT / (Math.max(maxX - minX, maxY - minY) || 1);
  return { scale, offX: 50 - ((maxX - minX) * scale) / 2 - minX * scale, offY: 50 - ((maxY - minY) * scale) / 2 - minY * scale };
}

/** The path text for these loops at one tolerance, and how many commands it has. */
function pathFor(loops, tolerance, { scale, offX, offY }) {
  const parts = [];
  let commands = 0;
  for (const loop of loops) {
    const points = simplifyLoop(loop, tolerance);
    if (points.length < 3) continue;
    const outline = points.map(([x, y]) => [round(x * scale + offX), round(y * scale + offY)].join(' ')).join('L');
    parts.push(`M${outline}Z`);
    commands += points.length + 1;
  }
  return { d: parts.join(''), commands };
}

/**
 * Trace a mask into a path in the seal's box. Returns `{ d, commands, coverage }`, or `{ error }`: 'empty' (nothing to
 * draw), 'full' (the whole picture is shape, usually a wrong threshold), 'complex' (too detailed even when simplified).
 */
export function traceMask(mask, size = TRACE_SIZE) {
  const filled = mask.reduce((n, v) => n + v, 0);
  const coverage = filled / (size * size);
  if (filled === 0) return { error: 'empty' };
  if (coverage > 0.95) return { error: 'full' };
  const loops = boundaryLoops(mask, size);
  if (loops.length === 0) return { error: 'empty' };
  const fit = fitToBox(loops);
  // coarser tolerance until it fits the server's limits
  for (let tolerance = 0.8; tolerance < 40; tolerance *= 1.4) {
    const { d, commands } = pathFor(loops, tolerance, fit);
    if (d === '') return { error: 'empty' };
    if (commands <= MAX_SEAL_COMMANDS - 10 && d.length <= MAX_SEAL_PATH_CHARS - 200) {
      const checked = parseSealPath(d);
      return checked.error ? { error: 'invalid' } : { d: checked.value, commands, coverage };
    }
  }
  return { error: 'complex' };
}
