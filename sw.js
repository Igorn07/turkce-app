// Türkçe LEGO — Service Worker для офлайн-роботи й швидких оновлень на iPhone
const CACHE_NAME = 'turkce-lego-v2.0.0';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './data.js',
  './vocab-game.js',
  './ai.js',
  './audio.js',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' }))))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // Пропускаємо зовнішні запити (наприклад, до Google Gemini API) без кешування
  if (reqUrl.origin !== self.location.origin) return;

  const isCodeOrHtml =
    event.request.mode === 'navigate' ||
    /\.(html|js|css|webmanifest)$/i.test(reqUrl.pathname) ||
    reqUrl.pathname.endsWith('/');

  if (isCodeOrHtml) {
    event.respondWith(
      fetch(event.request, { cache: 'no-cache' })
        .then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        })
        .catch(() => caches.match(event.request).then((c) => c || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      });
    })
  );
});
