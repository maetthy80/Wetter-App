// Umrechnung zwischen Radarraster (polarstereografisch, 1 km) und Kartenprojektion (Web-Mercator).
// Parameter laut Bright-Sky-Doku: +proj=stere +lat_0=90 +lat_ts=60 +lon_0=10 +a=6378137
// +b=6356752.3142451802 +x_0=543196.83521776402 +y_0=3622588.8619310018

const A = 6378137;
const B = 6356752.3142451802;
const E = Math.sqrt(1 - (B * B) / (A * A));
const X0 = 543196.83521776402;
const Y0 = 3622588.8619310018;
const RAD = Math.PI / 180;

const tsfn = (phi) => {
  const es = E * Math.sin(phi);
  return Math.tan(Math.PI / 4 - phi / 2) / ((1 - es) / (1 + es)) ** (E / 2);
};
const SCALE = (() => {
  const phi = 60 * RAD;
  return (A * Math.cos(phi)) / Math.sqrt(1 - (E * Math.sin(phi)) ** 2) / tsfn(phi);
})();

/** Position im Gesamtraster. Ganze Zahlen liegen in der Pixelmitte, row 0 ist Norden. */
export function toGrid(lat, lon) {
  const rho = SCALE * tsfn(lat * RAD);
  const lam = (lon - 10) * RAD;
  return { col: (rho * Math.sin(lam) + X0) / 1000, row: (rho * Math.cos(lam) - Y0) / 1000 };
}

/** Umkehrung von toGrid. */
export function fromGrid(col, row) {
  const x = col * 1000 - X0;
  const y = row * 1000 + Y0;
  const ts = Math.hypot(x, y) / SCALE;
  let phi = Math.PI / 2 - 2 * Math.atan(ts);
  for (let i = 0; i < 8; i++) {
    const es = E * Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(ts * ((1 - es) / (1 + es)) ** (E / 2));
  }
  return { lat: phi / RAD, lon: 10 + Math.atan2(x, y) / RAD };
}

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const mercLat = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD;

/** Rand des Datenausschnitts als Linienzug [lat, lon]; bbox = [oben, links, unten, rechts], inklusive. */
export function outline([top, left, bottom, right], steps = 16) {
  const [t, l, b, r] = [top - 0.5, left - 0.5, bottom + 0.5, right + 0.5];
  const pts = [];
  const edge = (c0, r0, c1, r1) => {
    for (let i = 0; i < steps; i++) {
      const p = fromGrid(c0 + ((c1 - c0) * i) / steps, r0 + ((r1 - r0) * i) / steps);
      pts.push([p.lat, p.lon]);
    }
  };
  edge(l, t, r, t); edge(r, t, r, b); edge(r, b, l, b); edge(l, b, l, t);
  return pts;
}

/**
 * Nachschlagetabelle: Für jedes Pixel eines Mercator-Bildes der Index im Radarausschnitt, -1 = keine Daten.
 * Einmal je Abfrage berechnet und dann für alle Zeitschritte benutzt.
 */
export function buildLookup(bbox, width = 512) {
  const [top, left, bottom, right] = bbox;
  const w = right - left + 1;
  const h = bottom - top + 1;
  const pts = outline(bbox);
  const lats = pts.map((p) => p[0]);
  const lons = pts.map((p) => p[1]);
  const bounds = { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lons), east: Math.max(...lons) };
  const yN = mercY(bounds.north);
  const yS = mercY(bounds.south);
  const height = Math.max(1, Math.round((width * (yN - yS)) / ((bounds.east - bounds.west) * RAD)));
  const index = new Int32Array(width * height).fill(-1);
  const col = new Float32Array(width * height); // genaue Lage im Ausschnitt, für die Animation
  const row = new Float32Array(width * height);
  for (let py = 0; py < height; py++) {
    const lat = mercLat(yN - ((py + 0.5) / height) * (yN - yS));
    for (let px = 0; px < width; px++) {
      const g = toGrid(lat, bounds.west + ((px + 0.5) / width) * (bounds.east - bounds.west));
      const c = Math.round(g.col) - left;
      const r = Math.round(g.row) - top;
      const i = py * width + px;
      col[i] = g.col - left;
      row[i] = g.row - top;
      if (c >= 0 && c < w && r >= 0 && r < h) index[i] = r * w + c;
    }
  }
  return { bounds, width, height, index, col, row };
}
