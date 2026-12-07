const CACHE_NAME = 'missoes-loja-v72';
const ASSETS = [
  './',
  './index.html',
  './favicon.svg',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './manifest.json'
];

// Install Event
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate Event
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Network First with Cache Fallback
self.addEventListener('fetch', e => {
  // Only intercept same-origin HTTP requests
  if (!e.request.url.startsWith(self.location.origin)) {
    return;
  }

  const isHtmlNav = e.request.mode === 'navigate' || e.request.url.endsWith('.html') || e.request.url.endsWith('/missoes-da-loja/');

  e.respondWith(
    fetch(e.request, isHtmlNav ? { cache: 'no-store' } : undefined)
      .then(response => {
        if (response && response.status === 200) {
          const resClone = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(e.request, resClone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(e.request).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          // Fallback if resource is not cached
          if (e.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
      })
  );
});

// Clique em Notificação de Boleto / Meta -> Foca ou abre o painel de Boletos & Alertas
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetHash = (event.notification.data && event.notification.data.url) || './#/gerente/boletos-metas';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'OPEN_HASH', hash: '#/gerente/boletos-metas' });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetHash);
      }
    })
  );
});
