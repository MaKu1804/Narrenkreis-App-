// Narrenkreis Bruchsal PWA Service Worker
const CACHE_NAME = 'narrenkreis-bruchsal-v8';
const STATIC_ASSETS = [
  '/manifest.json',
  '/icon.svg',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/assets/narrenkreis_logo.png',
  '/assets/narrenkreis_wappen_wasserzeichen.png',
  '/assets/vereinigung_baden_pfalz_logo.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[SW] Cache prefill notice:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[SW] Purging old cache:', key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  // Only handle GET requests and skip external / third-party
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept sw.js, Vite dev endpoints, Cloud Run internal paths,
  // or document navigations (let Chrome handle 302 cookie/auth redirects natively).
  if (
    event.request.mode === 'navigate' ||
    event.request.destination === 'document' ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/__') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/node_modules')
  ) {
    return;
  }

  // For static assets (JS, CSS, images): Network-First with cache fallback
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      })
  );
});

// Push-Nachrichten
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Narrenkreis', {
      body: data.body || 'Es gibt etwas Neues.',
      icon: '/pwa-192x192.png',
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { tab: data.tab || 'forum' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const tab = event.notification.data?.tab || 'forum';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      if (windows.length) {
        windows[0].postMessage({ type: 'OPEN_TAB', tab });
        return windows[0].focus();
      }
      return self.clients.openWindow('/?tab=' + encodeURIComponent(tab));
    })
  );
});
