import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { parseCode } from '../../envelope/choices';

/**
 * "Make it an envelope": an optional extra on the create form. The design itself is made in Envelope Studio (its own
 * page, opened in a new tab); the chosen design comes back as a short code (see envelope/handoff.js). Nothing here
 * touches the message or the password.
 */
// The picture (and the scene's styles) download only once an envelope has been chosen
const EnvelopePreview = lazy(() => import('../../envelope/EnvelopePreview'));

// The preview is the compact scene (a 300 px envelope with room around it for its shadow) shown at 70%: a fixed box keeps the page from jumping while it loads
const PREVIEW_SCALE = 0.7;
const PREVIEW_WIDTH = 372;
const PREVIEW_HEIGHT = 278;

export default function EnvelopeOption({ envelope, setEnvelope, t }) {
  const design = envelope ? parseCode(envelope) : null;
  const [announce, setAnnounce] = useState('');
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setAnnounce(envelope ? t('envelope.optionAdded') : '');
  }, [envelope, t]);

  const studioHash = envelope ? `#${encodeURIComponent(envelope)}` : '';
  const openStudio = () => globalThis.open(`/studio/${studioHash}`, 'nb-envelope-studio');
  const paperLabel = design?.paper === 'custom' ? t('envelope.customName') : design && t(`envelope.paper.${design.paper}`);
  const designName = design ? [paperLabel, t(`envelope.pattern.${design.pattern}`), t(`envelope.seal.${design.seal}`)].join(', ') : '';

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-700/40">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {!design && <Mail className="mt-0.5 h-6 w-6 shrink-0 text-gray-600 dark:text-gray-300" aria-hidden="true" />}
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('envelope.optionTitle')}</h3>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {design ? t('envelope.optionReady', { design: designName }) : t('envelope.optionDesc')}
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
        {design && (
          <div
            aria-hidden="true" data-testid="envelope-preview" className="mx-auto shrink-0 overflow-hidden sm:mx-0"
            style={{ width: PREVIEW_WIDTH * PREVIEW_SCALE, height: PREVIEW_HEIGHT * PREVIEW_SCALE }}
          >
            <div style={{ width: PREVIEW_WIDTH, transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }}>
              <Suspense fallback={null}><EnvelopePreview design={design} /></Suspense>
            </div>
          </div>
        )}
      </div>
      <output className="sr-only">{announce}</output>
    </div>
  );
}
