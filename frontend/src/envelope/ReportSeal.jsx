import { useEffect, useRef, useState } from 'react';
import { reportSeal } from './sealApi';

/**
 * "Report this seal" under an envelope that carries someone's own seal (docs/ENVELOPE_DESIGN.md): a small link, a dialog
 * with an optional reason, and a thank-you. A few different people reporting switches the seal off. Loaded only for such
 * messages, so the other recipients never download it.
 */
export default function ReportSeal({ t, sealId }) {
  const dialogRef = useRef(null);
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (asking && !dialog.open) dialog.showModal();
    else if (!asking && dialog.open) dialog.close();
  }, [asking]);

  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    const ok = await reportSeal(sealId, reason.trim()).catch(() => false);
    setBusy(false);
    if (ok) { setSent(true); setAsking(false); } else setFailed(true);
  };

  if (sent) return <output className="block text-sm text-gray-700 dark:text-gray-300">{t('envelope.reportDone')}</output>;
  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className="text-sm font-semibold text-gray-700 underline hover:text-gray-900 dark:text-gray-300 dark:hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600">
        {t('envelope.reportLink')}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="report-seal-title"
        onClose={() => setAsking(false)}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-6 text-gray-900 shadow-2xl backdrop:bg-black/60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      >
        <form onSubmit={send}>
          <h2 id="report-seal-title" className="text-xl font-bold mb-1">{t('envelope.reportTitle')}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">{t('envelope.reportBody')}</p>
          <label htmlFor="report-seal-reason" className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">{t('envelope.reportReason')}</label>
          <textarea id="report-seal-reason" value={reason} maxLength={200} rows={3} onChange={(e) => setReason(e.target.value)} className="input-field w-full" />
          {failed && <p role="alert" className="mt-2 text-sm text-red-800 dark:text-red-300">{t('envelope.reportFailed')}</p>}
          <div className="mt-4 flex gap-3">
            <button type="submit" disabled={busy} className="btn-primary flex-1">{t('envelope.reportSend')}</button>
            <button type="button" onClick={() => setAsking(false)} className="btn-secondary flex-1">{t('envelope.cancel')}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
