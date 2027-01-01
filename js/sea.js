// Wellen und Wassertemperatur auf dem offenen Meer vor der Küste (Open-Meteo Marine). Darstellung: js/beach-view.js.
import { distanceKm } from './tides.js';
import { dayKey, time } from './time.js';

const MAX_KM = 15; // liegt der Messpunkt im Meer weiter weg, gehört er nicht zum Ort
const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const waveText = (v) => (v === null || v === undefined ? '–' : nf.format(v));

export const seaUrl = ({ lat, lon }) => `https://marine-api.open-meteo.com/v1/marine?${new URLSearchParams({
  latitude: lat.toFixed(3), longitude: lon.toFixed(3), hourly: 'wave_height,wave_direction,wave_period,sea_surface_temperature',
  forecast_days: 10, timeformat: 'unixtime', timezone: 'auto' })}`;

/** Stunden mit Werten. Leer heißt: Der Ort liegt nicht am offenen Wasser */
export function parseSea(json, place) {
  const h = json?.hourly;
  if (!Array.isArray(h?.time) || typeof h.time[0] !== 'number' || !Array.isArray(h.wave_height)) throw new Error('Unerwartete Antwort des Meeresdienstes');
  if (distanceKm(place, { lat: json.latitude, lon: json.longitude }) > MAX_KM) return [];
  const at = (name, i) => { const v = h[name]?.[i]; return typeof v === 'number' ? v : null; };
  return h.time.map((t, i) => ({ t, wave: at('wave_height', i), dir: at('wave_direction', i), period: at('wave_period', i), temp: at('sea_surface_temperature', i) }))
    .filter((x) => x.wave !== null || x.temp !== null);
}

export const seaNow = (hours, now) => hours?.find((h) => h.t <= now && now < h.t + 3600) ?? null;

const hourOf = (t, tz) => Number(time(t, tz).slice(0, 2));
/** Ein Tag am Meer: niedrigste und höchste Wellen von 7 bis 20 Uhr, Wassertemperatur am Nachmittag. null = keine Werte */
export function seaDay(hours, key, tz) {
  const own = hours.filter((h) => dayKey(h.t, tz) === key && hourOf(h.t, tz) >= 7 && hourOf(h.t, tz) < 20);
  const waves = own.map((h) => h.wave).filter((v) => v !== null);
  const warm = own.filter((h) => h.temp !== null);
  if (!waves.length && !warm.length) return null;
  return { lo: waves.length ? Math.min(...waves) : null, hi: waves.length ? Math.max(...waves) : null, temp: warm.find((h) => hourOf(h.t, tz) >= 14)?.temp ?? warm.at(-1)?.temp ?? null };
}
