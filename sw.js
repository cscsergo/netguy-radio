/* NetguY Radio – service worker
   Az alkalmazás felületét gyorsítótárazza (offline megnyitáshoz); a rádióstreameket
   SOHA nem érinti (azok más domainen vannak, és mindig élőben jönnek).

   Stratégia: mindig a hálózatról kérjük le a legfrissebb fájlt (a böngésző
   HTTP-gyorsítótárát megkerülve, ETag-alapú ellenőrzéssel), és csak akkor
   adjuk a mentett példányt, ha nincs internet. Így egy új verzió feltöltése
   után a telefon azonnal az új logókat, ikonokat és kódot kapja. */
const VERSION = 'netguy-v9';
const SHELL = [
  './',
  'css/app.css?v=9',
  'fonts/audiowide.woff2',
  'fonts/figtree-400-700-latin.woff2',
  'fonts/figtree-400-700-latin-ext.woff2',
  'fonts/chakra-600-latin.woff2',
  'fonts/chakra-600-latin-ext.woff2',
  'fonts/chakra-700-latin.woff2',
  'fonts/chakra-700-latin-ext.woff2',
  'js/app.js?v=9',
  'data/stations.json',
  'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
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

  const key = req.mode === 'navigate' ? './' : req;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(key, copy)); }
        return res;
      })
      .catch(() => caches.match(key).then((hit) => hit || Response.error()))
  );
});
