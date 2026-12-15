/**
 * The envelope a message can be sent in (docs/ENVELOPE_DESIGN.md): the paper, a pattern, a wax seal and the letter's typeface,
 * kept as one short design code, `paper.pattern.seal.typeface`, for example `kraft.linen.flame.classic`.
 * The recipient sees it before typing the password, so it is plain ids and says nothing about the message.
 *
 * The lists below are the website's (backend/src/utils/envelope.js and frontend/src/envelope/choices.js); a test keeps them equal.
 * The popup offers the built-in seals (a letter on the seal, a colour of your own and your own seal need Envelope Studio).
 *
 * A classic browser script (like crypto.js): top-level functions, no exports.
 */
const ENVELOPE_PAPERS = {
  kraft: '#d9b98a', cream: '#f1e6cf', blush: '#efc3c0', sky: '#b9d8f4', mint: '#bfe8d3', lilac: '#d6c9f2',
  sun: '#f7df8a', aqua: '#5fe0e4', midnight: '#2b3a55', charcoal: '#3a3d42', white: '#fbfbf8', ivory: '#f6efd9',
  peach: '#f7c9a5', coral: '#f4978e', rose: '#e27b95', iris: '#b9a6e6', teal: '#3fb5ab', sage: '#a9c3a0',
  forest: '#2f5d46', olive: '#8a8f4a', gold: '#d9a62b', rust: '#b4532a', wine: '#6e2536', navy: '#1f2f5c',
  slate: '#6b7a8c', stone: '#bdb6aa', denim: '#4a6fa5', plum: '#6a3f77'
};
const ENVELOPE_PATTERNS = ['plain', 'linen', 'dots', 'stripes', 'sheen', 'holo', 'grid', 'diagonal', 'checks', 'waves', 'scales', 'stars', 'hearts', 'plaid', 'aurora', 'sunset', 'foil'];
const ENVELOPE_SEALS = ['flame', 'lock', 'key', 'flower', 'star'];
const ENVELOPE_FONTS = ['classic', 'typewriter', 'handwritten', 'modern', 'elegant', 'slab'];
const ENVELOPE_DEFAULT = { paper: 'kraft', pattern: 'linen', seal: 'flame', font: 'classic' };

/** "kraft" becomes "Kraft": the name shown in the popup. */
function envelopeLabel(id) {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

/** The design code for a choice, or null when any part is not on the lists (nothing odd is ever sent). */
function envelopeCode(choice) {
  const { paper, pattern, seal, font } = choice || {};
  if (typeof paper !== 'string' || !Object.hasOwn(ENVELOPE_PAPERS, paper) || !ENVELOPE_PATTERNS.includes(pattern) || !ENVELOPE_SEALS.includes(seal) || !ENVELOPE_FONTS.includes(font)) return null;
  return `${paper}.${pattern}.${seal}.${font}`;
}

/** What chrome.storage.sync kept (`envelope`: { on, paper, pattern, seal, font }), with every part checked and defaults for the rest. */
function readEnvelopeChoice(stored = {}) {
  const saved = stored.envelope && typeof stored.envelope === 'object' ? stored.envelope : {};
  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  return {
    on: saved.on === true,
    paper: pick(saved.paper, Object.keys(ENVELOPE_PAPERS), ENVELOPE_DEFAULT.paper),
    pattern: pick(saved.pattern, ENVELOPE_PATTERNS, ENVELOPE_DEFAULT.pattern),
    seal: pick(saved.seal, ENVELOPE_SEALS, ENVELOPE_DEFAULT.seal),
    font: pick(saved.font, ENVELOPE_FONTS, ENVELOPE_DEFAULT.font),
  };
}
