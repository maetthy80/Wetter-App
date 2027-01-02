// Wetter in der Umgebung: gut verteilte Orte im Umkreis oder im ganzen Land, Vorhersage von Open-Meteo, Bewertung je Tag.
// Jeder Ort zählt beim Dienst als eigener Abruf (10.000 am Tag), deshalb wenige Orte und höchstens alle drei Stunden laden.
import { dayCode, inDaytime, parseForecast } from './forecast.js';
import { dayKey } from './time.js';
import { GUSTS, gustLevel } from './weather.js';
import { TOWN_TILES } from './town-tiles.js';

const RAD = Math.PI / 180;
/** Auswahl des Gebiets: Umkreis in km und höchste Zahl der Orte */
export const SCOPES = {
  near: { name: '50', text: 'im Umkreis von 50 km', km: 50, max: 14 },
  region: { name: '150', text: 'im Umkreis von 150 km', km: 150, max: 20 },
  far: { name: '300', text: 'im Umkreis von 300 km', km: 300, max: 24 },
  wide: { name: '500 km', text: 'im Umkreis von 500 km', km: 500, max: 26 },
  land: { name: 'Land', text: 'im ganzen Land', km: null, max: 30 },
};
const COARSE_FROM = 300; // km
const DAYS = 7;
const LEAST_HOURS = 3; // so viele Stunden müssen vom Tag noch übrig sein

const lonDiff = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;
export function distanceKm(a, b) {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const WAYS = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
/** Himmelsrichtung von a nach b in Worten */
export function wayTo(a, b) {
  const x = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const y = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return WAYS[Math.round(Math.atan2(x, y) / RAD / 45 + 8) % 8];
}

/** Höchstens max Orte, gleichmäßig verteilt, große zuerst. list ist nach Einwohnern sortiert, first ist immer dabei */
export function spread(list, max, first = []) {
  const pick = (km) => {
    const out = [...first];
    for (const t of list) if (out.every((o) => distanceKm(o, t) >= km)) out.push(t);
    return out;
  };
  let [lo, hi] = [0, 4000];
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (pick(mid).length > max) lo = mid; else hi = mid; }
  return pick(hi);
}

/** 5°-Felder mit Orten im Umkreis */
export function townTiles({ lat, lon }, km) {
  const dLat = km / 111.2;
  const dLon = dLat / Math.max(0.05, Math.cos(lat * RAD));
  const out = new Set();
  for (let y = Math.floor((lat - dLat) / 5); y <= Math.floor((lat + dLat) / 5); y++) {
    for (let x = Math.floor((lon - dLon) / 5); x <= Math.floor((lon + dLon) / 5); x++) out.add(`${y}_${((x + 108) % 72) - 36}`);
  }
  return [...out].filter((k) => TOWN_TILES.has(k));
}
const toTown = ([id, name, cc, lat, lon]) => ({ id, name, cc, lat, lon });

/** Orte für das Gebiet. load(datei) liefert den Inhalt aus data/towns/. Der eigene Ort steht vorn */
export async function pickTowns(place, scope, load) {
  const { km, max } = SCOPES[scope];
  const own = { id: null, name: place.name, lat: place.lat, lon: place.lon, own: true };
  // Ab 300 km reichen die groben Listen (Vorsilbe g), sonst wären es in Mitteleuropa bis zu 1 MB
  const files = townTiles(place, km ?? 150).map((f) => (km >= COARSE_FROM ? `g${f}` : f));
  const around = (await Promise.all(files.map(load))).flat().sort((a, b) => b[5] - a[5]).map(toTown);
  let list = around.filter((t) => distanceKm(own, t) <= km);
  if (km === null) {
    // Das Land steht am nächsten Ort der Liste: So geht es auch beim eigenen Standort
    const near = around.reduce((a, t) => (!a || distanceKm(own, t) < distanceKm(own, a) ? t : a), null);
    if (!near) return { cc: null, towns: [own] };
    own.cc = near.cc;
    list = (await load(near.cc)).map(toTown);
  }
  // Der eigene Ort oder sein direkter Nachbar soll nicht doppelt vorkommen
  const gap = km === null ? 15 : km / 12;
  return { cc: own.cc ?? null, towns: spread(list.filter((t) => distanceKm(own, t) >= gap), max + 1, [own]) };
}

/** Name für den eigenen Standort: der nächste Ort der Liste, ab 3 km mit "bei" davor, über 50 km null */
export async function nearestTown(place, load) {
  const list = (await Promise.all(townTiles(place, 15).map(load))).flat().map(toTown);
  const near = list.reduce((a, t) => { const km = distanceKm(place, t); return !a || km < a.km ? { km, name: t.name } : a; }, null);
  return !near || near.km > 50 ? null : near.km <= 3 ? near.name : `bei ${near.name}`;
}

export function aroundUrl(towns) {
  return `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: towns.map((t) => t.lat.toFixed(3)).join(), longitude: towns.map((t) => t.lon.toFixed(3)).join(),
    hourly: 'temperature_2m,precipitation,weather_code,wind_gusts_10m,sunshine_duration,is_day', // höchstens 10, sonst zählt jeder Ort mehrfach
    timeformat: 'unixtime', timezone: 'auto', forecast_days: DAYS,
  })}`;
}

const max = (list) => (list.length ? Math.max(...list) : null);
/** Werte eines Tages von 7 bis 20 Uhr, heute nur die übrigen Stunden. null, wenn zu wenig übrig ist oder Werte fehlen */
export function daySummary(hours, now) {
  const left = hours.filter((h) => h.t + 3600 > now && h.temp !== null && h.code !== null);
  if (left.length < LEAST_HOURS) return null;
  const light = left.filter((h) => h.isDay).length;
  const sum = (key) => left.reduce((s, h) => s + (h[key] ?? 0), 0);
  const temps = left.map((h) => h.temp);
  const d = { t: left[0].t, code: dayCode(left), min: Math.min(...temps), max: max(temps), mm: sum('mm'), wet: left.filter((h) => (h.mm ?? 0) >= 0.1).length / left.length,
    sun: sum('sun') / 60, light, gust: max(left.map((h) => h.gust).filter((v) => v !== null)), storm: left.some((h) => h.code >= 95 || [56, 57, 66, 67].includes(h.code)) };
  return { ...d, score: score(d) };
}

/** Wie schön ist der Tag, 0 bis 100? Faustregel der App: Sonne und Trockenheit zählen, Abzug für Kälte, Hitze, Sturmböen, Gewitter und Eis */
export function score({ sun, light, mm, wet, max: top, gust, storm }) {
  const shine = light ? Math.min(1, sun / light) : 0;
  const rain = Math.min(1, Math.max(mm / 8, wet * 1.5));
  // Böen: ab 30 km/h etwas Abzug, ab 45 höchstens "mittel", Sturmböen ab 65 immer "schlecht" (Wunsch vom 31.12.2026)
  const v = Math.round(gust ?? 0);
  const wind = [0, (v - GUSTS[0]) * 0.8, 36 + (v - GUSTS[1]) * 0.8, Math.min(90, 66 + (v - GUSTS[2]) * 0.6)][gustLevel(gust)];
  const minus = Math.min(20, Math.max(0, (5 - top) * 1.5)) + Math.min(45, Math.max(0, (top - 30) * 4)) + wind + (storm ? 36 : 0); // mit Gewitter oder Eisregen nie "schön"
  return Math.round(Math.max(0, 55 * shine + 45 * (1 - rain) - minus));
}
export const LEVELS = ['schlecht', 'mittel', 'schön'];
export const levelOf = (s) => (s >= 65 ? 2 : s >= 35 ? 1 : 0);

/** Antwort des Dienstes auf das Nötige verkleinern: je Ort die Tage, Schlüssel ist das Datum am Ort */
export function shrinkAround(json, { cc, towns }, now) {
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== towns.length) throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  return { cc, towns: towns.map((t, i) => {
    const days = {};
    let zone;
    try {
      const { tz, hours } = parseForecast(list[i]);
      zone = tz;
      const groups = new Map();
      for (const h of hours) if (inDaytime(h, tz)) { const key = dayKey(h.t, tz); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(h); }
      for (const [key, g] of groups) { const d = daySummary(g, now); if (d) days[key] = d; }
    } catch { /* ein Ort ohne Werte fehlt nur auf der Karte */ }
    return { ...t, tz: zone, days };
  }) };
}
export function parseAround(json) {
  if (!Array.isArray(json?.towns) || !json.towns[0]?.own || !json.towns.some((t) => Object.keys(t.days ?? {}).length)) throw new Error('Unerwartete Antwort des Vorhersagedienstes');
  // Neu bewerten: Gespeicherte Werte können von einer älteren Fassung der Faustregel stammen
  return { ...json, towns: json.towns.map((t) => ({ ...t, days: Object.fromEntries(Object.entries(t.days ?? {}).map(([k, d]) => [k, { ...d, score: score(d) }])) })) };
}

/** Wonach sortiert wird: Wert (größer ist besser) */
export const WISHES = {
  nice: { name: 'schönsten', value: (d) => Math.round(d.score / 5) },
  sun: { name: 'sonnigsten', value: (d) => Math.round(d.sun) },
  warm: { name: 'wärmsten', value: (d) => Math.round(d.max) },
  dry: { name: 'trockensten', value: (d) => -Math.round(d.mm) },
  calm: { name: 'windstillsten', value: (d) => -Math.round((d.gust ?? 999) / 5) },
};
/** Orte mit Werten für den Tag, der beste zuerst. Bei Gleichstand das schönere Wetter, dann der kürzere Weg */
export function ranking({ towns }, key, wish) {
  const own = towns[0];
  const { value } = WISHES[wish];
  return towns.filter((t) => t.days[key]).map((t) => ({ ...t, d: t.days[key], km: t.own ? 0 : distanceKm(own, t) }))
    .sort((a, b) => value(b.d) - value(a.d) || (wish === 'nice' ? 0 : Math.round(b.d.score / 5) - Math.round(a.d.score / 5)) || a.km - b.km);
}
/** Antwort auf "Wo ist es am schönsten?": stay = bei dir schon fast so gut, bad = überall schlecht, go = hinfahren lohnt sich */
export function answer(list, wish) {
  const own = list.find((t) => t.own) ?? null;
  const [best] = list;
  const { value } = WISHES[wish];
  if (wish === 'nice' && levelOf(best.d.score) === 0) return { kind: 'bad', best, own };
  if (own && value(own.d) >= value(best.d) - 1 && levelOf(own.d.score) >= levelOf(best.d.score)) return { kind: 'stay', best: own, own };
  return { kind: 'go', best, own };
}
/** Längengrad so, dass er auf der Karte neben dem eigenen Ort liegt (Fidschi, Neuseeland) */
export const lonNear = (lon, ref) => ref + lonDiff(lon, ref);
