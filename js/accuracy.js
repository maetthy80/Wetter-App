// Vorhersagegenauigkeit: Wie einig sind sich fünf Wettermodelle, und wie weit lagen Vorhersagen in solchen Fällen daneben?
import { DAYS_SHOWN } from './forecast.js';
import { DEFAULT_TZ, dayKey, isValidTz } from './time.js';

export const COMPARED = { ecmwf_ifs: 'ECMWF', ukmo_seamless: 'UKMO', icon_seamless: 'ICON', gfs_seamless: 'GFS', gem_seamless: 'GEM' };

export function accuracyUrl({ lat, lon }) {
  return `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: lat, longitude: lon, hourly: 'temperature_2m,precipitation', models: Object.keys(COMPARED).join(','),
    timezone: 'auto', timeformat: 'unixtime', forecast_days: DAYS_SHOWN + 1 })}`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseAccuracy(json) {
  const h = json?.hourly;
  if (!Array.isArray(h?.time) || typeof h.time[0] !== 'number') throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  const models = Object.keys(COMPARED).filter((m) => h[`temperature_2m_${m}`]?.some?.((v) => num(v) !== null));
  if (models.length < 2) throw new Error('Zu wenige Modelle für einen Vergleich');
  const tz = isValidTz(json.timezone) ? json.timezone : DEFAULT_TZ;
  const hours = new Map();
  const days = new Map(); // Tag -> Stunden
  // Regen gilt für die vergangene Stunde und wird wie in forecast.js verschoben
  for (let i = 0; i < h.time.length - 1; i++) {
    const row = models.map((m) => ({ temp: num(h[`temperature_2m_${m}`][i]), mm: num(h[`precipitation_${m}`]?.[i + 1]) }));
    hours.set(h.time[i], row);
    const key = dayKey(h.time[i], tz);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(row);
  }
  return { tz, models, hours, days };
}

/** Kleinster und größter Temperaturwert der Modelle zu einer Stunde */
export function rangeAt(data, t) {
  const temps = data?.hours.get(t)?.map((x) => x.temp).filter((v) => v !== null) ?? [];
  return temps.length < 2 ? null : { lo: Math.min(...temps), hi: Math.max(...temps), n: temps.length };
}

/**
 * Geeicht am 25.12.2026 an rund 80 Stationen in Deutschland und Australien, 23 Vorhersagen von September bis Dezember 2026:
 * In 8 von 10 Fällen lag die Höchsttemperatur höchstens so viele Grad daneben.
 * day: 0 = heute, spread: Streuung der Höchsttemperaturen (Standardabweichung)
 */
export const errorOf = (day, spread) => FIT[0] + FIT[1] * Math.max(1, day) + FIT[2] * spread;
const FIT = [0.41, 0.26, 0.92];
export const levelOfError = (e) => (e <= 2.5 ? 3 : e <= 4 ? 2 : 1);
export const LEVEL_TEXT = { 3: 'hoch', 2: 'mittel', 1: 'gering' };

/** Genauigkeit eines Tages, null wenn zu wenige Modelle so weit reichen. day: 0 = heute */
export function dayAccuracy(data, key, day) {
  const rows = data?.days.get(key) ?? [];
  if (rows.length < 23) return null;
  const highs = []; const sums = [];
  data.models.forEach((_, m) => {
    const temps = rows.map((r) => r[m].temp).filter((v) => v !== null);
    if (temps.length < 23) return;
    highs.push(Math.max(...temps));
    const mm = rows.map((r) => r[m].mm).filter((v) => v !== null);
    if (mm.length >= 22) sums.push(mm.reduce((a, b) => a + b, 0));
  });
  if (highs.length < 2) return null;
  const mean = highs.reduce((a, b) => a + b, 0) / highs.length;
  const spread = Math.sqrt(highs.reduce((a, b) => a + (b - mean) ** 2, 0) / highs.length);
  const error = errorOf(day, spread);
  return { error, level: levelOfError(error), lo: Math.min(...highs), hi: Math.max(...highs), n: highs.length, wet: sums.filter((v) => v >= 1).length, ofWet: sums.length };
}
