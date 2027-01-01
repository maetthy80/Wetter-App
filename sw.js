// Hält nur die App selbst offline bereit. Wetterdaten speichert die App getrennt, damit ihr Alter immer stimmt.
const CACHE = 'wetter-app-shell-v48';
const FILES = ['./', './manifest.webmanifest', './css/app.css', './vendor/leaflet/leaflet.css', './vendor/leaflet/leaflet.js',
  './js/app.js', './js/accuracy.js', './js/day-chart.js', './js/astro.js', './js/sky-view.js', './js/ski.js', './js/ski-view.js', './js/avalanche.js', './js/ski-backup.js', './js/met.js', './js/around.js', './js/around-view.js', './js/town-tiles.js', './data/ski-at.json', './js/alerts.js', './js/forecast.js', './js/dwd.js', './js/map.js', './js/wind-data.js', './js/wind-view.js', './js/wind-flow.js', './js/wind-particles.js', './js/places.js', './js/tides.js', './js/tide-tiles.js', './js/tide-view.js', './vendor/neaps/tide-predictor.js', './js/projection.js', './js/radar-data.js', './js/radar-abroad.js', './js/radar-forecast.js', './js/radar-motion.js', './js/motion-worker.js', './js/radar-view.js',
  './js/store.js', './js/info.js', './js/course.js', './js/sea.js', './js/beachsafe.js', './js/beach-sources.js', './js/beach-view.js', './js/search.js', './js/time.js', './js/weather.js', './icons/icon.svg', './icons/icon-192.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wetter-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Erst Netz (neue Version kommt sofort an), nach 4 Sekunden oder ohne Netz der gespeicherte Stand.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  const net = fetch(e.request.mode === 'navigate' ? url.href : e.request, { cache: 'no-cache' }).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  e.respondWith((async () => {
    const slow = new Promise((done) => { setTimeout(done, 4000); });
    const first = await Promise.race([net.catch(() => null), slow]);
    if (first?.ok) return first;
    return (await (await caches.open(CACHE)).match(key)) ?? first ?? net;
  })());
});
