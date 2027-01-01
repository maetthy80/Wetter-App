// Zusätzliche Quellen für die Strandseite, je Land ein eigener Baustein. Nur amtliche Dienste ohne Schlüssel, die der Browser direkt abrufen darf.
// Neues Land: hier einen Eintrag ergänzen, die Adresse in der CSP (index.html) freigeben und die Quelle in der App nennen.
// Ergebnis je Baustein: { buoy } = gemessene Wellen einer Boje, { beach } = Wellen und Strömungsrisiko am Strand, { gauge } = gemessene Wassertemperatur. Leeres Objekt = hier nichts vorhanden.
import { distanceKm } from './tides.js';
import { dayKey } from './time.js';

const BUOY_KM = 100;
const BUOY_AGE = 6 * 3600;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Nächste Boje mit ihrem neuesten Wert */
export function parseBuoys(json, place) {
  if (!Array.isArray(json?.features)) throw new Error('Unerwartete Antwort der Bojen');
  const list = json.features.map(({ geometry, properties: p }) => {
    const [lon, lat] = geometry?.coordinates ?? [];
    return { name: String(p?.site_name ?? ''), t: Date.parse(p?.TIME) / 1000, wave: num(p?.significant_wave_height), km: distanceKm(place, { lat, lon }) };
  }).filter((b) => b.name && b.wave !== null && b.t && b.km <= BUOY_KM);
  const near = list.reduce((a, b) => (!a || b.km < a.km || (b.km === a.km && b.t > a.t) ? b : a), null);
  return near ? { buoy: near } : {};
}

const GAUGE_KM = 25;
const SMALL = new Set(['auf', 'am', 'an', 'der', 'im']);
const proper = (s) => s.replace(/ [AB]P$/, '').toLowerCase().replace(/[a-zäöüß]+/g, (w) => (SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));
/** Nächster Pegel an Nord- oder Ostsee mit Wassertemperatur, Flüsse zählen nicht */
export function parseGauge(json, place) {
  if (!Array.isArray(json)) throw new Error('Unerwartete Antwort von Pegelonline');
  const list = json.filter((s) => ['NORDSEE', 'OSTSEE'].includes(s?.water?.shortname)).map((s) => {
    const m = s.timeseries?.find((t) => t.shortname === 'WT')?.currentMeasurement;
    return { name: proper(String(s.longname ?? '')), t: Date.parse(m?.timestamp) / 1000, temp: num(m?.value), km: distanceKm(place, { lat: s.latitude, lon: s.longitude }) };
  }).filter((g) => g.name && g.t && g.temp !== null && g.km <= GAUGE_KM).sort((a, b) => a.km - b.km);
  return list.length ? { gauge: list[0] } : {};
}

const FOOT = 0.3048;
const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** "3 to 4 feet." → { top: 1.2, text: '0,9 bis 1,2 m' }. Unbekannte Formulierung = null, nie geraten */
export function surfMetres(raw) {
  const s = String(raw ?? '').toLowerCase();
  const m = (ft) => nf.format(ft * FOOT);
  const n = '(\\d+(?:\\.\\d+)?)';
  const less = new RegExp(`^(?:less than )?${n} (?:foot|feet)( or less)?`).exec(s);
  const about = new RegExp(`^around ${n} (?:foot|feet)`).exec(s);
  const span = new RegExp(`^${n} to ${n} (?:foot|feet)`).exec(s);
  const top = Number(span?.[2] ?? about?.[1] ?? less?.[1] ?? NaN);
  if (!Number.isFinite(top)) return null;
  const more = Math.max(...[...s.matchAll(new RegExp(`${n} (?:foot|feet)`, 'g'))].map((x) => Number(x[1]))); // "with sets to 12 feet"
  const base = span ? `${m(Number(span[1]))} bis ${m(top)} m` : about ? `etwa ${m(top)} m` : less[2] || s.startsWith('less') ? `bis ${m(top)} m` : `${m(top)} m`;
  return { top: Math.max(top, more) * FOOT, text: more > top ? `${base}, zeitweise ${m(more)} m` : base };
}

const RIP = { low: 1, moderate: 2, high: 3 };
export const RIP_TEXT = [null, 'gering', 'mittel', 'hoch'];
/** Vorhersage für den Küstenabschnitt. Liegen mehrere in der Nähe, zählen die höheren Werte */
export function parseNoaa(json) {
  if (!Array.isArray(json?.features)) throw new Error('Unerwartete Antwort von NOAA');
  const zones = json.features.map(({ attributes: a }) => {
    const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(a?.productdat ?? '');
    return { name: String(a?.beachname ?? ''), day: date ? `${date[3]}-${date[1].padStart(2, '0')}-${date[2].padStart(2, '0')}` : null, rip: RIP[String(a?.rip ?? '').trim().toLowerCase()] ?? null, surf: surfMetres(a?.surf) };
  }).filter((z) => z.day && (z.rip || z.surf));
  if (!zones.length) return {};
  const worst = zones.sort((a, b) => b.day.localeCompare(a.day) || (b.rip ?? 0) - (a.rip ?? 0) || (b.surf?.top ?? 0) - (a.surf?.top ?? 0))[0];
  return { beach: worst };
}

const box = ({ lat, lon }) => { const y = BUOY_KM / 111; const x = y / Math.max(0.2, Math.cos((lat * Math.PI) / 180)); return [lon - x, lat - y, lon + x, lat + y].map((v) => v.toFixed(2)).join(','); };
export const BEACH_SOURCES = {
  buoy: { countries: ['AU'], label: 'Die Bojen', maxAge: 3600, parse: parseBuoys,
    credit: '<a href="https://portal.aodn.org.au/" target="_blank" rel="noopener">IMOS/AODN</a>',
    url: (p, now) => `https://geoserver-123.aodn.org.au/geoserver/ows?${new URLSearchParams({ service: 'WFS', version: '1.0.0', request: 'GetFeature', outputFormat: 'application/json', typeName: 'aodn:aodn_wave_nrt_v2_timeseries_map',
      propertyName: 'site_name,TIME,significant_wave_height,geom', cql_filter: `BBOX(geom,${box(p)}) AND TIME > '${new Date((now - BUOY_AGE) * 1000).toISOString().slice(0, 19)}Z'` })}` },
  gauge: { countries: ['DE'], label: 'Die Wassertemperatur am Pegel', maxAge: 3600, parse: parseGauge,
    credit: '<a href="https://www.pegelonline.wsv.de/" target="_blank" rel="noopener">WSV</a>',
    url: (p) => `https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json?${new URLSearchParams({ timeseries: 'WT', latitude: p.lat.toFixed(3), longitude: p.lon.toFixed(3), radius: GAUGE_KM, includeTimeseries: true, includeCurrentMeasurement: true })}` },
  noaa: { countries: ['US', 'PR', 'VI', 'GU'], label: 'Die Strandvorhersage von NOAA', maxAge: 3600, parse: parseNoaa,
    credit: '<a href="https://www.weather.gov/" target="_blank" rel="noopener">NOAA</a>',
    url: (p) => `https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/marine_beachforecast_summary/MapServer/0/query?${new URLSearchParams({ geometry: `${p.lon.toFixed(3)},${p.lat.toFixed(3)}`, geometryType: 'esriGeometryPoint',
      inSR: 4326, distance: 5000, units: 'esriSRUnit_Meter', outFields: 'beachname,productdat,producttim,rip,surf', returnGeometry: false, f: 'json' })}` },
};
export const sourcesFor = (country) => Object.keys(BEACH_SOURCES).filter((k) => BEACH_SOURCES[k].countries.includes(country));

/** Nur, was noch gilt: Boje höchstens 6 Stunden alt, Strandvorhersage von heute (in den USA erscheint sie täglich) */
export const freshBuoy = (data, now) => (data?.buoy && now - data.buoy.t < BUOY_AGE ? data.buoy : null);
/** Ungeprüfte Rohdaten: Was weit neben dem berechneten Wert liegt, ist vermutlich ein defekter Fühler */
export const freshGauge = (data, now, model) => { const g = data?.gauge; return g && now - g.t < 3 * 3600 && Math.abs(g.temp - (model ?? g.temp)) <= 6 ? g : null; };
export const freshBeach = (data, now, tz) => (data?.beach?.day === dayKey(now, tz) ? data.beach : null);
