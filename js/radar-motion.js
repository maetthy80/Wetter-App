// Flüssige Radaranimation: Zugrichtung des Regens zwischen zwei Bildern schätzen und Zwischenbilder berechnen.
// Nur für die laufende Animation. Im Stand zeigt die App immer das unveränderte Radarbild.
import { levelColor, levelOf } from './radar-data.js';

const BLOCK = 25; // Kantenlänge der Suchblöcke in km
const REACH = 10; // größte Verschiebung je 5 Minuten in Rasterpunkten (etwa km), entspricht 120 km/h
const TILE = 8; export { TILE as MOTION_TILE }; // so fein wird das Bewegungsfeld beim Zeichnen aufgelöst

/** Bewegungsfeld von a nach b (Raster w x h) in Rasterpunkten je Bildschritt. step: Abstand der Bilder in Sekunden */
export function estimateMotion(a, b, w, h, step = 300) {
  const reach = Math.round((REACH * step) / 300);
  const caution = 0.004 * (REACH / reach) ** 2;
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
        return count < 40 ? Infinity : (sum / count) * (1 + caution * (dx * dx + dy * dy)); // im Zweifel die kleinere Bewegung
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
      for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx += 2) {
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

/** Mittelt ein Bewegungsfeld mit seinen Nachbarn in der Zeit, damit der Zug nicht von Bild zu Bild springt. */
export function smoothInTime(fields, i) {
  const mid = fields[i];
  const out = { vx: new Float32Array(mid.vx.length), vy: new Float32Array(mid.vx.length) };
  let total = 0;
  for (const [k, g] of [[-2, 1], [-1, 2], [0, 3], [1, 2], [2, 1]]) {
    const f = fields[i + k];
    if (!f) continue;
    total += g;
    for (let t = 0; t < out.vx.length; t++) { out.vx[t] += f.vx[t] * g; out.vy[t] += f.vy[t] * g; }
  }
  for (let t = 0; t < out.vx.length; t++) { out.vx[t] /= total; out.vy[t] /= total; }
  return out;
}

const LEVELS = levelColor.length;

/** Zeichnet Zwischenbilder in das Kartenbild. Muss schnell sein: läuft auf dem Handy viele Male pro Sekunde. */
export class Tween {
  constructor(lookup, w, h) {
    this.w = w; this.h = h;
    this.tw = Math.ceil(w / TILE); this.th = Math.ceil(h / TILE);
    // Bildpunkte nach Kacheln sortiert: Innerhalb einer Kachel ist die Verschiebung gleich, trockene Kacheln entfallen ganz
    const { index } = lookup;
    const tileOf = (i) => { const c = index[i] % w; return Math.floor((index[i] - c) / w / TILE) * this.tw + Math.floor(c / TILE); };
    const start = this.start = new Uint32Array(this.tw * this.th + 1);
    for (let i = 0; i < index.length; i++) if (index[i] >= 0) start[tileOf(i) + 1]++;
    for (let t = 1; t < start.length; t++) start[t] += start[t - 1];
    const next = start.slice();
    const n = start[start.length - 1];
    this.pixel = new Uint32Array(n);
    this.col = new Int32Array(n); this.row = new Int32Array(n); // in 1/256 km, plus halbe Zelle zum Runden
    for (let i = 0; i < index.length; i++) {
      if (index[i] < 0) continue;
      const k = next[tileOf(i)]++;
      this.pixel[k] = i;
      this.col[k] = Math.round(lookup.col[i] * 256) + 128;
      this.row[k] = Math.round(lookup.row[i] * 256) + 128;
    }
    this.mixed = new Uint32Array(LEVELS ** 4); // Mischfarben des aktuellen Zwischenbilds
    this.stamp = new Uint32Array(LEVELS ** 4);
    this.round = 0;
    this.prepared = new WeakMap();
  }

  /** Farbstufen eines Radarbilds und welche Kacheln überhaupt Regen enthalten, einmal je Bild */
  prepare(values) {
    let p = this.prepared.get(values);
    if (!p) {
      const { w, tw, th } = this;
      p = { level: new Uint8Array(values.length), wet: new Uint8Array(tw * th) };
      for (let i = 0; i < values.length; i++) {
        const l = p.level[i] = levelOf[values[i]];
        if (l) { const c = i % w; p.wet[(((i - c) / w) >> 3) * tw + (c >> 3)] = 1; }
      }
      this.prepared.set(values, p);
    }
    return p;
  }

  /** Enthält das um (dx, dy) verschobene Umfeld der Kachel Regen? */
  isWet(wet, tx, ty, dx, dy) {
    const { tw, th } = this;
    const x0 = Math.max(0, ((tx * TILE * 256 + dx - 256) >> 8) >> 3); const x1 = Math.min(tw - 1, (((tx + 1) * TILE * 256 + dx + 256) >> 8) >> 3);
    const y0 = Math.max(0, ((ty * TILE * 256 + dy - 256) >> 8) >> 3); const y1 = Math.min(th - 1, (((ty + 1) * TILE * 256 + dy + 256) >> 8) >> 3);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (wet[y * tw + x]) return true;
    return false;
  }

  /**
   * Zeichnet den Zeitpunkt zwischen b (f = 0) und c (f = 1). a und d sind die Bilder davor und danach.
   * Die vier Bilder werden entlang der Zugrichtung verschoben und mit einer B-Spline gemischt. Anders als
   * beim Überblenden von zwei Bildern gibt es so keinen Knick alle 5 Minuten, und Flackern wird gedämpft.
   */
  draw(target, a, b, c, d, field, f) {
    const { w, h, tw, th, start, pixel, col, row, mixed, stamp } = this;
    const [A, B, C, D] = [a, b, c, d].map((v) => this.prepare(v));
    const [la, lb, lc, ld] = [A.level, B.level, C.level, D.level];
    const ga = (1 - f) ** 3 / 6; const gd = f ** 3 / 6;
    const gb = (3 * f ** 3 - 6 * f ** 2 + 4) / 6; const gc = 1 - ga - gb - gd;
    const round = ++this.round;
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      const t = ty * tw + tx;
      const k0 = start[t]; const k1 = start[t + 1];
      const vx = field.vx[t] * 256; const vy = field.vy[t] * 256;
      const ax = Math.round(-(1 + f) * vx); const ay = Math.round(-(1 + f) * vy);
      const bx = Math.round(-f * vx); const by = Math.round(-f * vy);
      const cx = Math.round((1 - f) * vx); const cy = Math.round((1 - f) * vy);
      const dx = Math.round((2 - f) * vx); const dy = Math.round((2 - f) * vy);
      if (!this.isWet(A.wet, tx, ty, ax, ay) && !this.isWet(B.wet, tx, ty, bx, by)
        && !this.isWet(C.wet, tx, ty, cx, cy) && !this.isWet(D.wet, tx, ty, dx, dy)) {
        for (let k = k0; k < k1; k++) target[pixel[k]] = 0;
        continue;
      }
      for (let k = k0; k < k1; k++) {
        const x = col[k]; const y = row[k];
        let i = (x + bx) >> 8; let j = (y + by) >> 8;
        let pb = i >= 0 && i < w && j >= 0 && j < h ? lb[j * w + i] : -1;
        i = (x + cx) >> 8; j = (y + cy) >> 8;
        let pc = i >= 0 && i < w && j >= 0 && j < h ? lc[j * w + i] : -1;
        // Rand: Was von außen hereinzieht, kennt nur eines der Bilder
        if (pb < 0) pb = pc < 0 ? 0 : pc;
        if (pc < 0) pc = pb;
        i = (x + ax) >> 8; j = (y + ay) >> 8;
        const pa = i >= 0 && i < w && j >= 0 && j < h ? la[j * w + i] : pb;
        i = (x + dx) >> 8; j = (y + dy) >> 8;
        const pd = i >= 0 && i < w && j >= 0 && j < h ? ld[j * w + i] : pc;
        const key = ((pa * LEVELS + pb) * LEVELS + pc) * LEVELS + pd;
        if (stamp[key] !== round) { stamp[key] = round; mixed[key] = mix(pa, pb, pc, pd, ga, gb, gc, gd); }
        target[pixel[k]] = mixed[key];
      }
    }
  }
}

function mix(a, b, c, d, ga, gb, gc, gd) {
  if (a === b && b === c && c === d) return levelColor[a];
  const parts = [[levelColor[a], ga], [levelColor[b], gb], [levelColor[c], gc], [levelColor[d], gd]].map(([p, g]) => [p, (p >>> 24) * g]);
  const alpha = parts.reduce((s, [, g]) => s + g, 0);
  if (alpha < 1) return 0;
  const channel = (sh) => Math.round(parts.reduce((s, [p, g]) => s + ((p >>> sh) & 255) * g, 0) / alpha);
  return ((Math.round(alpha) << 24) | (channel(16) << 16) | (channel(8) << 8) | channel(0)) >>> 0;
}
