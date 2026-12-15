import { useEffect, useRef, useState } from 'react';
import './attachments.css';
import { fileSize } from './letter';
import { stackStyle } from './stack';
import { shredSheet, burnShreds } from './shred';
import useReducedMotion from './useReducedMotion';

/*
 * Attachments on the envelope (docs/ENVELOPE_DESIGN.md, "Attachments"): a paper clip and a count on the outside, and
 * inside one page per file behind the letter. Decoration: the scene is aria-hidden, so the real download buttons
 * and the Back/Next pager live in the page around it (the buttons on the sheets are only for the mouse).
 * This whole module (and its styles) is loaded only for a message that has files.
 */

function extension(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1, dot + 5).toUpperCase() : 'FILE';
}

/**
 * One flat sheet per attachment (page 1, the letter, is drawn by the scene). A file that was downloaded leaves `files`:
 * its page is torn into strips (in `shredsRef`), then dropped from the stack; the strips burn with the letter.
 */
export function AttachmentPages({ files, page, turns, labels, downloading, onDownload, live, burn, clipRef, shredsRef }) {
  const reduced = useReducedMotion();
  const [pages, setPages] = useState(files);          // a page leaves the stack only after it is torn up
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  useEffect(() => {
    const ids = new Set(files.map((f) => f.id));
    const known = new Set(pagesRef.current.map((f) => f.id));
    const gone = pagesRef.current.filter((f) => !ids.has(f.id));
    const added = files.filter((f) => !known.has(f.id));
    if (gone.length === 0 && added.length === 0) return;
    gone.forEach((f) => shredSheet(clipRef.current?.querySelector(`[data-page="${CSS.escape(f.id)}"] .sheet`), shredsRef.current, reduced));
    setPages((prev) => [...prev.filter((f) => ids.has(f.id)), ...added]);
  }, [files, reduced, clipRef, shredsRef]);

  useEffect(() => { if (burn) burnShreds(shredsRef.current); }, [burn, shredsRef]);

  return pages.map((file, i) => {
    const name = file.name || `${labels.file} ${file.number}`;
    const turn = turns[file.id];
    const turnClass = turn ? ` turn-${turn}` : '';
    return (
      <div
        key={file.id}
        data-page={file.id}
        className={`page-wrap p${i + 2}${turnClass}`}
        style={{ transform: `translateZ(${-(i + 1) * 2}px)`, ...stackStyle(i + 1, page, live) }}
      >
        <div className="sheet">
          <div className="doc"><span className="ext">{extension(file.name || '')}</span></div>
          <h3>{name}</h3>
          <p className="fmeta">{[file.type, file.name ? fileSize(file.size) : ''].filter(Boolean).join(' · ')}</p>
          <button type="button" className="dl" tabIndex={-1} disabled={!!downloading[file.id]} onClick={() => onDownload?.(file.id)}>
            {downloading[file.id] ? labels.downloading : labels.download}
          </button>
          <p className="small">{labels.small}</p>
        </div>
        <div className="page-back" />
      </div>
    );
  });
}

/** What is visible before the password: that there are files, and how many (never a name), and the layer the torn strips fall into. */
export function AttachmentExtras({ attachments, text, shredsRef }) {
  return (
    <>
      {attachments > 0 && (
        <div className="clip-tag" aria-hidden="true">
          <svg viewBox="0 0 34 80" aria-hidden="true" focusable="false" className="clip-svg">
            <path d="M9 62V20a8 8 0 0 1 16 0v46a12 12 0 0 1-24 0V22" fill="none" stroke="#b9bfc7" strokeWidth="3.2" strokeLinecap="round" transform="translate(4 2)" />
            <path d="M9 62V20a8 8 0 0 1 16 0v46a12 12 0 0 1-24 0V22" fill="none" stroke="#fff6" strokeWidth="1" strokeLinecap="round" transform="translate(4 2)" />
          </svg>
          <span className="tag">{text}</span>
        </div>
      )}
      <div className="shreds" ref={shredsRef} aria-hidden="true" />
    </>
  );
}
