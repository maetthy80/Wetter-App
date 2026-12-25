// Winddaten für die Karte: kleines Raster um den Ort, Vorhersage von Open-Meteo.
// Jeder Rasterpunkt zählt beim Dienst als eigener Abruf, deshalb nur 7 × 7 Punkte.

export const GRID = 7;
export const HOURS_SHOWN = 48;
export const STEP_KM = 45; // so passt das ganze Raster auf ein Handy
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

/** Rasterpunkte zeilenweise von Nordwest nach Südost, gleichmäßig auf der Mercator-Karte. Die Mitte ist der Ort. */
export function windGrid({ lat, lon }) {
  const mid = Math.max(-80, Math.min(80, lat));
  const step = STEP_KM / (40075 * Math.cos(mid * RAD)); // Anteil am Erdumfang auf der Karte
  const y0 = Math.asinh(Math.tan(mid * RAD)) / (2 * Math.PI);
  const latAt = (row) => Math.atan(Math.sinh(2 * Math.PI * (y0 - row * step))) / RAD;
  const lonAt = (col) => lon + col * step * 360;
  const half = (GRID - 1) / 2;
  const points = [];
  for (let r = -half; r <= half; r++) for (let c = -half; c <= half; c++) points.push({ lat: latAt(r), lon: lonAt(c) });
  return { points, step, bounds: { north: latAt(-half), south: latAt(half), west: lonAt(-half), east: lonAt(half) } };
}

export function windUrl(place) {
  const { points } = windGrid(place);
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
export function parseWind(json) {
  const n = GRID * GRID;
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

/** Färbt size × size Bildpunkte: linear zwischen den Rasterpunkten und zwischen den Stunden a und b */
export function paintWind(pixels, size, a, b, f) {
  const scale = (GRID - 1) / size;
  for (let y = 0; y < size; y++) {
    const gy = (y + 0.5) * scale; const r = Math.min(GRID - 2, Math.floor(gy)); const fy = gy - r;
    for (let x = 0; x < size; x++) {
      const gx = (x + 0.5) * scale; const c = Math.min(GRID - 2, Math.floor(gx)); const fx = gx - c;
      const k = r * GRID + c;
      const at = (i) => mixValue(a[i], b[i], f);
      pixels[y * size + x] = windColor((at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fy) + (at(k + GRID) * (1 - fx) + at(k + GRID + 1) * fx) * fy);
    }
  }
}
