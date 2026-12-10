/**
 * FUNDAKEP30 — Service Worker (sw.js)
 * ============================================================
 * Caching strategy:
 *   - App Shell (HTML, CSS, JS): Cache-first (versioned)
 *   - Google Sheets / GViz API: Network-first with cache fallback
 *   - Chart.js CDN: Cache-first (long-lived)
 */

const CACHE_VERSION  = 'fdk30-v1.2.0';
const SHELL_CACHE    = `${CACHE_VERSION}-shell`;
const DATA_CACHE     = `${CACHE_VERSION}-data`;
const CDN_CACHE      = `${CACHE_VERSION}-cdn`;

// App shell files to pre-cache
const SHELL_URLS = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './manifest.json',
  './js/data.js',
  './js/charts.js',
  './js/ui.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// CDN URLs to cache
const CDN_URLS = [
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/chartjs-plugin-annotation@3.0.1/dist/chartjs-plugin-annotation.min.js'
];

// ── Install ───────────────────────────────────────────────
self.addEventListener('install', event => {
  console.log('[SW] Installing…');
  event.waitUntil(
    Promise.all([
      // Cache app shell
      caches.open(SHELL_CACHE).then(cache => {
        return cache.addAll(SHELL_URLS.map(url => new Request(url, { cache: 'reload' })));
      }).catch(err => console.warn('[SW] Shell cache error:', err)),

      // Cache CDN assets
      caches.open(CDN_CACHE).then(cache => {
        return Promise.allSettled(CDN_URLS.map(url => cache.add(url)));
      })
    ])
  );
  // Skip waiting to activate immediately
  self.skipWaiting();
});

// ── Activate ──────────────────────────────────────────────
self.addEventListener('activate', event => {
  console.log('[SW] Activating…');
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith('fdk30-') && !key.startsWith(CACHE_VERSION))
          .map(key => {
            console.log('[SW] Deleting old cache:', key);
            return caches.delete(key);
          })
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch ─────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // 1. Google Sheets / GViz API → Network first, fallback to data cache
  if (url.hostname === 'docs.google.com' || url.pathname.includes('/gviz/')) {
    event.respondWith(networkFirstWithCache(event.request, DATA_CACHE));
    return;
  }

  // 2. CDN assets → Cache first
  if (url.hostname.includes('jsdelivr') || url.hostname.includes('cdn')) {
    event.respondWith(cacheFirstWithFallback(event.request, CDN_CACHE));
    return;
  }

  // 3. App shell (same origin) → Cache first, fallback to network
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirstWithFallback(event.request, SHELL_CACHE));
    return;
  }

  // 4. Everything else → Passthrough
  event.respondWith(fetch(event.request));
});

// ── Cache Strategies ─────────────────────────────────────
async function networkFirstWithCache(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const networkResponse = await fetch(request.clone(), { cache: 'no-store' });
    if (networkResponse && networkResponse.status === 200) {
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    // Offline fallback
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response('{"error":"offline"}', {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

async function cacheFirstWithFallback(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request.clone());
    if (networkResponse && networkResponse.status === 200) {
      const cache = await caches.open(cacheName);
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    // Return fallback for navigation requests
    if (request.mode === 'navigate') {
      const fallback = await caches.match('./index.html');
      if (fallback) return fallback;
    }
    return new Response('Offline', { status: 503 });
  }
}
