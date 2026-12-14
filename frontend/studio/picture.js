// Reads the picture a user chose for their seal into pixels, in the browser. The file is drawn to a canvas through an
// <img> (so an SVG can never run a script or load anything) and is never uploaded: only the traced outline is.
import { TRACE_SIZE } from '../src/envelope/trace';

export const MAX_PICTURE_BYTES = 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);

/** Throws an Error whose message is 'big', 'type' or 'read'; otherwise returns the RGBA pixels of a TRACE_SIZE square. */
export async function loadPixels(file) {
  if (file.size > MAX_PICTURE_BYTES) throw new Error('big');
  const looksSvg = /\.svg$/i.test(file.name);
  if (!TYPES.has(file.type) && !looksSvg) throw new Error('type');

  const url = URL.createObjectURL(file);
  let image;
  try {
    image = new Image();
    image.src = url;
    await image.decode();
  } catch {
    throw new Error('read');
  } finally {
    URL.revokeObjectURL(url);
  }

  const canvas = document.createElement('canvas');
  canvas.width = TRACE_SIZE;
  canvas.height = TRACE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = image.naturalWidth || TRACE_SIZE;
  const h = image.naturalHeight || TRACE_SIZE;
  const scale = Math.min(TRACE_SIZE / w, TRACE_SIZE / h);
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));
  const dx = Math.floor((TRACE_SIZE - dw) / 2);
  const dy = Math.floor((TRACE_SIZE - dh) / 2);
  ctx.drawImage(image, dx, dy, dw, dh);

  // A picture with no see-through part is read by brightness: its empty margins must count as light, not as see-through
  const drawn = ctx.getImageData(dx, dy, dw, dh).data;
  let opaque = true;
  for (let i = 3; i < drawn.length; i += 4) if (drawn[i] < 250) { opaque = false; break; }
  if (opaque) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, TRACE_SIZE, TRACE_SIZE);
  }
  return ctx.getImageData(0, 0, TRACE_SIZE, TRACE_SIZE).data;
}
