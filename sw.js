// Hält nur die App selbst offline bereit. Wetterdaten speichert die App getrennt, damit ihr Alter immer stimmt.
const CACHE = 'wetter-app-shell-v52';
// Prüfsumme der Dateien unten, damit auch ohne neue Nummer jede Änderung ankommt. Den richtigen Wert nennt tests/unit.test.mjs
const CONTENT = 'c791fded1eb6';
const FILES = ['./', './manifest.webmanifest', './css/app.css', './vendor/leaflet/leaflet.css', './vendor/leaflet/leaflet.js',
  './js/app.js', './js/accuracy.js', './js/day-chart.js', './js/astro.js', './js/sky-view.js', './js/ski.js', './js/ski-view.js', './js/avalanche.js', './js/ski-backup.js', './js/met.js', './js/around.js', './js/around-view.js', './js/town-tiles.js', './data/ski-at.json', './js/alerts.js', './js/forecast.js', './js/dwd.js', './js/map.js', './js/wind-data.js', './js/wind-view.js', './js/wind-flow.js', './js/wind-particles.js', './js/places.js', './js/tides.js', './js/tide-tiles.js', './js/tide-view.js', './vendor/neaps/tide-predictor.js', './js/projection.js', './js/radar-data.js', './js/radar-abroad.js', './js/radar-forecast.js', './js/radar-motion.js', './js/motion-worker.js', './js/radar-view.js',
  './js/store.js', './js/share.js', './js/info.js', './js/course.js', './js/sea.js', './js/beachsafe.js', './js/beach-sources.js', './js/beach-view.js', './js/search.js', './js/time.js', './js/weather.js', './icons/icon.svg', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wetter-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Erst der gespeicherte Stand: Die App startet sofort, auch bei schlechtem Netz, und alle Dateien gehören zur selben Fassung.
// Eine neue Fassung holt der Browser im Hintergrund, js/app.js lädt dann neu. Dateien aus data/ bleiben nach dem ersten Abruf gespeichert, bis zur nächsten Fassung.
const ROOT = new URL('./', location).pathname;
self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin || !pathname.startsWith(ROOT)) return;
  const path = `./${pathname.slice(ROOT.length)}`.replace('./index.html', './');
  if (!FILES.includes(path) && !path.startsWith('./data/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(path);
    if (saved) return saved;
    const res = await fetch(path, { cache: 'no-cache' });
    if (res.ok) await cache.put(path, res.clone()).catch(() => {}); // Speicher voll: dann ohne
    return res;
  })());
});
