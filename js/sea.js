// Strandwetter: Wellen und Wassertemperatur vor der Küste (Open-Meteo Marine) und ihre Darstellung auf der Seite "Am Meer".
import { distanceKm } from './tides.js';
import { dayKey, time } from './time.js';
import { uvText, windFrom } from './weather.js';

const MAX_KM = 15; // liegt der Messpunkt im Meer weiter weg, gehört er nicht zum Ort
const HOURS = [8, 11, 14, 17, 20]; // Spalten der Tagestabelle, Ortszeit
const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const int = (v) => (v === null || v === undefined ? '–' : String(Math.round(v) || 0).replace('-', '−'));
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

/** Karte für einen Tag. weather: Stunden der Wettervorhersage, now = null an anderen Tagen, beach: Adresse bei BeachSafe (nur Australien) */
export function seaHtml({ hours, weather, key, tz, now, beach = null }) {
  const day = seaDay(hours, key, tz);
  const cur = now === null ? null : seaNow(hours, now);
  if (!day && !cur) return '';
  const range = day && waveText(day.lo) !== waveText(day.hi) ? `${waveText(day.lo)} bis ${waveText(day.hi)}` : waveText(day?.hi);
  const from = cur?.dir ?? null;
  const more = cur && cur.period !== null ? `<small>alle ${int(cur.period)} Sek.${from === null ? '' : `, aus ${windFrom(from)}`}</small>` : '';
  const cols = HOURS.map((x) => {
    const find = (list) => list?.find((h) => dayKey(h.t, tz) === key && hourOf(h.t, tz) === x) ?? null;
    return { x, sea: find(hours), sky: find(weather) };
  });
  const row = (name, unit, value, title = () => '') => {
    const cells = cols.map(value);
    return cells.every((v) => v === '–') ? '' : `<tr><th scope="row">${name}${unit ? ` <small>${unit}</small>` : ''}</th>${cells.map((v, i) => `<td${title(cols[i])}>${v}</td>`).join('')}</tr>`;
  };
  return `<section class="card sea" aria-label="Strandwetter"><dl><div><dt>Wasser</dt><dd>${int(cur?.temp ?? day?.temp)}°</dd></div><div><dt>Wellen offenes Meer</dt><dd>${cur ? waveText(cur.wave) : range} m</dd>${more}</div>${
      beach ? `<div><dt>Wellen am Strand</dt><dd class="at-beach"><a href="${beach}" target="_blank" rel="noopener">BeachSafe<span aria-hidden="true"> ›</span></a></dd></div>` : ''}</dl>
    <table><thead><tr><th scope="col">Uhr</th>${cols.map((c) => `<th scope="col">${c.x}</th>`).join('')}</tr></thead><tbody>${
      row('Wellen', 'm', (c) => waveText(c.sea?.wave))}${row('Luft', '', (c) => (c.sky ? `${int(c.sky.temp)}°` : '–'))}${
      row('Böen', 'km/h', (c) => int(c.sky?.gust))}${row('UV', '', (c) => int(c.sky?.uv), (c) => (c.sky?.uv ? ` title="${uvText(c.sky.uv)}"` : ''))}</tbody></table>
    <p class="stand">Strömung unbekannt · <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a></p></section>`;
}
