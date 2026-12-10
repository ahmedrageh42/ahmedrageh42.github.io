const CACHE = 'fleet-v2.8.0';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-180.png', 'icon-512.png'];
const CDN = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all([c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))), ...CDN.map(u => fetch(u).then(r => c.put(u, r)).catch(() => {}))])));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('fleet-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// only this app's own files (root folder); other apps in sub-folders (/hub/, /safety/ ...) are left alone
const mine = u => u.origin === location.origin && !u.pathname.slice(1).includes('/');
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(e.request.url).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(CACHE).then(ca => ca.put(e.request.url, c)); return res; })));
    return;
  }
  if (!mine(u) || u.pathname.endsWith('version.json')) return;
  // pictures: saved copy first
  if (/\.(png|jpg|svg)$/.test(u.pathname)) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
    return;
  }
  // page + code: always ask the server for the newest copy (fast), use the saved copy only if offline or slow
  e.respondWith(caches.open(CACHE).then(async ca => {
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) ca.put(e.request, r.clone()); return r; });
    const cached = await ca.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? await ca.match('index.html') : null);
    if (!cached) return net;
    const slow = new Promise(res => setTimeout(() => res(cached), 2500));
    return Promise.race([net.catch(() => cached), slow]);
  }));
});

// ---- push notifications + icon badge ----
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'حسابات المركبات', body: e.data ? e.data.text() : '' }; }
  const jobs = [self.registration.showNotification(d.title || 'حسابات المركبات', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || undefined, renotify: !!d.tag, silent: false, vibrate: [200, 100, 200], requireInteraction: false, lang: 'ar', dir: 'rtl', data: { url: d.url || './' }
  })];
  if (typeof d.badge === 'number' && self.navigator.setAppBadge) jobs.push((d.badge ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge()).catch(() => {}));
  e.waitUntil(Promise.all(jobs));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if (new URL(c.url).pathname.split('/').length <= 2 && 'focus' in c) { c.postMessage({ type: 'open-notifs' }); return c.focus(); }
    return self.clients.openWindow('./?notifs=1');
  }));
});
