import { useMemo, useState } from 'react';
import { maskFromPixels, traceMask, TRACE_SIZE } from '../src/envelope/trace';
import { saveMySeal, deleteMySeal } from '../src/envelope/sealApi';
import { loadPixels } from './picture';

const READ_ERRORS = { big: 'ownErrBig', type: 'ownErrType', read: 'ownErrRead' };
const TRACE_ERRORS = { empty: 'ownErrEmpty', full: 'ownErrFull', complex: 'ownErrComplex', invalid: 'ownErrComplex' };

/** A small red wax disc with the outline pressed into it, for the preview and for the saved seal. */
function Disc({ d, label }) {
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={label} className="h-24 w-24 shrink-0">
      <circle cx="50" cy="50" r="46" fill="#b3261e" />
      <path d={d} fill="#7d1510" fillRule="evenodd" />
    </svg>
  );
}

const buttonClass = 'btn-secondary px-4 py-2 text-sm';

/**
 * "Your own seal" in Envelope Studio's Seal tab (docs/ENVELOPE_DESIGN.md): choose a picture, see its outline with a
 * cut-off slider, save it. `account` is `{ state: 'loading' | 'out' | 'in' | 'error', seal }`.
 * The picture stays in the browser; only the outline is sent.
 */
export default function OwnSeal({ t, account, onRecheck, onSaved, onDeleted, say }) {
  const [pixels, setPixels] = useState(null);
  const [threshold, setThreshold] = useState(128);
  const [invert, setInvert] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const traced = useMemo(
    () => (pixels ? traceMask(maskFromPixels(pixels, TRACE_SIZE, { threshold, invert })) : null),
    [pixels, threshold, invert],
  );

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';   // choosing the same file again must still fire
    if (!file) return;
    setProblem('');
    try {
      setPixels(await loadPixels(file));
      setThreshold(128);
      setInvert(false);
    } catch (err) {
      setPixels(null);
      setProblem(t(`envelope.${READ_ERRORS[err.message] ?? 'ownErrRead'}`));
    }
  };

  const save = async () => {
    if (!traced?.d || busy) return;
    setBusy(true);
    const result = await saveMySeal(traced.d).catch(() => ({ error: t('envelope.ownErrLoad') }));
    setBusy(false);
    if (result.error) { setProblem(t('envelope.ownErrSave', { reason: result.error })); return; }
    setPixels(null);
    setProblem('');
    onSaved(result.seal);
    say(t('envelope.ownSaved'));
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await deleteMySeal().catch(() => false);
    setBusy(false);
    if (!ok) { setProblem(t('envelope.ownErrLoad')); return; }
    onDeleted();
    say(t('envelope.ownDeleted'));
  };

  return (
    <section aria-labelledby="own-seal-title" className="mt-6 rounded-xl border border-gray-300 p-4 dark:border-gray-600">
      <h3 id="own-seal-title" className="font-semibold text-gray-900 dark:text-white">{t('envelope.ownTitle')}</h3>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">{t('envelope.ownIntro')}</p>

      {account.state === 'loading' && <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">{t('envelope.ownLoading')}</p>}

      {account.state === 'error' && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-800 dark:text-red-300">{t('envelope.ownErrLoad')}</p>
          <button type="button" className={buttonClass} onClick={onRecheck}>{t('envelope.ownCheckAgain')}</button>
        </div>
      )}

      {account.state === 'out' && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-gray-800 dark:text-gray-200">{t('envelope.ownSignIn')}</p>
          <a href="/login" target="_blank" rel="noopener" className="font-semibold text-primary-700 underline dark:text-primary-400">{t('envelope.ownSignInLink')}</a>
          <button type="button" className={buttonClass} onClick={onRecheck}>{t('envelope.ownCheckAgain')}</button>
        </div>
      )}

      {account.state === 'in' && (
        <div className="mt-3 space-y-4">
          {account.seal && !pixels && (
            <div className="flex flex-wrap items-center gap-4">
              <Disc d={account.seal.pathD} label={t('envelope.ownMine')} />
              {account.seal.hidden && <p role="alert" className="min-w-48 flex-1 text-sm text-red-800 dark:text-red-300">{t('envelope.ownHidden')}</p>}
              <button type="button" className={buttonClass} disabled={busy} onClick={remove}>{t('envelope.ownDelete')}</button>
            </div>
          )}

          <div>
            <input id="own-seal-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={choose} className="peer sr-only" />
            <label htmlFor="own-seal-file" className={`${buttonClass} inline-block cursor-pointer peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-600`}>
              {account.seal ? t('envelope.ownReplace') : t('envelope.ownChoose')}
            </label>
          </div>

          {pixels && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-4">
                {traced?.d && <Disc d={traced.d} label={t('envelope.ownPreview')} />}
                <div className="min-w-48 flex-1 space-y-3">
                  <div>
                    <label htmlFor="own-seal-threshold" className="block text-sm font-medium text-gray-800 dark:text-gray-200">{t('envelope.ownThreshold')}</label>
                    <input id="own-seal-threshold" type="range" min="10" max="245" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full" />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                    <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
                    {t('envelope.ownInvert')}
                  </label>
                </div>
              </div>
              {traced?.error && <p role="alert" className="text-sm text-red-800 dark:text-red-300">{t(`envelope.${TRACE_ERRORS[traced.error]}`)}</p>}
              <div className="flex gap-3">
                <button type="button" className="btn-primary px-4 py-2 text-sm" disabled={!traced?.d || busy} onClick={save}>{t('envelope.ownSave')}</button>
                <button type="button" className={buttonClass} onClick={() => { setPixels(null); setProblem(''); }}>{t('envelope.ownCancel')}</button>
              </div>
            </div>
          )}

          {problem && <p role="alert" className="text-sm text-red-800 dark:text-red-300">{problem}</p>}
          <p className="text-xs text-gray-600 dark:text-gray-300">{t('envelope.ownFallbackNote')}</p>
        </div>
      )}
    </section>
  );
}
