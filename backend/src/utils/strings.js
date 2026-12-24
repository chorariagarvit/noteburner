/**
 * Small string helpers that run in linear time. They replace regular expressions such as /\/+$/
 * or /<[^>]*>/g, which can take quadratic time on long inputs made of the repeated character.
 */

/** Remove every `char` from the end of `text`. */
export function trimEnd(text, char) {
  let end = text.length;
  while (end > 0 && text[end - 1] === char) end--;
  return text.slice(0, end);
}

/** Remove every `char` from both ends of `text`. */
export function trimChar(text, char) {
  let start = 0;
  while (start < text.length && text[start] === char) start++;
  return trimEnd(text.slice(start), char);
}

/** Remove `<...>` tags. A `<` with no closing `>` is kept as text. */
export function stripTags(html) {
  let out = '';
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) return out + html.slice(i);
    const close = html.indexOf('>', open + 1);
    if (close === -1) return out + html.slice(i);
    out += html.slice(i, open);
    i = close + 1;
  }
  return out;
}

/** Cheap address check: one @, no whitespace, a name before it, and a dotted domain after it. */
// RFC 5321: an address is at most 254 characters
export const MAX_EMAIL_LENGTH = 254;

export function isEmailShaped(email) {
  if (typeof email !== 'string' || email.length > MAX_EMAIL_LENGTH || /\s/.test(email)) return false;
  const at = email.indexOf('@');
  if (at < 1 || at !== email.lastIndexOf('@')) return false;
  const domain = email.slice(at + 1);
  const dot = domain.indexOf('.', 1);
  return dot !== -1 && dot < domain.length - 1;
}

/**
 * A name typed by someone else, made safe to put in an email sent in NoteBurner's name: short, one line, and
 * with nothing a mail client would turn into a link or an address.
 */
export function plainName(text, max = 60) {
  return String(text ?? '').replace(/[./\\:@]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
