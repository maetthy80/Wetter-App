// Stundenvorhersage des DWD (MOSMIX, nächste Station) über Bright Sky, im selben Format wie forecast.js.
import { sunPosition } from './astro.js';
import { DAYS_SHOWN } from './forecast.js';
import { addDays, dayKey, startOfDay } from './time.js';

export function dwdUrl({ lat, lon }, now, tz) {
  const today = dayKey(now, tz);
  const iso = (t) => new Date(t * 1000).toISOString();
  const q = new URLSearchParams({ lat, lon, date: iso(startOfDay(today, tz)), last_date: iso(startOfDay(addDays(today, DAYS_SHOWN), tz) + 3600) });
  return `https://api.brightsky.dev/weather?${q}`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const stationsUrl = ({ lat, lon }) => `https://api.brightsky.dev/sources?${new URLSearchParams({ lat, lon })}`;

/**
 * Passende Vorhersagestation: Entfernung und Höhe zählen, 100 m Höhenunterschied so viel wie 2 km.
 * Sonst bekäme Garmisch die Bergstation Wank (1770 m). Ohne bekannte Höhe des Ortes gilt die nächste Station.
 */
export function pickStation(json, elevation) {
  const cost = (s) => s.distance / 1000 + (elevation === null || num(s.height) === null ? 0 : Math.abs(s.height - elevation) / 50);
  const best = (json?.sources ?? []).filter((s) => s.observation_type === 'forecast' && num(s.distance) !== null && num(s.lat) !== null && num(s.lon) !== null)
    .sort((a, b) => cost(a) - cost(b))[0];
  return best ? { lat: best.lat, lon: best.lon, name: properCase(best.station_name), km: best.distance / 1000, height: num(best.height), elevation } : null;
}

/**
 * Wettercode aus den DWD-Werten einer Stunde.
 * Bei unsicherem Regen verteilt der DWD kleine Mengen auf viele Stunden (z. B. 0,2 mm bei 20 % Risiko).
 * Solche Stunden bekommen kein Regensymbol, Menge und Risiko stehen trotzdem in der Liste.
 */
export function dwdCode({ condition, precipitation, precipitation_probability: prob, cloud_cover: cloud }) {
  const mm = num(precipitation) ?? 0;
  if (condition === 'thunderstorm') return 95;
  if (condition === 'hail') return 89;
  if (mm >= 0.1 && (num(prob) === null || prob >= 50 || mm >= 1)) {
    if (condition === 'sleet') return 68;
    if (condition === 'snow') return mm < 1 ? 71 : mm < 5 ? 73 : 75;
    return mm < 2.5 ? 61 : mm < 10 ? 63 : 65;
  }
  // Im Ausland fehlt oft die Menge: Dann zählt die Wetterart, sonst sähe Regen trocken aus
  if (num(precipitation) === null && ['rain', 'sleet', 'snow'].includes(condition)) return { rain: 61, sleet: 68, snow: 71 }[condition];
  if (condition === 'fog') return 45;
  const c = num(cloud);
  return c === null ? null : c < 20 ? 0 : c < 50 ? 1 : c < 80 ? 2 : 3;
}

/** 'GARMISCH-PARTENKIRCH' wird 'Garmisch-Partenkirch' */
const properCase = (s) => String(s ?? '').toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** Die Vorhersage nennt nur den Taupunkt: Luftfeuchtigkeit in % daraus (Magnus-Formel) */
const humidityOf = (temp, dew) => { const e = (x) => Math.exp((17.625 * x) / (243.04 + x)); return temp === null || dew === null ? null : Math.min(100, (100 * e(dew)) / e(temp)); };

/** Regen, Risiko, Böen und Wetterart gelten wie bei Open-Meteo für die vergangene Stunde und werden verschoben. */
export function parseDwd(json, place, tz) {
  const rows = json?.weather;
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('Unerwartete Antwort des DWD-Dienstes');
  const times = rows.map((r) => Date.parse(r.timestamp) / 1000);
  const hours = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [t, r, next] = [times[i], rows[i], rows[i + 1]];
    if (!Number.isFinite(t)) throw new Error('Unerwartete Antwort des DWD-Dienstes');
    const after = times[i + 1] === t + 3600 ? next : {}; // Lücke: lieber "–" als falsche Werte
    hours.push({
      t, temp: num(r.temperature), wind: num(r.wind_speed), dir: num(r.wind_direction),
      isDay: sunPosition(t + 1800, place).alt > -0.833,
      code: dwdCode(after), prob: num(after.precipitation_probability), mm: num(after.precipitation), gust: num(after.wind_gust_speed),
      humidity: num(r.relative_humidity) ?? humidityOf(num(r.temperature), num(r.dew_point)), feels: null, uv: null, cloud: num(r.cloud_cover), low: null, mid: null, high: null, sun: num(after.sunshine),
    });
  }
  const s = json.sources?.find((x) => x.observation_type === 'forecast');
  if (!s || hours.every((h) => h.temp === null)) throw new Error('Der DWD liefert für diesen Ort keine Vorhersage');
  return { tz, hours, current: null, station: { name: properCase(s.station_name), km: num(s.distance) === null ? null : s.distance / 1000, height: num(s.height) } };
}
