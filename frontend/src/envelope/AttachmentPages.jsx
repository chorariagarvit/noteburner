import { fileSize } from './letter';

/*
 * Attachments on the envelope (docs/ENVELOPE_DESIGN.md, "Attachments"): a paper clip and a count on the outside, and
 * inside one page per file behind the letter. Decoration: the scene is aria-hidden, so the real download buttons
 * and the Back/Next pager live in the page around it (the buttons on the sheets are only for the mouse).
 */

/** Pages behind the current one fan out a little; the ones in front are already turned away. */
export function stackStyle(index, page, live = true) {
  const behind = Math.max(0, index - page);
  const turned = Math.max(0, page - index);
  return {
    pointerEvents: live && index === page ? 'auto' : 'none',   // only the page in view takes clicks (and only once the letter is out), never one stacked behind it or the one over the seal
    translate: index < page ? `${-turned * 2}px ${turned * 2}px` : `${behind * 7}px ${behind * 6}px`,
  };
}

function extension(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1, dot + 5).toUpperCase() : 'FILE';
}

/** One flat sheet per attachment (page 1 is the letter). */
export function AttachmentPages({ pages, page, turns, labels, downloading, onDownload, live }) {
  return pages.map((file, i) => {
    const name = file.name || `${labels.file} ${file.number}`;
    const turn = turns[file.id];
    return (
      <div
        key={file.id}
        data-page={file.id}
        className={`page-wrap p${i + 2}${turn ? ` turn-${turn}` : ''}`}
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

/** What is visible before the password: that there are files, and how many. Never a name. */
export function ClipTag({ text }) {
  return (
    <div className="clip-tag" aria-hidden="true">
      <svg viewBox="0 0 34 80" aria-hidden="true" focusable="false" className="clip-svg">
        <path d="M9 62V20a8 8 0 0 1 16 0v46a12 12 0 0 1-24 0V22" fill="none" stroke="#b9bfc7" strokeWidth="3.2" strokeLinecap="round" transform="translate(4 2)" />
        <path d="M9 62V20a8 8 0 0 1 16 0v46a12 12 0 0 1-24 0V22" fill="none" stroke="#fff6" strokeWidth="1" strokeLinecap="round" transform="translate(4 2)" />
      </svg>
      <span className="tag">{text}</span>
    </div>
  );
}
