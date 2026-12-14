import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail } from 'lucide-react';
import { useI18n } from '../../contexts/I18nContext';
import useReducedMotion from '../../envelope/useReducedMotion';

// The picture (and its styles) download only when this section is about to be seen, so the first paint does not pay for them
const HomeEnvelope = lazy(() => import('../../envelope/HomeEnvelope'));

const LOOP_MS = 6500;   // one stamping is about 3.7 s, then a rest

/**
 * "New": the envelope feature, announced on the home page (docs/ENVELOPE_DESIGN.md, stage 3). The animation is decoration
 * (hidden from assistive technology; the text beside it says everything), starts only while the section is on screen,
 * and stands still when the visitor asks for reduced motion.
 */
export default function EnvelopeSection() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const boxRef = useRef(null);
  const [near, setNear] = useState(false);      // close to the screen: load the picture
  const [onScreen, setOnScreen] = useState(false);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof IntersectionObserver === 'undefined') { setNear(true); setOnScreen(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setNear(true);
      setOnScreen(entry.isIntersecting);
    }, { rootMargin: '120px 0px' });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // stamp now and then, only while it can be seen
  useEffect(() => {
    if (!near || !onScreen || reduced) return undefined;
    setRun((n) => n + 1);
    const timer = setInterval(() => setRun((n) => n + 1), LOOP_MS);
    return () => clearInterval(timer);
  }, [near, onScreen, reduced]);

  const start = async () => {
    try {
      const [{ sendDesign }, { toCode, DEFAULT_DESIGN }] = await Promise.all([import('../../envelope/handoff'), import('../../envelope/choices')]);
      sendDesign(toCode(DEFAULT_DESIGN));   // the create page then offers this envelope, ready to change
    } catch { /* storage blocked: the create page simply starts without one */ }
    navigate('/create');
  };

  return (
    <section aria-labelledby="home-envelope-title" className="bg-gradient-to-br from-amber-50 to-orange-50 py-16 dark:from-gray-900 dark:to-gray-800">
      <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
        <div>
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-amber-200 px-3 py-1 text-sm font-semibold text-amber-950 dark:bg-amber-300 dark:text-amber-950">
            <Mail className="h-4 w-4" aria-hidden="true" />{t('envelope.homeBadge')}
          </p>
          <h2 id="home-envelope-title" className="mb-4 text-3xl font-bold text-gray-900 dark:text-white">{t('envelope.homeTitle')}</h2>
          <p className="mb-6 text-lg text-gray-700 dark:text-gray-300">{t('envelope.homeBody')}</p>
          <button type="button" onClick={start} className="btn-primary px-6 py-3 text-lg">{t('envelope.homeCta')}</button>
        </div>
        <div ref={boxRef} aria-hidden="true" className="min-h-[460px] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow dark:border-gray-700 dark:bg-gray-800">
          {near && <Suspense fallback={null}><HomeEnvelope run={reduced ? 0 : run} /></Suspense>}
        </div>
      </div>
    </section>
  );
}
