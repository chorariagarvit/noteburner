import { useEffect } from 'react';
import './festive.css';
import Snowfall from './Snowfall';
import { swapFavicon } from './favicon';

/** Everything festive that is drawn for `season` (for now only christmas): the snow, plus classes on <html> that switch on the logo hat (festive.css) and the tab icon. */
export default function FestiveLayer({ season }) {
  useEffect(() => {
    document.documentElement.classList.add('festive', `festive-${season}`);
    const restoreIcon = swapFavicon();
    return () => {
      document.documentElement.classList.remove('festive', `festive-${season}`);
      restoreIcon();
    };
  }, [season]);

  return <Snowfall />;
}
