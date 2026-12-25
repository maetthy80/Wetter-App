// Sonne und Mond, auf dem Gerät berechnet nach J. Meeus, "Astronomical Algorithms" (gekürzte Reihen).
// Zeiten sind Unix-Sekunden. Auf- und Untergang: Oberrand am freien Horizont, übliche Strahlenbrechung.

const RAD = Math.PI / 180;
const { sin, cos, atan2, asin } = Math;
const mod = (v, n) => ((v % n) + n) % n;
const sind = (d) => sin(d * RAD);
const cosd = (d) => cos(d * RAD);
/** Julianische Jahrhunderte seit J2000, 70 s Ausgleich zwischen Erddrehung und gleichmäßiger Zeit */
const century = (t) => ((t + 70) / 86400 + 2440587.5 - 2451545) / 36525;

function sunEcliptic(T) {
  const M = 357.52911 + 35999.05029 * T;
  const C = (1.914602 - 0.004817 * T) * sind(M) + 0.019993 * sind(2 * M) + 0.000289 * sind(3 * M);
  const omega = 125.04 - 1934.136 * T;
  return { lon: 280.46646 + 36000.76983 * T + C - 0.00569 - 0.00478 * sind(omega), lat: 0, dist: 149600000 };
}

// Koeffizient, Vielfache von D, M, M', F
const LON = [[6.288774, 0, 0, 1, 0], [1.274027, 2, 0, -1, 0], [0.658314, 2, 0, 0, 0], [0.213618, 0, 0, 2, 0], [-0.185116, 0, 1, 0, 0], [-0.114332, 0, 0, 0, 2],
  [0.058793, 2, 0, -2, 0], [0.057066, 2, -1, -1, 0], [0.053322, 2, 0, 1, 0], [0.045758, 2, -1, 0, 0], [-0.040923, 0, 1, -1, 0], [-0.03472, 1, 0, 0, 0],
  [-0.030383, 0, 1, 1, 0], [0.015327, 2, 0, 0, -2], [-0.012528, 0, 0, 1, 2], [0.01098, 0, 0, 1, -2], [0.010675, 4, 0, -1, 0], [0.010034, 0, 0, 3, 0],
  [0.008548, 4, 0, -2, 0], [-0.007888, 2, 1, -1, 0], [-0.006766, 2, 1, 0, 0], [-0.005163, 1, 0, -1, 0], [0.004987, 1, 1, 0, 0], [0.004036, 2, -1, 1, 0]];
const LAT = [[5.128122, 0, 0, 0, 1], [0.280602, 0, 0, 1, 1], [0.277693, 0, 0, 1, -1], [0.173237, 2, 0, 0, -1], [0.055413, 2, 0, -1, 1], [0.046271, 2, 0, -1, -1],
  [0.032573, 2, 0, 0, 1], [0.017198, 0, 0, 2, 1], [0.009266, 2, 0, 1, -1], [0.008822, 0, 0, 2, -1], [0.008216, 2, -1, 0, -1], [0.004324, 2, 0, -2, -1], [0.0042, 2, 0, 1, 1]];
const DIST = [[-20905.355, 0, 0, 1, 0], [-3699.111, 2, 0, -1, 0], [-2955.968, 2, 0, 0, 0], [-569.925, 0, 0, 2, 0], [48.888, 0, 1, 0, 0], [246.158, 2, 0, -2, 0],
  [-152.138, 2, -1, -1, 0], [-170.733, 2, 0, 1, 0], [-204.586, 2, -1, 0, 0], [-129.62, 0, 1, -1, 0], [108.743, 1, 0, 0, 0], [104.755, 0, 1, 1, 0]];

function moonEcliptic(T) {
  const D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T;
  const Mm = 134.9633964 + 477198.8675055 * T;
  const F = 93.272095 + 483202.0175233 * T;
  const sum = (rows, fn) => rows.reduce((s, [k, d, m, mm, f]) => s + k * fn(d * D + m * M + mm * Mm + f * F), 0);
  return { lon: 218.3164477 + 481267.88123421 * T + sum(LON, sind) - 0.00478 * sind(125.04 - 1934.136 * T), lat: sum(LAT, sind), dist: 385000.56 + sum(DIST, cosd) };
}

/** Höhe und Himmelsrichtung (0 = Nord, 90 = Ost) in Grad, vom Erdmittelpunkt aus gesehen */
function horizontal({ lon, lat, dist }, t, place) {
  const T = century(t);
  const eps = 23.439291 - 0.0130042 * T + 0.00256 * cosd(125.04 - 1934.136 * T);
  const x = cosd(lat) * cosd(lon);
  const y = cosd(lat) * sind(lon) * cosd(eps) - sind(lat) * sind(eps);
  const z = cosd(lat) * sind(lon) * sind(eps) + sind(lat) * cosd(eps);
  const ra = atan2(y, x) / RAD;
  const dec = asin(z);
  const sidereal = 280.46061837 + 360.98564736629 * (t / 86400 + 2440587.5 - 2451545);
  const H = (sidereal + place.lon - ra) * RAD;
  const phi = place.lat * RAD;
  return {
    alt: asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H)) / RAD,
    az: mod(atan2(-cos(dec) * sin(H), sin(dec) * cos(phi) - cos(dec) * cos(H) * sin(phi)) / RAD, 360),
    dist,
  };
}

export const sunPosition = (t, place) => horizontal(sunEcliptic(century(t)), t, place);
export const moonPosition = (t, place) => horizontal(moonEcliptic(century(t)), t, place);

const SUN_RISE = -0.833;
const sunHeight = (t, place) => sunPosition(t, place).alt - SUN_RISE;
const moonHeight = (t, place) => {
  const p = moonPosition(t, place);
  const parallax = asin(6378.14 / p.dist) / RAD;
  return p.alt - (0.7275 * parallax - 0.5667);
};

/** Nullstelle zwischen a und b auf die Sekunde genau */
function solve(fn, a, b) {
  const up = fn(b) > 0;
  while (b - a > 0.5) { const m = (a + b) / 2; if (fn(m) > 0 === up) b = m; else a = m; }
  return (a + b) / 2;
}

/** Auf- und Untergang zwischen start und end. Fehlt einer, ist er null; "always" sagt dann, ob das Gestirn durchgehend zu sehen ist. */
function events(fn, start, end) {
  const out = { rise: null, set: null, always: null };
  let last = fn(start);
  const first = last;
  for (let a = start; a < end; a += 300) {
    const b = Math.min(a + 300, end);
    const v = fn(b);
    if (last <= 0 && v > 0) out.rise ??= solve(fn, a, b);
    if (last > 0 && v <= 0) out.set ??= solve(fn, a, b);
    last = v;
  }
  if (out.rise === null && out.set === null) out.always = first > 0;
  return out;
}

/** Sonne an einem Tag: Aufgang, Untergang, Höchststand und Tageslänge in Sekunden */
export function sunDay(start, end, place) {
  const ev = events((t) => sunHeight(t, place), start, end);
  const alt = (t) => sunPosition(t, place).alt;
  let noon = start;
  for (let t = start; t < end; t += 600) if (alt(t) > alt(noon)) noon = t;
  for (let step = 300; step > 1; step /= 2) for (const t of [noon - step, noon + step]) if (t >= start && t < end && alt(t) > alt(noon)) noon = t;
  let length = null;
  if (ev.always !== null) length = ev.always ? end - start : 0;
  else if (ev.rise !== null && ev.set !== null && ev.set > ev.rise) length = ev.set - ev.rise;
  return { ...ev, noon, noonAlt: alt(noon), length };
}

export const moonDay = (start, end, place) => events((t) => moonHeight(t, place), start, end);

/** Phasenwinkel: 0 Neumond, 90 erstes Viertel, 180 Vollmond, 270 letztes Viertel */
const phaseAngle = (t) => { const T = century(t); return mod(moonEcliptic(T).lon - sunEcliptic(T).lon, 360); };

/** Beleuchteter Anteil 0 bis 1 */
export function moonLight(t) {
  const T = century(t);
  const m = moonEcliptic(T);
  const s = sunEcliptic(T);
  const psi = Math.acos(cosd(m.lat) * cosd(m.lon - s.lon));
  const i = atan2(s.dist * sin(psi), m.dist - s.dist * cos(psi));
  return (1 + cos(i)) / 2;
}

/** Nächster Zeitpunkt nach t mit dem gewünschten Phasenwinkel */
export function nextPhase(t, angle) {
  const diff = (x) => mod(phaseAngle(x) - angle + 180, 360) - 180;
  let last = diff(t);
  for (let a = t; a < t + 31 * 86400; a += 21600) {
    const v = diff(a + 21600);
    if (last < 0 && v >= 0 && v - last < 90) return solve(diff, a, a + 21600);
    last = v;
  }
  return null;
}

const MAIN = [['Neumond', 0], ['Erstes Viertel (Halbmond)', 90], ['Vollmond', 180], ['Letztes Viertel (Halbmond)', 270]];
const BETWEEN = ['Zunehmende Sichel', 'Zunehmender Mond', 'Abnehmender Mond', 'Abnehmende Sichel'];

/** Name der Phase am Tag. Hauptphasen heißen nur an dem Kalendertag so, an dem sie eintreten. */
export function moonPhase(t, start, end) {
  for (const [name, angle] of MAIN) { const p = nextPhase(start, angle); if (p !== null && p < end) return { name, at: p, waxing: phaseAngle(t) < 180, light: moonLight(t) }; }
  const angle = phaseAngle(t);
  return { name: BETWEEN[Math.floor(angle / 90)], at: null, waxing: angle < 180, light: moonLight(t) };
}
