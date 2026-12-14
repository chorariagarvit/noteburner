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
      <stop offset="0" stopColor="#c98d66"/><stop offset=".14" stopColor="#e8b28c"/><stop offset=".32" stopColor="#f6d3b8"/><stop offset=".62" stopColor="#e3a67f"/><stop offset="1" stopColor="#b47550"/>
    </linearGradient>
    <linearGradient id="nbe-h-back" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#f1c6a6"/><stop offset=".5" stopColor="#dfa47d"/><stop offset="1" stopColor="#b9774f"/>
    </linearGradient>
    <radialGradient id="nbe-h-knuckle" cx=".4" cy=".3" r=".8">
      <stop offset="0" stopColor="#f8dcc4"/><stop offset=".55" stopColor="#e6ae88"/><stop offset="1" stopColor="#c68560" stopOpacity="0"/>
    </radialGradient>
    <linearGradient id="nbe-h-nail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fdf0e8"/><stop offset=".6" stopColor="#f1cdbd"/><stop offset="1" stopColor="#dfa795"/></linearGradient>
    <linearGradient id="nbe-h-sleeve" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#4c423b"/><stop offset=".55" stopColor="#352d28"/><stop offset="1" stopColor="#211b16"/></linearGradient>
    <linearGradient id="nbe-h-cuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fdfaf4"/><stop offset=".6" stopColor="#e9e3d7"/><stop offset="1" stopColor="#bdb5a6"/></linearGradient>
    <filter id="nbe-h-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".8"/></filter>
  </defs>

  {/* sleeve with a few folds, and a shirt cuff */}
  <polygon points="78,20 110,32 234,-118 194,-160" fill="url(#nbe-h-sleeve)"/>
  <g stroke="#14100c" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".45" filter="url(#nbe-h-soft)">
    <path d="M92 8 C110 -8 128 -22 146 -44"/><path d="M104 14 C124 -6 144 -28 164 -56"/><path d="M116 22 C140 -4 162 -34 184 -70"/>
  </g>
  <path d="M96 6 C112 -8 130 -24 146 -42" stroke="#6a5e55" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".5"/>
  <polygon points="72,27 114,40 130,22 88,8" fill="url(#nbe-h-cuff)"/>
  <path d="M72 27 L114 40" stroke="#a79e90" strokeWidth="1" opacity=".7"/>
  <path d="M88 8 L130 22" stroke="#fff" strokeWidth="1" opacity=".7"/>

  {/* wrist and the back of the hand */}
  <path d="M74 32 C80 28 94 30 104 38 L108 56 C98 62 82 60 70 54 Z" fill="url(#nbe-h-back)"/>
  <path d="M60 58 C58 44 72 34 88 36 C102 38 110 52 110 68 L110 98 C110 108 102 114 94 112 L66 108 C60 106 58 98 60 90 Z" fill="url(#nbe-h-back)"/>
  <g stroke="#a96a47" strokeWidth="1.1" strokeLinecap="round" fill="none" opacity=".5" filter="url(#nbe-h-soft)">
    <path d="M72 42 C78 50 86 56 94 58"/><path d="M82 40 C88 48 96 54 104 56"/><path d="M92 40 C98 46 104 52 108 54"/>
  </g>
  <path d="M70 44 C82 38 98 42 104 52" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".25" filter="url(#nbe-h-soft)"/>

  {/* the thumb, behind the fingers on the near side */}
  <path d="M44 100 C22 100 4 90 4.5 74 C5 62 11 53 19 53 C29 53.4 40 58 40 69 C40 77 42 84 44 88 Z" fill="url(#nbe-h-skin)"/>
  <path d="M10 62 C8 74 12 88 26 97" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".35" filter="url(#nbe-h-soft)"/>
  <g stroke="#9c5f3f" strokeWidth=".9" strokeLinecap="round" fill="none" opacity=".6"><path d="M10 80 Q17 83 25 81"/><path d="M11 83.4 Q17 86 24 84.4"/></g>
  <path d="M11.5 60.5 C11.5 55.4 16.6 53.4 21.4 54.6 C24.4 57 24.6 63.4 22 66.4 C17 68 11.5 66 11.5 60.5 Z" fill="url(#nbe-h-nail)" stroke="#c28f80" strokeWidth=".6" transform="rotate(-8 18 60)"/>
  
  {/* four fingers wrapped round the handle */}
  <g>
    <path d="M100 56 C84 54.5 60 54.5 40 55.5 C30 56 23.5 60 23.5 63.5 C23.5 68 30 71 40 71.2 C60 72 84 72 100 71 Z" fill="url(#nbe-h-skin)"/>
    <path d="M100 70.5 C84 69.5 60 70 42 70.5 C32 71 25.5 75 25.5 78.5 C25.5 83 32 86 42 86.2 C60 87 84 87 100 86 Z" fill="url(#nbe-h-skin)"/>
    <path d="M100 85.5 C84 84.5 62 85 46 85.5 C36 86 28.5 89.5 28.5 92 C28.5 96 36 99 46 99 C62 99.8 84 99.8 100 99 Z" fill="url(#nbe-h-skin)"/>
    <path d="M99 98.8 C84 98 66 98.5 50 99 C40 99.4 34 102 34 104.5 C34 108 41 110.5 50 110.6 C66 111 84 111 99 110.5 Z" fill="url(#nbe-h-skin)"/>
    {/* shadow where one finger rests on the next */}
    <g stroke="#6b3a22" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".4" filter="url(#nbe-h-soft)">
      <path d="M32 71.6 C56 72.6 84 72.6 98 71.4"/><path d="M34 86.6 C58 87.6 84 87.6 98 86.4"/><path d="M40 99.6 C62 100.4 84 100.4 98 99.4"/>
    </g>
    {/* highlights along the top of each finger */}
    <g stroke="#fff" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity=".4" filter="url(#nbe-h-soft)">
      <path d="M36 58.5 C58 57.5 82 57.5 96 58.5"/><path d="M38 73.5 C60 72.5 82 72.5 96 73.5"/><path d="M42 88 C62 87 82 87 96 88"/><path d="M46 100.8 C64 100.2 82 100.2 94 100.8"/>
    </g>
    {/* joints: the creases over the middle knuckles, and the ones near the tips */}
    <g stroke="#9c5f3f" strokeWidth=".9" strokeLinecap="round" fill="none" opacity=".6">
      <path d="M71 58 Q69.4 63.6 71 69"/><path d="M74.5 58.6 Q73 63.6 74.5 68.4"/><path d="M78 58 Q76.6 63.6 78 69"/>
      <path d="M71 73 Q69.4 78.4 71 84"/><path d="M74.5 73.6 Q73 78.4 74.5 83.4"/><path d="M78 73 Q76.6 78.4 78 84"/>
      <path d="M71 87.4 Q69.6 92.4 71 97.4"/><path d="M74.5 88 Q73.2 92.4 74.5 96.8"/><path d="M78 87.4 Q76.8 92.4 78 97.4"/>
      <path d="M72 100.6 Q70.8 104.8 72 109"/><path d="M75.5 101 Q74.4 104.8 75.5 108.6"/>
      <path d="M46 57.4 Q44.6 63 46 69.6"/><path d="M49.5 57.8 Q48.2 63 49.5 69"/>
      <path d="M47 72.4 Q45.6 78.4 47 84.4"/><path d="M50.5 72.8 Q49.2 78.4 50.5 84"/>
      <path d="M50 87.2 Q48.6 92.4 50 97.6"/><path d="M53.5 87.6 Q52.2 92.4 53.5 97.2"/>
    </g>
    {/* nails at the tips */}
    <g fill="url(#nbe-h-nail)" stroke="#c28f80" strokeWidth=".6">
      <path d="M26 63.5 C26 59.8 31 58.4 36.6 59 C38.4 60.6 38.4 66.4 36.6 68 C31 68.6 26 67.2 26 63.5 Z"/>
      <path d="M28 78.5 C28 74.8 33 73.4 38.6 74 C40.4 75.6 40.4 81.4 38.6 83 C33 83.6 28 82.2 28 78.5 Z"/>
      <path d="M31 92 C31 88.6 35.6 87.6 40.8 88.2 C42.4 89.6 42.4 94.4 40.8 95.8 C35.6 96.4 31 95.4 31 92 Z"/>
      <path d="M36.4 104.5 C36.4 101.6 40.4 100.8 45 101.4 C46.4 102.6 46.4 106.4 45 107.6 C40.4 108.2 36.4 107.4 36.4 104.5 Z"/>
    </g>
  </g>

  {/* the knuckles stand out where the fingers meet the hand */}
  <g>
    <ellipse cx="97" cy="63.5" rx="9" ry="9" fill="url(#nbe-h-knuckle)"/><ellipse cx="99" cy="78.5" rx="9" ry="9" fill="url(#nbe-h-knuckle)"/>
    <ellipse cx="99" cy="92.5" rx="8.6" ry="8.6" fill="url(#nbe-h-knuckle)"/><ellipse cx="96" cy="104.5" rx="8" ry="7.6" fill="url(#nbe-h-knuckle)"/>
  </g>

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

