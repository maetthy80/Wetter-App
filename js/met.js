// Vorhersage von MET Norway (Norwegischer Wetterdienst, bekannt durch Yr), weltweit, im selben Format wie forecast.js.
import { sunPosition } from './astro.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const BAD = 'Unerwartete Antwort von MET Norway';

export const metForecastUrl = ({ lat, lon }, elevation = null) => `https://api.met.no/weatherapi/locationforecast/2.0/complete?${new URLSearchParams({
  lat: lat.toFixed(3), lon: lon.toFixed(3), ...(elevation !== null && { altitude: Math.round(elevation) }) })}`;

/**
 * Zeitschritte auf Stunden bringen: Nach etwa 2,5 Tagen kommen nur noch 6-Stunden-Schritte.
 * Je Stunde: a und b sind Anfang und Ende des Schritts, k die Stunde darin, n seine Länge, next die Angaben für die folgenden span Stunden.
 */
export function metSteps(json) {
  const list = json?.properties?.timeseries;
  if (!Array.isArray(list) || list.length < 24) throw new Error(BAD);
  const rows = list.map(({ time, data: d }) => ({ t: Date.parse(time) / 1000, now: d?.instant?.details ?? {}, one: d?.next_1_hours, six: d?.next_6_hours }));
  const out = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    const n = (b.t - a.t) / 3600;
    if (!Number.isInteger(n) || n < 1 || n > 6 || num(a.now.air_temperature) === null || num(b.now.air_temperature) === null) throw new Error(BAD);
    const [next, span] = n === 1 && a.one ? [a.one, 1] : [a.six, 6];
    for (let k = 0; k < n; k++) out.push({ t: a.t + k * 3600, a: a.now, b: b.now, k, n, next, span });
  }
  return out;
}
/** Wert k Stunden nach Beginn des Schritts, linear dazwischen */
export const between = ({ a, b, n }, name, k) => (num(a[name]) === null || num(b[name]) === null ? num(a[name]) : a[name] + ((b[name] - a[name]) * k) / n);
/** Regen je Stunde, bei langen Schritten gleichmäßig verteilt */
export const rainPerHour = ({ next, span }) => { const v = num(next?.details?.precipitation_amount); return v === null ? null : v / span; };

/** Symbolname von MET Norway, z. B. "lightrainshowers_day", als Wettercode */
export function metCode(symbol) {
  const s = String(symbol ?? '').split('_')[0];
  if (/thunder/.test(s)) return 95;
  const fixed = { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45 };
  if (s in fixed) return fixed[s];
  const m = /^(light|heavy)?s?(rain|sleet|snow)(showers)?$/.exec(s); // der Dienst schreibt auch "lightssleetshowers"
  if (!m) return null;
  const step = m[1] === 'light' ? 0 : m[1] === 'heavy' ? 2 : 1;
  if (m[2] === 'sleet') return 68;
  if (m[2] === 'rain') return (m[3] ? [80, 81, 82] : [61, 63, 65])[step];
  return m[3] ? [85, 85, 86][step] : [71, 73, 75][step];
}

export function parseMet(json, place, tz) {
  const kmh = (v) => (v === null ? null : v * 3.6);
  const hours = metSteps(json).map((s) => {
    const at = (name) => between(s, name, s.k);
    let temp = at('air_temperature');
    if (s.n === 6 && s.k === 3) { // Höchst- und Tiefstwert liegen oft zwischen zwei Schritten
      const [hi, lo] = [num(s.next?.details?.air_temperature_max), num(s.next?.details?.air_temperature_min)];
      const ends = [s.a.air_temperature, s.b.air_temperature];
      if (hi !== null && hi > Math.max(...ends)) temp = hi; else if (lo !== null && lo < Math.min(...ends)) temp = lo;
    }
    return { t: s.t, temp, isDay: sunPosition(s.t + 1800, place).alt > -0.833, wind: kmh(at('wind_speed')), dir: num(s.a.wind_from_direction), gust: kmh(num(s.a.wind_speed_of_gust)),
      code: metCode(s.next?.summary?.symbol_code), prob: num(s.next?.details?.probability_of_precipitation), mm: rainPerHour(s), humidity: at('relative_humidity'), feels: at('apparent_air_temperature'), uv: null,
      cloud: at('cloud_area_fraction'), low: at('cloud_area_fraction_low'), mid: at('cloud_area_fraction_medium'), high: at('cloud_area_fraction_high'), sun: null, coarse: s.n > 1 };
  });
  return { tz, hours, current: null, elevation: null };
}
