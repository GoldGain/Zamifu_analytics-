// Zamifu Analytics Service Worker - notification delivery repair
const CACHE_NAME = 'zamifu-v6-notifications-20261204';
const STATIC_ASSETS = ['/', '/index.html', '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(STATIC_ASSETS.map((asset) => cache.add(asset)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('zamifu-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never cache API responses or external services, including authentication.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type !== 'opaque') {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}));
      }
      return response;
    } catch {
      return await caches.match(event.request) ||
        (event.request.mode === 'navigate' ? await caches.match('/index.html') : null) || Response.error();
    }
  })());
});

function notificationUrl(value) {
  try {
    const url = new URL(value || '/', self.location.origin);
    if (url.origin === self.location.origin) return url.href;
  } catch { /* Invalid or external destinations must not leave this app. */ }
  return `${self.location.origin}/`;
}

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try { data = event.data.json() || {}; }
    catch { data = { body: event.data.text() }; }
  }
  if (typeof data !== 'object') data = { body: String(data) };
  const options = {
    body: data.body || data.message || 'You have a new school notification',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [100, 50, 100],
    data: { url: notificationUrl(data.url) },
    ...(data.tag ? { tag: String(data.tag) } : {}),
    actions: [{ action: 'view', title: 'View' }, { action: 'dismiss', title: 'Dismiss' }],
  };
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'Zamifu Analytics', options);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) client.postMessage({ type: 'NOTIFICATION_RECEIVED' });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const url = notificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const exact = windows.find((client) => client.url === url);
    if (exact && 'focus' in exact) return exact.focus();
    const current = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (current && 'focus' in current && 'navigate' in current) {
      await current.navigate(url);
      return current.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
  })());
});
