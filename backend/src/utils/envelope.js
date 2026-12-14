/**
 * The envelope a sender can put around a message (docs/ENVELOPE_DESIGN.md, "Final build").
 * Stored as one short design code, `paper.pattern.seal.typeface`, for example `kraft.linen.flame.classic`.
 * The recipient sees it before typing the password, so it is plain ids and says nothing about the content.
 *
 * Everything is checked against allow-lists here; the code is never trusted as free text.
 * The frontend copy of these lists is frontend/src/envelope/choices.js (a test keeps the two equal).
 */

export const PAPERS = [
  'kraft', 'cream', 'blush', 'sky', 'mint', 'lilac', 'sun', 'aqua', 'midnight', 'charcoal',
  'white', 'ivory', 'peach', 'coral', 'rose', 'iris', 'teal', 'sage', 'forest', 'olive',
  'gold', 'rust', 'wine', 'navy', 'slate', 'stone', 'denim', 'plum'
];
export const PATTERNS = [
  'plain', 'linen', 'dots', 'stripes', 'sheen', 'holo', 'grid', 'diagonal', 'checks', 'waves',
  'scales', 'stars', 'hearts', 'plaid', 'aurora', 'sunset', 'foil'
];
export const SEALS = ['flame', 'lock', 'key', 'flower', 'star', 'initial'];
export const TYPEFACES = ['classic', 'typewriter', 'handwritten', 'modern', 'elegant', 'slab'];

export const MAX_ENVELOPE_LENGTH = 64;

const CUSTOM_PAPER = /^custom-[0-9a-f]{6}$/;
const INITIAL_SEAL = /^initial-[A-Z]$/;
const OWN_SEAL = /^seal-[A-Za-z0-9_-]{16}$/;   // a user's own seal: `seal-` and the random id (nanoid(16)) of their user_seals row

/**
 * Check an envelope design code.
 * Returns { value } with the accepted code (or null when there is no envelope), or { error } for anything else.
 * A user's own seal (`seal-<id>`) is accepted here as a shape only: the route checks that it exists and is the sender's.
 */
export function parseEnvelope(input) {
  if (input === undefined || input === null || input === '') return { value: null };
  if (typeof input !== 'string' || input.length > MAX_ENVELOPE_LENGTH) return { error: 'Invalid envelope' };
  const parts = input.split('.');
  if (parts.length !== 4) return { error: 'Invalid envelope' };
  const [paper, pattern, seal, typeface] = parts;
  const paperOk = PAPERS.includes(paper) || CUSTOM_PAPER.test(paper);
  const sealOk = INITIAL_SEAL.test(seal) || OWN_SEAL.test(seal) || (seal !== 'initial' && SEALS.includes(seal));
  if (!paperOk || !PATTERNS.includes(pattern) || !sealOk || !TYPEFACES.includes(typeface)) {
    return { error: 'Invalid envelope' };
  }
  return { value: input };
}

/** The id of the user's own seal a code points at, or null (a built-in seal, or no envelope). */
export function ownSealId(code) {
  const seal = typeof code === 'string' ? code.split('.')[2] : null;
  return seal && OWN_SEAL.test(seal) ? seal.slice('seal-'.length) : null;
}

/** The same code with its own seal swapped for the flame (the owner deleted or replaced it). */
export function withFlameSeal(code) {
  const parts = code.split('.');
  parts[2] = 'flame';
  return parts.join('.');
}
