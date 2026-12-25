// Gemeinsames für den Browsertest: kleiner Webserver unter /Wetter-App/ (wie GitHub Pages) und Testdaten.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

exports.serve = () => new Promise((ok) => {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p.replace(/^\/Wetter-App\//, '/').replace(/\/$/, '/index.html'));
    if (!p.startsWith('/Wetter-App/') || !file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1', () => ok({ url: `http://localhost:${server.address().port}/Wetter-App/`, close: () => server.close() }));
});

/** Nachgestellte DWD-Vorhersage (Bright Sky /weather): überall 21 Grad, damit sie von Open-Meteo unterscheidbar ist. */
exports.dwd = (url) => {
  const q = new URL(url).searchParams;
  const weather = [];
  for (let t = Date.parse(q.get('date')); t <= Date.parse(q.get('last_date')); t += 3600000) {
    weather.push({ timestamp: new Date(t).toISOString(), temperature: 21, wind_speed: 33, wind_direction: 270, wind_gust_speed: 55, precipitation: 0.2, precipitation_probability: 20, cloud_cover: 95, condition: 'rain' });
  }
  return { weather, sources: [{ observation_type: 'current', station_name: 'X', distance: 1, height: 1 }, { observation_type: 'forecast', station_name: 'KASSEL-CALDEN', distance: 7200, height: 277 }] };
};

/** Berg näher als das Tal: Bei bekannter Höhe des Ortes (170 m) muss das Tal gewinnen. */
exports.stations = { sources: [{ observation_type: 'forecast', station_name: 'BERG', distance: 7100, height: 900, lat: 51.3, lon: 9.4 },
  { observation_type: 'forecast', station_name: 'KASSEL-CALDEN', distance: 7200, height: 277, lat: 51.41, lon: 9.38 }] };

/** Nachgestellte Windkarte: Je weiter nördlich, desto stärker; Wind aus West, jede Stunde 1 km/h mehr. */
exports.wind = (nowMs, url) => {
  const q = new URL(url).searchParams;
  const start = Math.floor(nowMs / 3600000) * 3600;
  const time = Array.from({ length: Number(q.get('forecast_hours')) }, (_, i) => start + i * 3600);
  const lon = q.get('longitude').split(',');
  return q.get('latitude').split(',').map((lat, k) => ({ latitude: Number(lat), longitude: Number(lon[k]), hourly: { time,
    wind_speed_10m: time.map((_, i) => 30 + (lat - 51) * 10 + i), wind_direction_10m: time.map(() => 270), wind_gusts_10m: time.map((_, i) => 60 + (lat - 51) * 10 + i) } }));
};

/** Nachgestellte Open-Meteo-Antwort (timeformat=unixtime), 8 Tage ab örtlicher Mitternacht. */
exports.forecast = (nowMs, tz = 'Europe/Berlin', url = 'http://x') => {
  const shift = { ecmwf_ifs: 10, ukmo_seamless: 20, icon_seamless: 30, gfs_seamless: 40 }[new URL(url).searchParams.get('models')] ?? 0; // je Modell andere Temperatur
  const key = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000));
  let start = Math.floor(nowMs / 3600000) * 3600;
  while (key(start - 3600) === key(nowMs / 1000)) start -= 3600;
  const time = Array.from({ length: 192 }, (_, i) => start + i * 3600);
  const wave = (i) => Math.sin(((i - 9) / 24) * 2 * Math.PI);
  const rain = time.map((_, i) => (i % 31 < 7 ? [0.1, 0.4, 1.8, 4.6, 12.3, 0.7, 0.2][i % 31] : 0));
  const isDay = time.map((_, i) => (i % 24 >= 8 && i % 24 < 17 ? 1 : 0));
  const wind = time.map((_, i) => 14 + 10 * Math.sin(i / 9));
  const code = rain.map((r, i) => (r >= 10 ? 95 : r >= 4 ? 65 : r >= 1 ? 63 : r > 0 ? 61 : i > 96 && i < 104 ? 73 : [0, 1, 2, 3, 45][Math.floor(i / 11) % 5]));
  return {
    timezone: tz, elevation: 170,
    current: { time: Math.floor(nowMs / 900000) * 900, temperature_2m: 4.3 + shift, apparent_temperature: -0.4, relative_humidity_2m: 87, is_day: 1, weather_code: 2, wind_speed_10m: 18.2, wind_direction_10m: 230, wind_gusts_10m: 41 },
    hourly: { time, temperature_2m: time.map((_, i) => shift + 2 + 5 * wave(i) - i / 40), precipitation: rain,
      precipitation_probability: rain.map((r, i) => (r > 1 ? 100 : r > 0 ? 65 : (i * 7) % 30)), weather_code: code, is_day: isDay,
      wind_speed_10m: wind, wind_direction_10m: time.map((_, i) => (200 + i * 3) % 360), wind_gusts_10m: wind.map((w) => w * 2.4 + 5) },
    daily: { sunrise: time.filter((_, i) => i % 24 === 0).map((t) => t + 8.2 * 3600), sunset: time.filter((_, i) => i % 24 === 0).map((t) => t + 16.6 * 3600) },
  };
};
