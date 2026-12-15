import { useState } from 'react';
import useReducedMotion from './useReducedMotion';

const BACK_GLYPH = <span aria-hidden="true">‹</span>;
const NEXT_GLYPH = <span aria-hidden="true">›</span>;
const BUTTON = 'rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold text-gray-900 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600';

/**
 * Back and Next for the pages of a letter with files, with a live "Page 2 of 3". The envelope picture follows `page`; a
 * turn takes about a second, during which the buttons wait. Loaded only when there is more than one page.
 */
export default function PagePager({ t, page, total, setPage }) {
  const reduced = useReducedMotion();
  const [turning, setTurning] = useState(false);
  const turn = (dir) => {
    if (turning) return;
    setPage((p) => Math.max(0, Math.min(total - 1, p + dir)));
    setTurning(true);
    setTimeout(() => setTurning(false), reduced ? 0 : 950);
  };
  return (
    <nav aria-label={t('envelope.pagerLabel')} className="flex items-center justify-center gap-3 mt-3">
      <button type="button" onClick={() => turn(-1)} disabled={page === 0 || turning} className={BUTTON}>{BACK_GLYPH} {t('envelope.back')}</button>
      <span aria-live="polite" className="text-gray-700 dark:text-gray-300">{t('envelope.pageOf', { page: page + 1, total })}</span>
      <button type="button" onClick={() => turn(1)} disabled={page === total - 1 || turning} className={BUTTON}>{t('envelope.next')} {NEXT_GLYPH}</button>
    </nav>
  );
}
