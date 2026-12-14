import { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { parseCode, paperColour } from '../../envelope/choices';

/**
 * "Make it an envelope": an optional extra on the create form. The design itself is made in Envelope Studio (its own
 * page, opened in a new tab); the chosen design comes back as a short code (see envelope/handoff.js). Nothing here
 * touches the message or the password.
 */
export default function EnvelopeOption({ envelope, setEnvelope, t }) {
  const design = envelope ? parseCode(envelope) : null;
  const [announce, setAnnounce] = useState('');
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setAnnounce(envelope ? t('envelope.optionAdded') : '');
  }, [envelope, t]);

  const openStudio = () => globalThis.open(`/studio/${envelope ? `#${encodeURIComponent(envelope)}` : ''}`, 'nb-envelope-studio');
  const paperLabel = design?.paper === 'custom' ? t('envelope.customName') : design && t(`envelope.paper.${design.paper}`);

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-700/40">
      <div className="flex items-start gap-3">
        {design
          ? <span aria-hidden="true" className="mt-0.5 h-8 w-8 shrink-0 rounded-md border border-gray-400" style={{ background: paperColour(design) }} />
          : <Mail className="mt-0.5 h-6 w-6 shrink-0 text-gray-600 dark:text-gray-300" aria-hidden="true" />}
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('envelope.optionTitle')}</h3>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {design ? t('envelope.optionReady', { design: `${paperLabel}, ${t(`envelope.pattern.${design.pattern}`)}, ${t(`envelope.seal.${design.seal}`)}` }) : t('envelope.optionDesc')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-4 py-2 text-sm" onClick={openStudio}>
              {design ? t('envelope.optionChange') : t('envelope.optionDesign')}
            </button>
            {design && (
              <button type="button" className="px-4 py-2 text-sm font-semibold text-gray-700 underline hover:text-gray-900 dark:text-gray-300 dark:hover:text-white" onClick={() => setEnvelope(null)}>
                {t('envelope.optionRemove')}
              </button>
            )}
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">{announce}</p>
    </div>
  );
}
