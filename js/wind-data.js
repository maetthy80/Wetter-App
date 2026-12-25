// Winddaten für die Karte: Raster über Deutschland oder um einen Ort im Ausland, Vorhersage von Open-Meteo.
// Jeder Rasterpunkt zählt beim Dienst als eigener Abruf (10.000 am Tag), deshalb ein grobes Raster.

export const HOURS_SHOWN = 48;
const RAD = Math.PI / 180;

/** Stufen in km/h. Ab 50, 65, 90 und 120 liegen auch die Warnschwellen des DWD für Böen. */
export const WIND_SCALE = [
  { from: 0, label: '0', rgb: [108, 150, 200] }, { from: 20, label: '20', rgb: [62, 160, 178] }, { from: 30, label: '30', rgb: [66, 170, 108] },
  { from: 40, label: '40', rgb: [214, 186, 52] }, { from: 50, label: '50', rgb: [238, 142, 38] }, { from: 65, label: '65', rgb: [216, 64, 42] },
  { from: 90, label: '90', rgb: [172, 26, 108] }, { from: 120, label: '120', rgb: [84, 22, 130] }];
/** Farbe je halbem km/h, dazwischen fließend. Bytefolge ABGR ohne Deckkraft */
const LUT = Uint32Array.from({ length: 2 * WIND_SCALE.at(-1).from + 1 }, (_, k) => {
  const v = k / 2;
  const i = Math.min(WIND_SCALE.length - 2, WIND_SCALE.findLastIndex((s) => s.from <= v));
  const [a, b] = [WIND_SCALE[i], WIND_SCALE[i + 1]];
  const [r, g, bl] = a.rgb.map((c, n) => Math.round(c + (b.rgb[n] - c) * (v - a.from) / (b.from - a.from)));
  return (bl << 16) | (g << 8) | r;
});
/** Farbe mit Deckkraft 0 bis 255. Fehlende Werte bleiben durchsichtig */
export function windColor(v, alpha = 255) {
  return Number.isNaN(v) ? 0 : ((alpha << 24) | LUT[Math.max(0, Math.min(LUT.length - 1, Math.round(v * 2)))]) >>> 0;
}

const mercator = (lat) => Math.asinh(Math.tan(lat * RAD)) / (2 * Math.PI); // Anteil am Erdumfang auf der Karte
const box = { south: 47.27, west: 5.86, north: 55.06, east: 15.05 }; // Deutschland
/** Festes Raster für alle Orte in Deutschland: So gilt eine Abfrage für alle zusammen */
export const GERMANY = { id: 'de', lat: 51.31, lon: 10.45, cols: 11, rows: 15, km: 68, box };
const AROUND = { cols: 7, rows: 7, km: 45 }; // im Ausland rund um den Ort

/** Gebiet der Windkarte zum Ort. Dient auch als Schlüssel für den Zwischenspeicher. */
export const windArea = ({ lat, lon }) => (lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east ? GERMANY : { lat, lon, ...AROUND });

/** Rasterpunkte zeilenweise von Nordwest nach Südost, gleichmäßig auf der Mercator-Karte */
export function windGrid({ lat, lon, cols, rows, km }) {
  const mid = Math.max(-80, Math.min(80, lat));
  const step = km / (40075 * Math.cos(mid * RAD));
  const y0 = mercator(mid);
  const latAt = (row) => Math.atan(Math.sinh(2 * Math.PI * (y0 - (row - (rows - 1) / 2) * step))) / RAD;
  const lonAt = (col) => lon + (col - (cols - 1) / 2) * step * 360;
  const points = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) points.push({ lat: latAt(r), lon: lonAt(c) });
  return { points, step, cols, rows, bounds: { north: latAt(0), south: latAt(rows - 1), west: lonAt(0), east: lonAt(cols - 1) } };
}

/** Lage eines Ortes zwischen den Rasterpunkten: vier Nachbarn [Index, Gewicht] */
export function neighbours({ step, cols, rows, bounds }, { lat, lon }) {
  const gx = Math.max(0, Math.min(cols - 1, (lon - bounds.west) / 360 / step));
  const gy = Math.max(0, Math.min(rows - 1, (mercator(bounds.north) - mercator(lat)) / step));
  const c = Math.min(cols - 2, Math.floor(gx)); const r = Math.min(rows - 2, Math.floor(gy));
  const [fx, fy, k] = [gx - c, gy - r, r * cols + c];
  return [[k, (1 - fx) * (1 - fy)], [k + 1, fx * (1 - fy)], [k + cols, (1 - fx) * fy], [k + cols + 1, fx * fy]].filter(([, w]) => w > 1e-6);
}

export function windUrl(area) {
  const { points } = windGrid(area);
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(3)).join(),
    longitude: points.map((p) => ((((p.lon + 180) % 360) + 360) % 360 - 180).toFixed(3)).join(),
    hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    timeformat: 'unixtime',
    forecast_hours: HOURS_SHOWN + 2, // ab der laufenden Stunde; eine Stunde mehr, weil Böen für die vergangene Stunde gelten
    cell_selection: 'nearest', // sonst bekämen Punkte auf dem Meer den Wind vom Land
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Ergebnis: je Stunde speed, gust und die Richtung, in die der Wind weht, als Vektor (u nach Ost, v nach Nord) */
export function parseWind(json, { cols, rows }) {
  const n = cols * rows;
  const times = json?.[0]?.hourly?.time;
  if (!Array.isArray(json) || json.length !== n || !Array.isArray(times) || times.length < 2 || typeof times[0] !== 'number'
    || json.some((p) => p?.hourly?.time?.[0] !== times[0] || p.hourly.time.length !== times.length || !Array.isArray(p.hourly.wind_speed_10m))) {
    throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  }
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const frames = [];
  for (let i = 0; i < times.length - 1; i++) {
    const f = { t: times[i], speed: new Float32Array(n), gust: new Float32Array(n), u: new Float32Array(n), v: new Float32Array(n) };
    json.forEach(({ hourly: h }, k) => {
      const to = (num(h.wind_direction_10m?.[i]) + 180) * RAD;
      f.speed[k] = num(h.wind_speed_10m[i]);
      f.gust[k] = num(h.wind_gusts_10m?.[i + 1]);
      f.u[k] = Math.sin(to) * (f.speed[k] + 0.1);
      f.v[k] = Math.cos(to) * (f.speed[k] + 0.1);
    });
    frames.push(f);
  }
  if (frames.every((f) => f.speed.every(Number.isNaN))) throw new Error('Der Vorhersagedienst liefert keine Windwerte');
  return { frames };
}

export const mixValue = (a, b, f) => (f === 0 ? a : a + (b - a) * f);

/** Stelle g zwischen n Rasterpunkten: vier Rasterpunkte und deren Gewichte (Catmull-Rom, trifft die Rasterwerte genau) */
function weights(g, n) {
  const c = Math.max(0, Math.min(n - 2, Math.floor(g))); const t = g - c;
  const w = [(-t + 2 * t * t - t ** 3) / 2, (2 - 5 * t * t + 3 * t ** 3) / 2, (t + 4 * t * t - 3 * t ** 3) / 2, (t ** 3 - t * t) / 2];
  // Am Rand fehlt ein Nachbar: gerade weiterführen
  if (c === 0) { w[1] += 2 * w[0]; w[2] -= w[0]; w[0] = 0; }
  if (c === n - 2) { w[2] += 2 * w[3]; w[1] -= w[3]; w[3] = 0; }
  return { at: w.map((_, i) => Math.max(0, Math.min(n - 1, c - 1 + i))), w };
}
function spline(size, n) {
  const all = Array.from({ length: size }, (_, p) => weights((p + 0.5) * (n - 1) / size, n));
  return { at: Int32Array.from(all.flatMap((e) => e.at)), w: Float32Array.from(all.flatMap((e) => e.w)) };
}

/** Rasterpunkte [Index, Gewicht] für die Stelle gx, gy: ergibt denselben Wert wie die Farbfläche dort */
export function blend(gx, gy, { cols, rows }) {
  const X = weights(gx, cols); const Y = weights(gy, rows);
  return Y.w.flatMap((wy, r) => X.w.map((wx, c) => [Y.at[r] * cols + X.at[c], wx * wy])).filter(([, w]) => Math.abs(w) > 1e-9);
}

/** Lage der Stelle gx, gy auf der Erde */
export const gridPoint = ({ bounds, step }, gx, gy) => ({ lat: Math.atan(Math.sinh(2 * Math.PI * (mercator(bounds.north) - gy * step))) / RAD, lon: bounds.west + gx * step * 360 });

const FINEST = 0.25; // Rasterfelder: dichter wäre vorgetäuschte Genauigkeit
/** Stellen für die Zahlen, versetzt oder gerade angeordnet, damit der Abstand bei jedem Zoom ähnlich bleibt.
 *  cell: Bildpunkte je Rasterfeld, gap: Mindestabstand, view: Ausschnitt { x0, y0, x1, y1 } in Rasterfeldern */
export function labelSpots({ cols, rows }, cell, gap, { x0, y0, x1, y1 }) {
  let s = FINEST; let odd = false;
  while (cell * s * (odd ? Math.SQRT2 : 1) < gap) { if (odd) s *= 2; odd = !odd; }
  const spots = [];
  const from = (v) => Math.ceil(Math.max(0.75, v) / s); const to = (v, n) => Math.floor(Math.min(n - 1.75, v) / s); // nicht am auslaufenden Rand
  for (let r = from(y0); r <= to(y1, rows); r++) for (let c = from(x0); c <= to(x1, cols); c++) if (!odd || (r + c) % 2 === 0) spots.push([c * s, r * s]);
  return spots;
}

/** Malt die Farbfläche: weich zwischen den Rasterpunkten, linear zwischen den Stunden a und b, zum Rand hin auslaufend */
export function windPainter(width, height, { cols, rows }) {
  const X = spline(width, cols); const Y = spline(height, rows);
  const edge = (p, size, n) => Math.min(1, Math.min(p + 0.5, size - p - 0.5) * (n - 1) / size / 0.7); // Breite des Auslaufs in Rasterfeldern
  const soft = (e) => e * e * (3 - 2 * e);
  const alpha = Uint8Array.from({ length: width * height }, (_, i) => Math.round(255 * soft(edge(i % width, width, cols)) * soft(edge(Math.floor(i / width), height, rows))));
  const line = new Float32Array(cols);
  return (pixels, a, b, f) => {
    for (let y = 0; y < height; y++) {
      const [r0, r1, r2, r3] = Y.at.subarray(y * 4, y * 4 + 4); const [w0, w1, w2, w3] = Y.w.subarray(y * 4, y * 4 + 4);
      for (let c = 0; c < cols; c++) {
        const at = (r) => mixValue(a[r * cols + c], b[r * cols + c], f);
        line[c] = at(r0) * w0 + at(r1) * w1 + at(r2) * w2 + at(r3) * w3;
      }
      for (let x = 0; x < width; x++) {
        const i = x * 4; const p = y * width + x;
        pixels[p] = windColor(line[X.at[i]] * X.w[i] + line[X.at[i + 1]] * X.w[i + 1] + line[X.at[i + 2]] * X.w[i + 2] + line[X.at[i + 3]] * X.w[i + 3], alpha[p]);
      }
    }
  };
}
