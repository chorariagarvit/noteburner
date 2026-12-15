// What a sender can pick for an envelope, and the short "design code" that carries the pick
// (docs/ENVELOPE_DESIGN.md). The lists must stay equal to backend/src/utils/envelope.js: a test checks it.
// Names shown to people are translated (locales: envelope.paper.*, envelope.pattern.*, envelope.seal.*, envelope.font.*).

export const PAPERS = {
  kraft: '#d9b98a', cream: '#f1e6cf', blush: '#efc3c0', sky: '#b9d8f4', mint: '#bfe8d3', lilac: '#d6c9f2',
  sun: '#f7df8a', aqua: '#5fe0e4', midnight: '#2b3a55', charcoal: '#3a3d42', white: '#fbfbf8', ivory: '#f6efd9',
  peach: '#f7c9a5', coral: '#f4978e', rose: '#e27b95', iris: '#b9a6e6', teal: '#3fb5ab', sage: '#a9c3a0',
  forest: '#2f5d46', olive: '#8a8f4a', gold: '#d9a62b', rust: '#b4532a', wine: '#6e2536', navy: '#1f2f5c',
  slate: '#6b7a8c', stone: '#bdb6aa', denim: '#4a6fa5', plum: '#6a3f77',
};
export const DEFAULT_CUSTOM_PAPER = '#c9a27a';

// Overlays laid over the paper. `v` is a CSS background value; `blend` the blend mode when it needs one.
export const PATTERNS = {
  plain: { v: 'none' },
  linen: { v: 'repeating-linear-gradient(45deg, #0000 0 3px, #0000000f 3px 4px), repeating-linear-gradient(-45deg, #0000 0 3px, #0000000a 3px 4px)' },
  dots: { v: 'radial-gradient(#00000022 1.3px, #0000 1.8px) 0 0 / 11px 11px' },
  stripes: { v: 'repeating-linear-gradient(90deg, #0000 0 16px, #ffffff33 16px 32px)' },
  sheen: { v: 'linear-gradient(135deg, #ffffff55, #0000 45%, #00000030)' },
  holo: { v: 'conic-gradient(from 200deg at 30% 15%, #ff6ec7aa, #7873f5aa, #4ade80aa, #facc15aa, #ff6ec7aa)', blend: 'soft-light' },
  grid: { v: 'linear-gradient(#0000001a 1px, #0000 1px) 0 0 / 14px 14px, linear-gradient(90deg, #0000001a 1px, #0000 1px) 0 0 / 14px 14px' },
  diagonal: { v: 'repeating-linear-gradient(135deg, #0000 0 9px, #0000001a 9px 11px)' },
  checks: { v: 'conic-gradient(#0000001a 25%, #0000 0 50%, #0000001a 0 75%, #0000 0) 0 0 / 22px 22px' },
  waves: { v: 'radial-gradient(circle at 50% 0, #0000 11px, #00000018 12px 14px, #0000 15px) 0 0 / 28px 14px' },
  scales: { v: 'radial-gradient(circle at 50% 100%, #0000 0 9px, #00000020 10px 11px, #0000 12px) 0 0 / 22px 12px' },
  stars: { v: 'radial-gradient(#ffffff99 1.2px, #0000 1.6px) 0 0 / 17px 17px, radial-gradient(#00000026 1px, #0000 1.4px) 8px 8px / 17px 17px' },
  hearts: { v: 'radial-gradient(#00000026 2px, #0000 2.4px) 0 0 / 14px 14px, radial-gradient(#00000026 2px, #0000 2.4px) 7px 7px / 14px 14px' }, // shown as "Dotted rows"
  plaid: { v: 'repeating-linear-gradient(0deg, #00000014 0 8px, #0000 8px 24px), repeating-linear-gradient(90deg, #00000014 0 8px, #0000 8px 24px)' },
  aurora: { v: 'linear-gradient(120deg, #34d3994d, #60a5fa4d 40%, #c084fc4d 70%, #f472b64d)', blend: 'soft-light' },
  sunset: { v: 'linear-gradient(180deg, #fb923c55, #f472b633 55%, #6366f155)', blend: 'soft-light' },
  foil: { v: 'linear-gradient(115deg, #ffffff00 20%, #ffffff77 32%, #ffffff00 44%, #ffffff55 58%, #ffffff00 70%)' },
};

// Each seal is a path drawn inside a 100 x 100 box and pressed into the wax. `initial` is one letter, drawn as text.
export const GLYPHS = {
  flame: 'M50 22c4 10 16 16 16 32 0 12-8 22-16 22s-16-10-16-22c0-8 4-12 8-18 0 6 3 9 6 9 0-8-2-14 2-23z',
  lock: 'M41 46V38a9 9 0 0 1 18 0v8h-5v-8a4 4 0 0 0-8 0v8zM36 46h28a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4V50a4 4 0 0 1 4-4zM50 54a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM48 60h4l1.5 9h-7z',
  key: 'M50 27a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM50 33a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM47.5 46h5v27h-5zM52.5 60h6.5v4.5h-6.5zM52.5 67h4.5v4.5h-4.5z',
  flower: 'M50 28c6 0 9 6 7 12 6-2 12 1 12 7s-6 9-12 7c2 6-1 12-7 12s-9-6-7-12c-6 2-12-1-12-7s6-9 12-7c-2-6 1-12 7-12zm0 14a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  star: 'M50 26l7 16 17 2-13 12 4 17-15-9-15 9 4-17-13-12 17-2z',
  initial: '',
};

// Six typefaces, all already on the visitor's device: nothing is downloaded.
export const FONTS = {
  classic: { stack: "Georgia, 'Times New Roman', serif", size: '16px' },
  typewriter: { stack: "'Courier New', Courier, 'Liberation Mono', monospace", size: '15px' },
  handwritten: { stack: "'Segoe Script', 'Bradley Hand', 'Lucida Handwriting', 'Snell Roundhand', 'Apple Chancery', 'Z003', 'URW Chancery L', 'Comic Sans MS', cursive", size: '17px' },
  modern: { stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", size: '15px' },
  elegant: { stack: "'Palatino Linotype', 'Book Antiqua', Palatino, 'URW Palladio L', serif", size: '16px', style: 'italic' },
  slab: { stack: "Rockwell, 'Roboto Slab', 'Courier New', serif", size: '15px', weight: '700' },
};

export const DEFAULT_DESIGN = Object.freeze({ paper: 'kraft', custom: DEFAULT_CUSTOM_PAPER, pattern: 'linen', seal: 'flame', letter: 'A', font: 'classic' });
export const MAX_CODE_LENGTH = 64;

const DRAWING_ONLY = /^M[MLQCZ0-9\s.,-]*$/;     // an outline is nothing but drawing commands and numbers
const OWN_SEAL = /^seal-[A-Za-z0-9_-]{16}$/;   // a user's own seal: `seal-` and its random id (see backend/src/utils/envelope.js)

const HEX6 = /^#[0-9a-f]{6}$/i;

/** Expand and normalise a typed colour ("#abc", "ABC", "#C9A27A") to "#c9a27a", or null when it is not a colour. */
export function normaliseHex(text) {
  let t = String(text ?? '').trim();
  if (t && !t.startsWith('#')) t = `#${t}`;
  if (/^#[0-9a-f]{3}$/i.test(t)) t = `#${t.slice(1).split('').map((c) => c + c).join('')}`;
  return HEX6.test(t) ? t.toLowerCase() : null;
}

/** The design as the short code the server stores: paper.pattern.seal.typeface (see backend/src/utils/envelope.js). */
export function toCode(d) {
  const paper = d.paper === 'custom' ? `custom-${(normaliseHex(d.custom) ?? DEFAULT_CUSTOM_PAPER).slice(1)}` : d.paper;
  let seal = d.seal;
  if (d.seal === 'initial') seal = `initial-${/^[A-Z]$/.test(d.letter) ? d.letter : 'A'}`;
  if (d.seal === 'own') seal = OWN_SEAL.test(`seal-${d.sealId}`) ? `seal-${d.sealId}` : 'flame';
  return `${paper}.${d.pattern}.${seal}.${d.font}`;
}

/**
 * A code back into a design, or null when it is not one this version knows (the caller then shows no envelope).
 * A user's own seal also needs its outline (`sealPath`, from /meta or the owner's account); without a valid one the flame is shown.
 */
export function parseCode(code, sealPath = null) {
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) return null;
  const parts = code.split('.');
  if (parts.length !== 4) return null;
  const [p, pattern, s, font] = parts;
  const design = { ...DEFAULT_DESIGN, pattern, font };
  if (/^custom-[0-9a-f]{6}$/.test(p)) { design.paper = 'custom'; design.custom = `#${p.slice(7)}`; }
  else if (p in PAPERS) design.paper = p;
  else return null;
  if (/^initial-[A-Z]$/.test(s)) { design.seal = 'initial'; design.letter = s.slice(8); }
  else if (OWN_SEAL.test(s)) Object.assign(design, ownSeal(s.slice(5), sealPath));
  else if (s in GLYPHS && s !== 'initial') design.seal = s;
  else return null;
  if (!(pattern in PATTERNS) || !(font in FONTS)) return null;
  return design;
}

/** The seal part of a design for a user's own seal: with a valid outline it is drawn, otherwise the flame is. */
function ownSeal(sealId, sealPath) {
  if (sealPath === null || sealPath === undefined) return { seal: 'own', sealId, sealPath: null };   // the outline is still to come
  // The server already checked the outline strictly (sealPath.js); here only drawing characters are let through, and it is
  // only ever used as an SVG attribute, which React escapes. (The full grammar lives with the uploader, not in every recipient.)
  return typeof sealPath === 'string' && sealPath.length <= 8192 && DRAWING_ONLY.test(sealPath)
    ? { seal: 'own', sealId, sealPath }
    : { seal: 'flame' };
}

export const paperColour = (d) => (d.paper === 'custom' ? normaliseHex(d.custom) ?? DEFAULT_CUSTOM_PAPER : PAPERS[d.paper]);

const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** WCAG relative luminance of a "#rrggbb" colour. */
export function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
/** Black or white text, whichever has the better contrast on this background (always at least 4.5 to 1 for black or white). */
export const textOn = (hex) => (luminance(hex) > 0.179 ? '#000000' : '#ffffff');
