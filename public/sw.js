// Shows alerts when the shop isn't open. It keeps no copies of pages, so visitors always get the latest shop.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let news = {};
  try { news = e.data.json(); } catch { /* an empty alert still shows */ }
  e.waitUntil(self.registration.showNotification(news.title || 'Numra نمرة', { body: news.body || '', icon: '/icon-192.png', badge: '/badge.png', data: { url: news.url || '/' }, dir: 'auto' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url);
  })());
});
