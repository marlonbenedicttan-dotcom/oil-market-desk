// Service worker — the versioned assets (app.js?v=…, style.css?v=…) are immutable, so they are served
// from cache and never revalidated; the shell itself stays network-first so a new deploy always shows.
// A few read-only, slow-moving API snapshots are cached stale-while-revalidate so a repeat visit paints
// immediately. The live price board is NOT among them: freshness beats the few milliseconds it saves.
const CACHE = 'oil-desk-v18';
// Only the document shell is precached. app.js and style.css used to sit here at their UNVERSIONED
// URLs, so install downloaded a second copy of both (~240 KB brotli) that the page never asked for —
// it loads app.js?v=<hash> and style.css?v=<hash>, which are immutable and cached on first use below.
// The old entries also pinned icon/manifest at ?v=3 while the page asks for ?v=4.
const SHELL = ['/'];

const isVersioned = (url) => ['v', 'ver', 'version'].some((k) => url.searchParams.has(k));
// `/api/market` used to sit here and was the bug: the board showed the copy cached on the FIRST page
// load, for as long as the worker lived (days). A stale-while-revalidate response settles as soon as
// the cached copy is returned, and this worker wrote the refreshed copy in a promise nobody kept alive
// (`waitUntil`), so the browser could stop the worker before the write — the cache never advanced and
// the page repainted the same prices. The board is now network-first; the panels below are the ones
// where a one-visit-old copy is invisible.
const API_SWR = new Set(['/api/home', '/api/markets', '/api/regime', '/api/market-index',
  // First-screen panels a returning reader sees immediately: the calendar, the day's brief and the
  // daily history (deltas + sparklines). Each revalidates in the background, so the copy is never
  // the one they are left with.
  '/api/calendar', '/api/brief', '/api/history']);
// How long a cached panel may paint before the live response replaces it. On a responsive server the
// network wins (the 10-minute auto-refresh shows fresh data on that same cycle, not one cycle late);
// on a cold start the cached copy paints within this grace window and the live copy lands behind it.
const SWR_GRACE_MS = 900;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // The home board and market summary are large and slow on a cold server. Serve the last copy
  // immediately and refresh it in the background; a first visit still waits for the network.
  if (url.pathname.startsWith('/api/')) {
    if (!API_SWR.has(url.pathname)) return;          // network-first: live data must be live
    const network = fetch(e.request).catch(() => null);
    // Keep the worker alive until the refreshed copy is WRITTEN. Without this the event ends as soon as
    // the cached response is returned and the write can be dropped — the cache then never advances.
    e.waitUntil(network.then((res) => {
      if (!res || !res.ok) return;
      return caches.open(CACHE).then((c) => c.put(e.request, res.clone())).catch(() => {});
    }).catch(() => {}));
    e.respondWith(caches.match(e.request).then((hit) => {
      if (!hit) return network.then((res) => res || new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }));
      return new Promise((resolve) => {
        let done = false;
        const settle = (res) => { if (done) return; done = true; clearTimeout(timer); resolve(res); };
        const timer = setTimeout(() => settle(hit), SWR_GRACE_MS);
        network.then((res) => settle(res && res.ok ? res : hit));
      });
    }));
    return;
  }
  // ?v= promises the bytes never change, so a repeat visit can skip the network entirely.
  if (isVersioned(url)) {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })),
    );
    return;
  }
  // Network-first: fresh files when online, cache as the offline fallback.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
