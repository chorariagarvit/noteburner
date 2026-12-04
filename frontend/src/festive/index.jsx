import { lazy, Suspense } from 'react';
import { festiveNow } from './season';

// Outside the season this renders nothing and the rest of the folder is never downloaded.
const FestiveLayer = lazy(() => import('./FestiveLayer'));

/** The one line the app needs: <Festive />. */
export default function Festive() {
  if (!festiveNow()) return null;
  return <Suspense fallback={null}><FestiveLayer /></Suspense>;
}
