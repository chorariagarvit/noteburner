import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import './envelope.css';
import SealSvg from './SealSvg';
import useReducedMotion from './useReducedMotion';
import { PATTERNS, FONTS, paperColour } from './choices';
import { stackStyle } from './stack';

// Attachments (the pages, the clip, the torn strips and their styles) load only for a message that has files
const loadAttachments = () => import('./AttachmentPages');
const AttachmentPages = lazy(() => loadAttachments().then((m) => ({ default: m.AttachmentPages })));
const AttachmentExtras = lazy(() => loadAttachments().then((m) => ({ default: m.AttachmentExtras })));

// The burning (lighter, ash, embers) loads once the envelope is open: the Burn button only appears seconds later
const BurnLayer = lazy(() => import('./BurnLayer'));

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
  open = false, onUnfolded, burn = false, onBurned, withBurn = false, stampRun = 0, onStamped, stamp = null, className = '',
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
  const shredsRef = useRef(null);
  const clipRef = useRef(null);
  const [turns, setTurns] = useState({});             // page key -> 'fwd' | 'back'
  const lastPage = useRef(0);
  const filesRef = useRef(files);
  filesRef.current = files;
  const hasFiles = attachments > 0 || files.length > 0;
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

  // turning pages: the page you leave swings over to the left, the page you come back to swings back
  useEffect(() => {
    const from = lastPage.current;
    lastPage.current = page;
    if (from === page) return;
    const keys = ['letter', ...filesRef.current.map((f) => f.id)];
    setTurns((prev) => {
      const next = { ...prev };
      if (page > from) for (let i = from; i < page; i++) next[keys[i]] = 'fwd';
      else for (let i = page; i < from; i++) next[keys[i]] = 'back';
      return next;
    });
  }, [page]);

  useEffect(() => {
    if (!burn) return undefined;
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
  const letterTurn = turns.letter ? ` turn-${turns.letter}` : '';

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
            <div className={`page-wrap p1${letterTurn}`} style={stackStyle(0, page, unfolded && !burning && !burned)}>
              <div className="letter-shadow" />
              <div className="letter">
                <div className="fold top"><div className="face front"><div className="inner">{text}</div></div><div className="face back" /></div>
                <div className="fold mid"><div className="face front"><div className="inner">{text}</div></div></div>
                <div className="fold bot"><div className="face front"><div className="inner">{text}</div></div><div className="face back" /></div>
              </div>
              {hasFiles && <div className="page-back" />}
            </div>
            {hasFiles && (
              <Suspense fallback={null}>
                <AttachmentPages
                  files={files} page={page} turns={turns} labels={labels} downloading={downloading} onDownload={onDownload}
                  live={unfolded && !burning && !burned} burn={burn} clipRef={clipRef} shredsRef={shredsRef}
                />
              </Suspense>
            )}
          </div>
        </div>

        {hasFiles && <Suspense fallback={null}><AttachmentExtras attachments={attachments} text={labels.clip} shredsRef={shredsRef} /></Suspense>}

        {withBurn && opened && <Suspense fallback={null}><BurnLayer burn={burn} /></Suspense>}

        {stamp}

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

