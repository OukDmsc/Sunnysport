const CACHE = 'sunny-club-v25';
const SHELL = [
  '/', '/index.html', '/css/styles.css', '/js/app.js', '/js/core.js', '/js/role-design.js', '/js/i18n.js', '/js/otp.js',
  '/js/theme.js', '/js/shop.js', '/js/stadium.js', '/js/community.js', '/js/profile.js',
  '/js/admin.js', '/js/ai.js', '/manifest.webmanifest', '/icons/icon.svg', '/icons/logo.svg',
  '/icons/club-logo.png', '/icons/icon-192.png', '/icons/icon-512.png',
  '/assets/qr/telegram-oukdomm7.png', '/assets/qr/telegram-sao-makara.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copy));
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      return response;
    }))
  );
});
