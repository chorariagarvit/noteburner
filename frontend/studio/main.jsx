import React from 'react';
import ReactDOM from 'react-dom/client';
import '../src/index.css';
import Studio from './Studio';
import { ThemeProvider } from '../src/contexts/ThemeProvider';
import { I18nProvider } from '../src/contexts/I18nContext';
import { detectLocale, loadLocale } from '../src/utils/i18n';

// Envelope Studio is its own page, served at /studio/ by the same site (so it shares the browser's storage with
// the create page, which is how a design is handed back). It loads only when someone opens it.
try {
  await loadLocale(detectLocale());
} catch {
  // offline: English is bundled
}
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <Studio />
      </I18nProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
