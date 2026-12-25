// Flüssige Radaranimation: Zugrichtung des Regens zwischen zwei Bildern schätzen und Zwischenbilder berechnen.
// Nur für die laufende Animation. Im Stand zeigt die App immer das unveränderte Radarbild.
import { palette } from './radar-data.js';

const BLOCK = 25; // Kantenlänge der Suchblöcke in km
const REACH = 10; // größte Verschiebung je 5 Minuten in km, entspricht 120 km/h
const TILE = 8; // so fein wird das Bewegungsfeld beim Zeichnen aufgelöst

/** Bewegungsfeld von a nach b (Raster w x h) in Kilometern je Bildschritt. */
export function estimateMotion(a, b, w, h) {
  const n = w * h;
  const la = new Uint8Array(n);
  const lb = new Uint8Array(n);
  for (let i = 0; i < n; i++) { // logarithmisch, damit einzelne Starkregenzellen nicht alles bestimmen
    if (a[i]) la[i] = 24 * Math.log2(1 + Math.min(a[i], 1000));
    if (b[i]) lb[i] = 24 * Math.log2(1 + Math.min(b[i], 1000));
  }
  const nx = Math.max(1, Math.round(w / BLOCK));
  const ny = Math.max(1, Math.round(h / BLOCK));
  const vx = new Float32Array(nx * ny);
  const vy = new Float32Array(nx * ny);
  const weight = new Float32Array(nx * ny);
  const costs = [];
  const half = Math.ceil(BLOCK * 0.6);
  for (let by = 0; by < ny; by++) {
    for (let bx = 0; bx < nx; bx++) {
      const cx = Math.round(((bx + 0.5) * w) / nx);
      const cy = Math.round(((by + 0.5) * h) / ny);
      const x0 = Math.max(0, cx - half); const x1 = Math.min(w, cx + half);
      const y0 = Math.max(0, cy - half); const y1 = Math.min(h, cy + half);
      const cost = (dx, dy) => {
        let sum = 0; let count = 0;
        for (let y = y0; y < y1; y += 2) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let x = x0; x < x1; x += 2) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            sum += Math.abs(la[y * w + x] - lb[yy * w + xx]); count++;
          }
        }
        return count < 40 ? Infinity : (sum / count) * (1 + 0.004 * (dx * dx + dy * dy)); // im Zweifel die kleinere Bewegung
      };
      let wetA = 0; let wetB = 0;
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
        if (la[y * w + x]) wetA++;
        if (lb[y * w + x]) wetB++;
      }
      // Regen, der erst entsteht oder sich auflöst, ist keine Bewegung
      const still = wetA < 8 || wetB < 8 ? 0 : cost(0, 0);
      costs[by * nx + bx] = { cost, still };
      if (!still || still === Infinity) continue; // trocken, unverändert oder zu wenig Daten
      let best = still; let mx = 0; let my = 0;
      for (let dy = -REACH; dy <= REACH; dy += 2) for (let dx = -REACH; dx <= REACH; dx += 2) {
        const c = cost(dx, dy);
        if (c < best) { best = c; mx = dx; my = dy; }
      }
      const [sx, sy] = [mx, my];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const c = cost(sx + dx, sy + dy);
        if (c < best) { best = c; mx = sx + dx; my = sy + dy; }
      }
      const i = by * nx + bx;
      vx[i] = mx; vy[i] = my;
      weight[i] = 0.02 + (1 - best / still) * Math.min(still, 30); // eindeutige Treffer zählen mehr
    }
  }
  // Glätten: Nachbarblöcke ziehen ähnlich, Blöcke ohne Regen übernehmen die mittlere Bewegung
  let gx = 0; let gy = 0; let gw = 1e-6;
  for (let i = 0; i < weight.length; i++) { gx += vx[i] * weight[i]; gy += vy[i] * weight[i]; gw += weight[i]; }
  gx /= gw; gy /= gw;
  const sxs = new Float32Array(nx * ny);
  const sys = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    let X = gx * 0.5; let Y = gy * 0.5; let W = 0.5;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      if (x + k < 0 || x + k >= nx || y + j < 0 || y + j >= ny) continue;
      const i = (y + j) * nx + x + k;
      const g = weight[i] * (j || k ? 0.5 : 1);
      X += vx[i] * g; Y += vy[i] * g; W += g;
    }
    sxs[y * nx + x] = X / W; sys[y * nx + x] = Y / W;
  }
  // Gegenprobe: Wo die geglättete Bewegung nicht klar besser passt als Stillstand, bleibt der Regen stehen
  for (let i = 0; i < sxs.length; i++) {
    const { cost, still } = costs[i];
    if (!still || still === Infinity) continue;
    const gain = 1 - cost(Math.round(sxs[i]), Math.round(sys[i])) / still;
    const keep = Math.min(1, Math.max(0, gain / 0.1));
    sxs[i] *= keep; sys[i] *= keep;
  }
  // Auf feine Kacheln übertragen, damit keine Kanten zwischen den Blöcken sichtbar werden
  const tw = Math.ceil(w / TILE); const th = Math.ceil(h / TILE);
  const field = { vx: new Float32Array(tw * th), vy: new Float32Array(tw * th) };
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    const fx = Math.min(nx - 1, Math.max(0, ((tx + 0.5) * TILE * nx) / w - 0.5));
    const fy = Math.min(ny - 1, Math.max(0, ((ty + 0.5) * TILE * ny) / h - 0.5));
    const ix = Math.min(nx - 1, Math.floor(fx)); const iy = Math.min(ny - 1, Math.floor(fy));
    const jx = Math.min(nx - 1, ix + 1); const jy = Math.min(ny - 1, iy + 1);
    const px = fx - ix; const py = fy - iy;
    const mix = (s) => (s[iy * nx + ix] * (1 - px) + s[iy * nx + jx] * px) * (1 - py) + (s[jy * nx + ix] * (1 - px) + s[jy * nx + jx] * px) * py;
    field.vx[ty * tw + tx] = mix(sxs); field.vy[ty * tw + tx] = mix(sys);
  }
  return field;
}

/** Zeichnet Zwischenbilder in das Kartenbild. */
export class Tween {
  constructor(lookup, w, h) {
    this.w = w; this.h = h;
    this.tw = Math.ceil(w / TILE);
    const size = this.tw * Math.ceil(h / TILE);
    this.shift = [0, 1, 2, 3].map(() => new Float32Array(size));
    // Nur Bildpunkte mit Daten, mit ihrer genauen Lage im Raster
    let n = 0;
    for (let i = 0; i < lookup.index.length; i++) if (lookup.index[i] >= 0) n++;
    this.pixel = new Uint32Array(n); this.tile = new Uint16Array(n);
    this.col = new Float32Array(n); this.row = new Float32Array(n);
    for (let i = 0, k = 0; i < lookup.index.length; i++) {
      if (lookup.index[i] < 0) continue;
      this.pixel[k] = i; this.col[k] = lookup.col[i]; this.row[k] = lookup.row[i];
      const c = lookup.index[i] % w; const r = (lookup.index[i] - c) / w;
      this.tile[k++] = Math.floor(r / TILE) * this.tw + Math.floor(c / TILE);
    }
  }

  /** f = 0 entspricht Bild a, f = 1 Bild b */
  draw(target, a, b, field, f) {
    const { w, h, pixel, tile, col, row } = this;
    const [ax, ay, bx, by] = this.shift;
    for (let t = 0; t < ax.length; t++) { // + 64.5: runden und dabei negative Werte vermeiden
      ax[t] = 64.5 - f * field.vx[t]; ay[t] = 64.5 - f * field.vy[t];
      bx[t] = 64.5 + (1 - f) * field.vx[t]; by[t] = 64.5 + (1 - f) * field.vy[t];
    }
    const fb = Math.round(f * 256); const fa = 256 - fb;
    for (let k = 0; k < pixel.length; k++) {
      const t = tile[k]; const x = col[k]; const y = row[k];
      const cax = ((x + ax[t]) | 0) - 64; const cay = ((y + ay[t]) | 0) - 64;
      const cbx = ((x + bx[t]) | 0) - 64; const cby = ((y + by[t]) | 0) - 64;
      const inA = cax >= 0 && cax < w && cay >= 0 && cay < h;
      const inB = cbx >= 0 && cbx < w && cby >= 0 && cby < h;
      let pa = inA ? palette[a[cay * w + cax]] : 0;
      let pb = inB ? palette[b[cby * w + cbx]] : 0;
      if (!inA) pa = pb; else if (!inB) pb = pa; // Rand: zieht von außen herein, nur ein Bild kennt den Wert
      if (pa === pb) { target[pixel[k]] = pa; continue; }
      const wa = (pa >>> 24) * fa; const wb = (pb >>> 24) * fb; const s = wa + wb;
      if (!s) { target[pixel[k]] = 0; continue; }
      target[pixel[k]] = ((s >>> 8) << 24)
        | ((((pa >>> 16 & 255) * wa + (pb >>> 16 & 255) * wb) / s) << 16)
        | ((((pa >>> 8 & 255) * wa + (pb >>> 8 & 255) * wb) / s) << 8)
        | (((pa & 255) * wa + (pb & 255) * wb) / s);
    }
  }
}
