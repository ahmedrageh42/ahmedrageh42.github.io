const CACHE = 'fleet-v1.6.0';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-180.png', 'icon-512.png'];
const CDN = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js', 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all([c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))), ...CDN.map(u => fetch(u).then(r => c.put(u, r)).catch(() => {}))]))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(e.request.url).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(CACHE).then(ca => ca.put(e.request.url, c)); return res; })));
    return;
  }
  if (u.origin !== location.origin) return;
  // open instantly from the saved copy, and fetch the newer copy in the background for next time
  e.respondWith(caches.open(CACHE).then(ca => ca.match(e.request, { ignoreSearch: true }).then(cached => {
    const net = fetch(e.request).then(r => { if (r.ok) ca.put(e.request, r.clone()); return r; })
      .catch(() => cached || ca.match('index.html'));
    if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
    return net;
  })));
});
