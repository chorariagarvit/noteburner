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
  attachments = 0, files = [], page = 0, labels = {}, downloading = {}, onDownload,
}) {
  const reduced = useReducedMotion();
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
      setTimeout(() => setSeal('broken'), reduced ? 0 : OPEN_MS.crack),
      setTimeout(() => setOpened(true), reduced ? 0 : OPEN_MS.flap),
      setTimeout(() => { setUnfolded(true); callbacks.current.onUnfolded?.(); }, reduced ? OPEN_MS.quick : OPEN_MS.unfolded),
    ];
    return () => timers.forEach(clearTimeout);
  }, [open, reduced]);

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
    <div className={`nbe ${className}`} style={paperStyle} aria-hidden={interactive ? undefined : 'true'}>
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
                <polygon points="52,26 82,34 214,-118 178,-156" fill="#352d28" />
                <polygon points="50,18 84,28 92,12 58,2" fill="#efe7da" stroke="#c8b9a2" strokeWidth="1.5" />
                <ellipse cx="52" cy="54" rx="34" ry="28" fill="#f6efe4" stroke="#c8b9a2" strokeWidth="2" />
                <rect x="30" y="56" width="44" height="13" rx="6.5" fill="#faf5ec" stroke="#c8b9a2" strokeWidth="1.5" />
                <rect x="30" y="69" width="44" height="13" rx="6.5" fill="#faf5ec" stroke="#c8b9a2" strokeWidth="1.5" />
                <rect x="32" y="82" width="40" height="12" rx="6" fill="#faf5ec" stroke="#c8b9a2" strokeWidth="1.5" />
                <path d="M26 44c-10 4-14 18-6 30 4 6 12 4 12-3 0-8 0-18 4-24z" fill="#faf5ec" stroke="#c8b9a2" strokeWidth="1.5" />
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

