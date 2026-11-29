const CACHE = 'lls-cache-v19';
const FILES = [
  './', './index.html', './style.css', './script.js', './manifest.webmanifest',
  './assets/forest-night.jpeg', './assets/campsite-night.jpg', './assets/campsite-dawn.jpg', './assets/campsite-day.jpg', './assets/campsite-dusk.jpg', './assets/hero-sit.png', './assets/hero-three-quarter.png', './assets/chest-closed.png', './assets/chest-half-open.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(caches.match(event.request).then(response => response || fetch(event.request)));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
    })
  );
});

self.addEventListener('periodicsync', event => {
  if (event.tag === 'lls-schedule-check') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
        clients.forEach(c => c.postMessage({ type: 'RUN_SCHEDULE_CHECK' }));
      })
    );
  }
});
