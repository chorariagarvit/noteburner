import { useEffect, useRef } from 'react';
import './burn.css';

/*
 * What a burning letter looks like: a lighter, embers, ash and a pile of ash (docs/ENVELOPE_DESIGN.md). Loaded by the scene
 * once the envelope is open (the Burn button only appears after the letter has unfolded, seconds later), so a recipient who
 * has not opened it yet does not download it. The scene's own `burning` class drives the animations in burn.css.
 */
const EMBERS = Array.from({ length: 22 }, (_, i) => ({
  left: `${(i * 37) % 100}%`, top: `${20 + ((i * 53) % 160)}px`, '--dx': `${((i * 29) % 40) - 20}px`, animationDelay: `${(0.9 + (i * 0.17) % 3.2).toFixed(2)}s`,
}));
const GREYS = ['#8a847e', '#6d6661', '#4a4440', '#2f2a27', '#a39d97'];
const ASH = Array.from({ length: 70 }, (_, i) => {
  const t = 1 + (i / 70) * 3.3, prog = (t - 0.9) / 3.4, letterH = 220;
  return {
    left: `${6 + ((i * 53) % 88)}%`, '--y0': `${Math.round(150 + (1 - prog) * letterH + ((i * 13) % 20))}px`, '--sway': `${((i * 17) % 40) - 20}px`,
    '--sz': `${3 + ((i * 7) % 5)}px`, '--c': GREYS[i % 5], '--del': `${t.toFixed(2)}s`, '--dur': `${(1.5 + ((i * 11) % 9) / 10).toFixed(2)}s`,
  };
});


export default function BurnLayer({ burn }) {
  const ashRef = useRef(null);
  // the flakes fall as far as this picture is tall
  useEffect(() => {
    if (burn && ashRef.current) ashRef.current.style.setProperty('--fall', `${(ashRef.current.offsetHeight || 330) - 14}px`);
  }, [burn]);
  return (
    <>
            <div className="embers" aria-hidden="true">{EMBERS.map((s, i) => <i key={i} style={s} />)}</div>
            <div className="ashfall" ref={ashRef} aria-hidden="true">{ASH.map((s, i) => <i key={i} style={s} />)}</div>
            <div className="pile" aria-hidden="true"><svg viewBox="0 0 200 58" preserveAspectRatio="none" focusable="false">
              <defs><linearGradient id="nbe-ash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8a847e" /><stop offset=".5" stopColor="#5a544f" /><stop offset="1" stopColor="#2b2724" /></linearGradient></defs>
              <path d="M0 58 C6 54 18 52 30 46 C44 40 52 30 68 26 C80 16 96 8 112 12 C124 6 138 14 148 22 C162 26 172 36 186 44 C194 49 198 54 200 58 Z" fill="url(#nbe-ash)" />
              <path d="M60 30 C78 20 96 12 112 14 C128 10 142 18 150 24 C130 20 118 18 104 22 C88 22 74 26 60 30 Z" fill="#a39d97" opacity=".55" />
              <g fill="#cfc9c3" opacity=".5"><circle cx="86" cy="22" r="1.6" /><circle cx="118" cy="20" r="1.3" /><circle cx="102" cy="30" r="1.5" /><circle cx="70" cy="36" r="1.3" /><circle cx="136" cy="32" r="1.5" /><circle cx="52" cy="44" r="1.2" /><circle cx="158" cy="40" r="1.2" /></g>
              <g fill="#1f1b19" opacity=".55"><circle cx="94" cy="40" r="2" /><circle cx="126" cy="38" r="1.7" /><circle cx="76" cy="46" r="1.8" /><circle cx="146" cy="46" r="1.6" /><circle cx="108" cy="48" r="2.2" /></g>
            </svg></div>
            <div className="lighter" aria-hidden="true">
              <svg viewBox="0 0 60 150" focusable="false">
                <defs>
                  <linearGradient id="nbe-metal" x1="0" x2="1"><stop offset="0" stopColor="#8d949e" /><stop offset=".45" stopColor="#e3e7ec" /><stop offset="1" stopColor="#7b828c" /></linearGradient>
                  <radialGradient id="nbe-fire" cx="50%" cy="75%" r="70%"><stop offset="0" stopColor="#fff6c4" /><stop offset=".45" stopColor="#ffb938" /><stop offset="1" stopColor="#ff5a14" /></radialGradient>
                </defs>
                <g className="flame"><path d="M30 52c-13-14-4-30 0-46 5 14 17 28 0 46z" fill="url(#nbe-fire)" /><path d="M30 50c-6-7-2-14 0-22 3 7 8 14 0 22z" fill="#fffbe0" opacity=".85" /></g>
                <rect x="12" y="56" width="36" height="20" rx="5" fill="#a9b0b9" stroke="#656c75" strokeWidth="1.5" />
                <circle cx="22" cy="63" r="5" fill="#4a4f57" /><rect x="30" y="58" width="14" height="6" rx="2" fill="#656c75" />
                <rect x="12" y="74" width="36" height="72" rx="7" fill="url(#nbe-metal)" stroke="#656c75" strokeWidth="1.5" />
                <rect x="18" y="86" width="24" height="3" rx="1.5" fill="#0002" /><rect x="18" y="94" width="24" height="3" rx="1.5" fill="#0002" />
              </svg>
            </div>
          </>
  );
}
