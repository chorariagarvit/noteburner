import { lazy, Suspense, useEffect } from 'react';
import { API_BASE } from '../utils/apiBase';
import { festiveNow, refreshSeasons } from './season';

// Outside a season this renders nothing and the rest of the folder is never downloaded.
// It is decoration: if its files cannot be loaded (the visitor went to another page while they loaded, or is
// offline) nothing festive is drawn and nothing is reported, instead of failing a page that works without it.
const FestiveLayer = lazy(() => import('./FestiveLayer').catch(() => ({ default: () => null })));

/** The one line the app needs: <Festive />. */
export default function Festive() {
  // Learn the dates from the server (at most twice a day); a change shows from the next visit.
  useEffect(() => { void refreshSeasons({ url: `${API_BASE}/api/seasons` }); }, []);

  const season = festiveNow();
  if (!season) return null;
  return <Suspense fallback={null}><FestiveLayer season={season} /></Suspense>;
}
