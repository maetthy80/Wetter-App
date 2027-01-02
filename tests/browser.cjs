// Start: node tests/browser.cjs (braucht Playwright mit Chromium). Alle Dienste sind nachgestellt.
const assert = require('node:assert/strict');
const { deflateSync } = require('node:zlib');
const { chromium } = require('playwright');
const H = require('./browser-helpers.cjs');

const NOW = Date.parse('2026-12-25T14:20:00Z'); // 15:20 in Berlin
const ALLOW = { 'access-control-allow-origin': '*' };
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const KASSEL = { id: 'k', name: 'Kassel', region: 'Hessen', lat: 51.3127, lon: 9.4797, tz: 'Europe/Berlin' };
const WARNING = { alert_id: 'w1', status: 'actual', category: 'met', response_type: 'prepare', urgency: 'immediate', severity: 'severe', effective: '2026-12-25T06:00:00+00:00',
  onset: '2026-12-25T06:00:00+00:00', expires: '2026-12-25T23:00:00+00:00', headline_de: 'Amtliche UNWETTERWARNUNG vor DAUERREGEN', description_de: 'Viel Regen <b>', instruction_de: 'Keller meiden' };

// Rasterpixel [Zeile, Spalte] von vier Städten, unabhängig mit pyproj berechnet
const CITIES = { Kassel: [51.3127, 9.4797, 563, 505], Göttingen: [51.5413, 9.9158, 537, 537], Paderborn: [51.7189, 8.7575, 515, 453], Marburg: [50.8021, 8.7667, 622, 452] };
function radarJson(nowMs, blobAt = Object.values(CITIES)) {
  const bbox = [463, 405, 663, 605];
  const v = new Uint16Array(201 * 201);
  for (const [, , r, c] of blobAt) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) v[(r + y - bbox[0]) * 201 + (c + x - bbox[1])] = 300;
  const raw = deflateSync(Buffer.from(v.buffer)).toString('base64');
  const base = Math.floor(nowMs / 300000) * 300000;
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
  return { bbox, radar: Array.from({ length: 39 }, (_, i) => ({ timestamp: iso(base + (i - 12) * 300000), source: `RADARCOMP::RV::${iso(base + Math.min(0, i - 12) * 300000)}`, precipitation_5: raw })) };
}

async function open(browser, url, { place = KASSEL, now = NOW, clock = 'fixed', width = 390, mocks = {}, hash = '', context = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, hasTouch: true, isMobile: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block', ...context });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) page.errors.push(m.text()); });
  page.t = now;
  // Antworten lassen sich im Test austauschen: page.m.alerts = () => ({ status: 500 })
  page.m = { buoy: () => ({ json: H.buoys(page.t) }), gauge: () => ({ json: H.gauges(page.t) }), noaa: () => ({ json: H.noaa('12/25/2026') }), forecast: (u) => H.badModel(u) ?? { json: H.forecast(page.t, place?.tz, u) }, accuracy: (u) => ({ json: H.accuracy(page.t, place?.tz, u) }), alerts: () => ({ json: { alerts: [], location: { name: 'Stadt Kassel' } } }), radar: () => ({ json: radarJson(page.t) }), ski: (u) => ({ json: H.ski(page.t, u) }), avalanche: (u) => ({ json: H.avalanche(u) }), met: () => 'offline', sea: (u) => ({ json: H.sea(page.t, place?.tz, u) }), around: (u) => H.around(page.t, u, place?.tz), town: () => 'offline', elevation: () => ({ json: { elevation: [170] } }), wind: (u) => ({ json: H.wind(page.t, u) }), dwd: (u) => ({ json: H.dwd(u) }), stations: () => ({ json: H.stations }), rvIndex: () => 'offline', rvTile: () => 'offline', ...mocks };
  const answer = (name) => (route) => { const a = page.m[name](route.request().url()); return a === 'offline' ? route.abort() : route.fulfill({ headers: ALLOW, ...a }); };
  await page.route('https://api.open-meteo.com/**', answer('forecast'));
  await page.route('https://api.open-meteo.com/v1/elevation**', answer('elevation'));
  await page.route((u) => u.host === 'api.open-meteo.com' && u.searchParams.get('latitude')?.includes(','), answer('wind'));
  await page.route((u) => u.host === 'api.open-meteo.com' && u.searchParams.get('hourly')?.includes('sunshine_duration') && u.searchParams.get('latitude').includes(','), answer('around'));
  await page.route('https://geocoding-api.open-meteo.com/v1/get**', answer('town'));
  await page.route((u) => u.host === 'api.open-meteo.com' && u.searchParams.get('models')?.includes(','), answer('accuracy'));
  await page.route((u) => u.host === 'api.open-meteo.com' && u.searchParams.has('elevation'), answer('ski'));
  await page.route('https://marine-api.open-meteo.com/**', answer('sea'));
  await page.route('https://geoserver-123.aodn.org.au/**', answer('buoy'));
  await page.route('https://www.pegelonline.wsv.de/**', answer('gauge'));
  await page.route('https://mapservices.weather.noaa.gov/**', answer('noaa'));
  await page.route('https://api.met.no/**', answer('met'));
  await page.route('https://static.avalanche.report/**', answer('avalanche'));
  await page.route('https://api.brightsky.dev/alerts**', answer('alerts'));
  await page.route('https://api.brightsky.dev/radar**', answer('radar'));
  await page.route('https://api.rainviewer.com/**', answer('rvIndex'));
  await page.route('https://tilecache.rainviewer.com/**', answer('rvTile'));
  await page.route('https://api.brightsky.dev/weather**', answer('dwd'));
  await page.route('https://api.brightsky.dev/sources**', answer('stations'));
  await page.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ body: TILE, contentType: 'image/png', headers: ALLOW }));
  if (clock === 'fixed') await page.clock.setFixedTime(now); else await page.clock.install({ time: now });
  if (place) await page.addInitScript((p) => { if (!localStorage.getItem('wetter-app:places')) { localStorage.setItem('wetter-app:places', JSON.stringify([p])); localStorage.setItem('wetter-app:active', JSON.stringify(p.id)); } }, place);
  await page.goto(url + hash);
  page.text = (sel) => page.locator(sel).innerText();
  page.sees = (sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.innerText.includes(t), [sel, text], { timeout: 8000, polling: 50 })
    .catch(async () => { throw new Error(`"${text}" fehlt in ${sel}:\n${await page.text(sel)}`); });
  page.later = async (ms) => { page.t += ms; await page.clock.setFixedTime(page.t); };
  page.done = async () => { assert.deepEqual(page.errors, []); await ctx.close(); };
  return page;
}

const tests = {
  async 'Radar liegt richtig auf der Karte'(b, url) {
    const p = await open(b, url, { hash: '#/radar' });
    await p.sees('#radar-time', '15:20 Uhr');
    await p.waitForTimeout(400);
    const res = await p.evaluate((cities) => {
      const c = document.querySelector('canvas.radar-layer');
      const box = c.getBoundingClientRect();
      const pin = document.querySelector('.pin').getBoundingClientRect();
      const img = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const world = 256 * 2 ** 8; // Zoomstufe 8, Web-Mercator
      const merc = (lat, lon) => [((lon + 180) / 360) * world, (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world];
      const o = merc(cities.Kassel[0], cities.Kassel[1]);
      const out = {};
      for (const [name, [lat, lon]] of Object.entries(cities)) {
        const m = merc(lat, lon);
        const want = [pin.x + pin.width / 2 + m[0] - o[0], pin.y + pin.height / 2 + m[1] - o[1]];
        let n = 0; let sx = 0; let sy = 0; // Schwerpunkt des farbigen Flecks in der Nähe
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          if (!img[(y * c.width + x) * 4 + 3]) continue;
          const X = box.x + ((x + 0.5) / c.width) * box.width; const Y = box.y + ((y + 0.5) / c.height) * box.height;
          if (Math.hypot(X - want[0], Y - want[1]) < 20) { n++; sx += X; sy += Y; }
        }
        const kmPerPx = (40075 * Math.cos((lat * Math.PI) / 180)) / world;
        out[name] = n ? Math.hypot(sx / n - want[0], sy / n - want[1]) * kmPerPx : null;
      }
      return out;
    }, CITIES);
    console.log('   Abweichung in km:', Object.entries(res).map(([k, v]) => `${k} ${v?.toFixed(2)}`).join(', '));
    for (const [k, v] of Object.entries(res)) assert.ok(v !== null && v < 1, `${k}: ${v} km daneben`); // Raster hat 1 km
    assert.equal(await p.text('#radar-here'), '36,0 mm/Std.');
    await p.done();
  },

  async 'Zeitregler reicht von -1 h bis +2 h und trennt Messung von Vorhersage'(b, url) {
    const p = await open(b, url, { hash: '#/radar' });
    await p.sees('#radar-kind', 'letzte Messung');
    assert.equal(await p.getAttribute('#radar-slider', 'max'), '36');
    await p.fill('#radar-slider', '0'); await p.sees('#radar-time', '14:20'); await p.sees('#radar-kind', 'gemessen, −60 Min.');
    await p.fill('#radar-slider', '36'); await p.sees('#radar-time', '17:20'); await p.sees('#radar-kind', 'Vorhersage, +120 Min.');
    await p.click('#radar-play'); await p.waitForTimeout(900);
    assert.notEqual(await p.inputValue('#radar-slider'), '36');
    const count = () => p.evaluate(() => new Promise((done) => {
      let n = 0; const o = CanvasRenderingContext2D.prototype.putImageData;
      CanvasRenderingContext2D.prototype.putImageData = function (...a) { n++; return o.apply(this, a); };
      setTimeout(() => { CanvasRenderingContext2D.prototype.putImageData = o; done(n); }, 1000);
    }));
    const fps = await count();
    assert.ok(fps >= 12, `nur ${fps} Bilder pro Sekunde`);
    await p.click('#radar-play'); // angehalten: Zeit, Regler und Bild gehören zusammen, nichts läuft weiter
    assert.equal(await count(), 0);
    const min = 14 * 60 + 20 + Number(await p.inputValue('#radar-slider')) * 5;
    await p.sees('#radar-time', `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);
    await p.done();
  },

  async 'Fehlgeschlagene Warnungsabfrage sieht nie wie Entwarnung aus'(b, url) {
    const cases = { 'Fehler 500': { status: 500, body: '' }, Netzfehler: 'offline', 'falscher Inhalt': { json: {} }, 'kein JSON': { body: '<html>' }, 'unbekanntes 404': { status: 404, json: { detail: 'Not Found' } } };
    await Promise.all(Object.entries(cases).map(async ([name, a]) => {
      const p = await open(b, url, { mocks: { alerts: () => a } });
      await p.sees('#view-home', 'Warnungen konnten nicht geprüft werden');
      assert.ok(!/keine amtlichen warnungen|keine warnungen/i.test(await p.text('#view-home')), name);
      await p.click('.days a'); await p.sees('#top', 'Warnungen unbekannt');
      await p.done();
    }));
  },

  async 'Ausfall nach gutem Stand: Alter und letzte Warnung bleiben sichtbar'(b, url) {
    const p = await open(b, url, { mocks: { alerts: () => ({ json: { alerts: [WARNING], location: { name: 'Stadt Kassel' } } }) } });
    await p.sees('.alert', 'Stufe 3 von 4 · Unwetter');
    await p.sees('.alert', 'seit heute 07:00 bis heute 24:00 Uhr');
    await p.click('.alert summary');
    await p.sees('.alert', 'Viel Regen <b>'); await p.sees('.alert', 'Keller meiden');
    p.m.alerts = p.m.forecast = p.m.radar = () => 'offline';
    await p.later(3 * 3600000);
    await p.reload();
    await p.sees('#view-home', 'Warnungen konnten nicht geprüft werden');
    await p.sees('#view-home', 'letzte bekannte Stand (vor 3 Std.)');
    await p.sees('.alert', 'DAUERREGEN');
    await p.sees('#view-home', 'Du siehst Daten von heute 15:20 Uhr (vor 3 Std.)');
    await p.sees('.now', 'Aus der Vorhersage für 18:00 Uhr');
    await p.click('[data-nav=radar]'); await p.sees('#radar-msg', 'Es ist unbekannt, ob es regnet');
    await p.done();
  },

  async 'Früher keine Warnung, jetzt Ausfall: keine Entwarnung'(b, url) {
    const p = await open(b, url);
    await p.sees('#view-home', 'Keine amtlichen Warnungen für Stadt Kassel');
    p.m.alerts = () => ({ status: 503, body: '' });
    await p.later(20 * 60000);
    await p.reload();
    await p.sees('#view-home', 'Es ist unbekannt, ob aktuell Warnungen gelten');
    assert.ok(!(await p.text('#view-home')).includes('Keine amtlichen Warnungen'));
    p.m.alerts = () => ({ json: { alerts: [], location: null } });
    await p.click('[data-what=alerts]'); await p.sees('#view-home', 'Keine amtlichen Warnungen');
    await p.done();
  },

  async 'Vorhersage gesperrt (Limit) und Radar alt'(b, url) {
    const p = await open(b, url, { mocks: { forecast: () => ({ status: 429, json: { error: true } }), dwd: () => 'offline' } });
    await p.sees('#view-home', 'Abfragelimit des Dienstes ist erreicht'); await p.sees('#view-home', 'keine älteren Daten');
    p.m.radar = () => ({ json: radarJson(NOW) });
    await p.click('[data-nav=radar]'); await p.sees('#radar-kind', 'letzte Messung');
    p.m.radar = () => 'offline';
    await p.later(50 * 60000); await p.reload();
    await p.sees('#radar-msg', 'Radar nicht verfügbar'); await p.sees('#radar-msg', 'vor 50 Min.');
    await p.done();
  },

  async 'Ort im Ausland: keine DWD-Warnungen, Radar gestört, Ortszeit'(b, url) {
    const ny = { id: 'ny', name: 'New York', region: 'USA', lat: 40.71, lon: -74, tz: 'America/New_York' };
    const p = await open(b, url, { place: ny, now: Date.parse('2026-12-26T03:30:00Z'), mocks: {
      alerts: () => ({ status: 404, json: { detail: 'Requested position is not covered by the DWD' } }),
      radar: () => ({ status: 404, json: { detail: 'lat/lon lies outside the radar data range' } }) } });
    await p.sees('#view-home', 'Der DWD warnt nur für Deutschland'); await p.sees('#view-home', 'dort jetzt 22:30 Uhr');
    await p.sees('.days li:first-child', '25.12.'); // in Berlin ist schon der 26.
    await p.click('.days a'); await p.sees('.is-now', '22:00');
    await p.click('[data-nav=radar]'); await p.sees('#radar-msg', 'Es ist unbekannt, ob es regnet'); assert.equal(await p.text('#radar-here'), '–');
    await p.done();
  },

  async 'Radar im Ausland: Lage, Mengen, Lücken, sparsame Abfragen und Ausfall'(b, url) {
    const syd = { id: 's', name: 'Sydney', region: 'New South Wales, Australien', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' };
    const spots = { Sydney: [-33.87, 151.21], Gosford: [-33.2, 151.6], Wollongong: [-34.42, 151.0], Katoomba: [-33.71, 150.31] };
    const rv = H.rainviewer(NOW, Object.values(spots), 151.95);
    let tiles = 0; let dwd = 0;
    const p = await open(b, url, { place: syd, hash: '#/radar', mocks: { rvIndex: rv.index, rvTile: (u) => { tiles++; return rv.tile(u); }, radar: () => { dwd++; return { status: 404, json: {} }; } } });
    await p.sees('#radar-time', '01:10 Uhr'); await p.sees('#radar-kind', 'letzte Messung'); await p.sees('#radar-here', 'ca. 5,6 mm/Std.');
    await p.sees('#radar-ticks', '−2 Std.'); await p.sees('#radar-ticks', '+1 Std.'); await p.sees('#radar-stand', 'Vorhersage geschätzt · Grau: unbekannt'); await p.sees('#view-radar .leaflet-control-attribution', 'RainViewer');
    await p.waitForTimeout(400);
    const res = await p.evaluate((cities) => {
      const c = document.querySelector('canvas.radar-layer'); const box = c.getBoundingClientRect(); const pin = document.querySelector('.pin').getBoundingClientRect();
      const img = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const world = 256 * 2 ** 8;
      const merc = ([lat, lon]) => [((lon + 180) / 360) * world, (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world];
      const o = merc(cities.Sydney); const out = {};
      for (const [name, pos] of Object.entries(cities)) {
        const m = merc(pos); const want = [pin.x + pin.width / 2 + m[0] - o[0], pin.y + pin.height / 2 + m[1] - o[1]];
        let n = 0; let sx = 0; let sy = 0;
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          if (!img[(y * c.width + x) * 4 + 3]) continue;
          const X = box.x + ((x + 0.5) / c.width) * box.width; const Y = box.y + ((y + 0.5) / c.height) * box.height;
          if (Math.hypot(X - want[0], Y - want[1]) < 25) { n++; sx += X; sy += Y; }
        }
        out[name] = n ? Math.hypot(sx / n - want[0], sy / n - want[1]) * 40075 * Math.cos((33.9 * Math.PI) / 180) / world : null;
      }
      const g = document.querySelector('canvas.radar-gaps'); const gd = g.getContext('2d').getImageData(0, g.height >> 1, g.width, 1).data;
      return { out, west: gd[3], east: gd.at(-1) };
    }, spots);
    for (const [name, km] of Object.entries(res.out)) assert.ok(km !== null && km < 1, `${name} liegt ${km} km daneben`);
    assert.ok(res.west === 0 && res.east > 100, 'graue Fläche nur ohne Radar');
    assert.equal(await p.getAttribute('#radar-slider', 'max'), '18'); assert.equal(await p.inputValue('#radar-slider'), '12', 'beginnt bei der letzten Messung, nicht bei der Schätzung');
    await p.fill('#radar-slider', '15'); await p.sees('#radar-time', '01:40'); await p.sees('#radar-kind', 'geschätzt, +30 Min.'); await p.sees('#radar-here', 'ca. 5,6');
    await p.fill('#radar-slider', '18'); await p.sees('#radar-time', '02:10'); await p.sees('#radar-kind', 'grob geschätzt, +60 Min.');
    await p.fill('#radar-slider', '0'); await p.sees('#radar-time', '23:10'); await p.sees('#radar-kind', 'gemessen, −120 Min.');
    await p.click('#radar-play'); await p.waitForTimeout(1500); await p.click('#radar-play');
    assert.notEqual(await p.inputValue('#radar-slider'), '0');
    // Zehn Minuten später kommt nur das neue Bild dazu
    const before = tiles; const next = H.rainviewer(NOW + 600000, []);
    p.m.rvIndex = next.index; p.m.rvTile = (u) => { tiles++; return next.tile(u); };
    await p.later(600000); await p.click('[data-nav=home]'); await p.click('[data-nav=radar]');
    await p.sees('#radar-time', '01:20'); await p.sees('#radar-here', 'kein Regen'); await p.sees('#radar-kind', 'letzte Messung');
    assert.ok(tiles - before <= 4 && tiles - before === before / 14, `${tiles - before} neue Kacheln, vorher ${before}`);
    p.m.rvIndex = () => 'offline'; await p.later(3600000); await p.click('[data-nav=home]'); await p.click('[data-nav=radar]');
    await p.sees('#radar-msg', 'Radar nicht verfügbar'); await p.sees('#radar-msg', 'letzten Stand');
    // Kein Radar weit und breit: Hinweis statt "trocken"
    const none = H.rainviewer(p.t, [], -999); p.m.rvIndex = none.index; p.m.rvTile = none.tile;
    await p.reload(); await p.sees('#radar-msg', 'kein Radar in der Nähe'); assert.equal(await p.text('#radar-here'), '–');
    assert.equal(dwd, 0, 'keine Abfrage beim DWD');
    await p.done();
  },

  async 'Radar aktualisieren: Knopf, Rückkehr in die App, hängende Abfrage'(b, url) {
    let asked = 0; const at = (ms) => () => { asked++; return { json: radarJson(ms) }; };
    const p = await open(b, url, { hash: '#/radar', mocks: { radar: at(NOW) } });
    await p.sees('#radar-time', '15:20 Uhr'); await p.sees('#radar-checked', 'Geprüft');
    // Zweimal tippen direkt nach dem Laden: Antwort ohne neue Abfrage
    await p.click('#radar-reload'); await p.sees('#radar-toast', 'Noch kein neueres Bild als 15:20 Uhr'); await p.click('#radar-reload'); assert.equal(asked, 1);
    await p.later(60000); await p.click('#radar-reload'); await p.sees('#radar-toast', 'Noch kein neueres'); assert.equal(asked, 2, 'von Hand auch vor Ablauf der 5 Minuten');
    // Älteres Bild gewählt: Der Knopf springt zum neuesten
    await p.fill('#radar-slider', '3'); p.m.radar = at(NOW + 600000); await p.later(120000);
    await p.click('#radar-reload'); await p.sees('#radar-toast', 'Neues Bild: 15:30 Uhr'); await p.sees('#radar-time', '15:30 Uhr'); await p.sees('#radar-kind', 'letzte Messung');
    // Zurück aus dem Hintergrund: neuestes Bild statt des vorher gewählten
    const hide = (v) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await p.fill('#radar-slider', '5'); await hide(true); p.m.radar = at(NOW + 1200000); await p.later(600000); await hide(false);
    await p.sees('#radar-time', '15:40 Uhr'); await p.sees('#radar-kind', 'letzte Messung');
    // Eine Abfrage, die nie endet, blockiert nicht für immer
    await p.evaluate(() => { window.realFetch = window.fetch; window.fetch = (u, o) => (String(u).includes('/radar') ? new Promise(() => {}) : window.realFetch(u, o)); });
    await p.later(30000); await p.click('#radar-reload'); await p.waitForSelector('#radar-reload.is-busy');
    await p.evaluate(() => { window.fetch = window.realFetch; }); p.m.radar = at(NOW + 1800000);
    await p.later(120000); await p.click('#radar-reload'); await p.sees('#radar-time', '15:50 Uhr'); await p.waitForSelector('#radar-reload:not(.is-busy)');
    p.m.radar = () => 'offline'; await p.later(30000); await p.click('#radar-reload'); await p.sees('#radar-msg', 'Radar nicht verfügbar'); assert.equal(await p.text('#radar-toast'), '');
    await p.done();
  },

  async 'Windkarte: eigener Standort, nah, im Ausland weit weg und nicht erlaubt'(b, url) {
    const gps = (latitude, longitude) => ({ geolocation: { latitude, longitude }, permissions: ['geolocation'] });
    const p = await open(b, url, { width: 320, hash: '#/wind', context: gps(48.14, 11.58) }); const pins = (q = p) => q.locator('#view-wind .pin').allInnerTexts();
    await p.sees('#wind-time', 'Heute 15:00'); await p.waitForSelector('#view-wind .pin.is-me'); assert.deepEqual(await pins(), ['Kassel', 'Du'], 'erlaubt: ohne Tippen');
    const [ks, me] = await Promise.all([0, 1].map((i) => p.locator('#view-wind .pin').nth(i).boundingBox())); assert.ok(me.y > ks.y && me.x > ks.x, 'München liegt südöstlich');
    for (const m of await p.locator('.wind-mark').all()) { const x = await m.boundingBox(); assert.ok(Math.hypot(x.x + x.width / 2 - me.x - me.width / 2, x.y + x.height / 2 - me.y - me.height / 2) >= 29, 'keine Zahl unter der Marke'); }
    await p.click('#wind-me'); await p.sees('#wind-toast', 'von Kassel'); assert.equal(await p.locator('#wind-toast button').count(), 0);
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /48\.14/, 'nicht gespeichert'); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320); await p.done();
    const at = await open(b, url, { hash: '#/wind', place: { ...KASSEL, name: 'Wien', lat: 48.21, lon: 16.37 }, context: gps(47.05, 9.5) });
    await at.sees('#wind-time', 'Heute 15:00'); await at.click('#wind-me'); await at.sees('#wind-toast', 'außerhalb dieser Karte');
    await at.click('#wind-toast button'); await at.sees('#top', '◎'); await at.waitForFunction(() => document.querySelectorAll('#view-wind .pin').length === 1); assert.deepEqual(await pins(at), ['Du']); await at.done();
    const no = await open(b, url, { hash: '#/wind' }); await no.sees('#wind-time', 'Heute 15:00'); assert.deepEqual(await pins(no), ['Kassel']); await no.click('#wind-me'); await no.sees('.sr.toast', 'nicht erlaubt'); await no.done();
  },

  async 'Radar: eigener Standort, nah, weit weg und nicht erlaubt'(b, url) {
    const gps = (latitude, longitude) => ({ geolocation: { latitude, longitude }, permissions: ['geolocation'] });
    const p = await open(b, url, { width: 320, hash: '#/radar', context: gps(51.4, 9.7) }); const pins = () => p.locator('#view-radar .pin').allInnerTexts();
    await p.sees('#radar-kind', 'letzte Messung'); await p.waitForSelector('#view-radar .pin.is-me'); assert.deepEqual(await pins(), ['Kassel', 'Du'], 'erlaubt: ohne Tippen');
    const [ks, me] = await Promise.all([0, 1].map((i) => p.locator('#view-radar .pin').nth(i).boundingBox())); assert.ok(me.y < ks.y && me.x > ks.x, 'liegt nordöstlich');
    await p.click('#radar-me'); await p.sees('#radar-toast', 'nordöstlich von Kassel'); assert.equal(await p.locator('#radar-toast button').count(), 0);
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /51\.4,|"lat":51\.4/, 'nicht gespeichert');
    // Am Ausschnittsrand, aber noch im Radarbild: Karte wird weiter
    await p.context().setGeolocation({ latitude: 50.6, longitude: 9.5 }); await p.waitForTimeout(5200); await p.click('#radar-me'); await p.sees('#radar-toast', 'südlich von Kassel');
    const m = await p.locator('#view-radar .pin.is-me').boundingBox(); const box = await p.locator('#view-radar .map').boundingBox(); assert.ok(m.y > box.y && m.y + m.height < box.y + box.height && m.x > box.x, 'im Bild');
    // Weit weg: klare Aussage statt leerer Karte, ein Knopf wechselt dorthin
    await p.context().setGeolocation({ latitude: 48.14, longitude: 11.58 }); await p.waitForTimeout(5200); await p.click('#radar-me'); await p.sees('#radar-toast', 'außerhalb dieses Radarbilds');
    await p.click('#radar-toast button'); await p.sees('#top', '◎'); await p.waitForFunction(() => document.querySelectorAll('#view-radar .pin').length === 1); assert.deepEqual(await pins(), ['Du']); assert.equal(await p.evaluate(() => location.hash), '#/radar'); assert.equal(await p.text('#radar-toast'), '');
    await p.done();
    const no = await open(b, url, { hash: '#/radar' }); await no.sees('#radar-kind', 'letzte Messung'); assert.deepEqual(await no.locator('#view-radar .pin').allInnerTexts(), ['Kassel']); assert.equal(await no.locator('.sr.toast').count(), 0);
    await no.click('#radar-me'); await no.sees('.sr.toast', 'nicht erlaubt'); await no.done();
  },

  async 'Tageswechsel um Mitternacht bei offener App'(b, url) {
    const p = await open(b, url, { now: Date.parse('2026-12-25T22:58:00Z'), clock: 'install' });
    await p.sees('.days li:first-child', '25.12.');
    p.t += 180000; await p.clock.runFor(180000);
    await p.sees('.days li:first-child', '26.12.');
    assert.equal(await p.locator('.days li').count(), 14);
    assert.match(await p.locator('.days li').first().innerText(), /Heute/);
    await p.done();
  },

  async 'Stundenliste: 24 Zeilen, beginnt bei jetzt, Zurück funktioniert'(b, url) {
    const p = await open(b, url);
    await p.locator('.days a').first().click();
    await p.sees('.is-now', '15:00');
    assert.equal(await p.locator('.hour').count(), 9); assert.match(await p.locator('.hour').first().getAttribute('class'), /is-now/);
    assert.ok(await p.locator('.is-now').evaluate((e) => e.getBoundingClientRect().bottom <= document.getElementById('nav').getBoundingClientRect().top), 'jetzt-Zeile ist ohne Wischen sichtbar');
    await p.click('[data-act=past]'); assert.equal(await p.locator('.hour').count(), 24); await p.sees('.hour', '00:00');
    await p.click('[data-act=past]'); assert.equal(await p.locator('.hour').count(), 9);
    await p.locator('.day-head a').last().click(); await p.sees('.day-head', 'Samstag, 26. Dezember');
    assert.equal(await p.locator('.is-now').count(), 0);
    await p.goBack(); await p.waitForSelector('#view-home:not([hidden])');
    await p.goto(`${url}?direkt#/tag/2026-12-27`); await p.sees('.day-head', '27. Dezember');
    await p.click('.back'); await p.waitForSelector('#view-home:not([hidden])');
    await p.done();
  },

  async 'Sonne und Mond: eigene Seite, auch ohne Vorhersage'(b, url) {
    const p = await open(b, url, { hash: '#/sonne', mocks: { forecast: () => 'offline', dwd: () => 'offline' } });
    await p.sees('.sky', 'Abnehmender Mond'); // braucht keinen Dienst
    assert.match((await p.locator('.sky-times').first().innerText()).replace(/\s+/g, ' '), /Aufgang 08:2\d ↓ Untergang 16:1\d/); // Kassel am 25.12.
    assert.equal(await p.locator('.sky .sky-sun').count(), 1);
    assert.equal(await p.locator('.day-head a').count(), 1, 'heute führt nur ein Pfeil weiter'); assert.equal(await p.locator('.back').count(), 1);
    await p.click('.day-head a'); await p.sees('#view-sky', 'Morgen, Samstag, 26. Dezember');
    assert.equal(await p.locator('.sky .sky-sun').count(), 0, 'kein aktueller Stand an anderen Tagen'); assert.ok(!(await p.text('.sky')).includes('Jetzt'));
    await p.evaluate(() => { location.hash = '#/sonne'; }); await p.sees('#view-sky', 'Heute');
    for (const bad of ['2026-13-99', '2020-01-01']) { await p.evaluate((x) => { location.hash = `#/sonne/${x}`; }, bad); await p.sees('#view-sky', 'Heute, Freitag'); }
    // Startseite: nur eine Zeile, die zur Seite führt. Tagesansicht: Link zum selben Tag und zurück
    p.m.forecast = () => ({ json: H.forecast(p.t) });
    await p.click('[data-nav=home]'); await p.click('[data-what=forecast]'); await p.sees('.now', 'Sonnenaufgang');
    assert.equal(await p.locator('#view-home .sky').count(), 0);
    await p.click('.now-sky'); await p.waitForSelector('#view-sky:not([hidden])'); await p.sees('#view-sky', 'Heute, Freitag'); assert.equal(await p.getAttribute('[data-nav=home]', 'aria-current'), 'page'); assert.equal(await p.locator('[data-nav=sky]').count(), 0); await p.click('.back'); await p.sees('.now', 'Sonnenaufgang'); await p.click('.now-sky'); await p.sees('#view-sky', 'Heute, Freitag');
    await p.click('[data-nav=home]'); await p.locator('.days a').nth(2).click();
    assert.equal(await p.locator('#view-day .sky').count(), 0);
    await p.click('.day-sum a'); await p.waitForSelector('#view-sky:not([hidden])'); await p.sees('#view-sky', 'Sonntag, 27. Dezember');
    await p.click('.back'); await p.waitForSelector('#view-day:not([hidden])'); await p.sees('#view-day', '27. Dezember');
    await p.done();
  },

  async 'Gezeiten: Zeile an der Küste, eigene Seite, Ausfall, Ostsee und Binnenland'(b, url) {
    const CUX = { id: 'c', name: 'Cuxhaven', region: 'Niedersachsen, Deutschland', lat: 53.87, lon: 8.7, tz: 'Europe/Berlin', elev: 5 };
    const p = await open(b, url, { place: CUX });
    await p.sees('.now', 'Niedrigwasser'); const row = p.locator('.now-sky').nth(1);
    assert.match((await row.innerText()).replace(/\s+/g, ' '), /Niedrigwasser ↓\s?20:\d\d Uhr Hochwasser morgen ↑\s?02:\d\d Uhr/);
    await row.click(); await p.sees('#view-tide', 'Wasser fällt bis 20:'); assert.equal(await p.getAttribute('[data-nav=home]', 'aria-current'), 'page');
    assert.equal(await p.locator('.tide-list li').count(), 4); assert.equal(await p.locator('.tide-now-dot').count(), 1); assert.equal(await p.locator('.tide-days tbody tr').count(), 14);
    await p.sees('.tide-warn', 'Ohne Wind und Sturm'); await p.sees('#view-tide', 'Pegel Cuxhaven');
    await p.click('.day-head a'); await p.sees('#view-tide', 'Morgen, Samstag, 26. Dezember'); assert.equal(await p.locator('.tide-now-dot, .tide-state').count(), 0, 'kein aktueller Stand an anderen Tagen');
    await p.locator('.tide-days a').last().click(); await p.sees('#view-tide', '7. Januar'); assert.equal(await p.locator('.day-head a').count(), 1, 'nach 14 Tagen ist Schluss');
    // Ganze Zeile antippbar, der Tag öffnet sich oben auf der Seite, auch wenn er schon gewählt ist
    const box = await p.locator('.tide-days tbody tr').nth(3).locator('td').nth(1).boundingBox(); assert.ok(box.height >= 44);
    for (let n = 0; n < 2; n++) { await p.evaluate(() => scrollTo(0, 9999)); await p.locator('.tide-days tbody tr').nth(3).locator('td').nth(1).click(); await p.sees('.day-head', '28. Dezember'); assert.equal(await p.evaluate(() => scrollY), 0); }
    await p.click('.tide-hours'); await p.sees('#view-day .day-head', '28. Dezember'); await p.click('.back'); await p.sees('#view-tide .day-head', '28. Dezember');
    await p.click('.back'); await p.waitForSelector('#view-home:not([hidden])');
    for (const bad of ['2026-13-99', '2020-01-01', '2027-06-01']) { await p.evaluate((x) => { location.hash = `#/gezeiten/${x}`; }, bad); await p.sees('#view-tide', 'Heute, Freitag'); }
    await p.evaluate(() => { location.hash = '#/tag/2026-12-26'; }); await p.sees('.day-sum', 'Hochwasser 02:'); await p.locator('.day-sum a').last().click(); await p.sees('#view-tide', '26. Dezember');
    // Einmal gefunden, braucht der Ort die Pegeldatei nicht mehr
    await p.route('**/data/tides/**', (r) => r.abort()); await p.goto(`${url}?neu#/gezeiten`); await p.sees('#view-tide', 'Wasser fällt');
    await p.done();
    // Ausfall: klare Meldung, danach erneut versuchen
    const q = await open(b, url, { place: null });
    await q.route('**/data/tides/**', (r) => r.abort());
    await q.evaluate((c) => { localStorage.setItem('wetter-app:places', JSON.stringify([c])); localStorage.setItem('wetter-app:active', '"c"'); }, CUX);
    await q.goto(`${url}?aus#/gezeiten`); await q.sees('#view-tide', 'Gezeiten konnten nicht geladen werden');
    await q.unroute('**/data/tides/**'); await q.click('[data-what=tide]'); await q.sees('#view-tide', 'Wasser fällt');
    await q.done();
    for (const [place, text] of [[KASSEL, 'keinen Pegel'], [{ ...CUX, name: 'Kiel', lat: 54.32, lon: 10.14 }, 'kaum Gezeiten']]) {
      const o = await open(b, url, { place }); await o.sees('.now', 'Sonnenaufgang'); await o.waitForTimeout(300);
      assert.equal(await o.locator('.now-sky').count(), place === KASSEL ? 1 : 2, `${place.name}: Zeile nur am Meer`);
      await o.evaluate(() => { location.hash = '#/gezeiten'; }); await o.sees('#view-tide', text); await o.done();
    }
    const s = await open(b, url, { place: { ...CUX, name: 'Fremantle', lat: -32.05, lon: 115.74, tz: 'Australia/Perth' }, width: 320, hash: '#/gezeiten' });
    await s.sees('#view-tide', 'BOM'); assert.ok(await s.evaluate(() => document.documentElement.scrollWidth) <= 320);
    assert.ok(await s.evaluate(() => [...document.querySelectorAll('.tide-list li')].every((li) => { const [, a, c] = [...li.children].map((x) => x.getBoundingClientRect()); const r = document.createRange(); r.selectNodeContents(li.children[1]); return r.getBoundingClientRect().right <= c.left && a.height < 40; })), 'Name und Uhrzeit überlappen nicht');
    await s.done();
  },

  async 'Strandwetter: Wellen und Wasser, nur am Meer, Ausfall, Fluss und Datenende'(b, url) {
    const ORT = { id: 'u', name: 'Ulladulla', region: 'New South Wales, Australien', lat: -35.36, lon: 150.47, tz: 'Australia/Sydney', elev: 20 };
    const at = (place) => { const asked = []; return [asked, { sea: (u) => { asked.push(u); return { json: H.sea(NOW, place.tz, u) }; } }]; };
    // In Ulladulla ist es 01:30 Uhr am 26.12.
    const [asked, mocks] = at(ORT); const p = await open(b, url, { place: ORT, width: 320, mocks });
    await p.sees('.now', 'Wasser\n21°\nOffenes Meer\n1,1 m'); await p.locator('.now-sky').nth(2).click(); await p.sees('#view-beach', 'Strand'); await p.sees('.sea', 'alle 8 Sek., aus Südost'); await p.sees('.sea', 'Strömung unbekannt'); await p.locator('.at-beach a[href="https://beachsafe.org.au/beach/nsw/shoalhaven/ulladulla/rennies"]').waitFor();
    const rows = async () => Object.fromEntries((await p.locator('.sea tbody tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').split(/ (?=[–−\d])/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual((await rows())['Wellen m'], ['1,4', '1,6', '1,7', '1,9', '2,0']); assert.deepEqual(Object.keys(await rows()).sort(), ['Böen km/h', 'Luft', 'Regen %', 'UV', 'Wellen m']); await p.sees('.buoy', 'Boje Batemans Bay: 1,6 m'); await p.sees('.buoy', 'km entfernt, 00:50 Uhr');
    assert.match((await p.locator('.tide-days tbody tr').first().innerText()).replace(/\s+/g, ' '), /2,0 m 21° −?\d+°/); // 1 + 19/20 am höchsten bis 20 Uhr
    await p.click('.day-head a'); await p.sees('.sea', '1,5 bis 2,1 m'); assert.equal(await p.locator('.sea small').filter({ hasText: 'Sek.' }).count(), 0, 'kein aktueller Stand an anderen Tagen');
    assert.equal(await p.locator('.buoy').count(), 0, 'Messwerte gelten nur heute'); await p.locator('.tide-days a').last().click(); await p.sees('#view-beach', '8. Januar'); assert.ok(!/\d m\b/.test(await p.evaluate(() => document.querySelector('.sea')?.innerText ?? '')), 'nach gut 9 Tagen keine erfundenen Werte'); assert.match((await p.locator('.tide-days tbody tr').last().innerText()), /–/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320); assert.equal(asked.length, 1, 'ein Abruf für alles');
    const gps = await open(b, url, { place: { id: 'gps', name: 'Mein Standort', region: '', lat: -35.1129, lon: 150.6955, tz: 'Australia/Sydney', elev: 3, at: NOW / 1000 }, hash: '#/strand' }); await gps.sees('.at-beach', 'Hyams Beach'); await gps.locator('.at-beach a[href="https://beachsafe.org.au/beach/nsw/shoalhaven/hyams-beach/hyams"]').waitFor(); await gps.done();
    // Ausfall: alte Werte mit Alter, nie stillschweigend
    p.m.sea = () => ({ status: 500 }); p.m.buoy = () => 'offline'; await p.later(7 * 3600000); await p.goto(`${url}?aus#/strand`); await p.sees('#view-beach', 'Nicht erreichbar: Wellen und Wassertemperatur'); await p.sees('#view-beach', 'Nicht erreichbar: Die Bojen'); await p.sees('#view-beach', 'vor 7 Std.'); await p.sees('.sea', 'Wasser'); await p.sees('#view-beach', 'Hochwasser'); assert.equal(await p.locator('.buoy').count(), 0, 'alter Messwert verschwindet'); await p.done();
    const none = await open(b, url, { place: ORT, mocks: { sea: () => ({ status: 429 }) } }); await none.sees('.now', 'Wasser\n–\nOffenes Meer\n–'); await none.evaluate(() => { location.hash = '#/strand'; }); await none.sees('#view-beach', 'Abfragelimit');
    none.m.sea = (u) => ({ json: H.sea(NOW, ORT.tz, u) }); await none.click('[data-what=sea]'); await none.sees('.sea', '21°'); await none.done();
    // Pegel am Fluss: Gezeiten ja, Wellen gibt es dort nicht
    const river = await open(b, url, { place: { id: 'h', name: 'Hamburg', region: 'Hamburg, Deutschland', lat: 53.55, lon: 9.97, tz: 'Europe/Berlin', elev: 6 }, mocks: { sea: (u) => ({ json: H.sea(NOW, 'Europe/Berlin', u, true) }) } });
    await river.sees('.now', 'wasser'); await river.waitForFunction(() => !document.querySelector('.now').innerText.includes('Offenes Meer')); await river.evaluate(() => { location.hash = '#/gezeiten'; }); await river.sees('#view-tide', 'Hochwasser'); assert.ok(!(await river.locator('#view-tide').innerText()).includes('Strand')); await river.evaluate(() => { location.hash = '#/strand'; }); await river.sees('#view-beach', 'nicht am offenen Meer'); await river.done();
    const KIEL = { ...ORT, name: 'Kiel', region: 'Schleswig-Holstein, Deutschland', lat: 54.32, lon: 10.14, tz: 'Europe/Berlin', elev: 5 };
    const kiel = await open(b, url, { place: KIEL }); await kiel.sees('.now', 'Offenes Meer'); await kiel.locator('.now-sky').nth(1).click(); await kiel.sees('.sea', 'm'); await kiel.sees('.sea', 'Strömung unbekannt'); assert.equal(await kiel.locator('.buoy').count(), 0, 'Pegel zu weit weg'); assert.equal(await kiel.locator('.at-beach').count(), 0, 'BeachSafe nur in Australien'); await kiel.sees('.tide-days', 'Wasser'); assert.ok(!(await kiel.locator('.sea').innerText()).includes('Hochwasser')); await kiel.done();
    // Deutschland: gemessene Wassertemperatur am Nordseepegel. Gezeitenseite und Strandseite verweisen aufeinander
    const SYLT = { ...KIEL, name: 'Westerland', lat: 54.907, lon: 8.303 }; const sylt = await open(b, url, { place: SYLT, width: 320, hash: '#/gezeiten', mocks: { sea: (u) => ({ json: H.sea(NOW, 'Europe/Berlin', u) }) } });
    await sylt.sees('#view-tide', 'Hochwasser'); assert.ok(!(await sylt.text('#view-tide')).includes('Wellen')); await sylt.locator('.tide-hours[href^="#/strand/"]').click(); await sylt.sees('.buoy', 'Pegel Hörnum: Wasser 19°'); await sylt.locator('.link-row[href^="#/gezeiten/"]').click(); await sylt.sees('#view-tide', 'Gezeiten');
    sylt.m.gauge = () => ({ status: 503 }); await sylt.later(4 * 3600000); await sylt.goto(`${url}?aus#/strand`); await sylt.sees('#view-beach', 'Nicht erreichbar: Die Wassertemperatur am Pegel'); assert.equal(await sylt.locator('.buoy').count(), 0); await sylt.done();
    const dry = await open(b, url, { place: SYLT, hash: '#/strand', mocks: { forecast: () => ({ status: 429 }), dwd: () => ({ status: 500 }), met: () => ({ status: 500 }) } }); await dry.sees('#view-beach', 'Vorhersage konnte nicht geladen werden'); await dry.sees('.sea', 'Wasser'); await dry.done();
    // USA: Brandung und Strömungsrisiko von NOAA. Veraltet, leer oder Ausfall heißt "unbekannt", nie "gering"
    const MIAMI = { ...ORT, name: 'Miami Beach', region: 'Florida, Vereinigte Staaten', lat: 25.79, lon: -80.13, tz: 'America/New_York', elev: 2 }; const usa = await open(b, url, { place: MIAMI, width: 320, hash: '#/strand', mocks: { sea: (u) => ({ json: H.sea(NOW, MIAMI.tz, u) }) } });
    await usa.sees('.sea', '0,9 bis 1,2 m'); await usa.sees('.sea', 'hoch'); assert.equal(await usa.locator('.at-beach.is-high').count(), 1); assert.equal(await usa.evaluate(() => document.documentElement.scrollWidth), 320);
    for (const [answer, text] of [[() => ({ json: H.noaa('12/24/2026') }), 'unbekannt'], [() => ({ status: 500 }), 'unbekannt']]) { usa.m.noaa = answer; await usa.evaluate(() => localStorage.clear()); await usa.reload(); await usa.sees('.at-beach', text); assert.ok(!/gering|mittel|hoch/.test(await usa.text('.sea'))); }
    await usa.sees('#view-beach', 'Nicht erreichbar: Die Strandvorhersage'); await usa.done();
    const [inland, m2] = at(KASSEL); const ks = await open(b, url, { mocks: m2 }); await ks.sees('.now', '4°'); await ks.waitForTimeout(400); assert.equal(inland.length, 0, 'Binnenland: kein Abruf'); await ks.done();
  },

  async 'Ski: einrichten, Berg und Tal, bester Tag, Ausfall, nur in den Bergen'(b, url) {
    const ORT = { id: 's', name: 'St. Anton am Arlberg', region: 'Tirol, Österreich', lat: 47.13, lon: 10.27, tz: 'Europe/Vienna', elev: 1304 };
    const p = await open(b, url, { place: ORT });
    await p.sees('.now', 'Berg und Tal einrichten'); await p.click('.now-sky[href="#/ski"]'); await p.sees('#view-ski', 'Skigebiet wählen');
    assert.equal(await p.inputValue('#ski-valley'), '1304', 'Höhe des Ortes ist vorgeschlagen');
    await p.click('.ski-form .btn'); await p.sees('.ski-error', 'beide Höhen'); await p.fill('#ski-peak', '900'); await p.click('.ski-form .btn'); await p.sees('.ski-error', 'höher liegen');
    await p.fill('#ski-peak', '2811'); await p.click('.ski-form .btn');
    await p.sees('.ski-best', 'Bester Skitag: Sonntag, 27. Dezember'); await p.sees('.ski-best', 'viel frischer Schnee, viel Sonne'); assert.equal(await p.locator('.ski-days li').count(), 7);
    const day = (n) => p.locator('.ski-days li').nth(n).innerText();
    assert.match(await day(1), /Morgen[^]*schlecht[^]*Sturm am Berg/); assert.match(await day(3), /schlecht[^]*Regen bis auf den Berg/);
    await p.sees('.avalanche', 'nur für ein ausgewähltes Skigebiet'); await p.sees('.avalanche', 'nicht, dass keine Gefahr besteht'); await p.sees('#view-ski', 'Liftstatus unbekannt');
    await p.locator('.ski-days li a').nth(1).click(); await p.sees('#view-ski .day-head', 'Morgen, Samstag, 26. Dezember');
    await p.sees('.ski-hours thead', 'Neuschnee cm'); await p.sees('.ski-pair', '2.811 m'); await p.sees('.ski-pair', 'Böen 85 km/h'); await p.sees('#view-ski', 'Viele Lifte stehen dann vermutlich still'); assert.equal(await p.locator('.ski-hours tbody tr').count(), 13);
    const noon = await p.locator('.ski-hours tbody tr').nth(6).innerText(); assert.match(noon.replace(/\s+/g, ' '), /12:00 .*−14° −4° 2 85/);
    await p.click('.back'); await p.sees('.ski-best', 'Bester Skitag'); await p.click('[data-nav=home]'); await p.sees('.now', 'Berg 2.811 m'); await p.sees('.now', 'Sonntag');
    // Ausfall: alte Werte mit Alter, sonst klare Meldung. Neuer Tag: alte Tage verschwinden
    p.m.ski = () => ({ status: 500 }); await p.later(3 * 3600000); await p.evaluate(() => { location.hash = '#/ski'; }); await p.reload(); await p.sees('#view-ski .bad', 'vor 3 Std.'); await p.sees('.ski-best', 'Sonntag');
    await p.later(86400000); await p.reload(); await p.sees('.ski-days li', 'Heute'); assert.equal(await p.locator('.ski-days li').count(), 7);
    await p.later(9 * 86400000); await p.reload(); await p.sees('#view-ski', 'nicht geladen'); assert.equal(await p.locator('.ski-days').count(), 0);
    // Erneutes Hinzufügen des Orts behält die Höhen, Ausschalten entfernt sie
    await p.click('[data-act=ski-edit]'); await p.click('[data-act=ski-off]'); await p.sees('.now', 'Berg und Tal einrichten'); await p.done();
    for (const [place, n] of [[KASSEL, 0], [{ ...ORT, name: 'Wien', lat: 48.2, lon: 16.4, elev: 171 }, 0], [{ ...KASSEL, ski: { valley: 600, peak: 840 } }, 1]]) {
      const o = await open(b, url, { place, width: 320 }); await o.sees('.now', 'Sonnenaufgang'); assert.equal(await o.locator('.now-sky[href="#/ski"]').count(), n, place.name);
      for (const hash of n ? ['#/ski', '#/ski/2026-12-26'] : []) { await o.evaluate((x) => { location.hash = x; }, hash); await o.sees('#view-ski', 'Neuschnee'); assert.ok(await o.evaluate(() => document.documentElement.scrollWidth) <= 320, hash); }
      if (n) { // nichts liegt übereinander, auch bei "Morgen schlecht 45 cm −14°"
        await o.evaluate(() => { location.hash = '#/ski'; }); await o.sees('.ski-days', 'schlecht');
        const clash = await o.evaluate(() => [...document.querySelectorAll('.ski-days a')].flatMap((a) => {
          const box = [a.querySelector('.d-name strong'), a.children[1], a.querySelector('.ski-snow'), a.querySelector('.ski-temp'), a.querySelector('.chev')].map((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); });
          return box.slice(1).filter((x, i) => x.left < box[i].right - 0.5).map(() => a.innerText);
        }));
        assert.deepEqual(clash, []);
      }
      await o.done();
    }
  },

  async 'Ski: Gebiet wählen, Lawinenstufe, Ausfall heißt nie "keine Gefahr"'(b, url) {
    const ORT = { id: 's', name: 'Ischgl', region: 'Tirol, Österreich', lat: 47.013, lon: 10.29, tz: 'Europe/Vienna', elev: 1360 };
    const CALM = [['moderate', null, null]];
    const asked = [];
    const p = await open(b, url, { place: ORT, hash: '#/ski', mocks: { avalanche: (u) => { asked.push(u); return { json: H.avalanche(u, u.includes('12-26') ? undefined : CALM) }; } } });
    await p.sees('.ski-areas', 'Silvretta Arena Ischgl/Samnaun'); assert.equal(asked.length, 0);
    await p.locator('.ski-areas button', { hasText: 'Silvretta Arena' }).click();
    await p.sees('#view-ski h2', 'Silvretta Arena'); await p.sees('.ski-best', 'Bester Skitag: Sonntag'); await p.sees('.avalanche', 'Heute: mäßig');
    const box = (await p.locator('.avalanche').innerText()).replace(/\s+/g, ' ');
    assert.match(box, /Morgen: groß \(Stufe 4 von 5\) Stufe 4 über 2000 m Stufe 3 unter 2000 m Problem: Triebschnee/); assert.match(box, /nur für den österreichischen Teil/); assert.match(box, /Ausgegeben .*Quelle: avalanche.report/);
    assert.match(await p.locator('.ski-days li').nth(1).innerText(), /Lawinengefahr groß/); assert.equal(asked.length, 2, asked.join());
    const saved = await p.evaluate(() => JSON.parse(localStorage['wetter-app:places'])[0].ski); assert.equal(saved.peak, 2868); assert.ok(saved.regions.includes('07-13'));
    await p.evaluate(() => { location.hash = '#/ski/2026-12-26'; }); await p.sees('.avalanche', 'Morgen: groß'); assert.equal(await p.locator('.av-level').count(), 1);
    await p.evaluate(() => { location.hash = '#/ski/2026-12-28'; }); await p.sees('.avalanche', 'noch keinen Bericht'); assert.equal(await p.locator('.av-level').count(), 0);
    // Höhen ändern behält das Gebiet
    await p.evaluate(() => { location.hash = '#/ski'; }); await p.click('[data-act=ski-edit]'); await p.fill('#ski-peak', '2700'); await p.click('.ski-form .btn'); await p.click('[data-nav=home]'); await p.sees('.now', 'Berg 2.700 m');
    // Ausfall mit alten Daten: Stand und Uhrzeit, am nächsten Tag gilt der gestrige Bericht für morgen, übermorgen ist nichts mehr bekannt
    p.m.avalanche = () => ({ status: 500 }); await p.evaluate(() => { location.hash = '#/ski'; }); await p.later(3 * 3600000); await p.reload(); await p.sees('.av-bad', 'nicht aktualisiert'); await p.sees('.avalanche', 'Heute: mäßig');
    await p.later(86400000); await p.reload(); await p.sees('.avalanche', 'Heute: groß'); await p.sees('.avalanche', 'nicht, dass keine Gefahr besteht'); assert.equal(await p.locator('.av-level').count(), 1);
    await p.later(86400000); await p.reload(); await p.sees('.av-bad', 'nicht aktualisiert'); assert.equal(await p.locator('.av-level').count(), 0); await p.done();
    // Ausfall ohne Daten, nicht erschienen, Gebiet fehlt im Bericht, veralteter Inhalt
    const SKI = { ...ORT, ski: { name: 'X', valley: 1400, peak: 2800, regions: ['07-13', '07-12'] } };
    for (const [answer, text] of [[() => ({ status: 500 }), 'nicht geladen werden'], [() => ({ status: 404 }), 'kein Bericht veröffentlicht'], [(u) => ({ json: H.avalanche(u, CALM, []) }), 'keine Stufe'], [(u) => ({ json: H.avalanche(u.replace(/2026-12-2\d-AT/, '2026-12-20-AT')) }), 'keine Stufe'], [() => ({ json: { x: 1 } }), 'nicht geladen werden']]) {
      const o = await open(b, url, { place: SKI, hash: '#/ski', width: 320, mocks: { avalanche: answer } }); await o.sees('.avalanche', text); await o.sees('.avalanche', 'nicht, dass keine Gefahr besteht'); await o.sees('.ski-best', 'Bester Skitag');
      assert.equal(await o.locator('.av-level').count(), 0); assert.ok(await o.evaluate(() => document.documentElement.scrollWidth) <= 320); await o.done();
    }
    const part = await open(b, url, { place: SKI, hash: '#/ski', mocks: { avalanche: (u) => ({ json: H.avalanche(u, CALM, ['07-13']) }) } }); await part.sees('.avalanche', 'Für einen Teil des Gebiets fehlt die Stufe'); await part.done();
  },

  async 'Ski: Ersatz bei Ausfall von Open-Meteo, Wind von der Bergstation'(b, url) {
    const ORT = { id: 's', name: 'St. Anton am Arlberg', region: 'Tirol, Österreich', lat: 47.13, lon: 10.27, tz: 'Europe/Vienna', elev: 1304, ski: { name: 'Arlberg', valley: 1300, peak: 2800, regions: ['07-07'] } };
    const met = (u) => ({ json: H.met(NOW, u) });
    const p = await open(b, url, { place: ORT, hash: '#/ski', width: 320, mocks: { ski: () => ({ status: 429 }), met, stations: () => ({ json: H.mountains(NOW) }) } });
    await p.sees('#view-ski', 'Du siehst Ersatzwerte'); await p.sees('#view-ski', 'DWD-Station Galzig (2.400 m'); await p.sees('#view-ski', 'Sie liegt deutlich tiefer'); await p.sees('#view-ski', 'Der heutige Tag fehlt');
    assert.match(await p.locator('.ski-days li').first().innerText(), /Morgen[^]*−3°/); await p.sees('#view-ski', 'MET Norway (CC BY 4.0)'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 320);
    await p.locator('.ski-days li a').first().click(); await p.sees('.ski-pair', 'bis 33, Böen 55 km/h'); await p.click('.back'); await p.click('[data-nav=home]'); await p.sees('.now', 'Berg 2.800 m, morgen');
    // Open-Meteo antwortet wieder: normale Werte
    p.m.ski = (u) => ({ json: H.ski(p.t, u) }); await p.later(3600000); await p.evaluate(() => { location.hash = '#/ski'; }); await p.reload(); await p.sees('.ski-days li', 'Heute'); assert.doesNotMatch(await p.locator('#view-ski').innerText(), /Ersatzwerte/); await p.done();
    // Keine Bergstation: Wind unbekannt, nie "gut". Auch der Ersatz fällt aus: klare Meldung
    const q = await open(b, url, { place: ORT, hash: '#/ski', mocks: { ski: () => ({ status: 429 }), met, stations: () => ({ status: 500 }) } }); await q.sees('#view-ski', 'der Wind am Berg ist unbekannt'); await q.sees('.ski-days', 'Wind unbekannt'); assert.doesNotMatch(await q.locator('.ski-days').innerText(), /gut/); await q.done();
    const r = await open(b, url, { place: ORT, hash: '#/ski', mocks: { ski: () => ({ status: 500 }) } }); await r.sees('#view-ski .bad', 'konnte nicht geladen werden'); assert.equal(await r.locator('.ski-days').count(), 0); await r.done();
  },

  async 'Automatisch fragt die beste Mischung ohne Modellnamen ab, auch in Australien'(b, url) {
    const asked = [];
    const p = await open(b, url, { place: { id: 'a', name: 'Brisbane', region: 'Queensland, Australien', lat: -27.47, lon: 153.03, tz: 'Australia/Brisbane' }, mocks: { alerts: () => ({ status: 404, json: { detail: 'Requested position is not covered by the DWD' } }) } });
    p.on('request', (r) => { if (r.url().includes('/v1/forecast')) asked.push(new URL(r.url()).searchParams); });
    await p.reload(); await p.sees('.now', 'Open-Meteo'); await p.waitForSelector('.days'); assert.doesNotMatch(await p.locator('#view-home').innerText(), /nicht verfügbar|konnte nicht geladen/);
    await p.later(3600000); await p.reload(); await p.sees('.now', 'geladen gerade eben'); const main = asked.filter((q) => q.has('current')); assert.ok(main.length > 0 && main.every((q) => !q.has('models')), 'kein Modellname bei der besten Mischung'); await p.done();
  },

  async 'Automatisch in Deutschland: erst DWD, dann Open-Meteo, dann MET Norway'(b, url) {
    const DE = { ...KASSEL, region: 'Hessen, Deutschland' };
    const setup = async (over = {}, place = DE, context = {}) => {
      const n = { dwd: 0, om: 0, met: 0, elevation: 0 };
      const good = { dwd: (u) => ({ json: H.dwd(u) }), forecast: (u) => ({ json: H.forecast(NOW, 'Europe/Berlin', u) }), met: (u) => ({ json: H.met(NOW, u) }), elevation: () => ({ json: { elevation: [170] } }), stations: () => ({ json: H.stations }), ...over };
      const count = (k, f) => (u) => { n[k]++; return f(u); };
      const p = await open(b, url, { place, context, mocks: { ...good, dwd: count('dwd', good.dwd), forecast: count('om', good.forecast), met: count('met', good.met), elevation: count('elevation', good.elevation) } });
      p.n = n; return p;
    };
    const p = await setup(); await p.sees('.source', 'Angezeigt: DWD-Station Kassel-Calden, 277 m hoch'); assert.equal(await p.text('.now .temp'), '21°');
    assert.deepEqual(p.n, { dwd: 1, om: 0, met: 0, elevation: 1 }, 'ein Abruf reicht, die Höhe entscheidet über die Station'); await p.reload(); await p.sees('.now', '21°'); assert.equal(p.n.elevation, 1, 'Höhe ist gemerkt');
    await p.click('.days a'); await p.click('.back');
    // Kurzer Ausfall: DWD-Stand bleibt. Langer Ausfall: Open-Meteo springt sichtbar ein
    p.m.dwd = () => ({ status: 500 }); await p.later(3600000); await p.reload(); await p.sees('#view-home .bad', 'konnte nicht geladen werden'); assert.equal(await p.text('.now .temp'), '21°');
    await p.later(3 * 3600000); await p.reload(); await p.sees('#view-home', 'Der DWD ist gerade nicht verfügbar'); await p.sees('#view-home', 'Vorhersage von Open-Meteo'); await p.sees('.source', 'Angezeigt: Open-Meteo'); await p.done();
    // Keine Station ist kein Ausfall: Open-Meteo ohne Warnhinweis
    const none = await setup({ dwd: () => ({ status: 404, json: { detail: 'No sources match your criteria' } }), stations: () => ({ status: 404, json: { detail: 'No sources match your criteria' } }) });
    await none.sees('.source', 'Angezeigt: Open-Meteo'); await none.sees('.now', '4°'); assert.doesNotMatch(await none.locator('#view-home').innerText(), /nicht verfügbar|konnte nicht geladen/); await none.done();
    // Beide fallen aus: MET Norway. Alle drei: klare Meldung
    const last = await setup({ dwd: () => ({ status: 500 }), forecast: () => ({ status: 429 }) }); await last.sees('#view-home', 'Vorhersage von MET Norway'); await last.sees('.source', 'Angezeigt: MET Norway'); await last.done();
    const all = await setup({ dwd: () => ({ status: 500 }), forecast: () => ({ status: 429 }), met: () => 'offline' }); await all.sees('#view-home .bad', 'Es sind keine älteren Daten gespeichert'); all.m.dwd = (u) => ({ json: H.dwd(u) }); await all.click('#view-home .bad [data-act=retry]'); await all.sees('.now', '21°'); await all.done();
    // Ausland: Open-Meteo zuerst, bei Ausfall MET Norway statt der DWD-Station
    const AU = { id: 'a', name: 'Birdsville', region: 'Queensland, Australien', lat: -25.9, lon: 139.35, tz: 'Australia/Brisbane' };
    const au = await setup({}, AU); await au.sees('.source', 'Angezeigt: Open-Meteo'); assert.deepEqual([au.n.dwd, au.n.met], [0, 0]); await au.done();
    const out = await setup({ forecast: () => ({ status: 429 }), stations: () => ({ status: 404, json: { detail: 'No sources match your criteria' } }) }, AU); await out.sees('#view-home', 'Open-Meteo ist gerade nicht verfügbar'); await out.sees('.source', 'Angezeigt: MET Norway'); assert.equal(out.n.dwd, 0); await out.done();
    // Eigener Standort: Straßburg liegt im Kartenausschnitt, aber nicht in Deutschland. Das weiß der Warndienst
    const GPS = { id: 'gps', name: 'Mein Standort', region: '', lat: 48.57, lon: 7.75, at: NOW / 1000 };
    const fr = await setup({ alerts: () => ({ status: 404, json: { detail: 'Requested position is not covered by the DWD' } }) }, GPS); await fr.sees('.source', 'Angezeigt: Open-Meteo'); await fr.sees('.now', '4°'); assert.equal(fr.n.dwd, 0); await fr.done();
    const de = await setup({}, { ...GPS, lat: 51.31, lon: 9.48 }); await de.sees('.source', 'Angezeigt: DWD-Station'); assert.equal(de.n.om, 0); await de.done();
  },

  async 'MET Norway: Stunden nur solange es echte gibt, danach Tagesabschnitte'(b, url) {
    const p = await open(b, url, { width: 320, mocks: { met: (u) => ({ json: H.met(NOW, u) }) } }); await p.sees('.now', '4°'); await p.selectOption('#source-home', 'met'); await p.sees('.source', 'Angezeigt: MET Norway (Yr)');
    const near = await p.locator('.days').first().locator('li').count(); assert.ok(near >= 2 && near <= 3, String(near)); await p.sees('#view-home', 'Danach grober Trend');
    await p.locator('.days a').nth(1).click(); await p.sees('#view-day', 'MET Norway (CC BY 4.0)'); assert.equal(await p.locator('.hour').count(), 24); await p.click('.back');
    await p.locator('.days a').nth(near).click(); await p.sees('.parts', 'Vormittag'); assert.equal(await p.locator('.hour').count(), 0); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 320); await p.done();
  },

  async 'Umgebung: Karte, Rangliste, Tage, Gebiete, Ort öffnen'(b, url) {
    let n = 0; let urls = [];
    const around = (u) => { n++; urls.push(u); return H.around(NOW, u); };
    const p = await open(b, url, { place: { ...KASSEL, region: 'Hessen, Deutschland' }, mocks: { around, town: (u) => ({ json: { id: 1, name: 'Testort', latitude: 51.4, longitude: 8.1, elevation: 300, timezone: 'Europe/Berlin', country: 'Deutschland', admin1: 'Nordrhein-Westfalen', admin2: 'Kreis' } }) } });
    await p.sees('.now', '°'); assert.equal(n, 0, 'lädt erst, wenn die Seite offen ist');
    await p.click('[data-nav=around]'); await p.sees('.around-answer', 'Heute ab 15 Uhr im Umkreis von 150 km'); assert.equal(n, 1);
    const count = new URL(urls[0]).searchParams.get('latitude').split(',').length; assert.ok(count > 15 && count <= 21, String(count));
    await p.sees('.around-answer', 'westlich'); await p.sees('.around-answer', 'Bei dir:'); // im Westen ist es schön
    assert.equal(await p.locator('.day-chips button').count(), 7); assert.ok(await p.locator('.spot').count() >= 5); assert.equal(await p.locator('.spot').count() + await p.locator('.spot-dot').count(), count);
    const ranks = await p.locator('.a-rank').allInnerTexts(); assert.ok(ranks.length === 10 || ranks.length === 11); assert.match(await p.text('.around-list'), /hier/, 'der eigene Ort steht immer in der Liste');
    // Übermorgen ist es umgekehrt
    await p.locator('.day-chips button').nth(3).click(); await p.sees('.around-answer', 'östlich'); assert.doesNotMatch(await p.text('.around-answer'), /ab \d+ Uhr/);
    await p.selectOption('#around-wish', 'calm'); await p.sees('.around-answer', 'Böen'); await p.selectOption('#around-wish', 'nice'); assert.equal(n, 1, 'Tag und Frage wechseln ohne neuen Abruf');
    // Gebiet wechseln lädt einmal nach, zurück kommt aus dem Speicher
    await p.click('[data-scope=land]'); await p.sees('.around-answer', 'in Deutschland'); assert.equal(n, 2); await p.click('[data-scope=region]'); await p.sees('.around-answer', '150 km'); assert.equal(n, 2);
    await p.reload(); await p.sees('.around-answer', '150 km'); assert.equal(n, 2, 'gespeichert, kein neuer Abruf');
    // Ort antippen: Angaben in der Karte, auf der Karte wie in der Liste
    await p.locator('.around-list button').first().click(); await p.sees('.spot-info', 'Speichern und Vorhersage öffnen'); assert.equal(await p.locator('.spot.is-on').count(), 1);
    const [a, m] = await Promise.all(['.spot.is-on', '.spot-info'].map((s) => p.locator(s).boundingBox())); assert.ok(a.y + a.height <= m.y, 'die Leiste verdeckt den gewählten Ort nicht');
    await p.click('[data-do=close]'); assert.ok(await p.locator('.spot-info').isHidden());
    await p.locator('.around-list button').first().click(); await p.click('[data-do=open]'); await p.sees('#top', 'Testort'); await p.sees('.now', '°');
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage['wetter-app:places']).map((x) => [x.name, x.state ?? null])), [['Kassel', null], ['Testort', 'Nordrhein-Westfalen']]);
    await p.done();
  },

  async 'Umgebung: eigener Standort, Umkreis bis 500 km, Vollbild, daneben tippen'(b, url) {
    let n = 0; const files = [];
    const p = await open(b, url, { hash: '#/umgebung', context: { geolocation: { latitude: 51.9612, longitude: 9.4797 }, permissions: ['geolocation'] }, mocks: { around: (u) => { n++; return H.around(NOW, u); } } });
    p.on('request', (r) => { const f = /data\/towns\/(.+)\.json/.exec(r.url()); if (f) files.push(f[1]); });
    await p.sees('.around-answer', '150 km');
    // Zugriff ist erlaubt: Standort ohne Tippen, der gewählte Ort bleibt
    await p.waitForSelector('.pin.is-me'); assert.deepEqual(await p.locator('#view-around .pin').allInnerTexts(), ['Kassel', 'Du']); assert.ok(await p.locator('.spot-info').isHidden());
    const [ks, me] = await Promise.all([0, 1].map((i) => p.locator('#view-around .pin').nth(i).boundingBox())); assert.ok(me.y < ks.y - 20 && Math.abs(me.x - ks.x) < 2, 'liegt nördlich');
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify(localStorage)), /51\.961/, 'der Standort wird nicht gespeichert');
    // Größerer Umkreis
    await p.click('[data-scope=wide]'); await p.sees('.around-answer', '500 km'); assert.equal(n, 2); assert.ok(files.length > 3 && files.every((f) => f.startsWith('g')), 'grobe Listen'); await p.click('[data-scope=far]'); await p.sees('.around-answer', '300 km'); assert.equal(n, 3);
    // Vollbild: füllt den Bildschirm, Tage und Umkreis bleiben bedienbar, Zurück und Esc schließen
    const size = () => p.locator('.around-box').boundingBox(); const small = await size();
    await p.click('[data-tool=full]'); await p.waitForSelector('.is-full'); const big = await size(); const vp = p.viewportSize(); assert.ok(big.height > vp.height * 0.8 && big.width === vp.width && big.height > small.height * 1.4, JSON.stringify(big));
    await p.locator('.day-chips button').nth(1).click(); assert.equal(await p.locator('.day-chips button').nth(1).getAttribute('aria-pressed'), 'true');
    await p.click('[data-scope=region]'); await p.sees('.around-answer', '150 km'); assert.equal(n, 3);
    await p.goBack(); await p.waitForSelector('body:not(.is-full)'); assert.equal((await size()).height, small.height); assert.equal(await p.locator('[data-nav=around]').getAttribute('aria-current'), 'page');
    await p.click('[data-tool=full]'); await p.waitForSelector('.is-full'); await p.keyboard.press('Escape'); await p.waitForSelector('body:not(.is-full)');
    await p.click('[data-tool=full]'); await p.waitForSelector('.is-full'); await p.reload(); await p.sees('.around-answer', '150 km'); assert.equal(n, 3); await p.click('[data-tool=full]'); await p.waitForSelector('body:not(.is-full)'); assert.equal(await p.evaluate(() => location.hash), '#/umgebung');
    // Daneben getippt zählt noch, weit weg schließt die Leiste
    const dot = await p.evaluate(() => { const all = [...document.querySelectorAll('.spot, .spot-dot')].map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2]); const box = document.querySelector('.around-box').getBoundingClientRect(); for (const [x, y] of all) for (const [dx, dy] of [[0, 28], [0, -28], [36, 0], [-36, 0]]) { const [X, Y] = [x + dx, y + dy]; if (Y > box.y + 120 && Y < box.bottom - 40 && X > 70 && X < box.right - 70 && document.elementFromPoint(X, Y)?.closest('.map') && !document.elementFromPoint(X, Y).closest('.leaflet-marker-icon, .leaflet-control')) return [X, Y]; } return null; });
    assert.ok(dot); await p.mouse.click(...dot); await p.waitForSelector('.spot-info:not([hidden])');
    // Knopf: eigener Standort, dann Umgebung von dort
    await p.click('[data-tool=me]'); await p.sees('.spot-info', 'Dein Standort'); await p.sees('.spot-info', '72 km nördlich von Kassel'); await p.click('[data-do=here]'); await p.sees('#top', '◎'); await p.waitForSelector('#around-best:not([hidden])'); await p.sees('.around-answer', '150 km'); assert.equal(n, 4);
    assert.deepEqual(await p.locator('#view-around .pin').allInnerTexts(), ['Du']); assert.equal(await p.evaluate(() => location.hash), '#/umgebung');
    await p.done();
    // Nicht erlaubt: nichts ungefragt, beim Tippen eine klare Meldung
    const no = await open(b, url, { hash: '#/umgebung' }); await no.sees('.around-answer', '150 km'); assert.equal(await no.locator('.pin.is-me').count(), 0); assert.equal(await no.locator('.sr.toast').count(), 0); await no.click('[data-tool=me]'); await no.sees('.sr.toast', 'nicht erlaubt'); await no.done();
  },

  async 'Umgebung: Ausfall, wenige Orte, Ort ohne Ortssuche'(b, url) {
    const p = await open(b, url, { hash: '#/umgebung', mocks: { around: () => ({ status: 429, json: { error: true } }) } });
    await p.sees('#around-msg', 'nicht verfügbar'); await p.sees('#around-msg', 'Abfragelimit'); assert.ok(await p.locator('#around-best').isHidden());
    p.m.around = (u) => H.around(p.t, u); await p.click('#around-msg button'); await p.sees('.around-answer', '150 km'); assert.equal((await p.text('#around-msg')).trim(), '');
    p.m.around = () => 'offline'; await p.later(4 * 3600000); await p.reload(); await p.sees('#around-msg', 'letzten Stand (vor 4 Std.)'); await p.sees('.around-answer', 'Morgen'); // heute sind keine 3 Stunden mehr übrig
    await p.locator('.around-list button').first().click(); await p.click('[data-do=open]'); await p.waitForSelector('#view-home:not([hidden])'); assert.equal(await p.evaluate(() => JSON.parse(localStorage['wetter-app:places'])[1].country), 'Deutschland');
    await p.done();
    const sea = await open(b, url, { place: { id: 's', name: 'Atlantik', region: '', lat: 30, lon: -40, tz: 'Etc/GMT+3' }, hash: '#/umgebung' }); await sea.sees('#around-msg', 'keine anderen Orte'); await sea.done();
  },

  async 'Windkarte: Lage, Richtung, Zeitregler, Böen und Ausfall'(b, url) {
    let asked = 0;
    const p = await open(b, url, { hash: '#/wind', mocks: { wind: (u) => { asked++; return { json: H.wind(NOW, u) }; } } });
    await p.sees('#wind-time', 'Heute 15:00');
    await p.waitForTimeout(400);
    const res = await p.evaluate(([lat0, lon0]) => {
      const c = document.querySelector('canvas.wind-layer');
      const cr = c.getBoundingClientRect();
      const world = cr.width / (10 * 68 / (40075 * Math.cos((51.31 * Math.PI) / 180))); // Rasterbreite ist bekannt
      const lonLat = (x, y) => { const n = Math.PI - (2 * Math.PI * y) / world; return [(x / world) * 360 - 180, (Math.atan(Math.sinh(n)) * 180) / Math.PI]; };
      const pin = document.querySelector('#view-wind .pin').getBoundingClientRect();
      const ox = ((lon0 + 180) / 360) * world - pin.x - pin.width / 2;
      const oy = (0.5 - Math.asinh(Math.tan((lat0 * Math.PI) / 180)) / (2 * Math.PI)) * world - pin.y - pin.height / 2;
      const marks = [...document.querySelectorAll('.wind-mark')].filter((m) => m.offsetWidth).map((m) => {
        const r = m.getBoundingClientRect();
        return { lat: lonLat(r.x + r.width / 2 + ox, r.y + r.height / 2 + oy)[1], v: Number(m.innerText) };
      });
      const colorAt = (part) => { const row = Math.round(c.height * part); const la = lonLat(cr.x + ox, cr.y + (row + 0.5) / c.height * cr.height + oy)[1]; return { v: 30 + (la - 51) * 5, rgba: [...c.getContext('2d').getImageData(60, row, 1, 1).data] }; };
      const box = document.querySelector('#view-wind .map').getBoundingClientRect();
      const y = (lat) => (0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * world - oy; const x = (lon) => ((lon + 180) / 360) * world - ox;
      const fits = y(55.06) >= box.top && y(47.27) <= box.bottom && x(5.86) >= box.left && x(15.05) <= box.right;
      return { fits, marks, colors: [0.12, 0.35, 0.6, 0.88].map(colorAt) };
    }, [KASSEL.lat, KASSEL.lon]);
    assert.ok(res.fits, 'ganz Deutschland ist zu sehen');
    assert.ok(res.marks.length >= 20 && res.marks.length <= 40, `${res.marks.length} Zahlen`);
    for (const m of res.marks) {
      assert.ok(Math.abs(m.v - (30 + (m.lat - 51) * 5)) <= 0.8, `Wert ${m.v} bei Breite ${m.lat}`);
    }
    const { WIND_SCALE } = await import('../js/wind-data.js');
    for (const { v, rgba } of res.colors) { // Farbe fließt zwischen den Stufen der Skala
      const i = WIND_SCALE.findLastIndex((x) => x.from <= v); const [lo, hi] = [WIND_SCALE[i], WIND_SCALE[i + 1]];
      lo.rgb.forEach((c, n) => { const want = c + (hi.rgb[n] - c) * (v - lo.from) / (hi.from - lo.from); assert.ok(Math.abs(rgba[n] - want) <= 6, `${v} km/h: ${rgba} statt ${want}`); });
    }
    // Linien fließen, halten beim Verlassen der Seite an und stehen bei reduzierter Bewegung
    const flow = () => p.evaluate(() => { const c = document.querySelector('.wind-flow'); return c.toDataURL().length > 5000 ? c.toDataURL() : 'leer'; });
    const moving = async () => { const a = await flow(); assert.notEqual(a, 'leer'); await p.waitForTimeout(250); return a !== await flow(); };
    assert.ok(await moving(), 'Linien bewegen sich');
    await p.click('[data-nav=home]'); await p.waitForTimeout(100); assert.equal(await moving(), false, 'steht auf anderen Seiten');
    await p.click('[data-nav=wind]'); await p.waitForTimeout(300); assert.ok(await moving());
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.waitForTimeout(200); assert.equal(await moving(), false, 'reduzierte Bewegung');
    await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.waitForTimeout(200); assert.ok(await moving());
    await p.fill('#wind-slider', '24'); await p.sees('#wind-time', 'Morgen 15:00'); await p.sees('#wind-kind', '+24 Std.');
    const calmValue = Number(await p.locator('.wind-mark:visible').first().innerText());
    await p.click('[data-layer=gust]'); assert.equal(Number(await p.locator('.wind-mark:visible').first().innerText()), calmValue + 31);
    // "Am Ort" stimmt mit der Stundenliste überein
    const hour = H.forecast(p.t).hourly; const at = hour.time.indexOf(Math.floor(NOW / 3600000) * 3600 + 24 * 3600);
    await p.sees('#wind-here', `${Math.round(hour.wind_speed_10m[at])} km/h`); await p.sees('#wind-more', `Böen ${Math.round(hour.wind_gusts_10m[at + 1])}`);
    await p.fill('#wind-slider', '48'); await p.sees('#wind-kind', '+48 Std.');
    await p.click('#wind-play'); await p.waitForTimeout(1500); await p.click('#wind-play');
    assert.ok(Number(await p.inputValue('#wind-slider')) < 48);
    await p.click('[data-nav=home]'); await p.click('[data-nav=wind]'); await p.waitForTimeout(200);
    assert.equal(asked, 1, 'höchstens eine Abfrage pro Stunde');
    // Anderer Ort in Deutschland: keine neue Abfrage. Im Ausland: Karte rund um den Ort
    const go = (x) => p.evaluate((pl) => { localStorage['wetter-app:places'] = JSON.stringify([pl]); }, x);
    await go({ ...KASSEL, id: 'b', name: 'Bitburg', lat: 49.97, lon: 6.52 }); await p.reload(); await p.sees('#wind-time', 'Heute 15:00'); await p.waitForTimeout(300);
    assert.equal(asked, 1, 'eine Abfrage gilt für ganz Deutschland');
    await go({ ...KASSEL, id: 's', name: 'Wien', lat: 48.21, lon: 16.37 }); await p.reload(); await p.sees('#wind-time', 'Heute 15:00');
    assert.equal(asked, 2); assert.ok(await p.locator('.wind-mark').count() >= 10);
    await go(KASSEL); await p.reload(); await p.sees('#wind-time', 'Heute 15:00');
    p.m.wind = () => ({ status: 429, json: { error: true } });
    await p.later(5 * 3600000); await p.reload();
    await p.sees('#wind-msg', 'Abfragelimit'); await p.sees('#wind-msg', 'vor 5 Std.'); await p.sees('#wind-time', 'Heute 20:00');
    await p.later(60 * 3600000); await p.reload();
    await p.sees('#wind-msg', 'keine brauchbaren älteren Daten'); await p.sees('#wind-here', '–');
    await p.done();
  },

  async 'Quelle der Vorhersage: Auswahl, Ersatz bei Ausfall, bleibt gespeichert'(b, url) {
    const asked = { om: 0, dwd: 0, stations: 0 };
    const good = { forecast: () => { asked.om++; return { json: H.forecast(NOW) }; }, stations: () => { asked.stations++; return { json: H.stations }; }, dwd: (u) => { asked.dwd++; asked.url = u; return { json: H.dwd(u) }; } };
    const p = await open(b, url, { mocks: { ...good } });
    await p.sees('.now', '4°');
    await p.sees('.source', 'Nächste DWD-Station: Kassel-Calden, 277 m hoch, 7 km entfernt'); await p.sees('.source', 'Angezeigt: Open-Meteo, beste Mischung (170 m)');
    assert.equal(asked.dwd, 0, 'Automatisch fragt den DWD nur bei Ausfall');
    await p.selectOption('#source-home', 'dwd');
    await p.sees('.now', '21°'); await p.sees('.now', 'Bedeckt'); await p.sees('.source', 'Kassel-Calden, 277 m hoch, 7 km entfernt');
    assert.equal(await p.locator('.days li').count(), 14);
    assert.match(asked.url, /lat=51.41&lon=9.38/, 'fragt mit der gewählten Station');
    await p.click('.days a'); await p.sees('#view-day', 'Deutscher Wetterdienst');
    await p.click('[data-act=past]'); assert.equal(await p.locator('.hour').count(), 24);
    await p.click('.is-now'); await p.sees('.more-row', 'Wolken'); assert.ok(!(await p.text('.more-row')).includes('Gefühlt'), 'der DWD kennt keine gefühlte Temperatur'); await p.click('.is-now');
    assert.match((await p.text('.is-now')).replace(/\s+/g, ' '), /15:00 jetzt 21° 20% 0,2 33 55/);
    await p.selectOption('#source-day', 'om'); await p.sees('#view-day', 'Quelle: Open-Meteo.com');
    await p.selectOption('#source-day', 'dwd'); await p.sees('#view-day', 'Deutscher Wetterdienst');
    const before = asked.om; await p.reload(); await p.sees('#view-day', 'Deutscher Wetterdienst');
    assert.equal(await p.inputValue('#source-day'), 'dwd');
    assert.equal(asked.om, before, 'bei fester Wahl DWD keine Abfrage bei Open-Meteo');
    await p.click('[data-nav=wind]'); await p.sees('#wind-here', '33 km/h'); await p.click('[data-nav=home]');
    // Kurzer Ausfall: Die frischen Daten bleiben. Langer Ausfall: DWD springt sichtbar ein
    p.m.forecast = () => ({ status: 429, json: { error: true } });
    await p.selectOption('#source-home', 'auto'); await p.later(3600000); await p.reload();
    await p.sees('#view-home', 'Vorhersage konnte nicht geladen werden'); await p.sees('.now', 'geladen vor 1 Std.');
    await p.later(3 * 3600000); await p.reload();
    await p.sees('#view-home', 'Open-Meteo ist gerade nicht verfügbar'); await p.sees('.now', '21°');
    // Feste Wahl Open-Meteo zeigt nie heimlich den DWD
    await p.selectOption('#source-home', 'om'); await p.sees('#view-home', 'Vorhersage konnte nicht geladen werden');
    assert.ok(!(await p.text('.now')).includes('21°'));
    p.m.forecast = good.forecast; await p.selectOption('#source-home', 'auto');
    await p.click('[data-what=forecast]'); await p.sees('.now', 'geladen gerade eben');
    assert.equal(asked.stations, 1, 'Station nur einmal je Ort suchen');
    p.m.dwd = p.m.stations = () => ({ status: 404, json: { detail: 'No sources match your criteria' } });
    await p.later(3600000); await p.selectOption('#source-home', 'dwd'); await p.sees('#view-home', 'keine Station in der Nähe');
    assert.ok(await p.locator('#source-home').isVisible());
    await p.done();
  },

  async 'Kein seitliches Überlaufen auf schmalen Handys'(b, url) {
    await Promise.all([320, 360, 375, 390].map(async (width) => {
      const p = await open(b, url, { width, mocks: { alerts: () => ({ json: { alerts: [WARNING], location: { name: 'Stadt Kassel' } } }) } });
      for (const h of ['#/', '#/tag/2026-12-25', '#/tag/2027-01-03', '#/radar', '#/wind', '#/umgebung', '#/umgebung/karte', '#/sonne', '#/gezeiten', '#/strand', '#/orte']) {
        await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(400);
        const wide = await p.evaluate(() => document.documentElement.scrollWidth); // nicht innerWidth: das wächst mobil beim Überlaufen mit
        assert.ok(wide <= width, `${width}px ${h}: ${wide}`);
      }
      await p.done();
    }));
  },

  async 'Extreme Werte und lange Ortsnamen sprengen nichts, Laden verschiebt die Tage nicht'(b, url) {
    const worst = (u) => {
      const j = H.forecast(NOW, 'Europe/Berlin', u); const x = j.hourly;
      x.temperature_2m = x.temperature_2m.map((v) => v * 3 - 20); x.precipitation = x.precipitation.map((v) => v * 8);
      x.wind_speed_10m = x.wind_speed_10m.map((v) => v * 5); x.wind_gusts_10m = x.wind_gusts_10m.map((v) => v * 2.6);
      Object.assign(j.current, { temperature_2m: -28.4, apparent_temperature: -41, wind_speed_10m: 118, wind_gusts_10m: 187, weather_code: 96 });
      return { json: j };
    };
    await Promise.all([320, 390].map(async (width) => {
      const p = await open(b, url, { width, place: { ...KASSEL, name: 'Hellschen-Heringsand-Unterschaar am Wattenmeer' }, mocks: { forecast: worst } });
      await p.sees('.now', 'Gewitter mit Hagel');
      assert.ok((await p.locator('.desc').boundingBox()).width > 90, 'Beschreibung bricht nicht mitten im Wort um');
      assert.ok((await p.locator('#top').boundingBox()).height < 60, 'Ortsname bleibt einzeilig');
      for (const h of ['#/', '#/tag/2026-12-26', '#/tag/2027-01-03']) {
        await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(200);
        const wide = await p.evaluate(() => document.documentElement.scrollWidth); assert.ok(wide <= width, `${width}px ${h}: ${wide}`);
      }
      await p.done();
    }));
    // Station, Warnungen und Modellvergleich kommen später als die Vorhersage
    const p = await open(b, url, { place: null });
    for (const [pattern, ms] of [['**/sources**', 700], ['**/alerts**', 400]]) await p.route(pattern, async (r) => { await new Promise((f) => setTimeout(f, ms)); await r.fallback(); });
    await p.evaluate((k) => { localStorage.setItem('wetter-app:places', JSON.stringify([k])); localStorage.setItem('wetter-app:active', JSON.stringify(k.id)); }, KASSEL);
    await p.goto(`${url}?langsam`); await p.waitForSelector('.days'); const top = async () => p.evaluate(() => Math.round(document.querySelector('.days').getBoundingClientRect().y)); // in einem Schritt, die Liste kann gerade neu entstehen
    const before = await top(); await p.sees('.allclear', 'geprüft gerade eben'); await p.sees('.source', 'Nächste DWD-Station');
    assert.equal(await top(), before);
    await p.done();
  },

  async 'Standort: erlaubt und abgelehnt'(b, url) {
    const ok = await open(b, url, { place: null, context: { geolocation: { latitude: 51.31271, longitude: 9.47968 }, permissions: ['geolocation'] } });
    await ok.click('#gps'); await ok.sees('#top', 'Stadt Kassel'); await ok.waitForSelector('.days');
    assert.equal(await ok.evaluate(() => JSON.parse(localStorage['wetter-app:places'])[0].lat), 51.313);
    await ok.done();
    const no = await open(b, url, { place: null });
    await no.click('#gps'); await no.sees('#gps-msg', 'nicht erlaubt');
    await no.done();
  },

  async 'Orte: suchen, mehrere speichern, wechseln, löschen'(b, url) {
    const p = await open(b, url, { hash: '#/orte' });
    let status = 500;
    await p.route('https://geocoding-api.open-meteo.com/**', (r) => (status === 200 ? r.fulfill({ headers: ALLOW, json: { results: [{ id: 5, name: '<img src=x onerror=alert(1)>', latitude: 53.55, longitude: 10, timezone: 'Europe/Berlin', admin1: 'Hamburg', country: 'Deutschland' }] } }) : r.fulfill({ status, headers: ALLOW, body: '' })));
    await p.fill('#q', 'Hamb'); await p.sees('#results', 'Ortssuche ist nicht verfügbar');
    status = 200; await p.fill('#q', 'Hamburg'); await p.locator('#results button').click();
    await p.sees('#top', '<img src=x'); // Namen werden als Text gezeigt, nie als HTML
    await p.click('[data-nav=places]'); await p.waitForSelector('#saved [aria-current] >> text=<img src=x'); assert.equal(await p.locator('#saved li').count(), 2);
    await p.click('#saved [data-act=pick][data-id=k]'); await p.sees('#top', 'Kassel');
    await p.click('[data-nav=places]'); p.on('dialog', (d) => d.accept());
    await p.click('#saved .del[data-id=g5]'); assert.equal(await p.locator('#saved li').count(), 1);
    await p.done();
  },

  async 'Seitenende: kurz, Quellen zum Aufklappen, bleiben beim Aktualisieren offen'(b, url) {
    const p = await open(b, url, { width: 320 }); await p.sees('.now', '4°');
    const foot = () => p.evaluate(() => document.querySelector('#view-home .sources').getBoundingClientRect().height);
    assert.ok(await foot() < 50, `${await foot()} hoch`); await p.sees('#version', 'Fassung'); assert.ok(!(await p.locator('#view-home').innerText()).includes('TICON'));
    await p.click('#view-home .sources summary'); for (const t of ['Open-Meteo.com', 'MET Norway', 'Deutscher Wetterdienst', 'RainViewer', 'OpenStreetMap', 'GeoNames', 'TICON-4', 'avalanche.report', 'OpenSkiMap', 'CC BY-NC']) await p.sees('#view-home .sources', t);
    await p.later(5 * 60000); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.sees('.now', 'vor 5 Min.'); assert.ok(await p.locator('#view-home .sources .info').evaluate((d) => d.open), 'bleibt offen');
    await p.click('.days a'); await p.sees('#view-day', 'Quelle:');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320); await p.done();
  },

  async 'Ortssuche: Eden Australien'(b, url) {
    const eden = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'eden.json')));
    const p = await open(b, url, { hash: '#/orte', width: 320 });
    await p.route('https://geocoding-api.open-meteo.com/**', (r) => { const q = new URL(r.request().url()).searchParams; const cc = q.get('countryCode'); const hit = eden.filter((x) => x.name === q.get('name') && (!cc || cc === x.country_code)); return r.fulfill({ headers: ALLOW, json: hit.length ? { results: hit } : {} }); });
    await p.fill('#q', 'Eden Atlantis'); await p.sees('#results', 'Ort und Land, zum Beispiel');
    await p.fill('#q', 'Eden Australien'); await p.sees('#results', 'New South Wales, Australien'); assert.equal(await p.locator('#results button').count(), 2);
    await p.locator('#results button').first().click(); await p.sees('#top', 'Eden'); assert.equal(await p.evaluate(() => JSON.parse(localStorage['wetter-app:places']).at(-1).lat.toFixed(1)), '-37.1');
    await p.click('[data-nav=places]'); await p.fill('#q', 'Eden'); await p.waitForFunction(() => document.querySelectorAll('#results button').length === 10); assert.match(await p.locator('#results button').first().innerText(), /Australien/);
    await p.done();
  },

  async 'Modellauswahl: jeder Menüpunkt ändert Werte und Beschriftung'(b, url) {
    const p = await open(b, url, { mocks: { met: (u) => ({ json: H.met(NOW, u) }) } });
    await p.sees('.now', '4°');
    const temp = () => p.text('.now .temp');
    for (const [key, t, text] of [['ecmwf', '14°', 'Modell ECMWF'], ['ukmo', '24°', 'Modell UKMO'], ['icon', '34°', 'Modell ICON'], ['gfs', '44°', 'Modell GFS'], ['dwd', '21°', 'DWD-Station Kassel-Calden'], ['met', '14°', 'MET Norway (Yr)'], ['om', '4°', 'Open-Meteo, beste Mischung'], ['ecmwf', '14°', 'Modell ECMWF'], ['auto', '4°', 'Open-Meteo, beste Mischung']]) {
      await p.locator('#source-home').tap(); await p.selectOption('#source-home', key);
      await p.sees('.source', `Angezeigt: ${text}`); assert.equal(await temp(), t, key); assert.equal(await p.inputValue('#source-home'), key);
    }
    await p.sees('.source', 'Angezeigt: Open-Meteo, beste Mischung');
    // Reicht ein Modell keine 14 Tage und kennt kein Regenrisiko, fehlen nur diese Angaben
    p.m.forecast = (u) => { const j = H.forecast(NOW, 'Europe/Berlin', u); j.hourly.precipitation_probability = j.hourly.precipitation_probability.map(() => null); j.hourly.temperature_2m = j.hourly.temperature_2m.map((v, i) => (i < 110 ? v : null)); return { json: j }; };
    await p.later(2 * 3600000); await p.selectOption('#source-home', 'gfs'); await p.waitForFunction(() => document.querySelectorAll('.days li').length === 4);
    await p.sees('.days', '– %');
    // Ein Modell ohne Werte oder mit Fehler zeigt eine Meldung und nie heimlich andere Werte
    p.m.forecast = (u) => { const j = H.forecast(p.t, 'Europe/Berlin', u); j.hourly.temperature_2m.fill(null); return { json: j }; };
    await p.selectOption('#source-home', 'ukmo'); await p.sees('#view-home', 'liefert für den Ort gerade keine Werte');
    assert.equal(await temp(), '26°', 'älterer Stand desselben Modells');
    p.m.forecast = (u) => ({ json: H.forecast(p.t, 'Europe/Berlin', u) });
    await p.click('[data-what=ukmo]'); await p.sees('.now', 'geladen gerade eben'); assert.equal(await temp(), '24°');
    await p.reload(); await p.sees('.source', 'Angezeigt: Modell UKMO');
    await p.click('.days a'); await p.sees('#view-day', 'Open-Meteo.com, Modell UKMO, geladen');
    await p.done();
  },

  async 'Stunde antippen zeigt mehr, bleibt beim Aktualisieren offen'(b, url) {
    const p = await open(b, url, { hash: '#/tag/2026-12-25' });
    await p.sees('.is-now', '15:00'); await p.locator('.is-now .t').tap();
    const text = (await p.text('.more-row')).replace(/\s+/g, ' ');
    assert.match(text, /Gefühlt \S+° UV-Wert 1 niedrig Sonne 25 Min\. Wolken 64 % Wolken tief \/ mittel \/ hoch \d+ \/ 40 \/ \d+ % Modelle/);
    assert.equal(await p.getAttribute('.is-now button', 'aria-expanded'), 'true');
    p.m.forecast = (u) => { const j = H.forecast(p.t, 'Europe/Berlin', u); j.hourly.cloud_cover = j.hourly.cloud_cover.map(() => 71); return { json: j }; };
    await p.later(25 * 60000); await p.evaluate(() => dispatchEvent(new Event('online'))); await p.sees('.more-row', '71 %');
    await p.locator('.is-now button').focus(); await p.keyboard.press('Enter'); assert.equal(await p.locator('.more-row').count(), 0);
    assert.ok(await p.evaluate(() => document.activeElement.closest('.is-now')), 'Fokus bleibt auf der Stunde');
    // Ältere gespeicherte Antwort ohne die neuen Felder
    p.m.forecast = (u) => { const j = H.forecast(p.t, 'Europe/Berlin', u); for (const k of ['apparent_temperature', 'uv_index', 'sunshine_duration', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']) delete j.hourly[k]; return { json: j }; };
    p.m.accuracy = () => 'offline'; await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('accuracy:')) localStorage.removeItem(k); });
    await p.later(25 * 60000); await p.reload(); await p.click('.is-now'); await p.sees('.more-row', 'keine weiteren Angaben');
    await p.done();
  },

  async 'Tageskurve: jetzt markiert, Wischen zeigt andere Stunden'(b, url) {
    const p = await open(b, url, { hash: '#/tag/2026-12-25' });
    await p.sees('.c-read', '15:00');
    const box = await p.locator('#day-chart').boundingBox();
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, f) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width * f, y: box.y + box.height / 2 }] });
    await touch('touchStart', 0.3); const seen = [await p.text('.c-read b')];
    for (const f of [0.4, 0.5, 0.6, 0.7, 0.8]) { await touch('touchMove', f); await p.waitForTimeout(40); seen.push(await p.text('.c-read b')); }
    await touch('touchEnd');
    assert.ok(await p.locator('.chart text').evaluateAll((l) => l.every((e) => { const [a, b] = [e.getBoundingClientRect(), e.closest('svg').getBoundingClientRect()]; return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; })), 'Beschriftung abgeschnitten');
    assert.equal(new Set(seen).size, 6, seen.join(' ')); assert.deepEqual([...seen].sort(), seen);
    assert.match(await p.text('.c-layers'), /Wolken: tief \d+ % · mittel 40 % · hoch \d+ %/); assert.ok(await p.locator('.c-cloud').count() > 20);
    const hour = seen.at(-1); // die Kurve zeigt dieselben Werte wie die Liste
    const row = await p.locator('.hour', { hasText: hour }).locator('.t').innerText();
    assert.ok((await p.text('.c-read')).includes(row), `${await p.text('.c-read')} / ${row}`);
    p.m.forecast = (u) => { const j = H.forecast(p.t, 'Europe/Berlin', u); j.hourly.temperature_2m = j.hourly.temperature_2m.map((v, i) => (i === 5 ? null : v)); j.hourly.precipitation.fill(0); return { json: j }; };
    await p.later(25 * 60000); await p.evaluate(() => dispatchEvent(new Event('online'))); await p.sees('.chart', 'Regen: keiner erwartet').catch(async () => assert.match(await p.locator('#day-chart').textContent(), /keiner erwartet/));
    assert.ok(!(await p.locator('.chart').innerHTML()).includes('NaN'));
    await p.selectOption('#source-day', 'dwd'); await p.sees('#view-day', 'Deutscher Wetterdienst'); // kennt keine Schichten
    assert.equal(await p.locator('.c-cloud, .c-layers').count(), 0); await p.locator('#day-chart').click({ position: { x: 200, y: 60 } });
    await p.done();
  },

  async 'Zweite Woche: nur Tagesabschnitte, keine Stunden'(b, url) {
    const p = await open(b, url);
    assert.equal(await p.locator('.days').count(), 2); assert.equal(await p.locator('.days >> nth=0 >> li').count(), 7);
    await p.sees('#view-home', 'Danach grober Trend');
    await p.locator('.days').nth(1).locator('a').first().click(); await p.sees('.day-head', '1. Januar');
    assert.deepEqual((await p.locator('.parts tbody th').allInnerTexts()).map((x) => x.split(/\s/)[0]), ['Nacht', 'Vormittag', 'Nachmittag', 'Abend']);
    assert.equal(await p.locator('.hour, .chart').count(), 0); await p.sees('.acc', 'lässt sich so weit voraus kaum sagen');
    await p.locator('.day-head a').first().click(); await p.sees('.day-head', '31. Dezember'); assert.equal(await p.locator('.hour').count(), 24);
    await p.done();
  },

  async 'Vorhersagegenauigkeit: Einstufung, Ausfall und Alter'(b, url) {
    let asked = 0;
    const p = await open(b, url, { mocks: { accuracy: (u) => { asked++; return { json: H.accuracy(NOW, 'Europe/Berlin', u) }; } } });
    await p.waitForSelector('.days .dots');
    const levels = await p.locator('.days .dots').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label').split(' ').pop()));
    assert.equal(levels.length, 14); assert.equal(levels[0], 'hoch'); assert.equal(levels.at(-1), 'gering');
    await p.click('.days a'); await p.sees('.acc', 'Vorhersagegenauigkeit: hoch'); await p.sees('.acc', '2 von 5 Modellen erwarten Regen');
    await p.click('.back'); await p.later(3600000); await p.reload(); await p.waitForSelector('.days .dots'); assert.equal(asked, 1, 'höchstens alle 3 Stunden fragen');
    p.m.accuracy = () => ({ status: 429 }); await p.later(4 * 3600000); await p.reload(); await p.waitForSelector('.days .dots');
    await p.later(9 * 3600000); await p.reload(); await p.waitForSelector('.days'); await p.waitForTimeout(300);
    assert.equal(await p.locator('.days .dots').count(), 0, 'alter Vergleich wird nicht mehr gezeigt');
    await p.click('.days a'); await p.sees('#view-day', 'gerade unbekannt'); assert.ok(await p.locator('.hour').count(), 'Vorhersage bleibt');
    await p.done();
  },

  async 'Orte nach Land und Region gliedern und vorauswählen'(b, url) {
    const p = await open(b, url, { hash: '#/orte' });
    const old = (id, name, region) => ({ id, name, region, lat: 50, lon: 8, tz: 'Europe/Berlin' });
    await p.evaluate((list) => { localStorage['wetter-app:places'] = JSON.stringify(list); }, [old('gps', 'Hier', ''), old('k', 'Kassel', 'Kreisfreie Stadt Kassel, Hessen, Deutschland'), old('b', 'Bitburg', 'Eifelkreis, Rheinland-Pfalz, Deutschland'),
      old('p', 'Palma', 'Balearen, Balearische Inseln, Spanien'), old('l', 'Lyon', 'Rhône, Auvergne-Rhône-Alpes, Frankreich'), old('f', 'Fulda', 'Landkreis Fulda, Hessen, Deutschland')]);
    await p.reload(); await p.waitForSelector('.chips');
    const names = () => p.locator('#saved li strong').allInnerTexts();
    assert.deepEqual(await names(), ['◎ Hier', 'Fulda', 'Kassel', 'Bitburg', 'Lyon', 'Palma']);
    assert.deepEqual(await p.locator('h3.country').allInnerTexts(), ['Deutschland', 'Frankreich', 'Spanien']);
    await p.click('.chips [data-name=Deutschland]'); assert.deepEqual(await names(), ['◎ Hier', 'Fulda', 'Kassel', 'Bitburg']);
    await p.click('.chips [data-name=Hessen]'); assert.deepEqual(await names(), ['◎ Hier', 'Fulda', 'Kassel']);
    await p.reload(); await p.waitForSelector('.chips'); assert.deepEqual(await names(), ['◎ Hier', 'Fulda', 'Kassel'], 'Vorauswahl bleibt gespeichert');
    // Neuer Ort in einem anderen Land ist danach sichtbar
    await p.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ headers: ALLOW, json: { results: [{ id: 9, name: 'Nizza', latitude: 43.7, longitude: 7.27, timezone: 'Europe/Paris', admin1: 'Provence', country: 'Frankreich' }] } }));
    await p.fill('#q', 'Nizza'); await p.click('#results button'); await p.click('[data-nav=places]');
    await p.waitForSelector('.chips'); assert.deepEqual(await names(), ['◎ Hier', 'Lyon', 'Nizza']);
    p.on('dialog', (d) => d.accept()); await p.click('.del[data-id=l]'); await p.click('.del[data-id=g9]');
    assert.deepEqual((await names()).map((n) => n.replace(/^◎.*/, '◎')), ['◎', 'Fulda', 'Kassel', 'Bitburg', 'Palma'], 'leere Vorauswahl entfällt'); // der Name zum Standort kann inzwischen da sein
    await p.done();
  },

  async 'Orte bleiben erhalten: Neustart, spätes GPS, zweites Fenster, blockierter Speicher'(b, url) {
    const gps = { id: 'gps', name: 'Alt', region: '', lat: 50, lon: 9, at: 0 };
    const geo = { geolocation: { latitude: 51.3127, longitude: 9.4797 }, permissions: ['geolocation'] };
    const p = await open(b, url, { place: gps, context: geo });
    await p.sees('#top', 'Stadt Kassel'); // erste Standortbestimmung ist abgeschlossen
    await p.addInitScript(() => { const g = navigator.geolocation; const o = g.getCurrentPosition.bind(g); g.getCurrentPosition = (...a) => { setTimeout(() => o(...a), 1200); }; });
    const stored = (pg) => pg.evaluate(() => [JSON.parse(localStorage['wetter-app:places']).map((x) => x.id), JSON.parse(localStorage['wetter-app:active'])]);
    await p.evaluate((k) => { localStorage['wetter-app:places'] = JSON.stringify([{ id: 'gps', name: 'Alt', region: '', lat: 50, lon: 9, at: 0 }, k]); localStorage['wetter-app:active'] = '"gps"'; }, KASSEL);
    await p.goto(`${url}?neu#/orte`);
    await p.locator('#saved [data-act=pick]').last().click();
    await p.waitForTimeout(1800);
    assert.deepEqual(await stored(p), [['gps', 'k'], 'k'], 'spätes GPS darf die Auswahl nicht ändern');
    const q = await p.context().newPage(); // zweites Fenster ergänzt einen Ort
    await q.goto(url);
    await q.evaluate(() => { const a = JSON.parse(localStorage['wetter-app:places']); a.push({ id: 'neu', name: 'Neu', region: '', lat: 52, lon: 10 }); localStorage['wetter-app:places'] = JSON.stringify(a); });
    await p.evaluate(() => { location.hash = '#/orte'; });
    await p.sees('#saved', 'Neu');
    await p.locator('#saved [data-act=pick]').first().click();
    assert.deepEqual((await stored(p))[0], ['gps', 'k', 'neu']);
    await p.done();
    const x = await open(b, url, { hash: '#/orte' });
    await x.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('blockiert'); }; });
    await x.locator('#saved [data-act=pick]').first().click(); await x.click('[data-nav=places]');
    await x.sees('#storage-msg', 'Orte werden nicht gespeichert');
    await x.done();
  },

  async 'Höhe und Ortsname nachtragen überschreibt keinen inzwischen gespeicherten Ort'(b, url) {
    const p = await open(b, url, { place: { id: 'gps', name: 'Alt', region: '', lat: 51.31, lon: 9.48, at: NOW / 1000 }, mocks: { alerts: () => 'offline' } }); await p.sees('.now', '°');
    const late = []; // Antworten, die erst nach dem Speichern im zweiten Fenster kommen
    for (const k of ['elevation**', 'alerts**']) await p.route(k[0] === 'e' ? `https://api.open-meteo.com/v1/${k}` : `https://api.brightsky.dev/${k}`, (r) => new Promise((go) => late.push(() => go(r.fulfill({ headers: ALLOW, json: k[0] === 'e' ? { elevation: [170] } : { alerts: [], location: { name: 'Stadt Kassel' } } })))));
    await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (!/:(places|active)$/.test(k)) localStorage.removeItem(k); const l = JSON.parse(localStorage['wetter-app:places']); delete l[0].elev; localStorage['wetter-app:places'] = JSON.stringify(l); });
    await p.reload(); const list = () => p.evaluate(() => JSON.parse(localStorage['wetter-app:places']));
    for (let n = 1; n <= 2; n++) { // erst die Warnung mit dem Ortsnamen, danach die Höhe
      for (let i = 0; i < 80 && late.length < n; i++) await p.waitForTimeout(50);
      assert.equal(late.length, n); await p.evaluate((id) => { const l = JSON.parse(localStorage['wetter-app:places']); l.push({ id, name: id, region: '', lat: 52, lon: 10 }); localStorage['wetter-app:places'] = JSON.stringify(l); }, `neu${n}`); late[n - 1](); await p.waitForTimeout(400);
    }
    const l = await list(); assert.deepEqual(l.map((x) => x.id), ['gps', 'neu1', 'neu2']); assert.equal(l[0].name, 'Stadt Kassel'); assert.equal(l[0].elev, 170); await p.done();
  },

  async 'Neue Fassung: offene App lädt sich beim Zurückkehren selbst neu'(b) {
    const server = await H.serve();
    try {
      const p = await open(b, server.url, { context: { serviceWorkers: 'allow' } });
      let loads = 0; p.on('load', () => { loads++; }); const loaded = async (n) => { for (let i = 0; i < 50 && loads < n; i++) await p.waitForTimeout(100); assert.equal(loads, n, `${n}-mal neu geladen`); };
      const back = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await p.waitForSelector('.days'); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(600);
      const now = Number(/Fassung (\d+)/.exec(await p.text('#version'))[1]);
      await back(); await p.waitForTimeout(500); assert.equal(loads, 0, 'ohne neue Fassung kein Neuladen');
      const next = (n) => { server.patch = (f, text) => text.replace(`shell-v${now}`, `shell-v${n}`).replace(`VERSION = ${now};`, `VERSION = ${n};`); };
      // Zurück in der App: sofort neu, der offene Tag bleibt
      await p.locator('.days a').nth(1).click(); await p.waitForSelector('#view-day .hours');
      next(now + 1); await back(); await loaded(1); await p.waitForSelector('#view-day .hours'); assert.match(await p.evaluate(() => location.hash), /tag\/2026-12-26/);
      await p.waitForTimeout(600); assert.equal(loads, 1, 'nur einmal'); await p.click('[data-nav=home]'); await p.sees('#version', `Fassung ${now + 1}`);
      // Beim Tippen nicht dazwischenfunken
      await p.evaluate(() => navigator.serviceWorker.ready); await p.click('[data-nav=places]'); await p.click('#q'); next(now + 2); await back(); await p.waitForTimeout(1200); assert.equal(loads, 1);
      await p.evaluate(() => document.activeElement.blur()); await back(); await loaded(2); await p.waitForTimeout(600); assert.equal(loads, 2);
      await p.done();
    } finally { server.close(); }
  },

  async 'Voller Speicher: alte Wetterdaten weichen, neue Orte bleiben gespeichert'(b, url) {
    const p = await open(b, url); await p.waitForSelector('.days');
    await p.evaluate(() => { let i = 0; for (const n of [200000, 2000, 10]) try { for (;;) { i++; localStorage.setItem(`wetter-app:dwd:x${i}`, JSON.stringify({ key: `x${i}`, at: i, json: 'a'.repeat(n) })); } } catch { /* voll */ } });
    await p.route('https://geocoding-api.open-meteo.com/v1/search**', (r) => r.fulfill({ headers: ALLOW, json: { results: [{ id: 7, name: 'Testort', latitude: 50, longitude: 8, country: 'Deutschland', admin1: 'Hessen', timezone: 'Europe/Berlin', elevation: 100 }] } }));
    await p.click('[data-nav=places]'); await p.fill('#q', 'Testort'); await p.locator('[data-act=add]').first().click(); await p.waitForSelector('.days');
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage['wetter-app:places']).map((x) => x.name)), ['Kassel', 'Testort']);
    await p.click('[data-nav=places]'); assert.equal(await p.text('#storage-msg'), ''); await p.done();
  },

  async 'Eigener Standort: Hängt der Warndienst, kommt das Wetter trotzdem bald'(b, url) {
    const abroad = { status: 404, json: { detail: 'Given position is not covered' } };
    const start = async (lat, lon, limit, late) => {
      const p = await open(b, url, { place: { id: 'gps', name: 'Mein Standort', region: '', lat, lon, elev: 20, at: NOW / 1000 }, mocks: { alerts: () => abroad } }); await p.waitForSelector('.now');
      await p.route('https://api.brightsky.dev/alerts**', async (r) => { if (late) { await new Promise((done) => { setTimeout(done, 5500); }); await r.fulfill({ headers: ALLOW, ...abroad }).catch(() => {}); } });
      await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (!/:(places|active)$/.test(k)) localStorage.removeItem(k); });
      await p.reload(); await p.waitForSelector('.now .temp', { timeout: limit }); await p.sees('#view-home', 'Warnungen werden geprüft');
      if (late) await p.sees('.now .stand', 'Open-Meteo'); // doch nicht in Deutschland: die passende Quelle folgt von selbst
      await p.done();
    };
    await Promise.all([start(-35.36, 150.47, 3500), start(51.31, 9.48, 8000), start(48.6, 7.75, 8000, true)]); // fern von Deutschland ohne, sonst höchstens 4 Sekunden Warten
  },

  async 'Orte teilen: Link erzeugen, woanders übernehmen, auch über das Suchfeld'(b, url) {
    const names = (p) => p.evaluate(() => JSON.parse(localStorage['wetter-app:places'] ?? '[]').map((x) => x.name));
    const p = await open(b, url); await p.waitForSelector('.days');
    await p.evaluate(() => { const l = JSON.parse(localStorage['wetter-app:places']); l.push({ id: 'g5', name: 'Bad <b>Ort', region: 'Tirol, Österreich', lat: 47, lon: 11 }, { id: 'gps', name: 'Geheim', region: '', lat: 50, lon: 8, at: 9e9 }); localStorage['wetter-app:places'] = JSON.stringify(l); navigator.share = async (x) => { window.shared = x.url; }; });
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.click('[data-nav=places]'); await p.click('[data-act=share]');
    const link = await p.evaluate(() => window.shared); assert.ok(link.startsWith(`${url}#/orte/`)); await p.done();
    // Neues Gerät ohne Orte: erst fragen, dann speichern
    const q = await open(b, link, { place: null }); await q.sees('.shared', '2 Orte übernehmen?'); await q.sees('.shared', 'Kassel, Bad <b>Ort'); assert.deepEqual(await names(q), []);
    await q.click('[data-act=shared-add]'); await q.sees('#saved', 'Bad <b>Ort'); assert.deepEqual(await names(q), ['Kassel', 'Bad <b>Ort']); assert.equal(await q.evaluate(() => location.hash), '#/orte');
    await q.fill('#q', link); await q.sees('#shared', 'schon gespeichert'); assert.equal(await q.inputValue('#q'), ''); await q.click('[data-act=shared-off]');
    await q.fill('#q', link.slice(0, -7)); await q.sees('#shared', 'Der Link ist unvollständig'); await q.done();
    // Vorhandene Orte bleiben, wie sie sind
    const r = await open(b, url, { hash: '#/orte' }); await r.fill('#q', `Hier: ${link}`); await r.sees('.shared', '1 Ort übernehmen?'); await r.click('[data-act=shared-add]'); await r.sees('#saved', 'Bad <b>Ort'); assert.deepEqual(await names(r), ['Kassel', 'Bad <b>Ort']); await r.done();
  },

  async 'Eigener Standort im Ausland heißt nach dem nächsten Ort'(b, url) {
    const abroad = { status: 404, json: { detail: 'Given position is not covered' } };
    const p = await open(b, url, { place: { id: 'gps', name: 'Mein Standort', region: '', lat: -35.36, lon: 150.47, elev: 20, at: NOW / 1000 }, mocks: { alerts: () => abroad } });
    await p.sees('#top', 'Ulladulla'); await p.click('[data-nav=places]'); await p.sees('#saved', 'Mein Standort, bestimmt'); await p.done();
    const near = await open(b, url, { place: { id: 'gps', name: 'Mein Standort', region: '', lat: 48.2, lon: 16.37, elev: 20, at: NOW / 1000 }, mocks: { alerts: () => abroad } }); await near.sees('#top', 'Wien'); await near.done();
  },

  async 'Ungültiger Tag in der Adresse führt nicht zum Absturz'(b, url) {
    const p = await open(b, url, { hash: '#/tag/2026-99-99' }); await p.waitForSelector('#view-home .days');
    for (const [hash, sel] of [['sonne/2026-02-30', '#view-sky'], ['strand/0000-00-00', '#view-beach'], ['gezeiten/quatsch', '#view-tide'], ['ski/2026-13-01', '#view-ski']]) { await p.evaluate((h) => { location.hash = `#/${h}`; }, hash); await p.waitForSelector(`${sel}:not([hidden])`); }
    await p.done();
  },

  async 'Schlechtes Netz: Die App startet sofort aus dem Speicher'(b) {
    const server = await H.serve();
    try {
      const p = await open(b, server.url, { context: { serviceWorkers: 'allow' } }); await p.waitForSelector('.days');
      await p.waitForFunction(() => navigator.serviceWorker.controller); await p.evaluate(async () => (await fetch('./data/beaches-au.json')).text()); await p.waitForTimeout(300);
      server.hang = true; // der Server nimmt an, antwortet aber nie
      const t = Date.now(); await p.reload({ waitUntil: 'commit' }); await p.waitForSelector('.days', { timeout: 5000 });
      assert.ok(Date.now() - t < 5000); assert.ok(await p.evaluate(async () => (await fetch('./data/beaches-au.json')).ok), 'einmal geladene Daten bleiben');
      await p.done();
    } finally { server.close(); }
  },

  async 'App startet ohne Netz aus dem Speicher'(b, url) {
    const p = await open(b, url, { context: { serviceWorkers: 'allow' } });
    await p.waitForSelector('.days');
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
    await p.context().setOffline(true);
    p.m.alerts = p.m.forecast = () => 'offline';
    await p.later(3600000); await p.reload();
    await p.waitForSelector('.days'); await p.sees('#view-home', 'Keine Internetverbindung');
    await p.done();
  },
};

(async () => {
  const srv = await H.serve();
  const browser = await chromium.launch();
  let bad = 0;
  const list = Object.entries(tests).filter(([name], i) => name.includes(process.argv[2] ?? '') && (!process.env.TEIL || i % 3 === Number(process.env.TEIL) - 1)); // Teil eines Namens angeben, um nur diese Tests zu starten. TEIL=1 bis 3 startet je ein Drittel
  const worker = async () => { for (let t; (t = list.shift());) { try { await t[1](browser, srv.url); console.log('ok  ', t[0]); } catch (e) { bad++; console.log('FEHLER', t[0], '\n', e.message); } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await browser.close(); srv.close();
  console.log(bad ? `${bad} fehlgeschlagen` : 'Alle bestanden');
  process.exit(bad ? 1 : 0);
})();
