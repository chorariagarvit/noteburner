// Google Tag Manager Integration
import { isRecordable } from './clarity.js';

// The privacy page says no tracking cookies are set: Google's tags are told so before they start
function denyStorage() {
  (function () { globalThis.dataLayer.push(arguments); })('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied'
  });
}

let guarded = false;

/**
 * A loaded third-party script stays for as long as the page does, and this is a single-page app. So once one is
 * loaded, going to a page that may show a secret is a real page load: the new page starts without it.
 */
function leaveWithFullLoad() {
  if (guarded) return;
  guarded = true;
  for (const [method, go] of [['pushState', 'assign'], ['replaceState', 'replace']]) {
    const original = globalThis.history[method];
    globalThis.history[method] = function (...args) {
      const url = args[2] ? new URL(args[2], globalThis.location.href) : null;
      if (url && !isRecordable(url.pathname)) return globalThis.location[go](url.href);
      return original.apply(this, args);
    };
  }
  globalThis.addEventListener('popstate', () => {
    if (!isRecordable(globalThis.location.pathname)) globalThis.location.reload();
  });
}

export function initGTM() {
  const gtmId = import.meta.env.VITE_GTM_ID;
  
  if (!gtmId || gtmId === 'GTM-XXXXXXX') {
    return;
  }

  // Check if already initialized
  if (globalThis.dataLayer) {
    return;
  }

  // A container can run any tag, and tags can read the page URL: never load it on a page whose address is a
  // capability (message links, reset and verification links) or that shows secrets. Only public pages load it.
  if (!isRecordable(globalThis.location.pathname)) {
    return;
  }

  // Initialize dataLayer
  globalThis.dataLayer = globalThis.dataLayer || [];
  denyStorage();
  leaveWithFullLoad();
  globalThis.dataLayer.push({
    'gtm.start': Date.now(),
    event: 'gtm.js'
  });

  // Load GTM script
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${gtmId}`;
  document.head.appendChild(script);
}

// Capability URLs (/m/<token>), reset/verify links and prefilled text must never reach analytics.
export function sanitizedPath(pathname = globalThis.location.pathname) {
  const path = pathname.toLowerCase(); // the router ignores case, so /M/<token> is a message link too
  if (path.startsWith('/m/')) return '/m/:id';
  if (path.startsWith('/reset-password')) return '/reset-password';
  if (path.startsWith('/verify-email')) return '/verify-email';
  return pathname;
}

// Google Analytics 4 Integration

export function initGA4() {
  const measurementId = import.meta.env.VITE_GA_MEASUREMENT_ID;
  
  if (!measurementId || measurementId === 'G-XXXXXXXXXX') {
    return;
  }

  // Check if already initialized
  if (globalThis.gtag) {
    return;
  }

  // Same rule as the tag manager: only public pages ever have the script on them
  if (!isRecordable(globalThis.location.pathname)) {
    return;
  }

  // Initialize dataLayer for GA4
  globalThis.dataLayer = globalThis.dataLayer || [];
  globalThis.gtag = function() {
    globalThis.dataLayer.push(arguments);
  };
  denyStorage();
  leaveWithFullLoad();
  globalThis.gtag('js', new Date());
  globalThis.gtag('config', measurementId, {
    send_page_view: true,
    page_location: `${globalThis.location.origin}${sanitizedPath()}`, // no query/hash/token
    page_path: sanitizedPath(),
    client_storage: 'none'
  });

  // Load GA4 script
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.appendChild(script);
}

// Track custom events (works with both GTM and GA4)
export function trackEvent(eventName, eventParams = {}) {
  // GA4 event tracking
  if (globalThis.gtag) {
    globalThis.gtag('event', eventName, eventParams);
  }
  
  // GTM dataLayer push
  if (globalThis.dataLayer) {
    globalThis.dataLayer.push({
      event: eventName,
      ...eventParams
    });
  }
}

// Track page views (for SPAs)
export function trackPageView(pagePath, pageTitle) {
  // GA4 page view
  if (globalThis.gtag) {
    globalThis.gtag('event', 'page_view', {
      page_path: pagePath,
      page_title: pageTitle
    });
  }
  
  // GTM dataLayer push
  if (globalThis.dataLayer) {
    globalThis.dataLayer.push({
      event: 'page_view',
      page_path: pagePath,
      page_title: pageTitle
    });
  }
}

// Set user properties
export function setUserProperties(properties) {
  if (globalThis.gtag) {
    globalThis.gtag('set', 'user_properties', properties);
  }
}

// Track conversions/goals
export function trackConversion(conversionName, conversionValue = null) {
  const params = conversionValue ? { value: conversionValue } : {};
  
  if (globalThis.gtag) {
    globalThis.gtag('event', 'conversion', {
      send_to: conversionName,
      ...params
    });
  }
}

// E-commerce tracking (if needed later)
export function trackPurchase(transactionData) {
  if (globalThis.gtag) {
    globalThis.gtag('event', 'purchase', transactionData);
  }
  
  if (globalThis.dataLayer) {
    globalThis.dataLayer.push({
      event: 'purchase',
      ecommerce: transactionData
    });
  }
}
