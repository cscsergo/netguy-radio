/* NetguY Radio – service worker
   Az alkalmazás felületét gyorsítótárazza; a rádióstreameket SOHA nem érinti
   (azok más domainen vannak, és mindig élőben jönnek). */
const VERSION = 'netguy-v5';
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'fonts/audiowide.woff2',
  'js/app.js',
  'data/stations.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Csak a saját, GET kéréseket kezeljük – a streamekhez nem nyúlunk.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.headers.has('range')) return;

  // Oldal és rádiólista: hálózat először (friss adatok), offline esetén cache.
  if (req.mode === 'navigate' || url.pathname.endsWith('/stations.json')) {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req.mode === 'navigate' ? 'index.html' : req, copy)); return res; })
        .catch(() => caches.match(req.mode === 'navigate' ? 'index.html' : req))
    );
    return;
  }

  // Minden más (CSS, JS, logók, ikonok): cache először, háttérben frissítve.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
