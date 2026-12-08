// Custom URL slug validation and sanitization
import { trimChar } from './strings.js';

export const MIN_SLUG_LENGTH = 6;

// Common profanity list (basic filter)
const PROFANITY_LIST = [
  'fuck', 'shit', 'damn', 'ass', 'bitch', 'bastard', 'crap',
  'dick', 'piss', 'cunt', 'slut', 'whore', 'fag', 'nazi',
  'porn', 'sex', 'nude', 'xxx', 'penis', 'vagina'
];

// Reserved slugs that cannot be used
const RESERVED_SLUGS = new Set([
  'api', 'admin', 'login', 'signup', 'logout', 'settings',
  'about', 'help', 'support', 'contact', 'privacy', 'terms',
  'm', 'message', 'messages', 'media', 'stats', 'health',
  'test', 'demo', 'example', 'null', 'undefined'
]);

/**
 * Validate custom URL slug
 * @param {string} slug - The custom slug to validate
 * @returns {{valid: boolean, error?: string}} Validation result
 */
export function validateSlug(slug) {
  // Check if slug is provided
  if (!slug || typeof slug !== 'string') {
    return { valid: false, error: 'Slug is required' };
  }

  // Trim whitespace
  slug = slug.trim();

  // Check length (6-20 characters). Short slugs can be guessed one by one; links made before this rule keep working.
  if (slug.length < MIN_SLUG_LENGTH) {
    return { valid: false, error: `Slug must be at least ${MIN_SLUG_LENGTH} characters long` };
  }
  
  if (slug.length > 20) {
    return { valid: false, error: 'Slug must be 20 characters or less' };
  }

  // Check format (alphanumeric, hyphens, underscores only)
  const validFormat = /^[a-zA-Z0-9_-]+$/;
  if (!validFormat.test(slug)) {
    return { valid: false, error: 'Slug can only contain letters, numbers, hyphens, and underscores' };
  }

  // Must start with a letter or number
  if (!/^[a-zA-Z0-9]/.test(slug)) {
    return { valid: false, error: 'Slug must start with a letter or number' };
  }

  // Check for reserved slugs
  const lowerSlug = slug.toLowerCase();
  if (RESERVED_SLUGS.has(lowerSlug)) {
    return { valid: false, error: 'This slug is reserved and cannot be used' };
  }

  // Check for profanity
  if (containsProfanity(lowerSlug)) {
    return { valid: false, error: 'Slug contains inappropriate content' };
  }

  return { valid: true };
}

/**
 * Check if text contains profanity
 * @param {string} text - Text to check
 * @returns {boolean} True if profanity found
 */
function containsProfanity(text) {
  const lowerText = text.toLowerCase();
  
  // Check for exact matches and variations
  for (const word of PROFANITY_LIST) {
    // Exact match
    if (lowerText === word) return true;
    
    // Contains word with word boundaries
    const regex = new RegExp(String.raw`\b${word}\b`, 'i');
    if (regex.test(lowerText)) return true;
    
    // Check for leetspeak variations (4 for a, 3 for e, etc.)
    const leetWord = word
      .replaceAll('a', '[a4@]')
      .replaceAll('e', '[e3]')
      .replaceAll('i', '[i1!]')
      .replaceAll('o', '[o0]')
      .replaceAll('s', '[s5$]')
      .replaceAll('t', '[t7]');
    
    const leetRegex = new RegExp(leetWord, 'i');
    if (leetRegex.test(lowerText)) return true;
  }
  
  return false;
}

/**
 * Sanitize slug (remove invalid characters, convert to lowercase)
 * @param {string} slug - Raw slug input
 * @returns {string} Sanitized slug
 */
export function sanitizeSlug(slug) {
  if (!slug) return '';
  
  const cleaned = slug
    .toLowerCase()
    .trim()
    .replaceAll(/\s+/g, '-')             // Replace spaces with hyphens
    .replaceAll(/[^a-z0-9_-]/g, '')     // Remove invalid characters
    .replaceAll(/--+/g, '-');          // Replace multiple hyphens with single
  // Remove leading/trailing hyphens, then limit to 20 characters
  return trimChar(cleaned, '-').slice(0, 20);
}

/**
 * Generate a random slug (fallback when custom slug not provided)
 * @param {number} length - Length of slug (default 8)
 * @returns {string} Random slug
 */
export function generateRandomSlug(length = 8) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let slug = '';
  
  // First character must be a letter
  slug += 'abcdefghijklmnopqrstuvwxyz'[secureRandomInt(26)];
  
  // Remaining characters
  for (let i = 1; i < length; i++) {
    slug += chars[secureRandomInt(chars.length)];
  }
  
  return slug;
}

/**
 * Check if slug is available (backend use)
 * @param {Object} db - Database instance
 * @param {string} slug - Slug to check
 * @returns {Promise<boolean>} True if available
 */
export async function isSlugAvailable(db, slug) {
  if (!slug) return false;
  
  const result = await db.prepare(
    'SELECT token FROM messages WHERE custom_slug = ? LIMIT 1'
  ).bind(slug).first();
  
  return !result; // Available if no result found
}

function secureRandomInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}
