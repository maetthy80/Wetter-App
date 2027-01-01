// Kleine Temperaturkurve eines Tages für die Tagesliste: links 0 Uhr, rechts 24 Uhr, alle Tage im selben Maßstab.
const SCALE = [[-15, [110, 80, 200]], [0, [60, 120, 220]], [10, [60, 175, 200]], [18, [110, 190, 90]], [24, [245, 190, 50]], [30, [240, 120, 40]], [38, [205, 40, 50]]];
const W = 60; const H = 24;

/** Farbe einer Temperatur: blau kalt, grün mild, orange warm, rot heiß */
export function tempColor(t) {
  const v = Math.min(SCALE.at(-1)[0], Math.max(SCALE[0][0], t));
  const i = Math.max(1, SCALE.findIndex(([x]) => x >= v));
  const [[a, from], [b, to]] = [SCALE[i - 1], SCALE[i]];
  return `rgb(${from.map((c, k) => Math.round(c + (to[k] - c) * (v - a) / (b - a))).join(' ')})`;
}

/** Gemeinsamer Maßstab aller Tage. Bei kaum Unterschied mindestens 8 Grad, sonst sähe ein gleichmäßiger Tag bewegt aus */
export function tempScale(days) {
  const all = days.flatMap((d) => [d.min, d.max]).filter((v) => v !== null);
  const lo = Math.min(...all); const hi = Math.max(...all);
  const extra = Math.max(0, 8 - (hi - lo)) / 2;
  return { lo: lo - extra, span: hi - lo + 2 * extra };
}

/** start, end: Tagesanfang und Tagesende, damit angebrochene Tage und die Zeitumstellung richtig liegen */
export function courseSvg({ key, hours }, { lo, span }, start, end) {
  const list = hours.filter((h) => h.temp !== null);
  if (list.length < 2) return '';
  const x = (t) => +((t - start) / (end - start) * W).toFixed(1);
  const line = list.map((h) => `${x(h.t)},${(H - 3 - (h.temp - lo) / span * (H - 6)).toFixed(1)}`).join(' ');
  const id = `course-${key}`;
  return `<svg class="course" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="${W}">${
    list.map((h) => `<stop offset="${(x(h.t) / W).toFixed(3)}" stop-color="${tempColor(h.temp)}"/>`).join('')}</linearGradient></defs><polygon points="${x(list[0].t)},${H} ${line} ${x(list.at(-1).t)},${H}" fill="url(#${id})"/><polyline points="${line}" stroke="url(#${id})"/></svg>`;
}
