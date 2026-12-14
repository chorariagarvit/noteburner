import { useEffect, useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import EnvelopeScene from './EnvelopeScene';
import { excerpt } from './excerpt';
import useReducedMotion from './useReducedMotion';

/**
 * What a recipient sees for a message that came in an envelope (docs/ENVELOPE_DESIGN.md): the sealed envelope, then
 * a password dialog, then the seal cracks and the letter unfolds. ViewMessage owns the real work (password, decrypt,
 * burn); this component owns the picture and the order of events, so the crypto path is the same as without an envelope.
 *
 * `opened` turns true once the message is decrypted. `children` is the password form shown in the dialog.
 * `letterContent` is the readable message (and files), shown once the letter has unfolded; `afterContent` follows it.
 */
const BACK_GLYPH = <span aria-hidden="true">‹</span>;
const NEXT_GLYPH = <span aria-hidden="true">›</span>;

export default function EnvelopeRecipient({
  design, message, opened, t, sealedExtras, sealDisabled, pwOpen, onSealClick, onPwClose, children,
  letterContent, afterContent, onBurn, onBurned, onUnfolded,
  attachments = 0, files = [], downloading = {}, onDownload,
}) {
  const [page, setPage] = useState(0);
  const [turning, setTurning] = useState(false);
  const [tornNote, setTornNote] = useState('');
  const lastCount = useRef(files.length);
  const [unfolded, setUnfolded] = useState(false);
  const [burning, setBurning] = useState(false);
  const [burned, setBurned] = useState(false);
  const reduced = useReducedMotion();
  const dialogRef = useRef(null);
  const burnRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pwOpen && !dialog.open) dialog.showModal();
    else if (!pwOpen && dialog.open) dialog.close();
  }, [pwOpen]);

  // the letter is open: the next sensible control is "Burn it now", so keyboard and screen reader users land on it
  useEffect(() => { if (unfolded && !burning && !burned) burnRef.current?.focus({ preventScroll: true }); }, [unfolded, burning, burned]);

  const startBurn = () => { setPage(0); setBurning(true); onBurn?.(); };   // the turned pages swing back first: every page burns

  // a downloaded file's page is torn up and leaves the stack; if it was the last page, the one before comes back into view
  useEffect(() => {
    if (files.length < lastCount.current && !burning && !burned) {
      setTornNote(t('envelope.fileTorn'));
      setPage((p) => Math.min(p, files.length));
    }
    lastCount.current = files.length;
  }, [files.length, burning, burned, t]);

  const total = files.length + 1;
  const turn = (dir) => {
    if (turning) return;
    setPage((p) => Math.max(0, Math.min(total - 1, p + dir)));
    setTurning(true);
    setTimeout(() => setTurning(false), reduced ? 0 : 950);
  };
  const clipText = attachments === 1 ? t('envelope.attachmentOne') : t('envelope.attachmentMany', { count: attachments });
  const labels = {
    clip: clipText, file: t('envelope.file'), download: t('view.fileDownload'), downloading: t('view.downloading'), small: t('envelope.pageSmall'),
  };
  const pageLabel = t('envelope.pageOf', { page: page + 1, total });
  let status = t('envelope.sealedHint');
  if (opened) status = t('envelope.opened');
  if (burning) status = t('envelope.burning');
  if (burned) status = t('envelope.burned');
  let heading = t('envelope.sealedTitle');
  if (unfolded) heading = t('view.decryptedTitle');
  if (burned) heading = t('envelope.burnedTitle');

  return (
    <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-br from-amber-50 to-orange-50 dark:from-gray-900 dark:to-gray-800 py-8">
      <div className="max-w-3xl mx-auto px-4">
        <h1 className="text-3xl font-bold text-center text-gray-900 dark:text-white mb-4">{heading}</h1>

        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg">
          <EnvelopeScene
            design={design}
            letter={excerpt(message)}
            sealLabel={t('envelope.breakSealLabel')}
            hint={t('envelope.breakSeal')}
            interactive={!sealDisabled && !opened}
            onSealClick={onSealClick}
            open={opened}
            onUnfolded={() => { setUnfolded(true); onUnfolded?.(); }}
            withBurn
            burn={burning}
            onBurned={() => { setBurned(true); onBurned?.(); }}
            attachments={attachments}
            files={opened ? files : []}
            page={page}
            labels={labels}
            downloading={downloading}
            onDownload={onDownload}
          />
        </div>

        <p role="status" className="text-center text-gray-700 dark:text-gray-300 mt-4 min-h-6">{tornNote && !burning && !burned && unfolded ? `${tornNote} ${pageLabel}` : status}</p>
        {attachments > 0 && !opened && <p className="sr-only">{clipText}</p>}

        {unfolded && !burning && !burned && total > 1 && (
          <nav aria-label={t('envelope.pagerLabel')} className="flex items-center justify-center gap-3 mt-3">
            <button type="button" onClick={() => turn(-1)} disabled={page === 0 || turning} className="rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold text-gray-900 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600">{BACK_GLYPH} {t('envelope.back')}</button>
            <span aria-live="polite" className="text-gray-700 dark:text-gray-300">{pageLabel}</span>
            <button type="button" onClick={() => turn(1)} disabled={page === total - 1 || turning} className="rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold text-gray-900 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600">{t('envelope.next')} {NEXT_GLYPH}</button>
          </nav>
        )}

        {!opened && sealedExtras}

        {unfolded && !burning && !burned && (
          <div className="text-center mt-2">
            <button
              ref={burnRef}
              type="button"
              onClick={startBurn}
              className="inline-flex items-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-5 py-3 font-bold text-orange-800 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-300 dark:hover:bg-orange-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
            >
              <Flame className="w-5 h-5" aria-hidden="true" />
              {t('envelope.burnNow')}
            </button>
          </div>
        )}

        {unfolded && !burning && !burned && <div className="mt-6">{letterContent}</div>}
        {(burned || (unfolded && !burning)) && <div className="mt-6">{afterContent}</div>}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="envelope-pw-title"
        onClose={onPwClose}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-6 text-gray-900 shadow-2xl backdrop:bg-black/60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      >
        <h2 id="envelope-pw-title" className="text-xl font-bold mb-1">{t('envelope.dialogTitle')}</h2>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{t('envelope.dialogDesc')}</p>
        {children}
        <button type="button" onClick={onPwClose} className="mt-3 w-full text-sm font-semibold text-gray-600 underline hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
          {t('envelope.cancel')}
        </button>
      </dialog>
    </div>
  );
}
