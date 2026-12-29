// Skiwetter: Tal und Berg getrennt, Neuschnee, Nullgradgrenze und eine Einschätzung je Tag. Daten von Open-Meteo.
import { distanceKm } from './tides.js';
import { DEFAULT_TZ, addDays, dayKey, isValidTz, startOfDay, time } from './time.js';

export const SKI_DAYS = 7;
export const [OPEN, CLOSE] = [9, 16]; // Uhrzeit, in der Lifte üblicherweise fahren
const LEVELS = [900, 850, 800, 700, 600]; // Luftschichten in hPa, etwa 1.000 bis 4.200 m
const IN_CLOUD = 90; // % Luftfeuchte in Gipfelhöhe. Die Wolkenangabe je Luftschicht blieb selbst bei starkem Schneefall unter 70 % (echte Daten vom 29.12.2026)
const CM_PER_MM = 0.7; // Umrechnung wie bei Open-Meteo, eher vorsichtig
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Wetter für die Mitte des Skigebiets, wenn eins gewählt ist, sonst für den Ort */
export const spot = ({ lat, lon, ski }) => [ski?.lat ?? lat, ski?.lon ?? lon];
export const skiKey = (p) => `${spot(p)},${p.ski?.valley},${p.ski?.peak}`;

/** Skigebiete in der Nähe, nächste zuerst */
export function nearAreas(areas, place, limit = 20) {
  return areas.map((a) => { const mid = distanceKm(a, place); return { ...a, mid, km: Math.max(0, mid - a.r), slopes: a.km }; })
    .filter((a) => a.km <= limit).sort((a, b) => Math.round(a.km) - Math.round(b.km) || a.mid - b.mid).slice(0, 6);
}
/** Gewähltes Gebiet, wie es am Ort gespeichert wird */
export const areaToSki = (a) => ({ name: a.n, valley: a.v, peak: a.p, lat: a.lat, lon: a.lon, regions: a.a, ...(a.x && { abroad: true }) });

/** Höhen prüfen. Ergebnis { valley, peak } oder ein Text, was nicht stimmt */
export function checkHeights(valley, peak) {
  const [v, p] = [valley, peak].map((x) => (String(x ?? '').trim() === '' ? NaN : Math.round(Number(x))));
  if (![v, p].every(Number.isFinite)) return 'Bitte beide Höhen in Metern eingeben.';
  if (v < 0 || p > 4000) return 'Bitte Höhen zwischen 0 und 4000 m eingeben.';
  if (p < v + 50) return 'Der Berg muss höher liegen als das Tal.';
  return { valley: v, peak: p };
}

/** Ein Abruf für beide Höhen: Open-Meteo rechnet die Temperatur auf die angegebene Höhe um, den Wind nicht. */
export function skiUrl(p) {
  const { ski } = p;
  const [lat, lon] = spot(p);
  const layers = LEVELS.flatMap((l) => ['wind_speed', 'relative_humidity', 'geopotential_height'].map((v) => `${v}_${l}hPa`));
  return `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: `${lat},${lat}`, longitude: `${lon},${lon}`, elevation: `${ski.valley},${ski.peak}`,
    hourly: ['temperature_2m', 'apparent_temperature', 'precipitation', 'weather_code', 'is_day', 'sunshine_duration', 'wind_speed_10m', 'wind_gusts_10m', 'freezing_level_height', ...layers].join(),
    timezone: 'auto', timeformat: 'unixtime', past_days: 1, forecast_days: SKI_DAYS + 1 })}`;
}

/** Anteil des Niederschlags, der als Schnee fällt: bis 0,5° ganz, ab 2° nichts */
export const snowShare = (temp) => (temp === null ? null : Math.max(0, Math.min(1, (2 - temp) / 1.5)));

/** Niederschlag in Schnee (cm) und Regen (mm) aufteilen */
export function snowOf(mm, temp) {
  const share = snowShare(temp);
  return { share, snow: mm === null || share === null ? null : mm * share * CM_PER_MM, rain: mm === null || share === null ? null : mm * (1 - share) };
}

/** Wert in einer Höhe aus den Luftschichten [Höhe, Wert], linear dazwischen. Außerhalb gilt die nächste Schicht */
export function atHeight(layers, h) {
  const list = layers.filter(([z, v]) => z !== null && v !== null).sort((a, b) => a[0] - b[0]);
  if (!list.length) return null;
  const up = list.findIndex(([z]) => z >= h);
  if (up <= 0) return up === 0 ? list[0][1] : list.at(-1)[1];
  const [[z0, a], [z1, b]] = [list[up - 1], list[up]];
  return a + ((b - a) * (h - z0)) / (z1 - z0);
}

/** Symbol passend zu Schnee oder Regen in dieser Höhe, denn das Symbol des Dienstes gilt nur für eine Höhe */
export function codeFor(mm, share, code) {
  if (mm === null || mm < 0.1) return code === null || code >= 50 ? 3 : code;
  if (code !== null && code >= 95) return code;
  const step = mm < 1 ? 0 : mm < 4 ? 1 : 2;
  return (share === null || share < 0.5 ? [61, 63, 65] : [71, 73, 75])[step];
}

export function parseSki(json, { ski }) {
  const list = Array.isArray(json) ? json : [];
  const time0 = list[0]?.hourly?.time;
  if (list.length !== 2 || !Array.isArray(time0) || typeof time0[0] !== 'number' || time0.length < 24 || list[1]?.hourly?.time?.[0] !== time0[0]) throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  const tz = isValidTz(list[0].timezone) ? list[0].timezone : DEFAULT_TZ;
  // Regen, Sonne und Böen gelten für die vergangene Stunde, siehe forecast.js
  const point = ({ hourly: h }, i) => {
    const at = (name, k = i) => num(h[name]?.[k]);
    const [t0, t1] = [at('temperature_2m'), at('temperature_2m', i + 1)];
    const mm = at('precipitation', i + 1);
    const { share, snow, rain } = snowOf(mm, t0 === null || t1 === null ? t0 : (t0 + t1) / 2);
    return { temp: t0, feels: at('apparent_temperature'), mm, gust: at('wind_gusts_10m', i + 1), wind: at('wind_speed_10m'),
      snow, rain, code: codeFor(mm, share, at('weather_code', i + 1)) };
  };
  const hours = [];
  for (let i = 0; i < time0.length - 1; i++) {
    const h = list[1].hourly;
    const layer = (name) => atHeight(LEVELS.map((l) => [num(h[`geopotential_height_${l}hPa`]?.[i]), num(h[`${name}_${l}hPa`]?.[i])]), ski.peak);
    const [valley, peak] = [point(list[0], i), point(list[1], i)];
    const free = layer('wind_speed');
    if (free !== null) { peak.wind = Math.max(free, peak.wind ?? 0); peak.gust = Math.max(free, peak.gust ?? 0); }
    const sun = num(h.sunshine_duration?.[i + 1]);
    hours.push({ t: time0[i], valley, peak, isDay: num(h.is_day?.[i]) !== 0, sun: sun === null ? null : sun / 60, zero: num(h.freezing_level_height?.[i]), damp: layer('relative_humidity') });
  }
  if (hours.every((x) => x.peak.temp === null || x.valley.temp === null)) throw new Error('Der Dienst liefert für diesen Ort keine Werte');
  return { tz, hours };
}

const pick = (list, f) => list.map(f).filter((v) => v !== null && v !== undefined);
const sum = (l) => (l.length ? l.reduce((a, b) => a + b, 0) : null);
const max = (l) => (l.length ? Math.max(...l) : null);
const min = (l) => (l.length ? Math.min(...l) : null);

/** Einschätzung eines Skitags: 3 gut, 2 mittel, 1 schlecht, dazu die Gründe. Faustregel dieser App, keine amtliche Angabe */
export function rate({ sun, fresh, gust, cloudy, rainPeak, rainValley, falling, feels }) {
  let points = 0;
  const why = [];
  const add = (n, text) => { points += n; why.push(text); };
  if (rainPeak >= 1) add(-3, 'Regen bis auf den Berg'); else if (rainValley >= 1) add(-1, 'im Tal Regen');
  if (gust === null) why.push('Wind unbekannt'); else if (gust >= 75) add(-3, 'Sturm am Berg'); else if (gust >= 55) add(-1, 'windig am Berg');
  if (fresh >= 20) add(2, 'viel frischer Schnee'); else if (fresh >= 5) add(1, 'etwas frischer Schnee');
  if (sun !== null) { if (sun >= 4) add(2, 'viel Sonne'); else if (sun >= 2) add(1, 'etwas Sonne'); else why.push('kaum Sonne'); }
  if (falling >= 5) add(-1, 'starker Schneefall'); else if (cloudy >= 0.5) add(-1, 'Berg in Wolken');
  if (feels !== null && feels <= -25) add(-1, 'sehr kalt');
  return { points, level: points >= 2 ? (gust === null ? 2 : 3) : points >= 0 ? 2 : 1, why };
}

/** Skitage ab heute. Werte gelten für die Liftzeit, Neuschnee für den ganzen Tag */
export function skiDays({ hours, tz }, now) {
  const today = dayKey(now, tz);
  const days = [];
  for (let i = 0; i < SKI_DAYS; i++) {
    const key = addDays(today, i);
    const [from, to] = [startOfDay(key, tz), startOfDay(addDays(key, 1), tz)];
    const all = hours.filter((h) => h.t >= from && h.t < to);
    const open = all.filter((h) => { const x = Number(time(h.t, tz).slice(0, 2)); return x >= OPEN && x < CLOSE; });
    if (all.length < 20 || open.length < CLOSE - OPEN || open.some((h) => h.peak.temp === null)) continue;
    const start = open[0].t;
    const before = hours.filter((h) => h.t >= start - 86400 && h.t < start); // die 24 Stunden vor Liftbeginn
    const clouds = pick(open, (h) => h.damp);
    const d = {
      key, hours: all, over: now >= start + (CLOSE - OPEN) * 3600,
      snowPeak: sum(pick(all, (h) => h.peak.snow)), snowValley: sum(pick(all, (h) => h.valley.snow)),
      fresh: before.length < 20 ? null : sum(pick(before, (h) => h.peak.snow)),
      falling: sum(pick(open, (h) => h.peak.snow)), rainPeak: sum(pick(open, (h) => h.peak.rain)), rainValley: sum(pick(open, (h) => h.valley.rain)),
      sun: pick(open, (h) => h.sun).length ? sum(pick(open, (h) => h.sun)) / 60 : null,
      gust: max(pick(open, (h) => h.peak.gust)), wind: max(pick(open, (h) => h.peak.wind)), feels: min(pick(open, (h) => h.peak.feels)),
      cloudy: clouds.length ? clouds.filter((c) => c >= IN_CLOUD).length / clouds.length : null,
      zeroLo: min(pick(open, (h) => h.zero)), zeroHi: max(pick(open, (h) => h.zero)),
      peak: [min(pick(open, (h) => h.peak.temp)), max(pick(open, (h) => h.peak.temp))], valley: [min(pick(open, (h) => h.valley.temp)), max(pick(open, (h) => h.valley.temp))],
    };
    days.push({ ...d, ...rate(d) });
  }
  return days;
}

/** Bester kommender Tag, null wenn keiner wenigstens mittel ist. Bei Gleichstand der frühere */
export function bestDay(days) {
  return days.filter((d) => !d.over && d.level >= 2).reduce((a, d) => (a && a.points >= d.points ? a : d), null);
}
