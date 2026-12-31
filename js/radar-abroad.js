// Regenradar außerhalb der Reichweite der DWD-Radare: Bilder von RainViewer (weltweit, letzte 2 Stunden, alle 10 Minuten).
// Die Farben werden in Regenmengen zurückgerechnet, damit Farbskala, Animation und "Am Ort" wie beim DWD-Radar funktionieren.

import { extrapolate } from './radar-forecast.js';

export const RAINVIEWER_INDEX = 'https://api.rainviewer.com/public/weather-maps.json';
const HOST = 'https://tilecache.rainviewer.com';
const ZOOM = 6; // mit 512er-Kacheln etwa 1 km je Bildpunkt, feiner gibt es die Bilder nicht
const TILE = 512;
const WORLD = TILE * 2 ** ZOOM;
const EARTH_KM = 40075.017;
const RADIUS_KM = 100;
const RAD = Math.PI / 180;

// Standorte der 17 DWD-Radare. Außerhalb ihrer Reichweite meldet das DWD-Raster 0, das sähe wie "trocken" aus.
const DWD_SITES = [[53.564, 6.748], [54.004, 10.047], [51.125, 13.769], [49.541, 12.403], [51.406, 6.967], [47.874, 8.004], [51.311, 8.802], [52.46, 9.695], [48.175, 12.102],
  [48.042, 10.219], [50.5, 11.135], [50.11, 6.548], [49.985, 8.713], [52.649, 13.858], [54.176, 12.058], [48.585, 9.783], [52.16, 11.176]];
const DWD_REACH_KM = 160; // gemessen am 25.12.2026: Regen bis etwa 175 km, bis 160 km ohne Einbruch

export function hasDwdRadar({ lat, lon }) {
  return DWD_SITES.some(([a, o]) => 12742 * Math.asin(Math.hypot(Math.sin((lat - a) * RAD / 2), Math.sqrt(Math.cos(lat * RAD) * Math.cos(a * RAD)) * Math.sin((lon - o) * RAD / 2))) <= DWD_REACH_KM);
}

// Farbschema "Universal Blue" von RainViewer: deckende Farben für 15, 16, 17 … dBZ. Schwächere Echos (beige) sind meist kein Regen.
const COLORS = ('88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 '
  + 'ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 '
  + 'ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff ffffff').split(' ').map((c) => parseInt(c, 16));
const FIRST_DBZ = 15;
/** Radarecho in Regen nach Marshall und Palmer, in der Einheit des DWD-Radars (0,01 mm je 5 Minuten) */
const amount = (dbz) => Math.round((10 ** (dbz / 10) / 200) ** (1 / 1.6) / 0.12);
const known = new Map(COLORS.map((c, i) => [c, amount(FIRST_DBZ + i)]));
known.set(0x00ff00, amount(75));

/** Regenmenge zu einer Bildfarbe, null bei unbekannter Farbe */
export function rainOf(r, g, b, a) {
  if (a < 250) return 0;
  return known.get((r << 16) | (g << 8) | b) ?? null;
}

/** Quadratischer Ausschnitt um den Ort in Bildpunkten der Weltkarte und die nötigen Kacheln */
export function cropFor({ lat, lon }) {
  const cx = ((lon + 180) / 360) * WORLD;
  const cy = (0.5 - Math.asinh(Math.tan(lat * RAD)) / (2 * Math.PI)) * WORLD;
  const half = Math.min(240, Math.round((RADIUS_KM * WORLD) / (EARTH_KM * Math.cos(lat * RAD))));
  const x0 = Math.floor(cx) - half;
  const y0 = Math.max(0, Math.min(WORLD - 2 * half - 1, Math.floor(cy) - half));
  const n = 2 * half + 1;
  const tiles = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + n - 1) / TILE); ty++) for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + n - 1) / TILE); tx++) {
    tiles.push({ x: ((tx % 2 ** ZOOM) + 2 ** ZOOM) % 2 ** ZOOM, y: ty, dx: tx * TILE - x0, dy: ty * TILE - y0 });
  }
  const lonAt = (x) => (x / WORLD) * 360 - 180;
  const latAt = (y) => Math.atan(Math.sinh(2 * Math.PI * (0.5 - y / WORLD))) / RAD;
  return { x0, y0, n, tiles, here: (Math.floor(cy) - y0) * n + half, bounds: { west: lonAt(x0), east: lonAt(x0 + n), north: latAt(y0), south: latAt(y0 + n) } };
}

async function picture(url) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' }); } catch { throw new Error('Die Radarbilder sind nicht erreichbar'); }
  if (res.status === 429) throw Object.assign(new Error('Das Abfragelimit des Dienstes ist erreicht'), { kind: 'limit' });
  if (!res.ok) throw new Error(`Der Dienst meldet einen Fehler (${res.status})`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** Setzt den Ausschnitt aus Kacheln zusammen und liefert seine Bildpunkte (RGBA) */
async function pixels(crop, path) {
  const images = await Promise.all(crop.tiles.map((t) => picture(path(t))));
  const canvas = Object.assign(document.createElement('canvas'), { width: crop.n, height: crop.n });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  images.forEach((img, i) => { ctx.drawImage(img, crop.tiles[i].dx, crop.tiles[i].dy); img.close(); });
  return ctx.getImageData(0, 0, crop.n, crop.n).data;
}

function decode(data) {
  const values = new Uint16Array(data.length / 4);
  let unknown = 0; let wet = 0;
  for (let i = 0; i < values.length; i++) {
    const v = rainOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]);
    if (v === null) unknown++; else values[i] = v;
    if (v !== 0) wet++;
  }
  // Ändert der Anbieter seine Farben, lieber nichts zeigen als etwas Falsches
  if (unknown > 20 && unknown > wet * 0.05) throw new Error('Die Radarbilder haben unbekannte Farben');
  return values;
}

/** Nachschlagetabelle wie buildLookup für das DWD-Raster. Bildpunkte ohne Radar haben den Index -1. */
export function lookupFor({ n, bounds }, covered) {
  const width = n * Math.max(1, Math.round(400 / n)); // ganze Bildpunkte je Rasterfeld: gleichmäßig und schnell genug für die Animation
  const size = width * width;
  const [index, col, row] = [new Int32Array(size), new Float32Array(size), new Float32Array(size)];
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    col[i] = ((x + 0.5) * n) / width - 0.5;
    row[i] = ((y + 0.5) * n) / width - 0.5;
    const k = Math.round(row[i]) * n + Math.round(col[i]);
    index[i] = covered[k] ? k : -1;
  }
  return { bounds, width, height: width, index, col, row };
}

// Bereits geladene Bilder: Bei jeder Aktualisierung kommt so nur das neueste dazu
let cache = { key: '', frames: new Map(), covered: null };

export async function parseRainviewer(json, place) {
  const list = json?.radar?.past?.filter((f) => typeof f?.time === 'number' && /^\/v2\/radar\/\w+$/.test(f.path));
  if (!list?.length) throw new Error('Unerwartete Antwort des Radardienstes');
  const crop = cropFor(place);
  const key = `${crop.x0},${crop.y0},${crop.n}`;
  if (cache.key !== key) cache = { key, frames: new Map(), covered: null };
  const mine = cache; // ein Ortswechsel während des Ladens darf nichts vermischen
  if (!mine.covered) {
    const data = await pixels(crop, (t) => `${HOST}/v2/coverage/0/${TILE}/${ZOOM}/${t.x}/${t.y}/0/0_0.png`); // durchsichtig = Radar vorhanden
    mine.covered = Uint8Array.from({ length: crop.n ** 2 }, (_, i) => (data[i * 4 + 3] < 128 ? 1 : 0));
  }
  if (!mine.covered.includes(1)) throw Object.assign(new Error('Für diesen Ort gibt es kein Radar in der Nähe'), { kind: 'uncovered' });
  const results = await Promise.allSettled(list.map(async (f) => {
    const id = `${f.time}${f.path}`;
    if (!mine.frames.has(id)) mine.frames.set(id, decode(await pixels(crop, (t) => `${HOST}${f.path}/${TILE}/${ZOOM}/${t.x}/${t.y}/2/0_0.png`)));
    return { t: f.time, forecast: false, values: mine.frames.get(id) };
  }));
  const current = new Set(list.map((f) => `${f.time}${f.path}`));
  for (const id of mine.frames.keys()) if (!current.has(id)) mine.frames.delete(id);
  // Fehlt mittendrin ein Bild, zählen nur die lückenlosen Bilder danach
  const frames = [];
  for (const r of results) if (r.status === 'fulfilled') frames.push(r.value); else if (r !== results.at(-1)) frames.length = 0;
  if (!frames.length) throw results.find((r) => r.status === 'rejected').reason;
  const id = `${frames.length} ${frames.at(-1).t}`;
  if (mine.ahead?.id !== id) mine.ahead = { id, frames: extrapolate(frames, crop.n, crop.n, 600, mine.covered) }; // nur bei neuen Bildern rechnen
  return { abroad: true, base: frames.at(-1).t, step: 600, frames: [...frames, ...mine.ahead.frames], crop, covered: mine.covered };
}
