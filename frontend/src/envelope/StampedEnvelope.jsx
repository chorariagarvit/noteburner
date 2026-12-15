import { useEffect, useState } from 'react';
import EnvelopeScene from './EnvelopeScene';
import StampLayer from './StampLayer';
import { fetchMySeal } from './sealApi';

/**
 * The stamping that plays on the create page once the message is made: wax drips, a stamp presses the seal and lifts.
 * Decoration only: the link and password are already on screen below, a status line says when it is done, and
 * "Skip" jumps to the finished seal. With reduced motion there is no animation at all.
 */
export default function StampedEnvelope({ design: chosen, t }) {
  const [ownPath, setOwnPath] = useState(null);
  // the sender's own seal: its outline comes from their account (the design code only carries the id)
  useEffect(() => {
    if (chosen.seal !== 'own' || chosen.sealPath) return;
    fetchMySeal().then((r) => { if (r.seal?.id === chosen.sealId) setOwnPath(r.seal.pathD); }).catch(() => { /* the flame stands in */ });
  }, [chosen.seal, chosen.sealId, chosen.sealPath]);
  const design = ownPath ? { ...chosen, sealPath: ownPath } : chosen;
  const [playing, setPlaying] = useState(true);
  const [skipped, setSkipped] = useState(false);
  return (
    <div className="mb-6">
      <div className="rounded-2xl border border-gray-200 bg-white shadow dark:border-gray-700 dark:bg-gray-800">
        <EnvelopeScene
          key={skipped ? 'done' : 'play'}
          design={design} stamp={<StampLayer design={design} />} className="nbe-compact"
          stampRun={skipped ? 0 : 1} onStamped={() => setPlaying(false)}
        />
      </div>
      <div className="mt-3 flex items-center justify-center gap-4">
        <output className="block text-gray-700 dark:text-gray-300">{playing ? t('envelope.sealing') : t('envelope.sealedDone')}</output>
        {playing && (
          <button type="button" className="btn-secondary px-4 py-1.5 text-sm" onClick={() => { setSkipped(true); setPlaying(false); }}>{t('envelope.skip')}</button>
        )}
      </div>
    </div>
  );
}
