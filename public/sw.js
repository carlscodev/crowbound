// CrowBound Offline-First PWA Service Worker
// Caches the entire compiled app shell so Valdecuervo plays 100% offline on PC & Mobile!
const CACHE_NAME = 'valdecuervo-offline-v3';
const SHELL_URLS = ['./', './index.html', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache live API endpoints (LLM, ElevenLabs TTS, Supabase cloud sync)
  if (url.pathname.startsWith('/api/')) return;

  if (url.origin === self.location.origin) {
    // Stale-while-revalidate for local app shell, JS bundles, worker & assets
    event.respondWith(
      caches.match(req).then((cached) => {
        const netPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || netPromise;
      }),
    );
  }
});
