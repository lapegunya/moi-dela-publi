const cacheName = 'tochka-app-v11';
const shell = ['./', './index.html', './styles.css', './app.js', './tags.js', './workbook.js', './manifest.webmanifest',
  './icon-192.png', './app-icon-192.png', './app-icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('tochka-app-') && key !== cacheName).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('./index.html')));
    return;
  }
  if (shell.some(path => new URL(path, self.registration.scope).href === url.href)) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
  }
});
