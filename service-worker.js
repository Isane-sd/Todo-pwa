const CACHE_NAME = 'lists-app-v1';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Cache-only strategy: once installed, the app never touches the network
  // again on its own. Files only come from the cache filled at install time.
  // A new version is only fetched if the user explicitly asks (see the
  // 'CHECK_UPDATE' message handler below), never automatically in the background.
  const req = event.request;
  if (req.method !== 'GET') return;

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).catch(() => cached))
  );
});

// Lets the app request a fresh copy of the app shell on demand, instead of
// the service worker silently checking the network on every load.
self.addEventListener('message', (event) => {
  if (event.data === 'CHECK_UPDATE') {
    caches.delete(CACHE_NAME).then(() =>
      caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
    ).then(() => {
      event.source && event.source.postMessage('UPDATE_DONE');
    }).catch(() => {
      event.source && event.source.postMessage('UPDATE_FAILED');
    });
  }
});
