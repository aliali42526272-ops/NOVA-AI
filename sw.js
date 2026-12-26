/* nova Ai service worker — shell cache + notification deep links */
const C = 'nova-shell-v14.1';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});

/* tapping a notification focuses the app and opens that conversation */
self.addEventListener('notificationclick', e => {
  const data = (e.notification && e.notification.data) || {};
  const convId = data.convId || '';
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) {
        await c.focus();
        if (convId) c.postMessage({ type: 'nova-open-conv', convId });
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(convId ? ('/?conv=' + encodeURIComponent(convId)) : '/');
    }
  })());
});

/* a push arriving while the app is closed (stage 2, needs a server sender) */
self.addEventListener('push', e => {
  let payload = {};
  try { payload = e.data ? e.data.json() : {}; } catch (err) { payload = { title: 'nova Ai', body: String(e.data && e.data.text ? e.data.text : '') }; }
  const title = payload.title || 'nova Ai';
  const body = payload.body || 'عندك رسالة جديدة';
  e.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: payload.tag || 'nova-batch',
    renotify: false,
    data: { convId: payload.convId || '', url: payload.url || '/' }
  }));
});
