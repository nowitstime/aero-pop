/* global self, caches, fetch, Request, URL */
const CACHE_PREFIX = 'aero-pop-';
const CACHE_VERSION = '__AERO_POP_CACHE_VERSION__';
const PRECACHE_URLS = __AERO_POP_PRECACHE_URLS__;

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

self.addEventListener('install', (event) => {
  const urls = Array.isArray(PRECACHE_URLS) ? PRECACHE_URLS : [];
  event.waitUntil(
    (async () => {
      if (urls.length > 0 && CACHE_VERSION.startsWith(CACHE_PREFIX)) {
        const cache = await caches.open(CACHE_VERSION);
        await Promise.all(
          urls.map(async (url) => {
            try {
              const req = new Request(url, { cache: 'reload' });
              const res = await fetch(req);
              if (res && res.ok) {
                await cache.put(url, res);
              }
            } catch {
              // Keep install resilient if an optional asset temporarily fails
            }
          })
        );
      }

      // First install activates immediately; subsequent updates wait for SKIP_WAITING
      const existingClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      if (existingClients.length === 0) {
        await self.skipWaiting();
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    if (FONT_HOSTS.has(url.hostname)) {
      event.respondWith(
        (async () => {
          const cache = await caches.open(CACHE_VERSION);
          const cached = await cache.match(request);
          const networkPromise = fetch(request)
            .then((res) => {
              if (res && res.ok) {
                void cache.put(request, res.clone());
              }
              return res;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })()
      );
    }
    return;
  }

  // Never cache sw.js itself so browsers always check the latest worker
  if (url.pathname.endsWith('/sw.js')) {
    return;
  }

  const isNavigation = request.mode === 'navigate';
  const isManifest = url.pathname.endsWith('/manifest.webmanifest');

  if (isNavigation || isManifest) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_VERSION);
        try {
          const networkRes = await fetch(new Request(request, { cache: 'no-cache' }));
          if (networkRes && networkRes.ok) {
            void cache.put(isNavigation ? './index.html' : request, networkRes.clone());
          }
          return networkRes;
        } catch {
          const fallback =
            (await cache.match(request)) ||
            (isNavigation ? await cache.match('./index.html') : undefined) ||
            (isNavigation ? await cache.match('./') : undefined);
          if (fallback) return fallback;
          throw new Error('Offline and no cached response available');
        }
      })()
    );
    return;
  }

  // Same-origin static assets (hashed bundles, images, icons): cache-first
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      const cached = await cache.match(request);
      if (cached) return cached;

      const networkRes = await fetch(request);
      if (networkRes && networkRes.ok) {
        void cache.put(request, networkRes.clone());
      }
      return networkRes;
    })()
  );
});
