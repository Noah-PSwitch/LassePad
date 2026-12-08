// Offline cache: app shell + Giac engine. Bump VERSION on every deploy.
// App files: network first (fresh when online, cached copy when offline).
// Giac engine (14 MB): cache first, refreshed with each new VERSION.
const VERSION = 'lassepad-v15';
const ASSETS = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png',
  'js/app.js', 'js/parser.js', 'js/translate.js', 'js/render.js', 'js/cas.js', 'js/worker.js', 'js/data.js', 'js/graph.js', 'js/numeric.js',
  'lib/giac/giac.js', 'lib/giac/giac.wasm',
];
self.addEventListener('install', (e) => {
  // cache: 'reload' bypasses the HTTP cache so a new version never stores stale files
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/lib/giac/')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
    return;
  }
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
