/**
 * The outline of a user's own seal (docs/ENVELOPE_DESIGN.md, "Your own seal"). The browser traces the picture the
 * user chose into one path in a 100 by 100 box; only that text is stored. The path is drawn by our own SVG template,
 * so it must be nothing but drawing commands: this check is strict on purpose, and the browser applies the same one.
 * This is the browser's copy of backend/src/utils/sealPath.js (a test keeps the two equal).
 */

export const MAX_SEAL_PATH_CHARS = 8192;
export const MAX_SEAL_COMMANDS = 600;
export const SEAL_BOX = 100;

// absolute move, line, quadratic, cubic and close only; numbers with at most two decimals
const NUMBER = String.raw`-?\d{1,3}(?:\.\d{1,2})?`;
const COMMAND = new RegExp(String.raw`^([MLQCZ])((?:\s?${NUMBER}(?:[\s,]${NUMBER})*)?)$`);
const ARGUMENTS = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };

/** Returns `{ value }` (the path, tidied) or `{ error }`. */
export function parseSealPath(input) {
  if (typeof input !== 'string' || input.length === 0) return { error: 'Seal outline is required' };
  if (input.length > MAX_SEAL_PATH_CHARS) return { error: 'Seal outline is too large' };
  // split in front of each command letter
  const commands = input.trim().split(/(?=[MLQCZ])/);
  if (commands.length === 0 || commands.length > MAX_SEAL_COMMANDS) return { error: 'Seal outline has too many commands' };
  if (!commands[0].startsWith('M')) return { error: 'Seal outline must start with a move' };
  for (const raw of commands) {
    const part = raw.trim();
    const match = COMMAND.exec(part);
    if (!match) return { error: 'Seal outline is not a plain path' };
    const numbers = match[2].trim() === '' ? [] : match[2].trim().split(/[\s,]+/).map(Number);
    const perCommand = ARGUMENTS[match[1]];
    if (perCommand === 0 ? numbers.length !== 0 : numbers.length === 0 || numbers.length % perCommand !== 0) {
      return { error: 'Seal outline has a command with the wrong number of values' };
    }
    if (numbers.some((n) => !Number.isFinite(n) || n < 0 || n > SEAL_BOX)) return { error: 'Seal outline leaves its box' };
  }
  return { value: commands.map((c) => c.trim()).join('') };
}
