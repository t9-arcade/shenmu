// Lightweight Service Worker for 《神墓》 Web Port
// Strategy:
//   - HTML navigation: Network-First (always picks up updated ?v= script/style refs, offline fallback)
//   - Versioned resources (?v=...): Cache-First by exact URL; purges older ?v= of the same path
//   - Static game assets (images/sound/json/bin): Cache-First; bump ASSET_VERSION when unversioned assets change

const CODE_CACHE = 'shenmu-code-v1';
const ASSET_CACHE = 'shenmu-assets-v1';
const PAGE_CACHE = 'shenmu-page-v1';
const ACTIVE_CACHES = new Set([CODE_CACHE, ASSET_CACHE, PAGE_CACHE]);

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('shenmu-') && !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function purgeOldVersions(cache, keepHref) {
  const target = new URL(keepHref);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((req) => {
        const u = new URL(req.url);
        return u.pathname === target.pathname && u.href !== target.href;
      })
      .map((req) => cache.delete(req))
  );
}

async function cacheFirst(request, cacheName, purgeSamePath) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok && response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    cache
      .put(request, copy)
      .then(() => (purgeSamePath ? purgeOldVersions(cache, request.url) : undefined))
      .catch(() => {});
  }
  return response;
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && response.ok && response.status === 200 && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  // 1. HTML / navigation requests: Network-First so new ?v= references take effect immediately
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    event.respondWith(networkFirst(req, PAGE_CACHE));
    return;
  }

  // 2. Static game assets (images, audio, data JSON, sample save): Cache-First
  if (url.pathname.includes('/assets/')) {
    const hasVersion = url.searchParams.has('v');
    event.respondWith(cacheFirst(req, ASSET_CACHE, hasVersion));
    return;
  }

  // 3. Versioned JS / CSS (?v=...): Cache-First with automatic cleanup of older ?v= versions
  if ((url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) && url.searchParams.has('v')) {
    event.respondWith(cacheFirst(req, CODE_CACHE, true));
    return;
  }

  // 4. Unversioned JS / CSS: Network-First to avoid serving stale code
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(networkFirst(req, CODE_CACHE));
  }
});
