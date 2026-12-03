const CACHE = 'fleet-v2.3.0';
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
