// Start: node --test tests/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { addDays, age, dateTime, endTime, dayKey, dayName, startOfDay, time, tzShort } from '../js/time.js';
import { accuracyUrl, COMPARED, dayAccuracy, errorOf, levelOfError, parseAccuracy, rangeAt } from '../js/accuracy.js';
import { chartHtml, hourAtX } from '../js/day-chart.js';
import { buildDays, currentWeather, dayCode, dayParts, hourAt, hourlyDays, parseForecast } from '../js/forecast.js';
import { moonDay, moonLight, moonPhase, nextPhase, sunDay, sunPosition } from '../js/astro.js';
import { GERMANY, blend, gridPoint, labelSpots, neighbours, parseWind, windArea, windColor, windGrid, windPainter, windUrl } from '../js/wind-data.js';
import { dayLevel, fetchAvalanche, withAvalanche } from '../js/avalanche.js';
import { metHours, parseBackup, pickMountain, windChill } from '../js/ski-backup.js';
import { SCOPES, answer, aroundUrl, distanceKm, levelOf, lonNear, nearestTown, parseAround, pickTowns, ranking, score, shrinkAround, spread, wayTo } from '../js/around.js';
import { LINK, decodePlaces, encodePlaces } from '../js/share.js';
import { beachLink } from '../js/beachsafe.js';
import { parseSea, seaDay, seaNow, seaUrl } from '../js/sea.js';
import { beachHtml } from '../js/beach-view.js';
import { BEACH_SOURCES, freshBeach, freshBuoy, freshGauge, parseBuoys, parseGauge, parseNoaa, sourcesFor, surfMetres } from '../js/beach-sources.js';
import { courseSvg, tempColor, tempScale } from '../js/course.js';
import { gustText, icon } from '../js/weather.js';
import { metCode, metForecastUrl, parseMet } from '../js/met.js';
import { areaToSki, atHeight, bestDay, checkHeights, nearAreas, parseSki, rate, skiDays, skiUrl, snowShare } from '../js/ski.js';
import H from './browser-helpers.cjs';
import { Particles, RIM } from '../js/wind-particles.js';
import { dwdCode, dwdUrl, parseDwd, pickStation } from '../js/dwd.js';
import { atCoast, pickTide, tideMatters, tideModel, tilesFor } from '../js/tides.js';
import * as predictor from '../vendor/neaps/tide-predictor.js';
import { groupPlaces, placeArea } from '../js/places.js';
import { alertState, parseAlerts } from '../js/alerts.js';
import { buildLookup, fromGrid, outline, toGrid } from '../js/projection.js';
import { palette, parseRadar, toMmPerHour, valueAt } from '../js/radar-data.js';
import { cropFor, hasDwdRadar, lookupFor, rainOf } from '../js/radar-abroad.js';
import { Tween, estimateMotion, smoothInTime } from '../js/radar-motion.js';
import { extrapolate } from '../js/radar-forecast.js';
import { findPlaces, rankPlaces, splitQuery } from '../js/search.js';

const sec = (iso) => Date.parse(iso) / 1000;
/** Künstliche Antwort im Format von Open-Meteo, Wert = Index der Stunde */
function fakeForecast(startIso, tz, n = 384) {
  const t = Array.from({ length: n }, (_, i) => sec(startIso) + i * 3600);
  const idx = t.map((_, i) => i);
  return {
    timezone: tz,
    current: { time: t[0], temperature_2m: 5, weather_code: 3, is_day: 1 },
    hourly: { time: t, temperature_2m: idx, precipitation: idx.map((i) => i / 10), precipitation_probability: idx.map((i) => i % 101),
      weather_code: idx.map(() => 61), is_day: idx.map(() => 1), wind_speed_10m: idx, wind_direction_10m: idx, wind_gusts_10m: idx.map((i) => i * 2) },
    daily: { sunrise: [], sunset: [] },
  };
}

test('Zeitzone: gleicher Moment, anderer Tag', () => {
  const t = sec('2026-12-25T23:30:00Z');
  assert.equal(dayKey(t, 'Europe/Berlin'), '2026-12-26');
  assert.equal(time(t, 'Europe/Berlin'), '00:30');
  assert.equal(dayKey(t, 'America/New_York'), '2026-12-25');
  assert.equal(dayKey(t, 'Asia/Kathmandu'), '2026-12-26');
  assert.equal(time(t, 'Asia/Kathmandu'), '05:15');
});

test('Kalender: Monats- und Jahreswechsel, Namen', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(dayName('2026-12-25', '2026-12-25'), 'Heute');
  assert.equal(dayName('2026-12-26', '2026-12-25'), 'Morgen');
  assert.equal(dayName('2026-12-27', '2026-12-25', true), 'Sonntag');
  assert.equal(dateTime(sec('2026-12-26T07:00:00Z'), 'Europe/Berlin', sec('2026-12-25T14:00:00Z')), 'morgen 08:00');
  const now = sec('2026-12-25T14:00:00Z');
  assert.equal(endTime(sec('2026-12-25T23:00:00Z'), 'Europe/Berlin', now), 'heute 24:00');
  assert.equal(endTime(sec('2026-12-26T05:00:00Z'), 'Europe/Berlin', now), 'morgen 06:00');
  assert.equal(age(0, 59), 'gerade eben');
  assert.equal(age(0, 3 * 3600), 'vor 3 Std.');
});

test('Tageswechsel: um Mitternacht rückt "heute" weiter', () => {
  const fc = parseForecast(fakeForecast('2026-12-24T23:00:00Z', 'Europe/Berlin'));
  const before = buildDays(fc, sec('2026-12-25T22:59:59Z'));
  const after = buildDays(fc, sec('2026-12-25T23:00:00Z'));
  assert.equal(before[0].key, '2026-12-25');
  assert.equal(after[0].key, '2026-12-26');
  for (const days of [before, after]) {
    assert.equal(days.length, 14);
    assert.ok(days.every((d, i) => i === 0 || d.hours.length >= 23));
    assert.equal(time(days[0].hours[0].t, 'Europe/Berlin'), '00:00');
    assert.equal(time(days[0].hours.at(-1).t, 'Europe/Berlin'), '23:00');
  }
  assert.equal(buildDays(fc, sec('2027-01-20T12:00:00Z')).length, 0, 'abgelaufene Daten ergeben keine Tage');
});

test('Zeitumstellung: 23 und 25 Stunden', () => {
  const spring = buildDays(parseForecast(fakeForecast('2027-03-26T23:00:00Z', 'Europe/Berlin')), sec('2027-03-27T12:00:00Z'));
  assert.deepEqual(spring.slice(0, 3).map((d) => d.hours.length), [24, 23, 24]);
  const autumn = buildDays(parseForecast(fakeForecast('2026-10-23T22:00:00Z', 'Europe/Berlin')), sec('2026-10-24T12:00:00Z'));
  assert.deepEqual(autumn.slice(0, 3).map((d) => d.hours.length), [24, 25, 24]);
  const two = autumn[1].hours.filter((h) => time(h.t, 'Europe/Berlin') === '02:00');
  assert.deepEqual(two.map((h) => tzShort(h.t, 'Europe/Berlin')), ['MESZ', 'MEZ']);
  assert.equal(autumn.length, 14);
});

test('Regen und Böen gelten für die Stunde ab der Zeile, Temperatur zum Beginn', () => {
  const fc = parseForecast(fakeForecast('2026-12-24T23:00:00Z', 'Europe/Berlin'));
  assert.equal(fc.hours[14].temp, 14);
  assert.equal(fc.hours[14].mm, 1.5);
  assert.equal(fc.hours[14].gust, 30);
  assert.equal(fc.hours[14].wind, 14);
});

test('Aktuell: alter Messwert wird durch die Vorhersagestunde ersetzt', () => {
  const start = sec('2026-12-24T23:00:00Z');
  const fc = parseForecast(fakeForecast('2026-12-24T23:00:00Z', 'Europe/Berlin'));
  assert.equal(currentWeather(fc, start + 600).fromForecast, false);
  const later = currentWeather(fc, start + 5 * 3600 + 60);
  assert.equal(later.fromForecast, true);
  assert.equal(later.temp, 5);
  assert.equal(hourAt(fc, start + 400 * 3600), null);
  assert.equal(currentWeather(fc, start + 400 * 3600), null);
});

test('Vorhersage: Lücken bleiben Lücken, Unsinn wird abgelehnt', () => {
  const j = fakeForecast('2026-12-24T23:00:00Z', 'Europe/Berlin');
  j.hourly.precipitation_probability[15] = null;
  delete j.hourly.wind_gusts_10m;
  const fc = parseForecast(j);
  assert.equal(fc.hours[14].prob, null);
  assert.equal(fc.hours[14].gust, null);
  assert.throws(() => parseForecast({ error: true }));
  assert.throws(() => parseForecast(null));
});

test('Tagessymbol', () => {
  const h = (code, mm, isDay = true) => ({ code, mm, isDay });
  assert.equal(dayCode([h(3, 0), h(3, 0), h(0, 0), h(61, 0.2), h(63, 1)]), 63);
  assert.equal(dayCode([h(0, 0, false), h(0, 0, false), h(0, 0, false), h(3, 0), h(3, 0)]), 3);
  // Übersicht: 24 Stunden in Sydney, Wetter je Stunde wie angegeben. Sommer, hell von 6 bis 20 Uhr
  const t0 = sec('2026-12-31T13:00:00Z');
  const day = (sky, wet, tz = 'Australia/Sydney', start = t0) => { const d = buildDays({ tz, hours: Array.from({ length: 24 }, (_, i) => { const [code, mm] = wet[i] ?? [sky, 0]; return { t: start + i * 3600, isDay: i >= 6 && i <= 20, code, mm, temp: 20, prob: 50, gust: 10 }; }) }, start)[0]; return [d.code, d.wetNight, Number(d.mm.toFixed(1))]; };
  assert.deepEqual(day(0, { 0: [53, 0.6] }), [0, true, 0.6], 'Narrawallee, 1. Januar 2027: Regen nur um 0 Uhr, sonst klar');
  assert.deepEqual(day(0, { 22: [95, 12] }), [0, true, 12]); assert.deepEqual(day(0, {}), [0, false, 0]); assert.deepEqual(day(0, { 2: [51, 0.1] }), [0, false, 0.1]);
  assert.deepEqual(day(0, { 14: [61, 0.5] }), [180, false, 0.5], 'eine Stunde Regen am sonnigen Tag: große Sonne'); assert.equal(day(1, { 14: [73, 1] })[0], 185);
  assert.equal(day(0, { 15: [95, 8] })[0], 95, 'Gewitter am Tag bleibt sichtbar'); assert.equal(day(0, { 8: [66, 0.5] })[0], 66, 'gefrierender Regen auch');
  assert.equal(day(3, { 14: [61, 0.5] })[0], 61, 'trüber Tag: Regen'); assert.equal(day(0, Object.fromEntries([9, 10, 11, 12, 13].map((i) => [i, [61, 1]])))[0], 180, 'fünf Stunden Regen, acht Stunden Sonne');
  assert.equal(day(0, Object.fromEntries([8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((i) => [i, [61, 1]])))[0], 61, 'fast nur Regen: Regen');
  assert.equal(day(0, Object.fromEntries([8, 9, 10, 11, 12, 13, 14].map((i) => [i, [61, 1]])))[0], 80, 'sieben Stunden Regen, sechs Stunden Sonne: Wolke vorn');
  const codes = (list, wet = {}) => day(3, { ...Object.fromEntries(list.map((c, i) => [7 + i, [c, 0]])), ...wet })[0];
  assert.equal(codes([2, 0, 0, 0, 2, 2, 3, 1, 3, 3, 1], { 18: [51, 0.2], 19: [51, 0.4] }), 180, 'Ulladulla, 30. Dezember 2026: 8 freundliche Stunden, 2 mit Regen');
  assert.equal(codes([3, 3, 3, 3, 0, 1, 2, 2, 1, 3, 3, 3, 3]), 2, 'Sonne und Wolken im Wechsel'); assert.equal(codes([0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3]), 1, 'überwiegend klar'); assert.equal(codes([3, 3, 3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 3]), 3); assert.equal(codes(Array(13).fill(0)), 0);
  assert.equal(dayCode([]), null); assert.equal(dayCode([h(null, null)]), null);
  assert.deepEqual(day(3, { 6: [63, 2], 20: [63, 2] }).slice(0, 2), [3, true]); assert.equal(day(3, { 7: [63, 2] })[0], 63); assert.equal(day(3, { 19: [63, 2] })[0], 63);
});

const apiAlert = (over = {}) => ({ alert_id: 'x', status: 'actual', response_type: 'prepare', category: 'met', urgency: 'immediate', severity: 'severe',
  onset: '2026-12-25T06:00:00+00:00', effective: '2026-12-25T05:00:00+00:00', expires: '2026-12-26T06:00:00+00:00',
  headline_de: 'Amtliche UNWETTERWARNUNG', description_de: 'Text', instruction_de: 'Hinweis', ...over });

test('Warnungen: "keine" nur nach frischer, erfolgreicher Abfrage', () => {
  const now = sec('2026-12-25T14:00:00Z');
  const empty = parseAlerts({ alerts: [], location: { name: 'Essen' } });
  assert.equal(alertState({ data: empty, at: now - 60, error: null }, now).kind, 'none');
  assert.equal(alertState({ data: empty, at: now - 60, error: { kind: 'error' } }, now).kind, 'failed');
  assert.equal(alertState({ data: null, at: null, error: { kind: 'offline' } }, now).kind, 'failed');
  assert.equal(alertState({ data: empty, at: now - 3600, error: null }, now).kind, 'checking');
  assert.equal(alertState({ data: null, at: null, error: null, loading: true }, now).kind, 'checking');
  assert.equal(alertState(null, now).kind, 'checking');
  assert.equal(alertState({ data: null, error: { kind: 'uncovered' } }, now).kind, 'uncovered');
  for (const bad of [null, {}, { alerts: null }, { detail: 'x' }, []]) assert.throws(() => parseAlerts(bad));
});

test('Warnungen: Stufe, Reihenfolge, Ablauf, Test und Entwarnung', () => {
  const now = sec('2026-12-25T14:00:00Z');
  const data = parseAlerts({ alerts: [apiAlert({ alert_id: 'a', severity: 'minor' }), apiAlert({ alert_id: 'b' }), apiAlert({ alert_id: 'c', status: 'test' }),
    apiAlert({ alert_id: 'd', response_type: 'allclear' }), apiAlert({ alert_id: 'e', expires: '2026-12-25T13:59:00+00:00' }), apiAlert({ alert_id: 'f', severity: null, expires: null })] });
  const s = alertState({ data, at: now, error: null }, now);
  assert.deepEqual(s.list.map((a) => a.id), ['b', 'a', 'f']);
  assert.equal(s.list[0].label, 'Stufe 3 von 4 · Unwetter');
  assert.equal(s.list[2].label, 'Warnung, Stufe unbekannt');
  const failed = alertState({ data, at: now - 7200, error: { kind: 'error' } }, now);
  assert.equal(failed.kind, 'failed');
  assert.equal(failed.list.length, 3, 'letzte bekannte Warnungen bleiben sichtbar');
});

test('Projektion: Ecken laut Bright-Sky-Doku, Städte laut PROJ (pyproj)', () => {
  const ref = [ // lat, lon, x, y in Metern
    [55.86208711, 1.46330151, -500, 500], [55.84543856, 18.73161645, 1099500, 500],
    [45.68460578, 16.58086935, 1099500, -1199500], [45.69642538, 3.566994635, -500, -1199500],
    [52.52, 13.4, 783149.8987, -416280.6613], [50, 8, 391737.0132, -714652.9628],
    [48.137, 11.575, 668533.1443, -935781.0583], [55.02, 8.44, 440873.5938, -134616.9735]];
  for (const [lat, lon, x, y] of ref) {
    const g = toGrid(lat, lon);
    assert.ok(Math.hypot(g.col * 1000 - x, -g.row * 1000 - y) < 1, `${lat},${lon} weicht ab`);
    const back = fromGrid(g.col, g.row);
    assert.ok(Math.abs(back.lat - lat) < 1e-8 && Math.abs(back.lon - lon) < 1e-8);
  }
});

test('Kartenbild: jedes Bildpixel zeigt höchstens ein halbes Radarpixel daneben', () => {
  const bbox = [615, 292, 815, 492];
  const k = buildLookup(bbox);
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  for (const [r, c] of [[620, 300], [715, 392], [810, 480], [650, 470]]) {
    const { lat, lon } = fromGrid(c, r);
    const px = Math.floor(((lon - k.bounds.west) / (k.bounds.east - k.bounds.west)) * k.width);
    const py = Math.floor(((merc(k.bounds.north) - merc(lat)) / (merc(k.bounds.north) - merc(k.bounds.south))) * k.height);
    assert.equal(k.index[py * k.width + px], (r - bbox[0]) * 201 + (c - bbox[1]));
  }
  assert.equal(k.index[0], -1, 'außerhalb des Ausschnitts keine Daten');
  assert.equal(outline(bbox).length, 64);
});

test('Radar: entpacken, auf -1 h bis +2 h kürzen, Messung und Vorhersage trennen', async () => {
  const bbox = [715, 391, 716, 393]; // 2 Zeilen, 3 Spalten
  const base = '2026-12-25T14:00:00+00:00';
  const radar = Array.from({ length: 41 }, (_, i) => {
    const t = new Date(Date.parse(base) + (i - 13) * 300000).toISOString();
    return { timestamp: t, source: `RADARCOMP::RV::${i <= 13 ? t : base}`, precipitation_5: deflateSync(Buffer.from(new Uint16Array([0, 45, 0, 0, 0, i]).buffer)).toString('base64') };
  });
  const d = await parseRadar({ bbox, radar });
  assert.equal(d.base, sec(base));
  assert.equal(d.frames.length, 37);
  assert.equal(d.frames[0].t, d.base - 3600);
  assert.equal(d.frames.at(-1).t, d.base + 7200);
  assert.equal(d.frames.findIndex((f) => f.forecast), 13);
  assert.ok(Math.abs(toMmPerHour(45) - 5.4) < 1e-9, '0,45 mm in 5 Minuten = 5,4 mm/h');
  assert.ok(Math.abs(valueAt(bbox, d.frames[0].values, 50, 8) - 5.4) < 1e-9);
  assert.equal(valueAt(bbox, d.frames[0].values, 52, 13), null);
  await assert.rejects(parseRadar({ bbox: [0, 0, 5, 5], radar }));
  await assert.rejects(parseRadar({ detail: 'x' }));
});

/** Regenfleck mit Struktur um (cx, cy) in einem 201 x 201 km großen Raster */
function blob(cx, cy, size = 201) {
  const v = new Uint16Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot((x - cx) / 1.6, y - cy);
    if (d < 14) v[y * size + x] = Math.round(200 * (1 - d / 14) + 5);
  }
  return v;
}

test('Animation: Bewegung wird erkannt, Fleck wandert gleichmäßig', () => {
  const w = 201;
  const a = blob(80, 100); const b = blob(86, 96); // 6 km nach Osten, 4 km nach Norden
  const field = estimateMotion(a, b, w, w);
  const t = Math.floor(100 / 8) * Math.ceil(w / 8) + Math.floor(82 / 8);
  assert.ok(Math.abs(field.vx[t] - 6) < 1.5 && Math.abs(field.vy[t] + 4) < 1.5, `${field.vx[t]}, ${field.vy[t]}`);
  const n = w * w;
  const lookup = { index: Int32Array.from({ length: n }, (_, i) => i), col: Float32Array.from({ length: n }, (_, i) => i % w), row: Float32Array.from({ length: n }, (_, i) => Math.floor(i / w)) };
  const tween = new Tween(lookup, w, w);
  const out = new Uint32Array(n);
  const center = () => { let s = 0; let x = 0; let y = 0; out.forEach((p, i) => { const g = p >>> 24; s += g; x += g * (i % w); y += g * Math.floor(i / w); }); return [x / s, y / s]; };
  // Vier Bilder mit gleichmäßigem Zug: Der Fleck muss gleichmäßig mitwandern
  const before = blob(74, 104); const after = blob(92, 92);
  let last = null; const steps = [];
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    tween.draw(out, before, a, b, after, field, f);
    const [x, y] = center();
    assert.ok(Math.abs(x - (80 + 6 * f)) < 1 && Math.abs(y - (100 - 4 * f)) < 1, `f=${f}: Mitte bei ${x}, ${y}`);
    if (last !== null) steps.push(x - last);
    last = x;
  }
  assert.ok(steps.every((v) => v > 0.7 && v < 2.3), `ungleichmäßig: ${steps}`);
});

test('Animation: kein Knick beim Übergang zwischen zwei Schritten, Stehendes bleibt unverändert', () => {
  const w = 201; const n = w * w;
  const lookup = { index: Int32Array.from({ length: n }, (_, i) => i), col: Float32Array.from({ length: n }, (_, i) => i % w), row: Float32Array.from({ length: n }, (_, i) => Math.floor(i / w)) };
  const tween = new Tween(lookup, w, w);
  const f = [70, 76, 82, 88, 94].map((x) => blob(x, 100));
  const field = estimateMotion(f[1], f[2], w, w);
  const end = new Uint32Array(n); const start = new Uint32Array(n);
  tween.draw(end, f[0], f[1], f[2], f[3], field, 1);
  tween.draw(start, f[1], f[2], f[3], f[4], field, 0);
  assert.ok(end.every((p, i) => Math.abs((p >>> 24) - (start[i] >>> 24)) <= 1), 'Ende eines Schritts = Anfang des nächsten');
  tween.draw(end, f[2], f[2], f[2], f[2], estimateMotion(f[2], f[2], w, w), 0.4);
  assert.ok(end.every((p, i) => p === palette[f[2][i]]));
  const fields = [1, 3, 5].map((v) => ({ vx: Float32Array.of(v), vy: Float32Array.of(0) }));
  assert.ok(Math.abs(smoothInTime(fields, 1).vx[0] - 3) < 1e-6);
});

test('Animation: trocken oder stehend ergibt keine erfundene Bewegung', () => {
  const dry = new Uint16Array(201 * 201);
  for (const [a, b] of [[dry, dry], [blob(90, 90), blob(90, 90)], [dry, blob(90, 90)]]) {
    const f = estimateMotion(a, b, 201, 201);
    assert.ok(f.vx.every((v) => Math.abs(v) < 0.01) && f.vy.every((v) => Math.abs(v) < 0.01));
  }
});

// Sollwerte unabhängig mit PyEphem berechnet (Sekunden): Tag, Sonne auf/unter, Mond auf/unter
const BITBURG = { lat: 49.97, lon: 6.52 };
const TROMSO = { lat: 69.65, lon: 18.96 };
const SKY = [
  [BITBURG, 'Europe/Berlin', '2026-12-20', 1797751744, 1797780832, 1797769252, 1797735892],
  [BITBURG, 'Europe/Berlin', '2027-04-09', 1807246461, 1807294669, 1807248306, null], // Tag ohne Monduntergang
  [BITBURG, 'Europe/Berlin', '2027-06-25', 1813893953, 1813952825, 1813876127, 1813917328],
  [{ lat: 40.71, lon: -74 }, 'America/New_York', '2027-03-29', 1806317087, 1806362246, 1806300958, 1806332584],
  [TROMSO, 'Europe/Oslo', '2026-12-20', null, null, 1797756320, 1797742018], // Polarnacht
  [TROMSO, 'Europe/Oslo', '2027-06-25', null, null, 1813875641, 1813912509]]; // Mitternachtssonne

test('Sonne und Mond: Auf- und Untergang auf 30 Sekunden genau', () => {
  for (const [place, tz, key, ...want] of SKY) {
    const range = [startOfDay(key, tz), startOfDay(addDays(key, 1), tz)];
    const sun = sunDay(...range, place);
    const moon = moonDay(...range, place);
    [sun.rise, sun.set, moon.rise, moon.set].forEach((t, i) => {
      if (want[i] === null) assert.equal(t, null, `${key} ${i}`);
      else assert.ok(Math.abs(t - want[i]) < 30, `${key} ${i}: ${t - want[i]} s daneben`);
    });
  }
  const day = (key) => sunDay(startOfDay(key, 'Europe/Oslo'), startOfDay(addDays(key, 1), 'Europe/Oslo'), TROMSO);
  assert.equal(day('2026-12-20').always, false);
  assert.equal(day('2026-12-20').length, 0);
  assert.equal(day('2027-06-25').always, true);
});

test('Sonnenstand und Mondphase', () => {
  const p = sunPosition(1797721200 + 43200, BITBURG);
  assert.ok(Math.abs(p.alt - 16.27) < 0.05 && Math.abs(p.az - 172.48) < 0.1);
  assert.ok(Math.abs(moonLight(1797721200 + 43200) - 0.8205) < 0.002);
  assert.ok(Math.abs(nextPhase(1797721200, 180) - 1798075689) < 180);
  assert.ok(Math.abs(nextPhase(1797721200, 0) - 1799353459) < 180);
  const name = (key) => { const s = startOfDay(key, 'Europe/Berlin'); return moonPhase(s + 43200, s, startOfDay(addDays(key, 1), 'Europe/Berlin')); };
  assert.deepEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2027-01-07', '2027-01-09'].map((k) => name(k).name),
    ['Zunehmender Mond', 'Vollmond', 'Abnehmender Mond', 'Neumond', 'Zunehmende Sichel']);
  assert.equal(name('2026-12-23').waxing, true);
  assert.equal(name('2026-12-25').waxing, false);
});

test('Tagesbeginn, auch bei Zeitumstellung um Mitternacht', () => {
  assert.equal(startOfDay('2026-12-25', 'Europe/Berlin'), sec('2026-12-24T23:00:00Z'));
  assert.equal(startOfDay('2027-03-29', 'Europe/Berlin') - startOfDay('2027-03-28', 'Europe/Berlin'), 23 * 3600);
  assert.equal(startOfDay('2026-12-25', 'Asia/Kathmandu'), sec('2026-12-24T18:15:00Z'));
  assert.equal(startOfDay('2026-12-25', 'Pacific/Kiritimati'), sec('2026-12-24T10:00:00Z'));
  const cairo = startOfDay('2026-04-24', 'Africa/Cairo'); // 0 Uhr fällt dort aus
  assert.equal(dayKey(cairo, 'Africa/Cairo'), '2026-04-24');
  assert.equal(dayKey(cairo - 1, 'Africa/Cairo'), '2026-04-23');
});

test('Windkarte: Raster, Adresse und Böen der kommenden Stunde', () => {
  const sydney = { lat: -33.87, lon: 151.21 };
  const g = windGrid(windArea(sydney));
  const mid = g.points[24];
  assert.ok(Math.abs(mid.lat - sydney.lat) < 1e-9 && Math.abs(mid.lon - sydney.lon) < 1e-9);
  const km = (a, b) => 6371 * 2 * Math.asin(Math.hypot(Math.sin((a.lat - b.lat) * Math.PI / 360), Math.sin((a.lon - b.lon) * Math.PI / 360) * Math.cos(a.lat * Math.PI / 180)));
  assert.ok(Math.abs(km(g.points[24], g.points[25]) - 45) < 1 && Math.abs(km(g.points[24], g.points[31]) - 45) < 1);
  assert.ok(g.points[0].lat > mid.lat && g.points[0].lon < mid.lon, 'beginnt im Nordwesten');

  // Ganz Deutschland liegt im Raster, und jeder deutsche Ort nutzt dieselbe Abfrage
  const de = windGrid(GERMANY);
  assert.equal(de.points.length, 165);
  assert.ok(de.bounds.south < 47.27 && de.bounds.north > 55.06 && de.bounds.west < 5.86 && de.bounds.east > 15.05, JSON.stringify(de.bounds));
  assert.ok(Math.abs(km(de.points[82], de.points[83]) - 68) < 1);
  for (const p of [BITBURG, { lat: 54.91, lon: 8.31 }, { lat: 47.42, lon: 10.98 }, { lat: 51.15, lon: 14.99 }]) assert.equal(windArea(p), GERMANY);
  assert.ok(windUrl(GERMANY).length < 6000);
  // Wert am Ort: Eine Fläche, die linear mit der Länge steigt, wird genau getroffen
  const near = neighbours(de, BITBURG);
  assert.ok(Math.abs(near.reduce((s, [k, w]) => s + de.points[k].lon * w, 0) - BITBURG.lon) < 1e-9);
  assert.ok(Math.abs(near.reduce((s, [k, w]) => s + de.points[k].lat * w, 0) - BITBURG.lat) < 0.02);

  const lons = new URL(windUrl(windArea({ lat: -17, lon: 179.5 }))).searchParams.get('longitude').split(',').map(Number);
  assert.ok(lons.length === 49 && lons.every((l) => l >= -180 && l <= 180), 'Datumsgrenze');

  const point = { hourly: { time: [0, 3600, 7200], wind_speed_10m: [10, 20, null], wind_direction_10m: [350, 10, null], wind_gusts_10m: [1, 2, 3] } };
  const list = Array.from({ length: 49 }, () => point);
  const { frames } = parseWind(list, g);
  assert.deepEqual(frames.map((f) => [f.speed[0], f.gust[0]]), [[10, 2], [20, 3]]);
  const half = new Particles({ cols: 1, rows: 1 }); half.setField(frames[0], frames[1], 0.5);
  const between = Math.atan2(half.u[0], half.v[0]) * 180 / Math.PI; // von 350 nach 10 Grad geht es über Nord, nicht über Süd
  assert.ok(Math.abs(Math.abs(between) - 180) < 10, String(between));
  assert.throws(() => parseWind(list.slice(1), g));
  assert.throws(() => parseWind(point, g));
});

test('DWD-Vorhersage: gleiche Stundenlogik wie Open-Meteo', () => {
  const row = (iso, x) => ({ timestamp: iso, temperature: 5, wind_speed: 10, wind_direction: 200, cloud_cover: 10, condition: 'dry', precipitation: 0, precipitation_probability: 3, wind_gust_speed: 20, ...x });
  const json = { weather: [row('2026-12-25T13:00:00+01:00'), row('2026-12-25T14:00:00+01:00', { temperature: 6 }), row('2026-12-25T15:00:00+01:00', { precipitation: 3, precipitation_probability: 80, condition: 'rain', wind_gust_speed: 60 }), row('2026-12-25T18:00:00+01:00')],
    sources: [{ observation_type: 'forecast', station_name: 'GARMISCH-PARTENKIRCH', distance: 7667, height: 801 }] };
  const fc = parseDwd(json, BITBURG, 'Europe/Berlin');
  const at14 = fc.hours[1];
  assert.deepEqual([at14.t, at14.temp, at14.mm, at14.prob, at14.gust, at14.code, at14.isDay], [sec('2026-12-25T13:00:00Z'), 6, 3, 80, 60, 63, true]);
  assert.deepEqual([fc.hours[2].mm, fc.hours[2].gust, fc.hours[2].code], [null, null, null], 'Lücke nicht mit späteren Werten füllen');
  assert.deepEqual(fc.station, { name: 'Garmisch-Partenkirch', km: 7.667, height: 801 });
  assert.throws(() => parseDwd({ weather: [] }, BITBURG, 'Europe/Berlin'));
  assert.throws(() => parseDwd({ ...json, sources: [] }, BITBURG, 'Europe/Berlin'));
  const q = new URL(dwdUrl(BITBURG, sec('2026-12-25T23:30:00Z'), 'Europe/Berlin')).searchParams; // dort schon der 26.
  assert.deepEqual([q.get('date'), q.get('last_date')], ['2026-12-25T23:00:00.000Z', '2027-01-09T00:00:00.000Z']);
});

test('DWD-Symbole: unsicherer Regen zeigt die Bewölkung', () => {
  const code = (condition, precipitation, precipitation_probability, cloud_cover = 95) => dwdCode({ condition, precipitation, precipitation_probability, cloud_cover });
  assert.equal(code('rain', 0.2, 21), 3);
  assert.equal(code('rain', 0.2, 21, 30), 1);
  assert.equal(code('rain', 0.4, 60), 61);
  assert.equal(code('rain', 1.2, 40), 61, 'nennenswerter Regen immer zeigen');
  assert.equal(code('rain', 12, 90), 65);
  assert.equal(code('rain', 0.3, null), 61, 'gemessener Regen hat kein Risiko');
  assert.equal(code('rain', null, null), 61, 'Ausland ohne Regenmenge');
  assert.equal(dayCode(Array.from({ length: 24 }, (_, i) => ({ isDay: true, mm: null, code: i < 4 ? 61 : 3 }))), 61);
  assert.equal(code('snow', 2, 90), 73);
  assert.equal(code('sleet', 2, 90), 68);
  assert.equal(code('thunderstorm', 0, 10), 95);
  assert.equal(code('fog', 0, 0), 45);
  assert.equal(code(undefined, undefined, undefined, null), null);
});

test('Luftfeuchtigkeit beim DWD: gemessen oder aus dem Taupunkt', () => {
  const t0 = sec('2026-12-25T12:00:00Z'); const row = (i, x) => ({ timestamp: new Date((t0 + i * 3600) * 1000).toISOString(), temperature: 20, ...x });
  const fc = parseDwd({ weather: [row(0, { relative_humidity: 81 }), row(1, { dew_point: 10 }), row(2, { dew_point: 20 }), row(3, {}), row(4, {})], sources: [{ observation_type: 'forecast', station_name: 'X' }] }, { lat: 51, lon: 9 }, 'Europe/Berlin');
  assert.deepEqual(fc.hours.map((h) => h.humidity && Math.round(h.humidity)), [81, 53, 100, null]); // Tabelle: 20° und Taupunkt 10° = 52 bis 53 %
  assert.equal(Math.round(currentWeather(fc, t0 + 3700).humidity), 53);
});

test('DWD-Station: Tal statt Berg', () => {
  // Echte Stationen um Garmisch (701 m)
  const s = (station_name, distance, height, observation_type = 'forecast') => ({ station_name, distance, height, observation_type, lat: 47.5, lon: 11.1 });
  const json = { sources: [s('MESSUNG', 10, 700, 'current'), s('WANK', 2516, 1770), s('GARMISCH', 2517, 719), s('OBERAMMERGAU', 12337, 873)] };
  assert.equal(pickStation(json, 701).name, 'Garmisch');
  assert.equal(pickStation(json, 1780).name, 'Wank');
  assert.equal(pickStation(json, null).name, 'Wank');
  assert.equal(pickStation({ sources: [] }, 701), null);
});

test('Orte: Land und Region, auch bei früher gespeicherten Orten', () => {
  const area = (name, region, more) => { const a = placeArea({ name, region, ...more }); return [a.country, a.state, a.detail]; };
  assert.deepEqual(area('Bitburg', 'Eifelkreis Bitburg-Prüm, Rheinland-Pfalz, Deutschland'), ['Deutschland', 'Rheinland-Pfalz', 'Eifelkreis Bitburg-Prüm']);
  assert.deepEqual(area('Hamburg', 'Deutschland'), ['Deutschland', 'Hamburg', '']);
  assert.deepEqual(area('Singapur', ''), ['Singapur', '', '']);
  assert.deepEqual(area('Hamburg', 'Deutschland', { country: 'Deutschland', state: 'Hamburg' }), ['Deutschland', 'Hamburg', '']);
  const g = groupPlaces([{ id: 1, name: 'Ötztal', region: 'Tirol, Österreich' }, { id: 2, name: 'Zell', region: 'Salzburg, Österreich' }], { country: 'Spanien', state: 'X' });
  assert.deepEqual([g.country, g.state, g.groups.map((x) => x.state), g.states.length], [null, null, ['Salzburg', 'Tirol'], 2]);
  assert.deepEqual(groupPlaces([], undefined).groups, []);
});

test('Radar im Ausland: Zuständigkeit, Mengen und Lage des Ausschnitts', () => {
  for (const [lat, lon] of [[55.02, 8.44], [47.55, 13.03], [51.15, 14.99], [49.61, 6.13], [47.8, 13.04]]) assert.ok(hasDwdRadar({ lat, lon }), `${lat}, ${lon}`);
  for (const [lat, lon] of [[48.21, 16.37], [48.86, 2.35], [-33.87, 151.21], [40.71, -74]]) assert.ok(!hasDwdRadar({ lat, lon }), `${lat}, ${lon}`);
  const mm = (...rgba) => toMmPerHour(rainOf(...rgba));
  assert.equal(rainOf(0, 0, 0, 0), 0);
  assert.equal(rainOf(206, 192, 135, 150), 0, 'schwache Echos sind kein Regen');
  assert.ok(Math.abs(mm(0x88, 0xdd, 0xee, 255) - 0.32) < 0.07); // 15 dBZ nach Marshall und Palmer
  assert.ok(Math.abs(mm(0xff, 0xee, 0, 255) - 5.62) < 0.07); // 35 dBZ
  assert.equal(rainOf(1, 2, 3, 255), null, 'unbekannte Farbe');
  for (const place of [{ lat: -33.87, lon: 151.21 }, { lat: 64.15, lon: -21.94 }, { lat: -17, lon: 179.9 }, { lat: 0, lon: 0 }]) {
    const c = cropFor(place);
    const cell = (c.bounds.east - c.bounds.west) / c.n;
    const x = c.here % c.n; const y = Math.floor(c.here / c.n);
    assert.ok(Math.abs(c.bounds.west + (x + 0.5) * cell - place.lon) <= cell / 2 + 1e-9, 'Ort liegt in seinem Bildpunkt');
    assert.ok(place.lat < c.bounds.north && place.lat > c.bounds.south && Math.abs((c.bounds.north + c.bounds.south) / 2 - place.lat) < 0.05, `Zeile ${y}`);
    assert.ok(c.tiles.length <= 4 && c.tiles.every((t) => t.x >= 0 && t.x < 64 && t.y >= 0 && t.y < 64));
  }
  const c = cropFor({ lat: 10, lon: 10 });
  const covered = new Uint8Array(c.n ** 2).fill(1); covered[0] = 0;
  const k = lookupFor(c, covered);
  assert.equal(k.index[0], -1); assert.equal(k.index.at(-1), c.n ** 2 - 1);
});

test('Radaranimation: 10-Minuten-Bilder erlauben die doppelte Verschiebung', () => {
  const [w, h] = [200, 200];
  const blob = (cx) => { const v = new Uint16Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = Math.hypot(x - cx, y - 100); if (d < 30) v[y * w + x] = 300 - d * 8 + ((x - cx) % 7) * 9; } return v; };
  const f = estimateMotion(blob(90), blob(106), w, h, 600);
  assert.ok(Math.abs(f.vx[12 * 25 + 11] - 16) < 3, String(f.vx[12 * 25 + 11]));
});

test('Zweite Woche: vier Abschnitte, auch bei Zeitumstellung', () => {
  const tz = 'Europe/Berlin';
  const days = buildDays(parseForecast(fakeForecast('2027-03-26T23:00:00Z', tz)), sec('2027-03-27T12:00:00Z'));
  const [night, morning] = dayParts(days[1].hours, tz); // 28.3.: 2 Uhr fällt aus
  assert.deepEqual([night.name, night.min, night.max, morning.min, morning.max], ['Nacht', 24, 28, 29, 34]);
  assert.equal(night.mm.toFixed(1), (2.5 + 2.6 + 2.7 + 2.8 + 2.9).toFixed(1));
  const empty = dayParts([], tz);
  assert.deepEqual([empty[0].code, empty[0].mm, empty[0].max], [null, null, null]);
});

test('Stundenangaben: Sonne gilt für die Stunde ab der Zeile, fehlende Felder sind null', () => {
  const j = fakeForecast('2026-12-24T23:00:00Z', 'Europe/Berlin');
  assert.deepEqual([parseForecast(j).hours[3].feels, parseForecast(j).hours[3].sun], [null, null]);
  Object.assign(j.hourly, { apparent_temperature: j.hourly.temperature_2m, uv_index: j.hourly.temperature_2m, cloud_cover: j.hourly.temperature_2m, sunshine_duration: j.hourly.temperature_2m.map((v) => v * 60) });
  const h = parseForecast(j).hours[3];
  assert.deepEqual([h.feels, h.uv, h.cloud, h.sun], [3, 3, 3, 4]);
});

function fakeModels(fn, n = 72) {
  const time = Array.from({ length: n }, (_, i) => sec('2026-12-24T23:00:00Z') + i * 3600);
  const hourly = { time };
  Object.keys(COMPARED).forEach((m, k) => { hourly[`temperature_2m_${m}`] = time.map((_, i) => fn(k, i)); hourly[`precipitation_${m}`] = time.map(() => (k < 2 ? 0.1 : 0)); });
  return { timezone: 'Europe/Berlin', hourly };
}
test('Vorhersagegenauigkeit: einige Modelle hoch, weit voraus oder uneinig geringer', () => {
  assert.match(accuracyUrl({ lat: 50, lon: 8 }), /models=ecmwf_ifs%2Cukmo_seamless/);
  const same = parseAccuracy(fakeModels((k, i) => i % 24));
  const a = dayAccuracy(same, '2026-12-25', 0);
  assert.deepEqual([a.level, a.lo, a.hi, a.n, a.wet, a.ofWet], [3, 23, 23, 5, 2, 5]);
  assert.equal(dayAccuracy(same, '2026-12-25', 13).level, 2);
  const apart = parseAccuracy(fakeModels((k, i) => (i % 24) + k * 3));
  assert.equal(dayAccuracy(apart, '2026-12-25', 0).level, 1);
  assert.deepEqual(rangeAt(apart, sec('2026-12-25T00:00:00Z')), { lo: 1, hi: 13, n: 5 });
  assert.ok(errorOf(1, 0) < errorOf(1, 1) && errorOf(1, 1) < errorOf(9, 1)); assert.deepEqual([2.5, 2.6, 4.1].map(levelOfError), [3, 2, 1]);
});

test('Vorhersagegenauigkeit: zu wenige Modelle ergeben keine Angabe', () => {
  assert.throws(() => parseAccuracy(fakeModels((k, i) => (k ? null : i))));
  assert.throws(() => parseAccuracy({ error: true }));
  const short = parseAccuracy(fakeModels((k, i) => (k && i >= 30 ? null : i)));
  assert.equal(dayAccuracy(short, '2026-12-26', 1), null);
  assert.equal(dayAccuracy(short, '2027-01-05', 11), null);
  assert.equal(dayAccuracy(null, '2026-12-25', 0), null);
});

test('Tageskurve: 23 bis 25 Stunden, Lücken, konstante Werte', () => {
  const tz = 'Europe/Berlin';
  for (const [start, now, n] of [['2027-03-26T23:00:00Z', '2027-03-27T12:00:00Z', 23], ['2026-10-23T22:00:00Z', '2026-10-24T12:00:00Z', 25]]) {
    const d = buildDays(parseForecast(fakeForecast(start, tz)), sec(now))[1];
    const svg = chartHtml(d.hours, { tz, now: sec(now), picked: null });
    assert.equal(svg.match(/class="c-rain"/g).length, n);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    assert.equal(hourAtX(d.hours, 0).t, d.hours[0].t); assert.equal(hourAtX(d.hours, 1).t, d.hours[n - 1].t);
  }
  const flat = Array.from({ length: 24 }, (_, i) => ({ t: sec('2026-12-24T23:00:00Z') + i * 3600, temp: i === 4 ? null : 5, mm: null, prob: null, wind: null, gust: null }));
  const cloudy = chartHtml(flat.map((h, i) => ({ ...h, low: 100, mid: i === 3 ? 50 : 0, high: null })), { tz, now: 0, picked: null });
  assert.equal(cloudy.match(/class="c-cloud"/g).length, 25); assert.match(cloudy, /tief 100 % · mittel 0 % · hoch –/); assert.ok(!/NaN|undefined/.test(cloudy));
  assert.ok(!/NaN|undefined|Infinity|null/.test(chartHtml(flat, { tz, now: 0, picked: null })));
  assert.equal(chartHtml(flat.map((h) => ({ ...h, temp: null })), { tz, now: 0, picked: null }), '');
});

const tideRows = (key) => JSON.parse(readFileSync(new URL(`../data/tides/${key}.json`, import.meta.url)));
const tideFor = (lat, lon) => pickTide(tilesFor({ lat, lon }).flatMap(tideRows), { lat, lon });

test('Gezeiten: Zeiten und Höhen stimmen mit veröffentlichten Tafeln überein', () => {
  // Abgelesen am 25.12.2026: norderney.de, meerestemperatur.de (Cuxhaven), seabreeze.com.au (Brisbane Bar)
  const cases = [
    [53.7, 7.16, 'Norderney Riffgat', 'Europe/Berlin', '2026-12-25', [['06:09', 0.43], ['12:09', 3.19], ['18:25', 0.56]]],
    [53.87, 8.72, 'Cuxhaven', 'Europe/Berlin', '2026-12-08', [['00:22', 3.77], ['06:55', 0.61], ['12:41', 3.77], ['19:17', 0.67]]],
    [53.87, 8.72, 'Cuxhaven', 'Europe/Berlin', '2026-12-12', [['02:42', 3.74], ['09:33', 0.77], ['15:05', 3.46], ['21:40', 0.88]]],
    [-27.37, 153.17, 'Brisbane', 'Australia/Brisbane', '2026-12-25', [['03:52', 0.24], ['10:29', 2.78], ['17:20', 0.44], ['22:45', 1.88]]],
  ];
  const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  for (const [lat, lon, name, tz, key, want] of cases) {
    const station = tideFor(lat, lon);
    assert.equal(station.n, name);
    const start = startOfDay(key, tz);
    const got = tideModel(predictor, station).events(start - 43200, start + 129600).filter((e) => dayKey(e.t, tz) === key);
    assert.equal(got.length, want.length, `${name} ${key}`);
    got.forEach((e, i) => {
      assert.ok(Math.abs(min(time(e.t, tz)) - min(want[i][0])) <= 13, `${name} ${key}: ${time(e.t, tz)} statt ${want[i][0]}`);
      assert.ok(Math.abs(e.level - want[i][1]) <= 0.25, `${name} ${key}: ${e.level} statt ${want[i][1]}`);
      assert.equal(e.high, want[i][1] > 1.5);
    });
  }
});

test('Gezeiten: Pegelwahl an Küste, Ostsee, im Binnenland und an der Datumsgrenze', () => {
  assert.equal(tideFor(51.31, 9.48), null, 'Kassel');
  assert.ok(tideFor(54.32, 10.14).flat, 'Kiel: kaum Gezeiten, nicht die Nordsee');
  assert.equal(tideFor(53.896, 9.139).n, 'Brunsbüttel', 'nicht der Pegel im Nord-Ostsee-Kanal');
  assert.match(tideFor(-33.87, 151.21).n, /Fort Denison/);
  assert.deepEqual(tilesFor({ lat: -16.8, lon: 179.9 }).every((k) => /_(35|-36)$/.test(k)), true);
  const far = { h: 'x', km: 30 };
  assert.equal(tideMatters(far, 4), true); assert.equal(tideMatters(far, 300), false); assert.equal(tideMatters(far, null), false); assert.equal(tideMatters({ flat: 1, km: 1 }, 2), false);
});

test('Windkarte: Farbfläche trifft die Rasterwerte, bleibt dazwischen gerade und läuft am Rand aus', () => {
  const grid = { cols: 6, rows: 8 }; const [w, h] = [100, 140];
  const a = Float32Array.from({ length: 48 }, (_, k) => 10 + (k % 6) * 6 + Math.floor(k / 6) * 3);
  const px = new Uint32Array(w * h);
  windPainter(w, h, grid)(px, a, a, 0);
  for (const [x, y] of [[50, 70], [30, 110], [77, 41]]) {
    const v = 10 + ((x + 0.5) * 5 / w) * 6 + ((y + 0.5) * 7 / h) * 3;
    assert.ok([-1, 0, 1].some((d) => windColor(v + d / 2) === px[y * w + x]), `${x},${y}`);
  }
  assert.equal(px[70 * w + 50] >>> 24, 255); assert.ok((px[0] >>> 24) < 10, 'Ecke durchsichtig');
  windPainter(w, h, grid)(px, a.map(() => NaN), a, 0); assert.equal(px[70 * w + 50], 0, 'ohne Werte keine Farbe');
});

test('Windkarte: Linien folgen Richtung und Stärke des Windes, unabhängig vom Zoom', () => {
  const grid = { cols: 11, rows: 15 };
  const field = (u, v) => ({ u: new Float32Array(165).fill(u), v: new Float32Array(165).fill(v) });
  const run = (u, v, cell = 40) => {
    const p = new Particles(grid, () => 0.5); const f = field(u, v); p.setField(f, f, 0);
    p.fill(1, { x0: 4, y0: 6, x1: 6, y1: 8 }); const [x, y] = [p.x[0], p.y[0]];
    for (let i = 0; i < 10; i++) p.step(0.02, cell);
    return [(p.x[0] - x) * cell, (p.y[0] - y) * cell];
  };
  const [ex, ey] = run(50, 0); assert.ok(ex > 5 && Math.abs(ey) < 1e-3, 'Westwind: nach rechts');
  const [nx, ny] = run(0, 50); assert.ok(ny < -5 && Math.abs(nx) < 1e-3, 'Südwind: nach oben');
  assert.ok(run(100, 0)[0] > ex * 1.6, 'doppelter Wind fließt deutlich schneller');
  assert.ok(Math.abs(run(50, 0, 160)[0] - ex) < 0.05);
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let many;
  for (const [speed, least] of [[50, 24], [100, 14]]) { // bewegte Linien je Viertel der Karte, im Mittel wären es rund 40
    many = new Particles(grid, random); const f = field(speed * 0.8, speed * 0.6); many.setField(f, f, 0); many.fill(300, { x0: RIM, y0: RIM, x1: 10 - RIM, y1: 14 - RIM });
    for (let i = 0; i < 400; i++) many.step(0.03, 40);
    assert.ok(many.x.every((x) => x >= RIM - 1e-5 && x <= 10 - RIM + 1e-5) && many.y.every((y) => y >= RIM - 1e-5 && y <= 14 - RIM + 1e-5), 'bleibt im Gebiet');
    const parts = [0, 0, 0, 0]; many.life.forEach((l, i) => { if (l > 0) parts[(many.x[i] < 5 ? 0 : 1) + (many.y[i] < 7 ? 0 : 2)]++; });
    assert.ok(Math.min(...parts) >= least, `${speed} km/h: ${parts}`);
  }
  const none = field(NaN, NaN); many.setField(none, none, 0); many.step(0.03, 40); assert.ok(many.x.every(Number.isFinite));
});

test('Windkarte: Zahlen stehen bei jedem Zoom ähnlich dicht und zeigen den Wert der Farbfläche', () => {
  const grid = windGrid(GERMANY); const all = { x0: 0, y0: 0, x1: 99, y1: 99 };
  for (let zoom = 5; zoom <= 9; zoom++) {
    const cell = grid.step * 256 * 2 ** zoom; const spots = labelSpots(grid, cell, 58, all);
    const near = Math.min(...spots.slice(1).map(([x, y]) => Math.hypot(x - spots[0][0], y - spots[0][1]) * cell));
    assert.ok(near >= 58 && near < 58 * Math.SQRT2 + 12, `Zoom ${zoom}: ${near}`);
  }
  assert.ok(labelSpots(grid, 6000, 58, { x0: 4, y0: 6, x1: 5, y1: 6.5 }).length <= 15, 'nicht feiner als ein Viertel des Rasters');
  const p = gridPoint(grid, 3, 7); assert.ok(Math.abs(p.lat - grid.points[80].lat) < 1e-9 && Math.abs(p.lon - grid.points[80].lon) < 1e-9);
  assert.deepEqual(blend(3, 7, grid), [[80, 1]]);
  const v = Float32Array.from({ length: 165 }, () => 10 + Math.random() * 60);
  const [w, h] = [200, 280]; const px = new Uint32Array(w * h); windPainter(w, h, grid)(px, v, v, 0);
  for (const [x, y] of [[90, 130], [61, 200], [140, 77]]) {
    const at = blend((x + 0.5) * 10 / w, (y + 0.5) * 14 / h, grid).reduce((s, [k, g]) => s + v[k] * g, 0);
    assert.ok([-1, 0, 1].some((d) => windColor(at + d / 2) === px[y * w + x]));
  }
});

test('Ski: Schnee und Regen je Höhe, Bergwind aus den Luftschichten, Einschätzung', () => {
  assert.deepEqual([-3, 0.5, 1.25, 2, 8, null].map(snowShare), [1, 1, 0.5, 0, 0, null]);
  assert.equal(atHeight([[3000, 60], [1000, 20], [2000, null]], 2500), 50);
  assert.deepEqual([500, 5000].map((h) => atHeight([[1000, 20], [3000, 60]], h)), [20, 60]); assert.equal(atHeight([[null, 5]], 100), null);
  assert.deepEqual(checkHeights('1304', '2811'), { valley: 1304, peak: 2811 });
  for (const bad of [['', '2000'], ['900', 'x'], ['2000', '1500'], ['-5', '900'], ['900', '5000']]) assert.equal(typeof checkHeights(...bad), 'string');

  const place = { lat: 47.13, lon: 10.27, ski: { valley: 1300, peak: 2800 } };
  const url = new URL(skiUrl(place)); assert.equal(url.searchParams.get('elevation'), '1300,2800'); assert.equal(url.searchParams.get('latitude'), '47.13,47.13');
  const now = Date.parse('2026-12-25T14:20:00Z');
  const data = parseSki(H.ski(now, url.href), place); const days = skiDays(data, now / 1000);
  assert.deepEqual(days.map((d) => d.key), ['25', '26', '27', '28', '29', '30', '31'].map((d) => `2026-12-${d}`));
  const [fri, sat, sun, mon] = days;
  assert.ok(Math.abs(sat.snowPeak - (17 * 2.5 + 7 * 3) * 0.7) < 1e-6, String(sat.snowPeak)); assert.equal(sat.gust, 85);
  assert.ok(Math.abs(sun.fresh - (7 * 3 + 8 * 2.5 + 9 * 0.5) * 0.7) < 1e-6, 'Neuschnee der 24 Stunden vor Liftbeginn');
  assert.ok(mon.rainValley === 28 && mon.rainPeak > 20 && mon.why[0] === 'Regen bis auf den Berg'); // Tauwetter: 13° in 1.000 m
  assert.equal(bestDay(days), sun); assert.equal(fri.over, false); assert.equal(skiDays(data, now / 1000 + 3600)[0].over, true, 'ab 16 Uhr ist der Skitag vorbei');
  const base = { sun: 0, fresh: 0, gust: 20, cloudy: 0, rainPeak: 0, rainValley: 0, falling: 0, feels: -5 };
  assert.equal(rate({ ...base, sun: 6 }).level, 3); assert.equal(rate({ ...base, sun: 6, gust: 90 }).level, 1); assert.equal(rate(base).level, 2); assert.equal(rate({ ...base, sun: null }).why.includes('kaum Sonne'), false);
  assert.equal(bestDay(days.map((d) => ({ ...d, level: 1 }))), null);
  for (const bad of [null, {}, [{}], [{ hourly: { time: [1] } }, {}]]) assert.throws(() => parseSki(bad, place));
});

test('Ski: Skigebiete in der Nähe, Lawinenstufe nach Tag, Region und Höhe', async () => {
  const areas = JSON.parse(readFileSync(new URL('../data/ski-at.json', import.meta.url)));
  assert.ok(areas.length > 200); for (const a of areas) assert.ok(a.n && a.lat > 46.3 && a.lat < 49.1 && a.lon > 9.4 && a.lon < 17.2 && a.p - a.v >= 150 && a.p < 3500 && a.a.every((r) => /^0[2-8]-\d\d(-\d\d)*$/.test(r)), a.n);
  assert.ok(nearAreas(areas, { lat: 46.968, lon: 11.008 }).some((a) => a.n === 'Sölden')); assert.equal(nearAreas(areas, { lat: 51.3, lon: 9.5 }).length, 0);
  const ischgl = areaToSki(nearAreas(areas, { lat: 47.013, lon: 10.29 })[0]); assert.ok(ischgl.name.includes('Ischgl') && ischgl.abroad && ischgl.regions.includes('07-13'));
  const own = new URL(skiUrl({ lat: 47.013, lon: 10.29, ski: ischgl })); assert.equal(own.searchParams.get('latitude'), `${ischgl.lat},${ischgl.lat}`, 'Wetter für das Skigebiet, nicht für den Ort');

  const day = '2026-12-26';
  const file = (state, ratings, only) => H.avalanche(`x/${day}-AT-${state}.json`, ratings, only);
  const two = dayLevel({ '07': file('07', [['low', null, null]]), '08': file('08') }, ['07-07', '08-03-01'], day);
  assert.equal(two.level, 4, 'höchste Stufe zählt'); assert.deepEqual(two.parts.map((p) => `${p.level} ${p.where}`), ['4 über 2000 m', '3 unter 2000 m']); assert.equal(two.complete, true);
  assert.equal(dayLevel({ '08': file('08', [['very_high', 'treeline', null]]) }, ['08-03-01'], day).parts[0].where, 'über der Waldgrenze');
  assert.equal(dayLevel({ '07': file('07', undefined, ['07-07']) }, ['07-07', '07-10'], day).complete, false);
  for (const files of [{}, { '07': null }, { '07': file('07', undefined, []) }, { '07': file('07', [['no_rating', null, null]]) }, { '07': H.avalanche('x/2026-12-20-AT-07.json') }]) assert.equal(dayLevel(files, ['07-07'], day), null);
  assert.throws(() => dayLevel({ '07': {} }, ['07-07'], day));

  // Bericht für morgen fehlt noch: "none". Ausfall heute: Fehler, nie eine leere Antwort
  const now = Date.parse('2026-12-26T10:00:00Z') / 1000;
  const get = (status) => async (u) => { if (u.includes('/2026-12-27/')) throw Object.assign(new Error('x'), { status }); return H.avalanche(u); };
  const place = { ski: { regions: ['07-07'] } };
  assert.deepEqual(await fetchAvalanche(place, now, get(404)).then((r) => [r.days[day].level, r.days['2026-12-27'].state]), [4, 'none']);
  assert.equal((await fetchAvalanche(place, now, get(500))).days['2026-12-27'].state, 'error');
  await assert.rejects(fetchAvalanche(place, now, async () => { throw Object.assign(new Error('x'), { status: 500 }); }));

  const good = [day, '2026-12-27', '2026-12-28'].map((key) => ({ key, level: 3, points: 4, why: ['viel Sonne'] }));
  const rated = withAvalanche(good, { days: { [day]: { level: 5 }, '2026-12-27': { level: 4 } } });
  assert.deepEqual(rated.map((d) => d.level), [1, 2, 3]); assert.equal(rated[2].avalanche, null); assert.equal(bestDay(rated).key, '2026-12-28');
});

test('Ski-Ersatz: Stunden aus MET Norway, Bergstation, Windchill', () => {
  const nowMs = Date.parse('2026-12-25T14:20:00Z');
  const p = { lat: 47.13, lon: 10.27, ski: { valley: 1300, peak: 2800 } };
  const [valley, peak] = [1300, 2800].map((h) => metHours(H.met(nowMs, `https://x/?altitude=${h}`)));
  assert.ok(peak.every((x, i) => i === 0 || x.t === peak[i - 1].t + 3600), 'lückenlose Stunden');
  assert.ok(Math.abs(peak.reduce((s, x) => s + x.mm, 0) - 12) < 1e-9, 'Niederschlag bleibt erhalten'); assert.ok(peak.at(-1).coarse && !peak[0].coarse);
  const late = metHours({ properties: { timeseries: Array.from({ length: 30 }, (_, i) => ({ time: new Date(nowMs - 1200000 + i * 6 * 3600000).toISOString(), data: { instant: { details: { air_temperature: i * 6 } }, next_6_hours: { details: { precipitation_amount: 6 } } } })) } });
  assert.deepEqual([late[8].temp, late[8].mm], [8, 1]);
  assert.throws(() => metHours({})); assert.throws(() => parseBackup({ peak: [], valley: [1] }, p));
  assert.equal(pickMountain(H.mountains(nowMs), p, nowMs / 1000).name, 'Galzig', 'weder die Talstation noch die stillgelegte'); assert.equal(pickMountain({ sources: [] }, p, 0), null);
  assert.equal(pickMountain({ sources: H.mountains(nowMs).sources.map((x) => ({ ...x, height: x.height - 700 })) }, p, nowMs / 1000).height, 1700, 'zweite Wahl');
  assert.ok(Math.abs(windChill(-10, 30) - -19.5) < 0.1); assert.equal(windChill(null, 5), null); assert.equal(windChill(-5, 2), -5);
  const days = skiDays(parseBackup({ tz: 'Europe/Vienna', valley, peak, air: null }, p), nowMs / 1000);
  assert.equal(days[0].key, '2026-12-26'); assert.equal(days[0].fresh, null, 'Schnee vor dem Abruf ist unbekannt'); assert.ok(days.every((d) => d.level <= 2 && d.why[0] === 'Wind unbekannt'));
});

test('MET Norway: Stunden, grobe Schritte, Höchstwert, Symbole', () => {
  const nowMs = Date.parse('2026-12-25T14:20:00Z');
  assert.equal(new URL(metForecastUrl({ lat: 51.31271, lon: 9.47972 }, 170.4)).search, '?lat=51.313&lon=9.480&altitude=170'); assert.ok(!metForecastUrl({ lat: 1, lon: 2 }).includes('altitude'));
  const fc = parseMet(H.met(nowMs, 'https://x/?altitude=0'), { lat: 51.3, lon: 9.5 }, 'Europe/Berlin');
  assert.equal(currentWeather(fc, nowMs / 1000).temp, 15, 'beginnt der Dienst mit der nächsten Stunde, gilt diese'); assert.equal(fc.hours[0].wind, 7.2); assert.equal(fc.hours[0].gust, null);
  const days = buildDays(fc, nowMs / 1000); assert.ok(days.length >= 9); assert.equal(Math.round(days.reduce((s, d) => s + d.mm, 0)), 12); assert.ok(hourlyDays(days) >= 2 && hourlyDays(days) <= 3); assert.equal(hourlyDays([{ hours: [{}] }]), 7);
  const step = (i, temp, hi, lo) => ({ time: new Date(nowMs - 1200000 + i * 6 * 3600000).toISOString(), data: { instant: { details: { air_temperature: temp } }, next_6_hours: { summary: { symbol_code: 'rain' }, details: { air_temperature_max: hi, air_temperature_min: lo, precipitation_amount: 6 } } } });
  const h = parseMet({ properties: { timeseries: Array.from({ length: 30 }, (_, i) => step(i, 10, i === 1 ? 18 : 10, i === 2 ? 3 : 10)) } }, { lat: 0, lon: 0 }, 'Europe/Berlin').hours;
  assert.deepEqual([Math.max(...h.map((x) => x.temp)), Math.min(...h.map((x) => x.temp)), h[0].mm, h[0].coarse], [18, 3, 1, true]);
  assert.deepEqual(['clearsky_day', 'fair_night', 'partlycloudy_day', 'cloudy', 'fog', 'lightrain', 'heavyrainshowers_day', 'sleet', 'lightsnow', 'lightssnowshowersandthunder_day', 'lightssleetshowers_night', 'unbekannt', undefined].map(metCode), [0, 1, 2, 3, 45, 61, 82, 68, 71, 95, 68, null, null]);
  assert.throws(() => parseMet({}, { lat: 0, lon: 0 }, 'UTC'));
});

test('Umgebung: Orte wählen, bewerten, antworten', async () => {
  const load = async (n) => JSON.parse(readFileSync(new URL(`../data/towns/${n}.json`, import.meta.url)));
  const ulla = { name: 'Ulladulla', lat: -35.358, lon: 150.472 };
  for (const [scope, { km, max }] of Object.entries(SCOPES)) {
    const { cc, towns } = await pickTowns(ulla, scope, load);
    assert.ok(towns.length > 8 && towns.length <= max + 1, `${scope} ${towns.length}`); assert.ok(towns[0].own); assert.equal(new Set(towns.map((t) => t.id)).size, towns.length);
    if (km) assert.ok(towns.every((t) => distanceKm(ulla, t) <= km)); else { assert.equal(cc, 'AU'); assert.ok(['Sydney', 'Perth', 'Darwin'].every((n) => towns.some((t) => t.name === n))); }
  }
  const de = await pickTowns({ name: 'x', lat: 51.31, lon: 9.48 }, 'land', load); assert.equal(de.cc, 'DE'); assert.ok(['München', 'Köln', 'Hamburg'].every((n) => de.towns.some((t) => t.name === n)));
  const wide = (await pickTowns({ name: 'x', lat: 50.11, lon: 8.68 }, 'wide', load)).towns.map((t) => t.name); for (const n of ['Berlin', 'Paris', 'München', 'Prag']) assert.ok(wide.includes(n), `${n} fehlt: große Städte zuerst, auch über Feldgrenzen`);
  const fiji = await pickTowns({ name: 'x', lat: -16.8, lon: -179.99 }, 'region', load); assert.ok(fiji.towns.length === 3 && fiji.towns.every((t) => Math.abs(lonNear(t.lon, -179.99) + 179.99) < 3), 'über die Datumsgrenze');
  assert.equal((await pickTowns({ name: 'x', lat: 30, lon: -40 }, 'land', load)).towns.length, 1); assert.ok(spread([{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 0, lon: 9 }], 2).length === 2);
  assert.deepEqual([[1, 0], [0, 1], [-1, -1], [0, -1]].map(([y, x]) => wayTo({ lat: 0, lon: 0 }, { lat: y, lon: x })), ['nördlich', 'östlich', 'südwestlich', 'westlich']);
  assert.ok(Math.abs(distanceKm({ lat: 52.52, lon: 13.405 }, { lat: 48.137, lon: 11.575 }) - 504) < 3);
  const day = (o) => ({ sun: 10, light: 13, mm: 0, wet: 0, max: 24, gust: 20, storm: false, ...o });
  assert.equal(levelOf(score(day({}))), 2); assert.equal(levelOf(score(day({ sun: 0 }))), 1, 'trüb, aber trocken'); assert.equal(levelOf(score(day({ sun: 1, mm: 6, wet: 0.6 }))), 0); assert.equal(levelOf(score(day({ sun: 13, max: 41 }))), 1); assert.equal(levelOf(score(day({ storm: true }))), 1); assert.equal(levelOf(score(day({ sun: 13, storm: true }))), 1, 'Gewitter ist nie schön');
  assert.deepEqual([20, 44.4, 44.6, 64.4, 64.6, 110].map((gust) => levelOf(score(day({ sun: 13, gust })))), [2, 2, 1, 1, 0, 0], 'ab 45 km/h Böen nie schön, ab 65 schlecht'); assert.ok(score(day({ gust: 40 })) < score(day({ gust: 30 })) && score(day({ gust: 30 })) === score(day({ gust: 10 }))); assert.ok(score(day({ gust: 80 })) < score(day({ gust: 65 }))); assert.ok(score(day({ light: 0, gust: null })) >= 0);
  // Ganze Kette mit nachgestellter Antwort, 15:20 Uhr
  const nowMs = Date.parse('2026-12-25T14:20:00Z'); const now = nowMs / 1000;
  const sel = await pickTowns({ name: 'Kassel', lat: 51.31, lon: 9.48 }, 'region', load);
  const { json } = H.around(nowMs, aroundUrl(sel.towns)); json[5].hourly.temperature_2m.fill(null);
  const d = parseAround(shrinkAround(json, sel, now)); assert.equal(Object.keys(d.towns[0].days).length, 7); assert.equal(Object.keys(d.towns[5].days).length, 0); assert.equal(d.towns[0].days['2026-12-25'].t, sec('2026-12-25T14:00:00Z'), 'heute zählt ab der laufenden Stunde');
  assert.ok(JSON.stringify(d).length < 90000, String(JSON.stringify(d).length));
  const list = ranking(d, '2026-12-25', 'nice'); assert.equal(list.length, sel.towns.length - 1); assert.ok(list[0].lon < 9 && list.at(-1).lon > 10); assert.equal(answer(list, 'nice').kind, 'go');
  assert.equal(Math.round(ranking(d, '2026-12-25', 'warm')[0].d.max), Math.round(Math.max(...list.map((t) => t.d.max)))); // bei gleicher angezeigter Zahl gewinnt der schönere, dann der nähere Ort
  const T = (own, s, km) => ({ own, name: own ? 'x' : 'y', km, d: { ...day({}), score: s } });
  assert.equal(answer([T(false, 90, 20), T(true, 86, 0)], 'nice').kind, 'stay'); assert.equal(answer([T(false, 20, 20), T(true, 5, 0)], 'nice').kind, 'bad'); assert.equal(answer([T(false, 90, 20)], 'nice').own, null);
  assert.throws(() => shrinkAround(json.slice(1), sel, now)); assert.throws(() => parseAround({ towns: [] }));
});

test('Windzeichen am Symbol: drei Stufen ab 30, 45 und 65 km/h Böen, am Tag nur von 7 bis 20 Uhr', () => {
  const sign = (gust, code = 0) => ['i-breeze', 'i-gust', 'i-storm'].map((c, i) => (icon(code, true, '', gust).includes(c) ? i + 1 : 0)).join('');
  for (const code of [0, 3, 65, 95, 180, null]) assert.deepEqual([null, 29.4, 29.6, 44.4, 44.6, 64.4, 65, 187].map((g) => sign(g, code)), ['000', '000', '100', '100', '020', '020', '003', '003']);
  assert.deepEqual([29, 30, 45, 65, 90, 105, 120].map(gustText), ['', 'windig', 'starke Böen', 'Sturmböen', 'schwere Sturmböen', 'orkanartige Böen', 'Orkanböen']);
  assert.match(icon(0, true, '', 80), /aria-label="Klar, Sturmböen"/);
  const at = (gustAt) => { const now = sec('2026-12-24T23:00:00Z'); const hours = Array.from({ length: 24 }, (_, i) => ({ t: now + i * 3600, temp: 5, code: 0, mm: 0, prob: 0, gust: i === gustAt ? 80 : 20, isDay: true })); return buildDays({ tz: 'Europe/Berlin', hours }, now)[0]; };
  assert.equal(at(3).dayGust, 20, 'nachts zählt nicht'); assert.equal(at(3).gust, 80); assert.equal(at(12).dayGust, 80);
});

test('Fassung in app.js und sw.js stimmen überein', () => {
  const at = (f, re) => re.exec(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))[1];
  assert.equal(at('js/app.js', /const VERSION = (\d+);/), at('sw.js', /shell-v(\d+)'/));
});

test('Service Worker: alle Module sind vorgemerkt, und die Prüfsumme passt zum Inhalt', () => {
  const root = new URL('../', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const files = [...sw.slice(sw.indexOf('FILES = ['), sw.indexOf('];')).matchAll(/'(\.\/[^']*)'/g)].map((m) => m[1]);
  for (const f of readdirSync(new URL('js/', root))) assert.ok(files.includes(`./js/${f}`), `${f} fehlt in FILES`);
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync(new URL(f === './' ? 'index.html' : f, root)));
  assert.equal(/CONTENT = '([^']*)'/.exec(sw)[1], hash.digest('hex').slice(0, 12), 'CONTENT in sw.js anpassen');
});

test('Radar im Ausland: Schätzung folgt der Zugrichtung, von außen Kommendes ist unbekannt', () => {
  const n = 160;
  // Drei Schauer ziehen je Bild 6 Punkte nach Osten und 2 nach Süden
  const frame = (k) => { const values = new Uint16Array(n * n); for (const [cx, cy] of [[40, 50], [60, 90], [90, 40]]) for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) if (x * x + y * y <= 81) values[(cy + 2 * k + y) * n + cx + 6 * k + x] = 100 - x * x - y * y; return { t: k * 600, values }; };
  const frames = [0, 1, 2, 3].map(frame);
  const out = extrapolate(frames, n, n, 600);
  assert.deepEqual(out.map((f) => f.t - 1800), [600, 1200, 1800, 2400, 3000, 3600]);
  const hit = (a, b) => { let both = 0; let any = 0; for (let i = 0; i < a.length; i++) { if (a[i] && b[i]) both++; if (a[i] || b[i]) any++; } return both / any; };
  assert.ok(hit(out[2].values, frame(6).values) > 0.6, `${hit(out[2].values, frame(6).values)}`);
  assert.ok(hit(frames[3].values, frame(6).values) < 0.2, 'stehendes Bild wäre falsch');
  assert.equal(out[5].known[80 * n + 2], 0, 'am Westrand käme der Regen von außerhalb');
  assert.equal(out[5].known[80 * n + 120], 1);
  assert.equal(extrapolate(frames, n, n, 600, new Uint8Array(n * n))[0].known.includes(1), false, 'ohne Radar keine Aussage');
  assert.deepEqual(extrapolate(frames.slice(0, 1), n, n, 600), []);
});

// Nachgestellte Ortssuche mit gespeicherten Treffern zu "Eden" (01.01.2027): kennt wie der echte Dienst nur den Ortsnamen
const EDEN = JSON.parse(readFileSync(new URL('./eden.json', import.meta.url)));
const askFor = (list, log = []) => async (name, cc) => { log.push(`${name}${cc ? `/${cc}` : ''}`); return list.filter((r) => r.name.toLowerCase() === name.toLowerCase() && (!cc || r.country_code === cc)); };
const ULLADULLA = { lat: -35.358, lon: 150.472, country: 'Australien' };

test('Ortssuche: Eden in Australien mit und ohne Zusatz', async () => {
  const first = async (q, near) => { const r = (await findPlaces(q, askFor(EDEN), near))[0]; return r && `${r.country_code} ${r.latitude.toFixed(0)}`; };
  assert.equal(await first('Eden', ULLADULLA), 'AU -37', 'wer in Australien ist, meint meist das nahe');
  assert.equal(await first('Eden', { lat: 51, lon: 9, country: 'Deutschland' }), 'US 36');
  assert.equal(await first('Eden', null), 'US 36');
  for (const q of ['Eden Australien', 'eden australia', 'Eden, Australien', 'Eden NSW', 'Eden, NSW', 'Eden New South Wales', 'Eden NSW Australia', 'Australien Eden', 'Eden Aus', 'Eden, N.S.W.']) assert.equal(await first(q, null), 'AU -37', q);
  for (const q of ['Eden USA', 'Eden North Carolina', 'Eden, Vereinigte Staaten']) assert.equal(await first(q, ULLADULLA), 'US 36', q);
  assert.equal(await first('Eden Texas', ULLADULLA), 'US 31');
  assert.equal(await first('Eden Japan', null), undefined);
  assert.equal((await findPlaces('Eden', askFor(EDEN), null)).length, 10);
});

test('Ortssuche: sparsam, Ortsnamen mit Landesnamen und große Städte bleiben richtig', async () => {
  const log = []; await findPlaces('Eden', askFor(EDEN, log), null); assert.deepEqual(log, ['Eden']);
  log.length = 0; await findPlaces('Eden Australien', askFor(EDEN, log), null); assert.deepEqual(log, ['Eden Australien', 'Eden/AU']);
  log.length = 0; await findPlaces('Gibt es gar nicht hier', askFor(EDEN, log), null); assert.ok(log.length <= 3, log.join());
  const mv = [{ name: 'Mount Victoria', country_code: 'AU', country: 'Australien', latitude: -33.6, longitude: 150.3 }];
  assert.equal((await findPlaces('Mount Victoria', askFor(mv), null)).length, 1);
  const london = [{ name: 'London', country: 'Australien', latitude: -34, longitude: 151 }, { name: 'London', country: 'Vereinigtes Königreich', population: 8900000, latitude: 51.5, longitude: 0 }];
  assert.equal(rankPlaces(london, 'London', ULLADULLA)[0].latitude, 51.5);
  assert.equal(rankPlaces([{ name: 'B', latitude: 0, longitude: 0 }, { name: 'A', population: 9e6, latitude: 0, longitude: 0 }], '34117', null)[0].name, 'B', 'Postleitzahl: Reihenfolge des Dienstes');
  assert.deepEqual(['Kiel Deutschland', 'Kiel Germany'].map((q) => splitQuery(q)[0].cc), ['DE', 'DE']);
});

test('Temperaturkurve der Tagesliste: Maßstab, Lage im Tag, Lücken und Extremwerte', () => {
  const day = (temps, from = 0) => ({ key: 'x', min: Math.min(...temps), max: Math.max(...temps), hours: temps.map((temp, i) => ({ t: (from + i) * 3600, temp })) });
  const points = (svg) => /polyline points="([^"]+)"/.exec(svg)[1].split(' ').map((p) => p.split(',').map(Number));
  const [cold, warm] = [day([-28, -20, -25]), day([30, 40, 35])]; const scale = tempScale([cold, warm]);
  const all = [cold, warm].flatMap((d) => points(courseSvg(d, scale, 0, 86400))); assert.ok(all.every(([x, y]) => x >= 0 && x <= 60 && y >= 3 && y <= 21));
  assert.ok(points(courseSvg(warm, scale, 0, 86400))[0][1] < points(courseSvg(cold, scale, 0, 86400))[0][1], 'wärmer liegt höher');
  assert.equal(points(courseSvg(day([10, 11], 12), scale, 0, 86400))[0][0], 30, 'angebrochener Tag beginnt bei seiner Uhrzeit');
  assert.equal(points(courseSvg(day([10, 11], 24), scale, 0, 90000)).at(-1)[0], 60, 'Zeitumstellung: 25 Stunden');
  assert.deepEqual(tempScale([day([5, 5])]), { lo: 1, span: 8 }); assert.doesNotMatch(courseSvg(day([5, 5]), tempScale([day([5, 5])]), 0, 86400), /NaN/);
  const gap = day([1, 2, 3]); gap.hours[1].temp = null; assert.equal(points(courseSvg(gap, scale, 0, 86400)).length, 2);
  assert.equal(courseSvg({ key: 'x', hours: [] }, scale, 0, 86400), '');
  assert.equal(tempColor(99), tempColor(38)); assert.equal(tempColor(-50), tempColor(-15)); assert.match(tempColor(-4.5), /^rgb\(\d+ \d+ \d+\)$/);
});

test('Strandwetter: Antwort lesen, Binnenland, weit entferntes Meer, Lücken und Tageswerte', () => {
  const place = { lat: -35.36, lon: 150.47 }; const t0 = Date.parse('2026-12-31T13:00:00Z') / 1000; // Mitternacht in Sydney
  const json = (wave, extra = {}) => ({ latitude: -35.42, longitude: 150.5, hourly: { time: wave.map((_, i) => t0 + i * 3600), wave_height: wave, sea_surface_temperature: wave.map((v) => (v === null ? null : 21.4)) }, ...extra });
  const day = Array.from({ length: 24 }, (_, i) => (i < 7 || i >= 20 ? 9 : 1 + i / 10)); const hours = parseSea(json(day), place);
  assert.deepEqual(seaDay(hours, '2027-01-01', 'Australia/Sydney'), { lo: 1.7, hi: 2.9, temp: 21.4 }, 'nachts zählt nicht');
  assert.equal(seaDay(hours, '2027-01-02', 'Australia/Sydney'), null);
  assert.equal(seaNow(hours, t0 + 3599).t, t0); assert.equal(seaNow(hours, t0 - 1), null); assert.equal(seaNow(undefined, t0), null);
  assert.deepEqual(parseSea(json([null, null]), place), [], 'Binnenland'); assert.deepEqual(parseSea(json(day, { longitude: 150.9 }), place), [], 'Meer zu weit weg');
  assert.throws(() => parseSea({ error: true }, place)); assert.equal(hours[0].dir, null);
  const q = new URL(seaUrl(place)).searchParams; assert.equal(q.get('timeformat'), 'unixtime'); assert.ok(Number(q.get('forecast_days')) <= 14);
  // Link zu BeachSafe: nach Koordinaten direkt zum Strand, auch ohne Ortsnamen ("Mein Standort"), sonst zur Ortsseite
  const list = JSON.parse(readFileSync(new URL('../data/beaches-au.json', import.meta.url))); const to = (lat, lon, l = list) => { const x = beachLink({ lat, lon }, l); return [x.url.replace('https://beachsafe.org.au/', ''), x.name]; };
  const HYAMS = ['beach/nsw/shoalhaven/hyams-beach/hyams', 'Hyams Beach']; assert.deepEqual(to(-35.101, 150.692), HYAMS); assert.deepEqual(to(-35.1129, 150.6955), HYAMS, 'mitten am Strand');
  assert.deepEqual(to(-34.98, 138.511), ['sa/holdfast-bay/glenelg', 'Glenelg'], 'Strand ohne Lage: Ortsseite'); assert.deepEqual(to(-35.28, 149.13), ['', 'BeachSafe'], 'Canberra'); assert.deepEqual(to(-35.101, 150.692, null), ['', 'BeachSafe'], 'Liste lädt noch');
  for (const [state, areas] of Object.entries(list)) for (const [area, towns] of Object.entries(areas)) for (const [town, [, beaches]] of Object.entries(towns)) for (const x of [state, area, town, ...Object.keys(beaches)]) assert.match(x, /^[a-z0-9-]+$/);
  const html = (link) => beachHtml({ hours, weather: [], key: '2027-01-01', tz: 'Australia/Sydney', now: null, link });
  assert.ok(html({ url: 'https://beachsafe.org.au/nsw', name: 'X' }).includes('at-beach')); assert.ok(!html(null).includes('at-beach') && html(null).includes('offenes Meer'));
  assert.equal(atCoast({ km: 25, flat: true }, 10), true); assert.equal(atCoast({ km: 25, flat: true }, 200), false); assert.equal(atCoast(null, 5), false);
});

test('Strandquellen: nächste Boje, Pegel und US-Strände, nie geraten', () => {
  const now = sec('2026-12-25T14:30:00Z'); const ms = now * 1000; const hyams = { lat: -35.1, lon: 150.69 };
  const { buoy } = parseBuoys(H.buoys(ms), hyams); assert.equal(buoy.name, 'Batemans Bay'); assert.equal(buoy.wave, 1.56); assert.ok(Math.abs(buoy.km - 75) < 3);
  assert.deepEqual(parseBuoys(H.buoys(ms), { lat: -12, lon: 130 }), {}); assert.equal(freshBuoy({ buoy }, now).wave, 1.56); assert.equal(freshBuoy({ buoy }, now + 6 * 3600), null, 'veraltet');
  const { gauge } = parseGauge(H.gauges(ms), { lat: 54.907, lon: 8.303 }); assert.deepEqual([gauge.name, gauge.temp, Math.round(gauge.km)], ['Hörnum', 19.2, 17], 'Flüsse zählen nicht');
  assert.equal(freshGauge({ gauge }, now, 18).temp, 19.2); assert.equal(freshGauge({ gauge }, now, null).temp, 19.2); assert.equal(freshGauge({ gauge }, now, 5), null, 'defekter Fühler'); assert.equal(freshGauge({ gauge }, now + 4 * 3600, 18), null);
  const text = (x) => surfMetres(x)?.text; // Formulierungen aus echten Antworten vom 01.01.2027
  assert.equal(text('1 to 2 feet.'), '0,3 bis 0,6 m'); assert.equal(text('Around 4 feet.'), 'etwa 1,2 m'); assert.equal(text('1 foot or less.'), 'bis 0,3 m'); assert.equal(text('7 to 9 feet with sets to 12 feet.'), '2,1 bis 2,7 m, zeitweise 3,7 m');
  for (const x of ['N/A', null, '', 'Breaking waves of 3 feet']) assert.equal(surfMetres(x), null);
  const { beach } = parseNoaa(H.noaa('12/25/2026')); assert.deepEqual([beach.name, beach.rip, beach.day], ['Miami-Dade', 3, '2026-12-25'], 'der ungünstigere Abschnitt zählt');
  assert.ok(freshBeach({ beach }, now, 'America/New_York')); assert.equal(freshBeach({ beach }, now + 86400, 'America/New_York'), null);
  assert.deepEqual(parseNoaa({ features: [] }), {}); for (const f of [parseBuoys, parseGauge, parseNoaa]) assert.throws(() => f({ error: 1 }, hyams));
  assert.deepEqual([sourcesFor('AU'), sourcesFor('DE'), sourcesFor('US'), sourcesFor('FR')], [['buoy'], ['gauge'], ['noaa'], []]);
  const csp = readFileSync(new URL('../index.html', import.meta.url), 'utf8'); for (const s of Object.values(BEACH_SOURCES)) assert.ok(csp.includes(new URL(s.url({ lat: 54.9, lon: 8.3 }, now)).origin), s.label);
});

test('Orte als Link: hin und zurück gleich, ohne eigenen Standort, Fremdes wird geprüft', () => {
  const kassel = { id: 'g1', name: 'Kassel', region: 'Hessen, Deutschland', lat: 51.31, lon: 9.48, tz: 'Europe/Berlin', elev: 170, country: 'Deutschland', state: 'Hessen' };
  const ski = { id: 'g2', name: 'Sölden 🎿', region: 'Tirol, Österreich', lat: 46.97, lon: 11.01, ski: { name: 'Sölden', valley: 1350, peak: 3340, lat: 46.96, lon: 11, regions: ['07-22'] } };
  const code = encodePlaces([{ id: 'gps', name: 'Geheim', lat: 1, lon: 2, region: '' }, kassel, ski]);
  assert.match(code, /^[\w-]+$/); assert.equal(LINK.exec(`Schau mal: https://x.y/#/orte/${code} Gruß`)[1], code);
  assert.deepEqual(decodePlaces(code), [kassel, ski]);
  for (const bad of ['', 'x', code.slice(0, -9), encodePlaces([])]) assert.equal(decodePlaces(bad), null);
  const raw = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  assert.equal(decodePlaces(raw([['gps', 'A', 1, 2], ['"><b>', 'A', 1, 2], ['g1', '', 1, 2], ['g2', 'A', 91, 2], ['g3', 'A', '1', 2], null].filter(Boolean))), null);
  assert.deepEqual(decodePlaces(raw([['g1', 'A', 1, 2, 'Mars/Nord', 'hoch', 5, {}, 7, { valley: 'x', peak: 2 }], ['g1', 'doppelt', 1, 2]])), [{ id: 'g1', name: 'A', lat: 1, lon: 2, region: '' }]);
});

test('Ortsname für den eigenen Standort im Ausland', async () => {
  const load = async (f) => JSON.parse(readFileSync(new URL(`../data/towns/${f}.json`, import.meta.url), 'utf8'));
  const at = (lat, lon) => nearestTown({ lat, lon }, load);
  assert.equal(await at(-35.36, 150.47), 'Ulladulla'); assert.equal(await at(-34.78, 150.75), 'bei Berry');
  assert.equal(await at(-25.3, 133), null); assert.equal(await at(-45, -120), null); // Wüste und Ozean
});
