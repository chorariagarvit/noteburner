// How Envelope Studio hands a design back to the create page: a plain design code (docs/ENVELOPE_DESIGN.md),
// passed through this browser's storage, so no server request and nothing in a URL. The two pages are the same site,
// so they share storage. Studio opens in its own tab; the create page picks the code up as soon as it arrives.
import { parseCode } from './choices.js';

const KEY = 'nb-envelope-design';
const FRESH_MS = 30 * 60 * 1000; // an old, forgotten hand-off must not decorate a later message

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Studio: leave the chosen design for the create page. Returns false when the browser blocks storage. */
export function sendDesign(code) {
  const store = storage();
  if (!store || !parseCode(code)) return false;
  try { store.setItem(KEY, JSON.stringify({ code, at: Date.now() })); return true; } catch { return false; }
}

/** Create page: take the waiting design (once), or null. */
export function takeDesign() {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    if (raw === null) return null;
    store.removeItem(KEY);
    const { code, at } = JSON.parse(raw);
    return Date.now() - at < FRESH_MS && parseCode(code) ? code : null;
  } catch { return null; }
}

/** Create page: be told when Studio (another tab) sends a design. Returns the function that stops listening. */
export function onDesign(callback) {
  const listener = (event) => {
    if (event.key !== KEY || event.newValue === null) return;
    const code = takeDesign();
    if (code) callback(code);
  };
  globalThis.addEventListener('storage', listener);
  return () => globalThis.removeEventListener('storage', listener);
}
