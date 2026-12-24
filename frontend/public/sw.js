// Replaced at build time by the `sw-build-version` Vite plugin (frontend/tooling/swVersion.js) with
// "<version>-<commit>", so every deploy changes this file and browsers install the new worker.
// In development the placeholder is left alone and the version is "dev".
const BUILD_ID = '__BUILD_ID__';
const VERSION = BUILD_ID.startsWith('__') ? 'dev' : BUILD_ID;
const CACHE_NAME = `noteburner-${VERSION}`;
const STATIC_CACHE = `noteburner-static-${VERSION}`;
const DYNAMIC_CACHE = `noteburner-dynamic-${VERSION}`;

// Assets to cache immediately
// Only files that actually exist in public/ (a missing precache entry would pin the SPA-fallback HTML)
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/flame.svg',
  '/theme-init.js'
];

// Install event - cache static assets
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installing...');
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => {
        console.log('[Service Worker] Caching static assets');
        return cache.addAll(STATIC_ASSETS);
      })
      .then(() => self.skipWaiting())
  );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activating...');
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name.startsWith('noteburner-') && name !== STATIC_CACHE && name !== DYNAMIC_CACHE)
            .map((name) => {
              console.log('[Service Worker] Deleting old cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => self.clients.claim())
  );
});

// Fetch event - network first, fall back to cache
self.addEventListener('fetch', (event) => {
  const { request } = event;
  
  // Skip non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Skip non-http(s) requests (chrome-extension, file, etc.)
  if (!request.url.startsWith('http://') && !request.url.startsWith('https://')) {
    return;
  }

  // Skip API requests (always fetch fresh)
  if (request.url.includes('/api/')) {
    return;
  }

  // Network first strategy for HTML
  if ((request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Cache first strategy for static assets
  event.respondWith(cacheFirst(request));
});

function isHttp(url) {
  return url.startsWith('http://') || url.startsWith('https://');
}

// Store a copy of a response, best effort (a full or blocked cache must never break the page)
async function remember(request, response) {
  try {
    const cache = await caches.open(DYNAMIC_CACHE);
    await cache.put(request, response);
  } catch {
    // caching is best effort
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    // Never persist capability URLs (/m/<token>), reset/verify/invite links, anything with a query (it can carry a
    // token or a draft), or error pages on the device
    const { pathname, search } = new URL(request.url);
    const path = pathname.toLowerCase();
    const sensitive = !!search || ['/m/', '/reset-password', '/verify-email', '/team-invite'].some((start) => path.startsWith(start));
    if (!sensitive && response.ok && isHttp(request.url)) {
      void remember(request, response.clone());
    }
    return response;
  } catch {
    // Offline: fall back to the cache, then to the offline page
    return (await caches.match(request)) || caches.match('/offline.html');
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  // Don't cache non-200 responses
  if (response?.status !== 200 || response.type === 'error') return response;
  // Never cache an HTML SPA-fallback as a static asset (e.g. missing image/script)
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/html') && /\.[a-z0-9]+$/i.test(new URL(request.url).pathname)) return response;
  // Only cache http/https URLs
  if (isHttp(request.url)) void remember(request, response.clone());
  return response;
}

// Push notification event (optional)
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || 'NoteBurner';
  const options = {
    body: data.body || 'You have a new notification',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-72x72.png',
    vibrate: [200, 100, 200],
    data: {
      url: data.url || '/'
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Notification click event
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data.url)
  );
});

// Background sync for offline message creation
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-messages') {
    event.waitUntil(syncMessages());
  }
});

async function syncMessages() {
  // Implement background sync logic
  console.log('[Service Worker] Background sync triggered');
}
