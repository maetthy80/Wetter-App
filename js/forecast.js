// Vorhersage von Open-Meteo: Adresse bauen, Antwort prüfen, Stunden zu Tagen gruppieren.
import { DEFAULT_TZ, addDays, dayKey, isValidTz, time } from './time.js';

export const DAYS_SHOWN = 14;
/** So viele Tage zeigt die App stundengenau. Danach nur noch vier Tagesabschnitte, genauer wäre es nicht ehrlich. */
export const HOURLY_DAYS = 7;

/** Einzelne Modelle bei Open-Meteo. Ohne Angabe wählt der Dienst je Ort selbst die beste Mischung. */
export const MODELS = { ecmwf: 'ecmwf_ifs', ukmo: 'ukmo_seamless', icon: 'icon_seamless', gfs: 'gfs_seamless' };

export function forecastUrl({ lat, lon }, model = null) {
  const q = new URLSearchParams({
    latitude: lat, longitude: lon,
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,apparent_temperature,uv_index,sunshine_duration,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high',
    timezone: 'auto',
    timeformat: 'unixtime', // eindeutige Zeitpunkte, auch bei der Zeitumstellung
    forecast_days: DAYS_SHOWN + 1, // ein Tag Reserve
  });
  if (model) q.set('models', model);
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Open-Meteo gibt Regenmenge, Regenwahrscheinlichkeit und Böen für die VERGANGENE Stunde an.
 * Hier werden sie um eine Stunde verschoben, damit die Zeile "14:00" für 14 bis 15 Uhr gilt.
 * Das Wettersymbol wandert mit, damit es zur Regenmenge passt.
 */
export function parseForecast(json) {
  const h = json?.hourly;
  if (!Array.isArray(h?.time) || h.time.length < 2 || !Array.isArray(h.temperature_2m) || typeof h.time[0] !== 'number') {
    throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  }
  const at = (name, i) => num(h[name]?.[i]);
  const hours = [];
  for (let i = 0; i < h.time.length - 1; i++) {
    hours.push({
      t: h.time[i],
      temp: at('temperature_2m', i),
      isDay: at('is_day', i) !== 0,
      wind: at('wind_speed_10m', i),
      dir: at('wind_direction_10m', i),
      code: at('weather_code', i + 1),
      prob: at('precipitation_probability', i + 1),
      mm: at('precipitation', i + 1),
      gust: at('wind_gusts_10m', i + 1),
      feels: at('apparent_temperature', i),
      uv: at('uv_index', i),
      cloud: at('cloud_cover', i),
      low: at('cloud_cover_low', i), // bis 3 km Höhe
      mid: at('cloud_cover_mid', i), // 3 bis 8 km
      high: at('cloud_cover_high', i), // ab 8 km
      sun: at('sunshine_duration', i + 1) === null ? null : at('sunshine_duration', i + 1) / 60, // Minuten
    });
  }
  // Unbekannte Orte oder Ausfälle eines Modells meldet der Dienst nur mit leeren Werten
  if (hours.every((x) => x.temp === null)) throw new Error('Dieses Modell liefert für den Ort gerade keine Werte');
  const c = json.current;
  const current = typeof c?.time === 'number' && num(c.temperature_2m) !== null ? {
    t: c.time, temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
    isDay: c.is_day !== 0, code: num(c.weather_code), wind: num(c.wind_speed_10m), dir: num(c.wind_direction_10m), gust: num(c.wind_gusts_10m),
  } : null;
  return { tz: isValidTz(json.timezone) ? json.timezone : DEFAULT_TZ, hours, current, elevation: num(json.elevation) };
}

const values = (hours, key) => hours.map((h) => h[key]).filter((v) => v !== null);
const max = (list) => (list.length ? Math.max(...list) : null);
const min = (list) => (list.length ? Math.min(...list) : null);

const isWet = (h) => h.code !== null && h.code >= 51 && (h.mm ?? 0.1) >= 0.1; // Menge unbekannt: Regencode zählt
const wetSum = (hours) => hours.filter(isWet).reduce((s, h) => s + (h.mm ?? 0.1), 0);
const ENOUGH = 0.3 - 1e-9; // mm, darunter bleibt es beim Himmel
/**
 * Regen oder Schnee und dazu viel Sonne, das Symbol zeigt dann beides: [mehr Regen als Sonne, mehr Sonne als Regen].
 * 180 und 185 sind eigene Zeichen der App. Gewitter, Eis und Schneeregen behalten ihr Zeichen.
 */
const RAIN = [80, 180];
const SNOW = [85, 185];
const MIXED = { 51: RAIN, 53: RAIN, 55: RAIN, 61: RAIN, 63: RAIN, 65: RAIN, 80: RAIN, 81: RAIN, 82: RAIN, 71: SNOW, 73: SNOW, 75: SNOW, 77: SNOW, 85: SNOW, 86: SNOW };

/** Ein Symbol für mehrere Stunden. Ist mindestens ein Drittel davon freundlich (klar bis teils bewölkt), zeigt es die Sonne mit an, bei mehr Sonne als Regen groß im Vordergrund. */
export function dayCode(hours) {
  const known = hours.filter((h) => h.code !== null);
  const light = known.filter((h) => h.isDay);
  const base = light.length ? light : known; // für Sonne zählen nur die hellen Stunden
  const count = (test) => base.filter((h) => test(h.code)).length;
  const sunny = count((c) => c <= 2);
  const mixed = base.length > 0 && sunny * 3 >= base.length;
  if (wetSum(hours) >= ENOUGH) {
    const wet = hours.filter(isWet);
    const worst = max(wet.map((h) => h.code));
    return mixed ? MIXED[worst]?.[sunny > wet.length ? 1 : 0] ?? worst : worst;
  }
  const seen = new Map();
  for (const h of base) if (h.code < 51) seen.set(h.code, (seen.get(h.code) ?? 0) + 1);
  const sky = [...seen].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? max(values(hours, 'code'));
  // Trocken, aber Sonne und Wolken wechseln sich ab: Auch hier steht vorn, was überwiegt
  const [clear, dull] = [count((c) => c <= 1), count((c) => c === 3)];
  return (sky === 3 && mixed) || (sky !== null && sky <= 1 && dull * 3 >= base.length) ? (clear > dull ? 1 : 2) : sky;
}

/** Das Symbol in der Übersicht gilt für 7 bis 20 Uhr (Wunsch vom 29.12.2026): Regen in der Nacht soll keinen sonnigen Tag verdecken */
const AWAKE = [7, 20];
export const inDaytime = (h, tz) => { const n = Number(time(h.t, tz).slice(0, 2)); return n >= AWAKE[0] && n < AWAKE[1]; };
function daySymbol(hours, tz) {
  const inDay = (h) => inDaytime(h, tz);
  const awake = hours.filter(inDay);
  const code = dayCode(awake.length ? awake : hours);
  return { code, dayGust: max(values(awake.length ? awake : hours, 'gust')), wetNight: awake.length > 0 && code !== null && code < 51 && wetSum(hours.filter((h) => !inDay(h))) >= ENOUGH };
}

/** Die nächsten Tage ab "heute" am Ort. Vergangene und unvollständige Tage entfallen. */
export function buildDays(fc, now) {
  const today = dayKey(now, fc.tz);
  const groups = new Map();
  for (const h of fc.hours) {
    const key = dayKey(h.t, fc.tz);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(h);
  }
  return [...groups]
    .filter(([key, hours]) => key >= today && key < addDays(today, DAYS_SHOWN) && (key === today || (hours.length >= 23 && values(hours, 'temp').length >= 23))) // manche Modelle reichen keine 14 Tage
    .map(([key, hours]) => ({
      key, hours,
      ...daySymbol(hours, fc.tz),
      min: min(values(hours, 'temp')), max: max(values(hours, 'temp')),
      mm: values(hours, 'mm').length ? values(hours, 'mm').reduce((a, b) => a + b, 0) : null,
      prob: max(values(hours, 'prob')), gust: max(values(hours, 'gust')),
    }));
}

/** So viele Tage ab heute haben echte Stundenwerte, der Rest wird in Tagesabschnitten gezeigt */
export function hourlyDays(days) {
  const i = days.findIndex((d) => d.hours.some((h) => h.coarse));
  return i < 0 ? HOURLY_DAYS : Math.min(HOURLY_DAYS, i);
}

/** Tagesabschnitte für die zweite Woche */
const PARTS = [['Nacht', 0, 6], ['Vormittag', 6, 12], ['Nachmittag', 12, 18], ['Abend', 18, 24]];
export function dayParts(hours, tz) {
  return PARTS.map(([name, from, to]) => {
    const list = hours.filter((h) => { const n = Number(time(h.t, tz).slice(0, 2)); return n >= from && n < to; });
    const mm = values(list, 'mm');
    return { name, from, to, code: list.length ? dayCode(list) : null, isDay: list.filter((h) => h.isDay).length * 2 >= list.length,
      min: min(values(list, 'temp')), max: max(values(list, 'temp')), prob: max(values(list, 'prob')), mm: mm.length ? mm.reduce((a, b) => a + b, 0) : null, gust: max(values(list, 'gust')) };
  });
}

export const hourAt = (fc, now) => fc.hours.find((h) => h.t <= now && now < h.t + 3600) ?? null;

/** Aktuelles Wetter. Ist der Messwert zu alt (z. B. offline), gilt die Vorhersage für diese Stunde. */
export function currentWeather(fc, now) {
  if (fc.current && now - fc.current.t < 3600) return { ...fc.current, fromForecast: false };
  const h = hourAt(fc, now) ?? (fc.hours[0]?.t > now && fc.hours[0].t - now < 3600 ? fc.hours[0] : null); // manche Dienste beginnen erst mit der nächsten Stunde
  return h ? { ...h, humidity: h.humidity ?? null, fromForecast: true } : null;
}
