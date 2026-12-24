import { useEffect } from 'react';
import './festive.css';
import Snowfall from './Snowfall';
import { swapFavicon } from './favicon';

/**
 * Everything festive that is drawn for `season`: classes on <html> that switch on the logo mark and the tab icon (festive.css),
 * and the snow for Christmas only (Independence Day has its colours, not snow).
 */
export default function FestiveLayer({ season }) {
  useEffect(() => {
    document.documentElement.classList.add('festive', `festive-${season}`);
    const restoreIcon = swapFavicon(season);
    return () => {
      document.documentElement.classList.remove('festive', `festive-${season}`);
      restoreIcon();
    };
  }, [season]);

  return season === 'christmas' ? <Snowfall /> : null;
}
