// The letter inside an envelope: the text, plus (when files are attached) what each file is called.
// The browser encrypts this whole thing, so the server never sees a file name. A plain message is untouched:
// only a message that was sent as an envelope with files is packed, and only an envelope page unpacks it.

const MARK = '{"nbLetter":1,';
const MAX_FILES = 20;
const MAX_NAME = 200;

/** What a page shows about one file. */
function describe(file) {
  return {
    n: String(file.name ?? '').slice(0, MAX_NAME),
    t: String(file.type ?? '').slice(0, 100),
    s: Number.isFinite(file.size) ? file.size : 0
  };
}

/** The text to encrypt. Without an envelope or without files it is the text itself. */
export function packLetter(text, files, hasEnvelope) {
  if (!hasEnvelope || !files || files.length === 0) return text;
  return JSON.stringify({ nbLetter: 1, text, files: files.slice(0, MAX_FILES).map(describe) });
}

/** Back from the decrypted text: `{ text, files }`, `files` being `[{ name, type, size }]` (empty for a plain letter). */
export function unpackLetter(decrypted) {
  if (typeof decrypted !== 'string' || !decrypted.startsWith(MARK)) return { text: decrypted, files: [] };
  try {
    const parsed = JSON.parse(decrypted);
    if (typeof parsed.text !== 'string' || !Array.isArray(parsed.files)) return { text: decrypted, files: [] };
    return {
      text: parsed.text,
      files: parsed.files.slice(0, MAX_FILES).map((f) => ({
        name: String(f?.n ?? '').slice(0, MAX_NAME),
        type: String(f?.t ?? '').slice(0, 100),
        size: Number.isFinite(f?.s) && f.s >= 0 ? f.s : 0
      }))
    };
  } catch {
    return { text: decrypted, files: [] };
  }
}

/** "2.4 MB", "310 KB", "12 B". */
export function fileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes || 0)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
