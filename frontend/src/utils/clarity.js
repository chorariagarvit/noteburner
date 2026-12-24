// Microsoft Clarity Analytics Integration

// Session replay records what is on screen. NoteBurner pages show passwords, capability links, API keys and
// 2FA secrets, and the app is a single page: a visitor can start on a harmless page and navigate (without a
// page load) to a sensitive one. So recording is an ALLOW-LIST of public pages, re-checked on every route
// change, and everything else (the home page with its message form included) is never recorded.
const RECORDABLE_PATHS = new Set(['/pricing', '/privacy', '/changelog', '/support', '/leaderboard', '/achievements']);

export function isRecordable(pathname) {
  const clean = String(pathname || '').replace(/\/+$/, '') || '/';
  return RECORDABLE_PATHS.has(clean);
}

let loaded = false;
let recording = false;

function loadClarity(clarityId) {
  loaded = true;
  (function(c,l,a,r,i,t,y){
    c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
    t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
    y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
  })(globalThis, document, "clarity", "script", clarityId);
  globalThis.clarity('consent', false); // no cookies: the privacy page says none are set
}

/** Start, keep or stop recording to match the current page. Safe to call on every navigation. */
function syncRecording(clarityId) {
  const ok = isRecordable(globalThis.location.pathname);
  if (ok && !loaded) {
    loadClarity(clarityId);
    recording = true;
  } else if (ok && !recording) {
    globalThis.clarity?.('start');
    recording = true;
  } else if (!ok && recording) {
    globalThis.clarity?.('stop');   // ends the replay at once; nothing after this point is captured
    recording = false;
  }
}

export function initClarity() {
  const clarityId = import.meta.env.VITE_CLARITY_ID;

  // Only initialize if Clarity ID is provided and not in development mode
  if (!clarityId || clarityId === 'your_clarity_project_id') {
    return;
  }
  // Another script already created it: leave it alone
  if (globalThis.clarity && !loaded) {
    return;
  }

  syncRecording(clarityId);

  // Client-side navigation does not reload the page: watch history changes and the back button
  for (const method of ['pushState', 'replaceState']) {
    const original = globalThis.history[method];
    globalThis.history[method] = function (...args) {
      const result = original.apply(this, args);
      syncRecording(clarityId);
      return result;
    };
  }
  globalThis.addEventListener('popstate', () => syncRecording(clarityId));
}

// Track custom events (optional)
export function trackEvent(eventName, eventData = {}) {
  if (globalThis.clarity) {
    globalThis.clarity('event', eventName, eventData);
  }
}

// Set custom tags (optional)
export function setTag(key, value) {
  if (globalThis.clarity) {
    globalThis.clarity('set', key, value);
  }
}
