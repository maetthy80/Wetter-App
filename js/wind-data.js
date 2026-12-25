// Winddaten für die Karte: Raster über Deutschland oder um einen Ort im Ausland, Vorhersage von Open-Meteo.
// Jeder Rasterpunkt zählt beim Dienst als eigener Abruf (10.000 am Tag), deshalb ein grobes Raster.

export const HOURS_SHOWN = 48;
const RAD = Math.PI / 180;

/** Stufen in km/h. Ab 50, 65, 90 und 120 liegen auch die Warnschwellen des DWD für Böen. */
export const WIND_SCALE = [
  { from: 0, label: '0', rgb: [205, 228, 240] }, { from: 20, label: '20', rgb: [142, 210, 190] }, { from: 30, label: '30', rgb: [84, 178, 110] },
  { from: 40, label: '40', rgb: [240, 222, 80] }, { from: 50, label: '50', rgb: [245, 160, 40] }, { from: 65, label: '65', rgb: [222, 70, 40] },
  { from: 90, label: '90', rgb: [175, 25, 105] }, { from: 120, label: '120', rgb: [85, 20, 130] }];
const colors = WIND_SCALE.map(({ rgb: [r, g, b] }) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0); // Bytefolge ABGR
export function windColor(v) {
  if (Number.isNaN(v)) return 0;
  let i = colors.length - 1;
  while (i > 0 && v < WIND_SCALE[i].from) i--;
  return colors[i];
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
/** Drehwinkel des Pfeils in Grad (0 = nach Norden), auch zwischen zwei Stunden */
export const heading = (a, b, k, f) => Math.atan2(mixValue(a.u[k], b.u[k], f), mixValue(a.v[k], b.v[k], f)) / RAD;

/** Färbt width × height Bildpunkte: linear zwischen den Rasterpunkten und zwischen den Stunden a und b */
export function paintWind(pixels, width, height, { cols, rows }, a, b, f) {
  for (let y = 0; y < height; y++) {
    const gy = (y + 0.5) * (rows - 1) / height; const r = Math.min(rows - 2, Math.floor(gy)); const fy = gy - r;
    for (let x = 0; x < width; x++) {
      const gx = (x + 0.5) * (cols - 1) / width; const c = Math.min(cols - 2, Math.floor(gx)); const fx = gx - c;
      const k = r * cols + c;
      const at = (i) => mixValue(a[i], b[i], f);
      pixels[y * width + x] = windColor((at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fy) + (at(k + cols) * (1 - fx) + at(k + cols + 1) * fx) * fy);
    }
  }
}
