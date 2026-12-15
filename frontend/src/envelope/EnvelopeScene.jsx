import { useEffect, useMemo, useRef, useState } from 'react';
import './envelope.css';
import SealSvg from './SealSvg';
import useReducedMotion from './useReducedMotion';
import { PATTERNS, FONTS, paperColour } from './choices';
import { AttachmentPages, ClipTag, stackStyle } from './AttachmentPages';
import { shredSheet, burnShreds } from './shred';

/*
 * The envelope picture (docs/ENVELOPE_DESIGN.md). Decoration only: the whole scene is aria-hidden, and the real
 * controls (the seal button, burn, skip) sit in the page around it. Timings, in ms, follow the studio prototype.
 *
 *   open:   the seal cracks, the flap opens, the letter slides out and unfolds   (about 4.1 s, then onUnfolded)
 *   burn:   a lighter lights the letter, fire climbs it, ash settles             (about 4.5 s, then onBurned)
 *   stampRun: each increase plays the stamping on the seal                       (about 3.7 s, then onStamped)
 */
const OPEN_MS = { crack: 220, flap: 520, unfolded: 4100, quick: 100 };
const BURN_MS = 4500;
const STAMP_MS = 3700;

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

/** The CSS variables a design sets: paper, pattern overlay and the letter's typeface. */
export function designStyle(design) {
  const colour = paperColour(design);
  const pattern = PATTERNS[design.pattern];
  const font = FONTS[design.font];
  return {
    '--paper': colour, '--pat': pattern.v, '--pat-blend': pattern.blend ?? 'normal',
    '--letter-font': font.stack, '--letter-size': font.size, '--letter-style': font.style ?? 'normal', '--letter-weight': font.weight ?? '400',
  };
}

export default function EnvelopeScene({
  design, letter = '', sealLabel, hint, interactive = false, onSealClick,
  open = false, onUnfolded, burn = false, onBurned, withBurn = false, stampRun = 0, onStamped, withStamp = false, className = '',
  attachments = 0, files = [], page = 0, labels = {}, downloading = {}, onDownload, instant = false,
}) {
  const reduced = useReducedMotion();
  const quick = reduced || instant;   // `instant`: show the opened envelope at once, as Studio's design view does
  const [seal, setSeal] = useState('sealed');        // sealed | cracking | broken
  const [opened, setOpened] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const [burning, setBurning] = useState(false);
  const [burned, setBurned] = useState(false);
  const [stamping, setStamping] = useState(stampRun > 0);
  const ashRef = useRef(null);
  const shredsRef = useRef(null);
  const clipRef = useRef(null);
  const [pages, setPages] = useState(files);          // the attachment pages in the stack (a page leaves only after it is torn up)
  const [turns, setTurns] = useState({});             // page key -> 'fwd' | 'back'
  const lastPage = useRef(0);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const callbacks = useRef({});
  callbacks.current = { onUnfolded, onBurned, onStamped };
  const paperStyle = useMemo(() => designStyle(design), [design]);

  useEffect(() => {
    if (!open) {   // back to the sealed envelope (the studio replays it)
      setSeal('sealed'); setOpened(false); setUnfolded(false); setBurning(false); setBurned(false);
      return undefined;
    }
    setSeal('cracking');
    const timers = [
      setTimeout(() => setSeal('broken'), quick ? 0 : OPEN_MS.crack),
      setTimeout(() => setOpened(true), quick ? 0 : OPEN_MS.flap),
      setTimeout(() => { setUnfolded(true); callbacks.current.onUnfolded?.(); }, quick ? OPEN_MS.quick : OPEN_MS.unfolded),
    ];
    return () => timers.forEach(clearTimeout);
  }, [open, quick]);

  // a file that was downloaded leaves the list: its page is torn into strips, then dropped from the stack; a new file joins it
  useEffect(() => {
    const ids = new Set(files.map((f) => f.id));
    const known = new Set(pagesRef.current.map((f) => f.id));
    const gone = pagesRef.current.filter((f) => !ids.has(f.id));
    const added = files.filter((f) => !known.has(f.id));
    if (gone.length === 0 && added.length === 0) return;
    gone.forEach((f) => shredSheet(clipRef.current?.querySelector(`[data-page="${CSS.escape(f.id)}"] .sheet`), shredsRef.current, reduced));
    setPages((prev) => [...prev.filter((f) => ids.has(f.id)), ...added]);
  }, [files, reduced]);

  // turning pages: the page you leave swings over to the left, the page you come back to swings back
  useEffect(() => {
    const from = lastPage.current;
    lastPage.current = page;
    if (from === page) return;
    const keys = ['letter', ...pagesRef.current.map((f) => f.id)];
    setTurns((prev) => {
      const next = { ...prev };
      if (page > from) for (let i = from; i < page; i++) next[keys[i]] = 'fwd';
      else for (let i = page; i < from; i++) next[keys[i]] = 'back';
      return next;
    });
  }, [page]);

  useEffect(() => {
    if (!burn) return undefined;
    burnShreds(shredsRef.current);
    if (ashRef.current) ashRef.current.style.setProperty('--fall', `${(ashRef.current.offsetHeight || 330) - 14}px`);
    setBurning(true);
    const timer = setTimeout(() => { setBurning(false); setBurned(true); callbacks.current.onBurned?.(); }, reduced ? 50 : BURN_MS);
    return () => clearTimeout(timer);
  }, [burn, reduced]);

  useEffect(() => {
    if (stampRun <= 0) return undefined;
    setStamping(true);
    const timer = setTimeout(() => { setStamping(false); callbacks.current.onStamped?.(); }, reduced ? 50 : STAMP_MS);
    return () => clearTimeout(timer);
  }, [stampRun, reduced]);

  const envelopeClass = ['envelope', opened && 'open', unfolded && 'unfolded', burning && 'burning', burned && 'burned', stamping && 'stamping'].filter(Boolean).join(' ');
  const text = <p>{letter}</p>;

  return (
    <div className={`nbe${instant ? ' nbe-instant' : ''} ${className}`} style={paperStyle} aria-hidden={interactive ? undefined : 'true'}>
      <div className={envelopeClass}>
        <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d' }} className="env-body">
          <div className="env-back" />
          <div className="pocket"><i className="l" /><i className="r" /><i className="b" /></div>
          <div className="flap" />
        </div>
        <div className="pages" aria-hidden="true">
          <div className="char-wrap"><div className="char" /></div>
          <div className="pages-clip" ref={clipRef} style={{ translate: page > 0 ? '50% 0' : '0 0' }}>
            <div className={`page-wrap p1${turns.letter ? ` turn-${turns.letter}` : ''}`} style={stackStyle(0, page, unfolded && !burning && !burned)}>
              <div className="letter-shadow" />
              <div className="letter">
                <div className="fold top"><div className="face front"><div className="inner">{text}</div></div><div className="face back" /></div>
                <div className="fold mid"><div className="face front"><div className="inner">{text}</div></div></div>
                <div className="fold bot"><div className="face front"><div className="inner">{text}</div></div><div className="face back" /></div>
              </div>
              <div className="page-back" />
            </div>
            <AttachmentPages pages={pages} page={page} turns={turns} labels={labels} downloading={downloading} onDownload={onDownload} live={unfolded && !burning && !burned} />
          </div>
        </div>

        {attachments > 0 && <ClipTag text={labels.clip} />}
        <div className="shreds" ref={shredsRef} aria-hidden="true" />

        {withBurn && (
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
        )}

        {withStamp && (
          <>
            <div className="shadow" aria-hidden="true" />
            <div className="drip" aria-hidden="true" />
            <div className="molten" aria-hidden="true"><SealSvg design={design} /></div>
            <div className="stamper" aria-hidden="true">
              <div className="tool"><div className="handle" /><div className="collar" /><div className="base" /></div>
              <svg className="hand" viewBox="0 0 116 130" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="nbe-h-skin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#d9a07a"/><stop offset=".18" stopColor="#f0bd9a"/><stop offset=".4" stopColor="#f7cfb2"/><stop offset=".7" stopColor="#e5a781"/><stop offset="1" stopColor="#bf7f58"/>
    </linearGradient>
    <linearGradient id="nbe-h-back" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#f3c7a8"/><stop offset=".5" stopColor="#e2a982"/><stop offset="1" stopColor="#bb7a53"/>
    </linearGradient>
    <radialGradient id="nbe-h-knuckle" cx=".42" cy=".32" r=".75">
      <stop offset="0" stopColor="#fbdcc4"/><stop offset=".5" stopColor="#eeb48f"/><stop offset="1" stopColor="#d28e68" stopOpacity="0"/>
    </radialGradient>
    <linearGradient id="nbe-h-thumb" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#f8d3b6"/><stop offset=".55" stopColor="#e9ae88"/><stop offset="1" stopColor="#c0805a"/>
    </linearGradient>
    <linearGradient id="nbe-h-nail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3ec"/><stop offset=".6" stopColor="#f3cfc0"/><stop offset="1" stopColor="#e2a999"/></linearGradient>
    <linearGradient id="nbe-h-sleeve" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4c423b"/><stop offset=".55" stopColor="#352d28"/><stop offset="1" stopColor="#211b16"/></linearGradient>
    <linearGradient id="nbe-h-cuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fdfaf4"/><stop offset=".6" stopColor="#e9e3d7"/><stop offset="1" stopColor="#bdb5a6"/></linearGradient>
    <linearGradient id="nbe-h-fadeGrad" gradientUnits="userSpaceOnUse" x1="80" y1="0" x2="98" y2="0"><stop offset="0" stopColor="#000"/><stop offset="1" stopColor="#fff"/></linearGradient>
    <mask id="nbe-h-fade" maskUnits="userSpaceOnUse" x="40" y="30" width="90" height="110"><rect x="40" y="30" width="90" height="110" fill="url(#nbe-h-fadeGrad)"/></mask>
    <filter id="nbe-h-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1"/></filter>
  </defs>

  {/* sleeve and cuff */}
  <polygon points="80,16 114,30 236,-118 196,-160" fill="url(#nbe-h-sleeve)"/>
  <g stroke="#14100c" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".45" filter="url(#nbe-h-soft)">
    <path d="M94 4 C112 -10 130 -24 148 -46"/><path d="M106 12 C126 -8 146 -30 166 -58"/><path d="M118 20 C142 -6 164 -36 186 -72"/>
  </g>
  <polygon points="74,24 118,40 134,20 90,4" fill="url(#nbe-h-cuff)"/>
  <path d="M74 24 L118 40" stroke="#a79e90" strokeWidth="1" opacity=".7"/>

  {/* wrist and a full, fleshy back of the hand */}
  <path d="M76 30 C84 24 100 28 110 38 L114 58 C102 66 84 64 72 56 Z" fill="url(#nbe-h-back)"/>
  <path d="M52 62 C48 44 66 32 88 34 C106 36 116 54 116 74 L116 104 C116 118 106 126 94 124 L64 118 C54 114 50 104 50 94 Z" fill="url(#nbe-h-back)"/>
  <g stroke="#a96a47" strokeWidth="1.4" strokeLinecap="round" fill="none" opacity=".35" filter="url(#nbe-h-soft)">
    <path d="M70 44 C78 52 88 58 98 60"/><path d="M82 40 C90 48 100 54 108 58"/>
  </g>
  <path d="M66 44 C82 36 102 40 110 54" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".3" filter="url(#nbe-h-soft)"/>

  {/* four thick fingers, curled round the handle: index at the top, little finger at the bottom */}
  <g>
    <path d="M110 54 C92 51 62 51 38 52 C25 52.6 17 58 17 63 C17 69 25 72 38 72.6 C62 73.4 92 73.4 110 72 Z" fill="url(#nbe-h-skin)"/>
    <path d="M110 72 C92 70 62 70.4 40 71 C27 71.6 19 77 19 82 C19 88 27 91 40 91.6 C62 92.4 92 92.4 110 91 Z" fill="url(#nbe-h-skin)"/>
    <path d="M110 91 C92 89 66 89.4 44 90 C31 90.6 22 96 22 100.6 C22 106.4 31 109.6 44 110 C66 110.8 92 110.8 110 109.6 Z" fill="url(#nbe-h-skin)"/>
    <path d="M108 109 C92 107.6 70 108 50 108.6 C38 109 30 113 30 117 C30 122 38 124.6 50 125 C70 125.6 92 125.6 108 124.6 C113 122 113 112 108 109 Z" fill="url(#nbe-h-skin)"/>
    {/* soft shadow where one finger rests on the next */}
    <g stroke="#6b3a22" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity=".38" filter="url(#nbe-h-soft)">
      <path d="M26 73.4 C56 74.6 90 74.6 108 73"/><path d="M28 92.4 C58 93.6 90 93.6 108 92"/><path d="M36 110.8 C62 111.8 90 111.8 106 110.6"/>
    </g>
    {/* light along the top of each finger */}
    <g stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity=".42" filter="url(#nbe-h-soft)">
      <path d="M30 56.4 C56 55 88 55 104 56.6"/><path d="M32 75.4 C58 74 88 74 104 75.4"/><path d="M36 94.4 C62 93 90 93 104 94.4"/><path d="M42 112.4 C66 111.2 90 111.2 102 112.4"/>
    </g>
    {/* one soft fold at the middle joint of each finger, no hard lines */}
    <g stroke="#a8694a" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".3" filter="url(#nbe-h-soft)">
      <path d="M70 56 Q67.6 63 70 70"/><path d="M70 75 Q67.6 82 70 89"/><path d="M72 94 Q69.8 101 72 108"/><path d="M74 112 Q72 118 74 123"/>
    </g>
  </g>

  {/* the back of the hand carries on over the base of the fingers, so they merge into it */}
  <path d="M52 62 C48 44 66 32 88 34 C106 36 116 54 116 74 L116 104 C116 118 106 126 94 124 L64 118 C54 114 50 104 50 94 Z" fill="url(#nbe-h-back)" mask="url(#nbe-h-fade)" opacity=".92"/>

  {/* knuckles */}
  <g>
    <ellipse cx="102" cy="63" rx="11" ry="10.5" fill="url(#nbe-h-knuckle)"/><ellipse cx="104" cy="82" rx="11" ry="10.5" fill="url(#nbe-h-knuckle)"/>
    <ellipse cx="104" cy="100" rx="10.6" ry="10" fill="url(#nbe-h-knuckle)"/><ellipse cx="100" cy="116" rx="9.6" ry="8.6" fill="url(#nbe-h-knuckle)"/>
  </g>

  {/* the thumb of a right hand: along the front of the handle, from the top down, its nail at the tip */}
  <path d="M18 58 C20 51 31 50 34 57 C37 66 36 80 35 92 C34 104 34 112 28 117 C22 121 15 117 14 108 C13 96 14 80 15 69 C15 64 16 60 18 58 Z" fill="url(#nbe-h-thumb)"/>
  <path d="M35 62 C36 80 35 98 30 114" stroke="#6b3a22" strokeWidth="2.6" strokeLinecap="round" fill="none" opacity=".34" filter="url(#nbe-h-soft)"/>
  <path d="M19 62 C16 78 17 98 22 112" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity=".42" filter="url(#nbe-h-soft)"/>
  <g stroke="#a8694a" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".32" filter="url(#nbe-h-soft)"><path d="M15 82 Q24.5 86 34.5 82"/><path d="M15.4 86 Q24.5 89.4 34 86"/></g>
  <path d="M17.6 106 C17.4 99 22 96.6 26.6 98 C31 100.4 31.4 108 28.6 113 C25.4 116.6 18.6 114.6 17.6 106 Z" fill="url(#nbe-h-nail)" stroke="#c58f80" strokeWidth=".6"/>
  <path d="M21 101 C23 99.6 26 99.6 28 101" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".7"/>
</svg>
            </div>
          </>
        )}

        <div className={`seal-wrap${seal === 'cracking' ? ' cracking' : ''}${seal === 'broken' ? ' broken' : ''}`}>
          <div className="seal-half r"><SealSvg design={design} /></div>
          <div className="seal-half l"><SealSvg design={design} /></div>
          <button type="button" className="seal-button" aria-label={sealLabel} disabled={!interactive} onClick={onSealClick} />
          {hint && seal === 'sealed' && interactive && <span className="hint">{hint}</span>}
        </div>
      </div>
    </div>
  );
}

