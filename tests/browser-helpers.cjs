// Gemeinsames für den Browsertest: kleiner Webserver unter /Wetter-App/ (wie GitHub Pages) und Testdaten.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

exports.serve = () => new Promise((ok) => {
  const api = {}; // api.patch(pfad, text) ändert Dateien beim Ausliefern, etwa für eine neue Fassung
  const server = http.createServer((req, res) => {
    if (api.hang) return;
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p.replace(/^\/Wetter-App\//, '/').replace(/\/$/, '/index.html'));
    if (!p.startsWith('/Wetter-App/') || !file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    if (api.patch && file.endsWith('.js')) res.end(api.patch(p, fs.readFileSync(file, 'utf8'))); else fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1', () => ok(Object.assign(api, { url: `http://localhost:${server.address().port}/Wetter-App/`, close: () => { server.closeAllConnections(); server.close(); } })));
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
    wind_speed_10m: time.map((_, i) => 30 + (lat - 51) * 5 + i), wind_direction_10m: time.map(() => 270), wind_gusts_10m: time.map((_, i) => 60 + (lat - 51) * 5 + i) } }));
};

/** Nachgestellte Antwort des Meeresdienstes: 10 Tage ab örtlicher Mitternacht, wie echt nach gut 9 Tagen leer. none: Ort ohne offenes Wasser */
/** Strandquellen: Bojen vor Australien, Nordseepegel, Küstenabschnitte in den USA (je einer leer) */
exports.buoys = (nowMs) => { const f = (site_name, lon, lat, h, wave) => ({ geometry: { coordinates: [lon, lat] }, properties: { site_name, TIME: new Date(nowMs - h * 3600000).toISOString(), significant_wave_height: wave } });
  return { features: [f('Port Kembla', 151.02, -34.47, 0.5, 2.2), f('Batemans Bay', 150.34, -35.71, 1.5, 1.9), f('Batemans Bay', 150.34, -35.71, 0.5, 1.56), f('Batemans Bay', 150.34, -35.71, 0.2, null)] }; };
exports.gauges = (nowMs) => { const g = (longname, water, latitude, longitude, value) => ({ longname, water: { shortname: water }, latitude, longitude, timeseries: [{ shortname: 'WT', currentMeasurement: { timestamp: new Date(nowMs - 600000).toISOString(), value } }] });
  return [g('HÖRNUM', 'NORDSEE', 54.758, 8.296, 19.2), g('GLÜCKSTADT', 'ELBE', 54.9, 8.3, 23.2)]; };
exports.noaa = (productdat) => ({ features: [{ attributes: { beachname: 'Leer', productdat, rip: null, surf: 'N/A' } }, { attributes: { beachname: 'Broward', productdat, rip: 'Low', surf: '1 to 2 feet.' } }, { attributes: { beachname: 'Miami-Dade', productdat, rip: 'High', surf: '3 to 4 feet.' } }] });
exports.sea = (nowMs, tz = 'Europe/Berlin', url = 'http://x', none = false) => {
  const q = new URL(url).searchParams;
  const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000));
  let start = Math.floor(nowMs / 3600000) * 3600; while (day(start - 3600) === day(nowMs / 1000)) start -= 3600;
  const time = Array.from({ length: 240 }, (_, i) => start + i * 3600); const at = (f) => time.map((_, i) => (none || i > 227 ? null : f(i)));
  return { latitude: Number(q.get('latitude')) + 0.05, longitude: Number(q.get('longitude')), hourly: { time, wave_height: at((i) => 1 + (i % 24) / 20 + Math.floor(i / 24) / 10), wave_direction: at(() => 135), wave_period: at(() => 7.8), sea_surface_temperature: at((i) => 20.6 + Math.floor(i / 24) / 5) } };
};

/** Nachgestellte Open-Meteo-Antwort (timeformat=unixtime), 16 Tage ab örtlicher Mitternacht. */
exports.forecast = (nowMs, tz = 'Europe/Berlin', url = 'http://x') => {
  const shift = { ecmwf_ifs: 10, ukmo_seamless: 20, icon_seamless: 30, gfs_seamless: 40 }[new URL(url).searchParams.get('models')] ?? 0; // je Modell andere Temperatur
  const key = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000));
  let start = Math.floor(nowMs / 3600000) * 3600;
  while (key(start - 3600) === key(nowMs / 1000)) start -= 3600;
  const time = Array.from({ length: 384 }, (_, i) => start + i * 3600);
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
      wind_speed_10m: wind, wind_direction_10m: time.map((_, i) => (200 + i * 3) % 360), wind_gusts_10m: wind.map((w) => w * 2.4 + 5),
      apparent_temperature: time.map((_, i) => shift - 2 + 5 * wave(i) - i / 40), uv_index: time.map((_, i) => (isDay[i] ? 0.6 : 0)), sunshine_duration: time.map((_, i) => (isDay[i] ? 1500 : 0)), cloud_cover: time.map(() => 64), cloud_cover_low: time.map((_, i) => Math.max(0, Math.round(90 * wave(i + 12)))), cloud_cover_mid: time.map((_, i) => (i % 24 > 10 && i % 24 < 20 ? 40 : 0)), cloud_cover_high: time.map((_, i) => (i * 13) % 101) },
    daily: { sunrise: time.filter((_, i) => i % 24 === 0).map((t) => t + 8.2 * 3600), sunset: time.filter((_, i) => i % 24 === 0).map((t) => t + 16.6 * 3600) },
  };
};

/** Wie der echte Dienst: unbekannte Modellnamen werden mit 400 abgelehnt */
exports.badModel = (url) => {
  const known = ['ecmwf_ifs', 'ukmo_seamless', 'icon_seamless', 'gfs_seamless'];
  const m = new URL(url).searchParams.get('models');
  return m !== null && !known.includes(m) ? { status: 400, json: { error: true, reason: `Invalid value: Cannot initialize MultiDomains from invalid String value ${m}` } } : null;
};

/** Umgebung: viele Orte in einer Abfrage. Im Westen sonnig, zum Osten hin Wolken und Regen; ab dem dritten Tag umgekehrt. Falsche Anfragen lehnt auch der echte Dienst ab */
exports.around = (nowMs, url, tz = 'Europe/Berlin') => {
  const q = new URL(url).searchParams;
  const [lat, lon] = ['latitude', 'longitude'].map((k) => q.get(k).split(',').map(Number));
  if (lat.length !== lon.length || q.get('timezone') !== 'auto' || q.get('hourly').split(',').length > 10) return { status: 400, json: { error: true, reason: 'falsche Anfrage' } };
  const base = exports.forecast(nowMs, tz);
  const [w, e] = [Math.min(...lon), Math.max(...lon)];
  const n = 24 * Number(q.get('forecast_days'));
  const one = (la, lo, k) => {
    const time = base.hourly.time.slice(0, n);
    const x = (i) => { const v = e > w ? (lo - w) / (e - w) : 0.5; return i < 48 ? v : 1 - v; }; // 0 schön, 1 schlecht
    const noon = (i) => Math.max(0, Math.sin(((i % 24) - 6) / 14 * Math.PI));
    return { latitude: la, longitude: lo, timezone: tz, elevation: 100, location_id: k, hourly: { time, temperature_2m: time.map((_, i) => 14 + 12 * noon(i) - 8 * x(i)), precipitation: time.map((_, i) => (x(i) > 0.7 && i % 24 > 9 && i % 24 < 17 ? 1.2 : 0)),
      weather_code: time.map((_, i) => (x(i) > 0.7 ? (i % 24 > 9 && i % 24 < 17 ? 61 : 3) : x(i) > 0.4 ? 2 : 0)), wind_gusts_10m: time.map((_, i) => 20 + 40 * x(i)), sunshine_duration: time.map((_, i) => (i % 24 > 6 && i % 24 <= 20 ? 3600 * Math.max(0, 1 - 1.3 * x(i)) : 0)), is_day: time.map((_, i) => (i % 24 >= 6 && i % 24 < 20 ? 1 : 0)) } };
  };
  return { json: lat.map((la, k) => one(la, lon[k], k)) };
};

/** Modellvergleich: erste Tage einig, danach laufen die Modelle auseinander. UKMO und ICON enden früher. */
exports.accuracy = (nowMs, tz, url) => {
  const { hourly: { time, temperature_2m: temp, precipitation: rain } } = exports.forecast(nowMs, tz);
  const hourly = { time };
  new URL(url).searchParams.get('models').split(',').forEach((m, k) => {
    const end = { ukmo_seamless: 160, icon_seamless: 175 }[m] ?? 999;
    hourly[`temperature_2m_${m}`] = temp.map((v, i) => (i < end ? v + (k - 2) * (0.2 + i / 70) : null));
    hourly[`precipitation_${m}`] = rain.map((v, i) => (i < end ? (i < 48 && k > 1 ? 0 : v) : null));
  });
  return { timezone: tz, hourly };
};

const zlib = require('node:zlib');
/** PNG aus einer Funktion (x, y) => [r, g, b, a] */
exports.png = (size, at) => {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) raw.set(at(x, y), y * (size * 4 + 1) + 1 + x * 4);
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
/** Nachgestelltes RainViewer: Regenflecken (5 km) an den Orten spots, Radar nur westlich von edge (Längengrad) */
exports.rainviewer = (nowMs, spots, edge = 999) => {
  const last = Math.floor(nowMs / 600000) * 600 - 600;
  const world = 512 * 64;
  const px = spots.map(([lat, lon]) => [((lon + 180) / 360) * world, (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world, 5 / ((40075 * Math.cos((lat * Math.PI) / 180)) / world)]);
  return {
    index: () => ({ json: { version: '2.0', host: 'https://tilecache.rainviewer.com', radar: { past: Array.from({ length: 13 }, (_, i) => ({ time: last - (12 - i) * 600, path: `/v2/radar/t${last - (12 - i) * 600}` })), nowcast: [] } } }),
    tile: (url) => {
      const m = /\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(?:2\/0_0|0\/0_0)\.png/.exec(url).slice(1).map(Number);
      const [X, Y] = [m[2] * 512, m[3] * 512];
      const cover = url.includes('/coverage/');
      return { contentType: 'image/png', body: exports.png(512, (x, y) => (cover ? (((X + x) / world) * 360 - 180 < edge ? [255, 255, 255, 0] : [0, 0, 0, 255])
        : px.some(([a, b, r]) => Math.hypot(X + x + 0.5 - a, Y + y + 0.5 - b) < r) ? [255, 238, 0, 255] : [0, 0, 0, 0])) };
    },
  };
};

/** Nachgestelltes Skiwetter für Tal und Berg. Je Tag ab gestern: [Temperatur in 1.000 m, mm je Stunde nachts, mm je Stunde tags, Sonnenminuten, Wind in der Höhe, Wolken in der Höhe] */
exports.ski = (nowMs, url) => {
  const q = new URL(url).searchParams;
  const DAYS = [[0, 0, 0, 20, 20, 50], [1, 0, 0, 10, 25, 60], [-4, 2.5, 3, 0, 85, 100], [-6, 0.5, 0, 55, 15, 5], [13, 0, 4, 0, 50, 100], [2, 0, 0, 30, 60, 30], [-1, 0, 0, 5, 20, 90], [-1, 0, 0, 50, 20, 10], [0, 0, 0, 0, 0, 0]];
  const start = Date.parse('2026-12-23T23:00:00Z') / 1000 + 86400 * Math.floor((nowMs / 1000 - Date.parse('2026-12-24T23:00:00Z') / 1000) / 86400);
  const time = Array.from({ length: 216 }, (_, i) => start + i * 3600);
  const at = (i) => DAYS[Math.min(8, Math.floor(i / 24))];
  const open = (i) => i % 24 >= 9 && i % 24 < 16;
  const back = (f) => time.map((_, i) => (i ? f(i - 1) : 0)); // gilt für die vergangene Stunde
  const mm = (i) => (open(i) ? at(i)[2] : at(i)[1]);
  return q.get('elevation').split(',').map(Number).map((z) => {
    const temp = time.map((_, i) => at(i)[0] + 6.5 * (1 - z / 1000) + (open(i) ? 2 : 0));
    const h = { time, temperature_2m: temp, apparent_temperature: temp.map((t) => t - 6), precipitation: back(mm), weather_code: back((i) => (mm(i) ? 73 : at(i)[3] > 40 ? 0 : 3)),
      is_day: time.map((_, i) => (i % 24 >= 8 && i % 24 < 17 ? 1 : 0)), sunshine_duration: back((i) => (open(i) ? at(i)[3] * 60 : 0)), wind_speed_10m: time.map(() => 10), wind_gusts_10m: back(() => 18), freezing_level_height: time.map((_, i) => 1000 + at(i)[0] / 0.0065) };
    for (const [l, height] of [[900, 1000], [850, 1450], [800, 1950], [700, 3000], [600, 4200]]) {
      h[`geopotential_height_${l}hPa`] = time.map(() => height); h[`relative_humidity_${l}hPa`] = time.map((_, i) => at(i)[5]); h[`wind_speed_${l}hPa`] = time.map((_, i) => at(i)[4]);
    }
    return { timezone: 'Europe/Vienna', elevation: z, hourly: h };
  });
};

const areas = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../data/ski-at.json'), 'utf8'));
/** Nachgestellter Lawinenbericht, aufgebaut wie die echten Dateien (abgerufen am 26.12.2026). ratings: [[Stufe, untere Grenze, obere Grenze]] */
exports.avalanche = (url, ratings = [['considerable', null, '2000'], ['high', '2000', null]], only = null) => {
  const [, day, state] = /\/(\d{4}-\d\d-\d\d)-AT-(\d\d)\.json$/.exec(url);
  const end = `${day}T16:00:00+00:00`;
  const start = new Date(Date.parse(end) - 86400000).toISOString().replace('.000Z', '+00:00');
  const ids = [...new Set(areas.flatMap((a) => a.a))].filter((x) => x.startsWith(state) && (!only || only.includes(x)));
  return { bulletins: [{ lang: 'en', publicationTime: start, validTime: { startTime: start, endTime: end }, regions: ids.map((x) => ({ regionID: `AT-${x}` })), avalancheProblems: [{ problemType: 'wind_slab' }],
    dangerRatings: ratings.map(([mainValue, lowerBound, upperBound]) => ({ mainValue, validTimePeriod: 'all_day', ...((lowerBound || upperBound) && { elevation: { ...(lowerBound && { lowerBound }), ...(upperBound && { upperBound }) } }) })) }] };
};

/** Nachgestelltes MET Norway: erst Stunden, ab Stunde 60 nur noch 6-Stunden-Schritte. 15° auf Meereshöhe, 0,65° kälter je 100 m, ab Stunde 24 fällt 12 Stunden lang 1 mm je Stunde */
exports.met = (nowMs, url) => {
  const temp = 15 - Number(new URL(url).searchParams.get('altitude')) * 0.0065;
  const t0 = Math.ceil(nowMs / 3600000);
  const first = 60 + ((6 - ((t0 + 60) % 6)) % 6);
  const at = [...Array.from({ length: first }, (_, i) => i), ...Array.from({ length: 30 }, (_, i) => first + i * 6)];
  const mm = (i) => (i >= 24 && i < 36 ? 1 : 0);
  const next = (v) => ({ summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: v } });
  return { properties: { timeseries: at.map((i) => ({ time: new Date((t0 + i) * 3600000).toISOString().replace('.000Z', 'Z'), data: { instant: { details: { air_temperature: temp, cloud_area_fraction: 60, wind_speed: 2 } },
    ...(i < first && { next_1_hours: next(mm(i)) }), next_6_hours: next([0, 1, 2, 3, 4, 5].reduce((s, k) => s + mm(i + k), 0)) } })) } };
};
exports.mountains = (nowMs) => { const last = new Date(nowMs + 9 * 86400000).toISOString(); const at = (station_name, height, distance, last_record = last) => ({ observation_type: 'forecast', station_name, height, distance, lat: 47.1, lon: 10.3, last_record });
  return { sources: [at('TAL', 1300, 2000), at('ALTER GIPFEL', 2800, 1000, '2022-05-05T08:00:00+00:00'), at('GALZIG', 2400, 9000)] }; };
