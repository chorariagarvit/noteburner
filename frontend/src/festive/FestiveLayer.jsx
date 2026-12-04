import { useEffect } from 'react';
import './festive.css';
import Snowfall from './Snowfall';
import { swapFavicon } from './favicon';

/** Everything festive that is drawn: the snow, plus a class on <html> that switches on the logo hat (festive.css) and the tab icon. */
export default function FestiveLayer() {
  useEffect(() => {
    document.documentElement.classList.add('festive');
    const restoreIcon = swapFavicon();
    return () => {
      document.documentElement.classList.remove('festive');
      restoreIcon();
    };
  }, []);

  return <Snowfall />;
}
