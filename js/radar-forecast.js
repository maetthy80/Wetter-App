// Eigene Kurzvorhersage fürs Ausland: Dort liefert kein freier Dienst eine. Die App schiebt das letzte Radarbild entlang der gemessenen Zugrichtung weiter.
// Neu entstehende oder sich auflösende Schauer kann das nicht vorhersehen, deshalb höchstens eine Stunde und immer als Schätzung kennzeichnen.
import { MOTION_TILE as TILE, estimateMotion } from './radar-motion.js';

export const AHEAD = 3600;
const PAIRS = 3; // so viele Bildpaare bestimmen die Zugrichtung, das jüngste zählt am meisten

const LOCAL = 0.5; // Anteil der örtlichen Abweichung vom gemeinsamen Zug, verglichen am 31.12.2026 an drei Wetterlagen

/** Mittlere Bewegung der letzten Bilder in Rasterpunkten je Bildschritt */
function recentMotion(frames, w, h, step) {
  const last = frames.slice(-PAIRS - 1);
  let out = null; let total = 0;
  for (let i = 0; i + 1 < last.length; i++) {
    const f = estimateMotion(last[i].values, last[i + 1].values, w, h, step);
    const g = i + 1;
    out ??= { vx: new Float32Array(f.vx.length), vy: new Float32Array(f.vx.length) };
    for (let t = 0; t < f.vx.length; t++) { out.vx[t] += f.vx[t] * g; out.vy[t] += f.vy[t] * g; }
    total += g;
  }
  for (let t = 0; t < out.vx.length; t++) { out.vx[t] /= total; out.vy[t] /= total; }
  // Über eine Stunde würden örtliche Unterschiede die Schauer auseinanderziehen, deshalb zählt vor allem der gemeinsame Zug aller Regengebiete
  const tw = Math.ceil(w / TILE);
  const { values } = last.at(-1);
  let mx = 0; let my = 0; let wet = 0;
  for (let i = 0; i < values.length; i++) if (values[i]) {
    const x = i % w; const t = Math.floor((i - x) / w / TILE) * tw + Math.floor(x / TILE);
    mx += out.vx[t]; my += out.vy[t]; wet++;
  }
  if (wet) { mx /= wet; my /= wet; }
  for (let t = 0; t < out.vx.length; t++) {
    out.vx[t] = mx + (out.vx[t] - mx) * LOCAL;
    out.vy[t] = my + (out.vy[t] - my) * LOCAL;
  }
  return out;
}

/**
 * Bilder für die nächste Stunde. known = 0: Der Regen dort käme von außerhalb des Ausschnitts oder aus einem
 * Gebiet ohne Radar, darüber lässt sich nichts sagen.
 */
export function extrapolate(frames, w, h, step, covered = null) {
  if (frames.length < 2) return [];
  const { vx, vy } = recentMotion(frames, w, h, step);
  const tw = Math.ceil(w / TILE); const th = Math.ceil(h / TILE);
  const base = frames.at(-1);
  const n = w * h;
  // Herkunft jedes Rasterpunkts, Schritt für Schritt gegen die Zugrichtung verfolgt
  const px = new Float32Array(n); const py = new Float32Array(n);
  for (let i = 0; i < n; i++) { px[i] = i % w; py[i] = Math.floor(i / w); }
  const out = [];
  for (let k = 1; k * step <= AHEAD; k++) {
    const values = new Uint16Array(n); const known = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const t = Math.min(th - 1, Math.max(0, Math.floor(py[i] / TILE))) * tw + Math.min(tw - 1, Math.max(0, Math.floor(px[i] / TILE)));
      px[i] -= vx[t]; py[i] -= vy[t];
      const x = Math.round(px[i]); const y = Math.round(py[i]);
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      const from = y * w + x;
      if (covered && !covered[from]) continue;
      known[i] = 1; values[i] = base.values[from];
    }
    out.push({ t: base.t + k * step, forecast: true, values, known });
  }
  return out;
}
