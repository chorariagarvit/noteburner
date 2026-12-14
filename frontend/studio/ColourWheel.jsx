import { useCallback, useEffect, useRef, useState } from 'react';
import { normaliseHex } from '../src/envelope/choices';

// An RGB gamut wheel: hue around, saturation outwards, brightness on a slider, and a hex box for the keyboard.
const SIZE = 240;
const RES = 480;

const hsv2rgb = (h, s, v) => {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
};
const rgb2hsv = (r, g, b) => {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const mx = Math.max(rr, gg, bb), d = mx - Math.min(rr, gg, bb);
  let h = 0;
  if (d) {
    if (mx === rr) h = ((gg - bb) / d) % 6;
    else if (mx === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: mx ? d / mx : 0, v: mx };
};
const toHex = (rgb) => `#${rgb.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
const fromHex = (hex) => { const n = Number.parseInt(hex.slice(1), 16); return rgb2hsv(n >> 16, (n >> 8) & 255, n & 255); };

export default function ColourWheel({ initial, onApply, onCancel, t }) {
  const canvas = useRef(null);
  const [hsv, setHsv] = useState(() => fromHex(initial));
  const [text, setText] = useState(initial.toUpperCase());
  const [valid, setValid] = useState(true);
  const dragging = useRef(false);
  const hex = toHex(hsv2rgb(hsv.h, hsv.s, hsv.v));

  useEffect(() => {
    const ctx = canvas.current.getContext('2d');
    const img = ctx.createImageData(RES, RES), r0 = RES / 2;
    for (let y = 0; y < RES; y++) {
      for (let x = 0; x < RES; x++) {
        const dx = x - r0 + 0.5, dy = y - r0 + 0.5, d = Math.hypot(dx, dy), i = (y * RES + x) * 4;
        if (d > r0) continue;
        const [r, g, b] = hsv2rgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, Math.min(1, d / r0), hsv.v);
        img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = d > r0 - 1.5 ? 180 : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [hsv.v]);

  const pickAt = useCallback((e) => {
    const rc = canvas.current.getBoundingClientRect();
    const dx = e.clientX - rc.left - rc.width / 2, dy = e.clientY - rc.top - rc.height / 2;
    const next = { ...hsv, h: (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(dx, dy) / (rc.width / 2)) };
    setHsv(next); setText(toHex(hsv2rgb(next.h, next.s, next.v)).toUpperCase()); setValid(true);
  }, [hsv]);

  const onText = (e) => {
    setText(e.target.value);
    const normal = normaliseHex(e.target.value);
    setValid(normal !== null);
    if (normal) setHsv(fromHex(normal));
  };
  const apply = () => { if (valid) onApply(hex); };

  const rad = hsv.s * (SIZE / 2), a = hsv.h * Math.PI / 180;
  return (
    <div>
      <div className="relative mx-auto touch-none" style={{ width: SIZE, height: SIZE }}>
        <canvas
          ref={canvas} width={RES} height={RES} role="img" aria-label={t('envelope.customWheel')}
          className="block cursor-crosshair rounded-full ring-1 ring-gray-300 dark:ring-gray-600" style={{ width: SIZE, height: SIZE }}
          onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); pickAt(e); }}
          onPointerMove={(e) => { if (dragging.current) pickAt(e); }}
          onPointerUp={() => { dragging.current = false; }}
        />
        <span
          aria-hidden="true" className="pointer-events-none absolute h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-md"
          style={{ left: SIZE / 2 + Math.cos(a) * rad, top: SIZE / 2 + Math.sin(a) * rad }}
        />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <label htmlFor="nbe-bright" className="min-w-16 text-sm text-gray-600 dark:text-gray-300">{t('envelope.customBright')}</label>
        <input
          id="nbe-bright" type="range" min="0" max="100" value={Math.round(hsv.v * 100)} className="flex-1"
          onChange={(e) => { const v = e.target.value / 100; setHsv({ ...hsv, v }); setText(toHex(hsv2rgb(hsv.h, hsv.s, v)).toUpperCase()); setValid(true); }}
        />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <label htmlFor="nbe-hex" className="min-w-16 text-sm text-gray-600 dark:text-gray-300">{t('envelope.customHex')}</label>
        <input
          id="nbe-hex" type="text" maxLength={7} value={text} onChange={onText} spellCheck={false} autoComplete="off"
          aria-invalid={valid ? undefined : 'true'} aria-describedby="nbe-hex-help"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }}
          className="input-field flex-1 font-mono uppercase aria-[invalid=true]:border-red-600"
        />
        <span aria-hidden="true" className="h-9 w-9 shrink-0 rounded-lg border border-gray-300 dark:border-gray-600" style={{ background: hex }} />
      </div>
      <p id="nbe-hex-help" className="mt-2 text-xs text-gray-600 dark:text-gray-300">{t('envelope.customHelp')}</p>
      <div className="mt-5 flex justify-end gap-3">
        <button type="button" onClick={onCancel} className="btn-secondary">{t('envelope.cancel')}</button>
        <button type="button" onClick={apply} disabled={!valid} className="btn-primary">{t('envelope.customUse')}</button>
      </div>
    </div>
  );
}
