// Ersatz für die Ski-Seite, wenn Open-Meteo ausfällt: Temperatur und Niederschlag von MET Norway (nach Höhe),
// Wind, Böen und Sonne von der passenden DWD-Bergstation über Bright Sky. Gleiches Format wie parseSki.
import { sunPosition } from './astro.js';
import { dwdUrl, parseDwd, pickStation } from './dwd.js';
import { codeFor, snowOf, spot } from './ski.js';
import { distanceKm } from './tides.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const NEAR_PEAK = [600, 1100]; // m Höhenunterschied zum Gipfel, der zweite Wert nur, wenn es sonst keine Station gibt

export const metUrl = (p, altitude) => { const [lat, lon] = spot(p); return `https://api.met.no/weatherapi/locationforecast/2.0/compact?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), altitude })}`; };
export const mountainUrl = (p) => { const [lat, lon] = spot(p); return `https://api.brightsky.dev/sources?${new URLSearchParams({ lat, lon, max_dist: 50000 })}`; };

/** Bergstation für den Wind: Entfernung und Höhe zählen. null, wenn keine passt */
export function pickMountain(json, p, now) {
  const [lat, lon] = spot(p);
  const live = (json?.sources ?? []).filter((s) => Date.parse(s.last_record) / 1000 > now + 86400 && num(s.height) !== null);
  const s = NEAR_PEAK.map((max) => pickStation({ sources: live.filter((x) => Math.abs(x.height - p.ski.peak) <= max) }, p.ski.peak)).find(Boolean);
  return !s ? null : { name: s.name, height: s.height, lat: s.lat, lon: s.lon, km: distanceKm({ lat, lon }, s) };
}

/** Antwort von MET Norway auf Stunden bringen. Nach etwa 2,5 Tagen kommen nur noch 6-Stunden-Schritte, dazwischen wird gemittelt */
export function metHours(json) {
  const list = json?.properties?.timeseries;
  if (!Array.isArray(list) || list.length < 24) throw new Error('Unerwartete Antwort von MET Norway');
  const rows = list.map(({ time, data: d }) => ({ t: Date.parse(time) / 1000, temp: num(d?.instant?.details?.air_temperature), cloud: num(d?.instant?.details?.cloud_area_fraction), one: d?.next_1_hours, six: d?.next_6_hours }));
  const out = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    const n = (b.t - a.t) / 3600;
    if (!Number.isInteger(n) || n < 1 || n > 6 || a.temp === null || b.temp === null) throw new Error('Unerwartete Antwort von MET Norway');
    const [next, span] = n === 1 && a.one ? [a.one, 1] : [a.six, 6];
    const mm = num(next?.details?.precipitation_amount);
    for (let k = 0; k < n; k++) out.push({ t: a.t + k * 3600, temp: a.temp + ((b.temp - a.temp) * k) / n, end: a.temp + ((b.temp - a.temp) * (k + 1)) / n, cloud: a.cloud, mm: mm === null ? null : mm / span, thunder: /thunder/.test(next?.summary?.symbol_code ?? ''), coarse: n > 1 });
  }
  return out;
}

/** Gefühlte Temperatur nach der üblichen Windchill-Formel (Wind in km/h) */
export const windChill = (temp, wind) => (temp === null || wind === null || temp > 10 || wind < 5 ? temp : 13.12 + 0.6215 * temp + (0.3965 * temp - 11.37) * wind ** 0.16);

export async function fetchBackup(p, now, tz, getJson) {
  // Fehlt nur der Wind, sind Temperatur und Schnee trotzdem etwas wert
  const wind = async () => {
    try {
      const station = pickMountain(await getJson(mountainUrl(p)), p, now);
      if (!station) return null;
      const { hours } = parseDwd(await getJson(dwdUrl(station, now, tz)), station, tz);
      return { station, hours: hours.map((h) => [h.t, h.wind, h.gust, h.sun]) };
    } catch { return null; }
  };
  const [valley, peak, air] = await Promise.all([...[p.ski.valley, p.ski.peak].map(async (h) => metHours(await getJson(metUrl(p, h)))), wind()]);
  return { tz, valley, peak, air };
}

export function parseBackup(json, p) {
  if (!Array.isArray(json?.peak) || !Array.isArray(json.valley) || json.peak.length !== json.valley.length || json.peak[0]?.t !== json.valley[0]?.t) throw new Error('Unerwartete Antwort von MET Norway');
  const [lat, lon] = spot(p);
  const air = new Map((json.air?.hours ?? []).map((h) => [h[0], h]));
  const point = (x) => {
    const { share, snow, rain } = snowOf(x.mm, (x.temp + x.end) / 2);
    const c = x.cloud;
    return { temp: x.temp, mm: x.mm, snow, rain, code: codeFor(x.mm, share, x.thunder ? 95 : c === null ? null : c < 20 ? 0 : c < 50 ? 1 : c < 80 ? 2 : 3) };
  };
  const hours = json.peak.map((x, i) => {
    const [, wind = null, gust = null, sun = null] = air.get(x.t) ?? [];
    const valley = { ...point(json.valley[i]), feels: null, wind: null, gust: null };
    return { t: x.t, valley, peak: { ...point(x), wind, gust, feels: wind === null ? null : windChill(x.temp, wind) }, isDay: sunPosition(x.t + 1800, { lat, lon }).alt > -0.833, sun, zero: null, cloud: null };
  });
  return { tz: json.tz, hours, station: json.air?.station ?? null, coarseFrom: json.peak.find((x) => x.coarse)?.t ?? null };
}
