import { alertState, alertsUrl, parseAlerts } from './alerts.js';
import { COMPARED, LEVEL_TEXT, accuracyUrl, dayAccuracy, parseAccuracy, rangeAt } from './accuracy.js';
import { chartHtml, hourAtX } from './day-chart.js';
import { DAYS_SHOWN, MODELS, buildDays, currentWeather, dayParts, forecastUrl, hourAt, hourlyDays, parseForecast } from './forecast.js';
import { dwdUrl, parseDwd, pickStation, stationsUrl } from './dwd.js';
import { groupPlaces, placeArea, regionName } from './places.js';
import { parseRadar, radarUrl } from './radar-data.js';
import { RAINVIEWER_INDEX, hasDwdRadar, parseRainviewer } from './radar-abroad.js';
import { RadarView } from './radar-view.js';
import { findPlaces } from './search.js';
import { info } from './info.js';
import { courseSvg, tempScale } from './course.js';
import { Service, drop, getJson, nowSec, placeKey, read, storedKeys, write } from './store.js';
import { moonNow, skyHtml, sunText, sunTimes } from './sky-view.js';
import { DEFAULT_TZ, addDays, age, dateTime, endTime, dayDate, dayDateLong, dayKey, dayName, startOfDay, time, tzShort } from './time.js';
import { TIDE_DATA, atCoast, pickTide, tideMatters, tideModel, tilesFor } from './tides.js';
import { tideHtml, tideRow, tideText } from './tide-view.js';
import { BEACH_SOURCES, freshBeach, freshBuoy, freshGauge, sourcesFor } from './beach-sources.js';
import { beachDays, beachHtml, beachRow } from './beach-view.js';
import { beachLink } from './beachsafe.js';
import { parseSea, seaNow, seaUrl, waveText } from './sea.js';
import { avKey, fetchAvalanche, parseAvalanche, statesOf, withAvalanche } from './avalanche.js';
import { areaToSki, checkHeights, nearAreas, parseSki, skiDays, skiKey, skiUrl } from './ski.js';
import { metForecastUrl, parseMet } from './met.js';
import { fetchBackup, parseBackup } from './ski-backup.js';
import { avalancheHtml, skiAreasHtml, skiBackupHtml, skiDayHtml, skiForm, skiHomeHtml, skiNote, skiRow } from './ski-view.js';
import { gustLevel, icon, uvText, weatherText, windArrow, windFrom } from './weather.js';
import { GERMANY, parseWind, windArea, windUrl } from './wind-data.js';
import { WindView } from './wind-view.js';
import { SCOPES, aroundUrl, nearestTown, parseAround, pickTowns, shrinkAround } from './around.js';
import { AroundView } from './around-view.js';
import { LINK, decodePlaces, encodePlaces } from './share.js';

/** Fassung der App, steht unten auf der Startseite. Immer zusammen mit CACHE in sw.js erhöhen */
const VERSION = 52;
const VERSION_DATE = '02.01.2027';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const int = (v) => (v === null || v === undefined ? '–' : String(Math.round(v) || 0).replace('-', '−'));
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const mm = (v) => (v === null ? '–' : v === 0 ? '0' : v >= 9.95 ? String(Math.round(v)) : nf1.format(v));

// ---------- Orte ----------
let places = [];
let activeId = null;
let storageBroken = false;
/** Gespeicherten Stand übernehmen: Ist die App doppelt offen, darf eine alte Liste keine neuen Orte überschreiben. */
function loadPlaces() {
  if (storageBroken) return; // dann gilt nur, was im Arbeitsspeicher steht
  places = read('places', []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && p.id);
  activeId = read('active');
}
loadPlaces();
const active = () => places.find((p) => p.id === activeId) ?? places[0] ?? null;

function savePlaces() {
  storageBroken = !(write('places', places) && write('active', activeId));
  if (storageBroken) toast('Orte konnten nicht gespeichert werden.');
  // Daten gelöschter Orte entfernen
  const keep = new Set(places.flatMap((p) => [placeKey(p), skiKey(p), avKey(p)]));
  for (const k of storedKeys()) {
    const m = /^(forecast|dwd|met|model-\w+|station|alerts|accuracy|tide|sea|buoy|gauge|noaa|ski|skialt|avalanche):(.+)$/.exec(k);
    if (m && !keep.has(m[2])) drop(k);
  }
}

/** Eine Angabe am Ort nachtragen, die erst später eintrifft. Nur dieser Eintrag ändert sich, damit kein inzwischen gespeicherter Ort verloren geht */
function amendPlace(p, change) {
  Object.assign(p, change);
  if (storageBroken) return;
  const same = (x) => x?.id === p.id && x.lat === p.lat && x.lon === p.lon;
  const list = read('places', []);
  if (list.some(same)) write('places', list.map((x) => (same(x) ? { ...x, ...change } : x)));
}

function selectPlace(place) {
  const i = places.findIndex((p) => p.id === place.id);
  if (i >= 0) places[i] = place.id === 'gps' ? place : { ...(places[i].ski && { ski: places[i].ski }), ...place }; else if (place.id === 'gps') places.unshift(place); else places.push(place);
  activeId = place.id;
  savePlaces();
  navigator.storage?.persist?.().catch(() => {});
}

// ---------- Dienste ----------
const onChange = (place) => {
  const p = active();
  if (!p || placeKey(place) !== placeKey(p)) return;
  // Für GPS-Orte kennt nur der Warndienst den Namen der Gemeinde
  const cell = p.id === 'gps' && alerts.get(p)?.data?.cell;
  if (cell && p.name !== cell) amendPlace(p, { name: cell });
  nameGps(p);
  render();
};
/** Im Ausland heißt der eigene Standort nach dem nächsten Ort aus data/towns/, ohne Abfrage bei einem Dienst */
const ME = 'Mein Standort';
let named = { key: '', at: 0 };
async function nameGps(p) {
  const key = placeKey(p);
  if (p.id !== 'gps' || p.name !== ME || inGermany(p) || (named.key === key && nowSec() - named.at < 120)) return;
  named = { key, at: nowSec() };
  const name = await nearestTown(p, (f) => getJson(`./data/towns/${f}.json`)).catch(() => null);
  const now = active(); // kann inzwischen ein anderer sein
  if (!name || now?.id !== 'gps' || placeKey(now) !== key || now.name !== ME) return;
  amendPlace(now, { name });
  render();
}
const forecast = new Service({ name: 'forecast', url: (p) => forecastUrl(p), parse: parseForecast, maxAge: 20 * 60, onChange });
const models = Object.fromEntries(Object.entries(MODELS).map(([k, id]) => [k, new Service({ name: `model-${k}`, url: (p) => forecastUrl(p, id), parse: parseForecast, maxAge: 60 * 60, onChange })]));
const accuracy = new Service({ name: 'accuracy', url: accuracyUrl, parse: parseAccuracy, maxAge: 3 * 3600, onChange }); // Vergleich der Modelle
const ski = new Service({ name: 'ski', url: skiUrl, parse: parseSki, maxAge: 60 * 60, onChange, keyOf: skiKey });
const skiAlt = new Service({ name: 'skialt', fetch: (p, now) => fetchBackup(p, now, tzOf(p), getJson), parse: parseBackup, maxAge: 60 * 60, onChange, keyOf: skiKey }); // Ersatz, nur bei Ausfall geladen
const avalanche = new Service({ name: 'avalanche', fetch: (p, now) => fetchAvalanche(p, now, getJson), parse: parseAvalanche, maxAge: 60 * 60, onChange, keyOf: avKey });
const sea = new Service({ name: 'sea', url: (p) => seaUrl(p), parse: parseSea, maxAge: 3 * 3600, onChange }); // nur an der Küste geladen
const beachSources = Object.fromEntries(Object.entries(BEACH_SOURCES).map(([name, { url, parse, maxAge }]) => [name, new Service({ name, url, parse, maxAge, onChange })])); // je Land, js/beach-sources.js
const dwd = new Service({ name: 'dwd', url: async (p, now) => dwdUrl((await findStation(p)) ?? p, now, tzOf(p)), parse: (json, p) => parseDwd(json, p, tzOf(p)), maxAge: 30 * 60, onChange });
const met = new Service({ name: 'met', url: async (p) => metForecastUrl(p, await findElevation(p)), parse: (json, p) => parseMet(json, p, tzOf(p)), maxAge: 60 * 60, onChange });
// Umgebung: Orte aus data/towns/, dazu eine Abfrage für alle zusammen. Gespeichert wird nur die Kurzfassung je Tag
const around = Object.fromEntries(Object.keys(SCOPES).map((scope) => [scope, new Service({ name: `around-${scope}`, maxAge: 3 * 3600, keepOnlyLatest: true, onChange: () => render(), parse: parseAround,
  fetch: async (p, now) => { const pick = await pickTowns(p, scope, (f) => getJson(`./data/towns/${f}.json`)); return shrinkAround(await getJson(aroundUrl(pick.towns)), pick, now); } })]));
const alerts = new Service({ name: 'alerts', url: alertsUrl, parse: parseAlerts, maxAge: 5 * 60, onChange });
const radar = new Service({ // in Reichweite der DWD-Radare mit Vorhersage, sonst weltweit von RainViewer
  name: 'radar', url: (p, now) => (hasDwdRadar(p) ? radarUrl(p, now) : RAINVIEWER_INDEX), parse: (json, p) => (hasDwdRadar(p) ? parseRadar(json) : parseRainviewer(json, p)),
  saves: hasDwdRadar, maxAge: (p) => (hasDwdRadar(p) ? 5 : 2) * 60, // im Ausland ist die Liste der Bilder winzig, geladen werden nur neue
  onChange, keepOnlyLatest: true });
const wind = new Service({ name: 'wind', url: windUrl, parse: parseWind, maxAge: 60 * 60, onChange: () => render(), keepOnlyLatest: true }); // je Gebiet, nicht je Ort

/** DWD-Station zum Ort, einmal gesucht und gemerkt. Schlägt die Suche fehl, wählt der Dienst selbst die nächste. */
const stations = new Map();
const elevationOf = (p) => p.elev ?? [forecast, ...Object.values(models)].map((s) => s.get(p)?.data?.elevation).find((x) => x != null) ?? null;
const stationOf = (p) => stations.get(placeKey(p)) ?? read(`station:${placeKey(p)}`);
/** Höhe des Ortes. Fehlt sie (GPS, alte Einträge), einmal nachfragen und am Ort merken: ohne sie bekäme ein Tal die Bergstation */
const elevationTried = new Set();
async function findElevation(p) {
  if (elevationOf(p) !== null || elevationTried.has(placeKey(p))) return elevationOf(p);
  elevationTried.add(placeKey(p));
  try {
    const v = (await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${p.lat}&longitude=${p.lon}`))?.elevation?.[0];
    if (Number.isFinite(v)) amendPlace(p, { elev: v });
  } catch { /* dann ohne Höhe */ }
  return elevationOf(p);
}
async function findStation(p) {
  const elevation = await findElevation(p);
  const known = stationOf(p);
  if (known && (known.elevation !== null || elevation === null)) return known;
  try {
    const found = pickStation(await getJson(stationsUrl(p)), elevation);
    if (found) { stations.set(placeKey(p), found); write(`station:${placeKey(p)}`, found); }
    return found;
  } catch (e) {
    if (e.kind === 'uncovered') throw e;
    return known;
  }
}

/** Station für die Anzeige nachladen, nach Fehlern höchstens alle 30 Minuten */
const stationTried = new Map();
async function showStation(p) {
  loadSea(p); // jetzt ist die Höhe bekannt
  const key = `${placeKey(p)} ${elevationOf(p)}`;
  if (nowSec() - (stationTried.get(key) ?? 0) < 1800) return;
  stationTried.set(key, nowSec());
  const before = stationOf(p);
  const found = await findStation(p).catch(() => null);
  if (found && found !== before) onChange(p);
}

// ---------- Gezeiten ----------
// Kein Dienst: Die Pegeldaten liegen bei der App, gerechnet wird auf dem Gerät. Einmal je Ort gesucht und gemerkt.
const tides = new Map(); // Ort → { v, station } oder { error, tried } oder { loading }
let tidePredictor = null;
/** Meldet true, wenn sich für die Anzeige etwas geändert hat */
async function loadTides(p, force = false) {
  const key = placeKey(p);
  const known = tides.get(key);
  if (known?.loading || (known?.error && !force && nowSec() - known.tried < 120) || (known?.v && (tidePredictor || !known.station?.h))) return false;
  const saved = known?.v ? known : read(`tide:${key}`);
  let t = saved?.v === TIDE_DATA ? saved : null;
  tides.set(key, { ...t, loading: true });
  try {
    if (!t) {
      const rows = (await Promise.all(tilesFor(p).map((f) => getJson(`./data/tides/${f}.json`)))).flat();
      t = { v: TIDE_DATA, station: pickTide(rows, p) };
      write(`tide:${key}`, t);
    }
    // Der Rechenteil (17 KB gepackt) kommt nur an der Küste dazu
    if (t.station?.h) tidePredictor ??= await import('../vendor/neaps/tide-predictor.js');
    tides.set(key, t);
  } catch (e) { tides.set(key, { ...t, v: null, error: e.message, tried: nowSec() }); }
  return true;
}

/** Meereswerte nur für Orte am Meer und nur, wenn sie zu sehen sind. Bojen und Strandvorhersagen nur auf der Strandseite */
function loadSea(p, force = false) {
  const station = tides.get(placeKey(p))?.station;
  const { view } = route();
  if (!station || !(view === 'beach' || (view === 'home' && atCoast(station, elevationOf(p))))) return;
  sea.load(p, force);
  if (view !== 'beach') return;
  for (const k of sourcesFor(station.c)) beachSources[k].load(p, force);
  if (station.c === 'AU') loadBeaches();
}

/** Adressen der Strandorte bei BeachSafe, nur in Australien. Bis dahin führt der Link zur Startseite */
let beaches = null;
let beachesAsked = false;
function loadBeaches() {
  if (beachesAsked) return;
  beachesAsked = true;
  getJson('./data/beaches-au.json').then((list) => { beaches = list; render(); }).catch(() => { beachesAsked = false; });
}

/** Zeilen auf der Startseite: Gezeiten und Strand, ohne Gezeiten (Ostsee) oder Meereswerte (Fluss) nur eine davon */
function seaRow(p, now) {
  const station = tides.get(placeKey(p))?.station;
  if (!atCoast(station, elevationOf(p))) return '';
  const t = tideOf(p, now);
  const e = sea.get(p);
  const cur = seaNow(e?.data, now);
  const gap = !e || (e.loading && !cur) ? '…' : '–';
  const none = e?.data && !e.data.length;
  return (t ? tideRow(station, t.events, tzOf(p), now) : '') + (none ? '' : beachRow({ temp: cur?.temp == null ? gap : `${int(cur.temp)}°`, wave: cur?.wave == null ? gap : `${waveText(cur.wave)} m` }));
}

/** Pegel und Ereignisse der nächsten 15 Tage, an einem Stück gerechnet und je Tag gemerkt. events = null: noch nicht rechenbar */
let tideCache = null;
function tideOf(p, now) {
  const { station } = tides.get(placeKey(p)) ?? {};
  if (!station?.h) return null;
  const tz = tzOf(p);
  if (!tidePredictor) return { station, tz, events: null };
  const today = dayKey(now, tz);
  const id = `${placeKey(p)} ${tz} ${today}`;
  if (tideCache?.id !== id) {
    const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
    const model = tideModel(tidePredictor, station);
    tideCache = { id, station, tz, days, model, events: model.events(startOfDay(today, tz) - 12 * 3600, startOfDay(addDays(today, DAYS_SHOWN), tz) + 36 * 3600) };
  }
  return tideCache;
}

/** Kopf mit Tageswahl für Gezeiten und Strand. path: Seite in der Adresse */
function dayFrame(p, day, path, title) {
  const now = nowSec();
  const tz = tzOf(p);
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(dayKey(now, tz), i));
  const key = days.includes(day) ? day : days[0]; // auch bei ungültigem Datum: heute
  const nav = (to, dir, label) => (!days.includes(to) ? '<span class="round" aria-hidden="true"></span>' : `<a class="round" href="#/${path}/${to}" data-act="day" aria-label="${label}: ${dayDateLong(to)}">${dir}</a>`);
  const rel = dayName(key, days[0], true);
  return { now, tz, days, key, isToday: key === days[0],
    head: `<div class="day-head">${nav(addDays(key, -1), '‹', 'Vorheriger Tag')}<h2>${title} <small>${rel === 'Heute' || rel === 'Morgen' ? `${rel}, ` : ''}${dayDateLong(key)}</small></h2>${nav(addDays(key, 1), '›', 'Nächster Tag')}</div>` };
}

function renderTide(p, day) {
  const { now, key, head } = dayFrame(p, day, 'gezeiten', 'Gezeiten');
  const entry = tides.get(placeKey(p));
  let body;
  if (entry?.error) body = `<div class="notice bad" role="alert"><strong>Gezeiten konnten nicht geladen werden.</strong> ${esc(entry.error)}.<br>${retryBtn('tide')}</div>`;
  else if (!entry || entry.loading) body = '<p class="notice">Gezeiten werden geladen …</p>';
  else if (!entry.station) body = '<p class="notice">In der Nähe dieses Ortes gibt es keinen Pegel mit Gezeiten.</p>';
  else if (entry.station.flat) body = `${head}<p class="notice">Hier gibt es kaum Gezeiten. <a href="#/strand">Zum Strand</a></p>`;
  else body = head + (optional(() => tideHtml({ ...tideOf(p, now), key, now, beach: sea.get(p)?.data?.length !== 0 })) || '<p class="notice bad">Die Gezeiten lassen sich gerade nicht berechnen.</p>');
  setHtml($('view-tide'), body + tzNote(p, now));
}

function renderBeach(p, day) {
  const { now, tz, days, key, isToday, head } = dayFrame(p, day, 'strand', 'Strand');
  const entry = tides.get(placeKey(p));
  let body;
  if (entry?.error) body = `<div class="notice bad" role="alert"><strong>Strandwetter konnte nicht geladen werden.</strong> ${esc(entry.error)}.<br>${retryBtn('tide')}</div>`;
  else if (!entry || entry.loading) body = '<p class="notice">Strandwetter wird geladen …</p>';
  else if (!entry.station || sea.get(p)?.data?.length === 0) body = '<p class="notice">Dieser Ort liegt nicht am offenen Meer.</p>';
  else {
    const { station } = entry;
    const e = sea.get(p);
    const sky = shown(p).e;
    const weather = sky?.data;
    const ids = sourcesFor(station.c);
    const fresh = (id, pick) => { // undefined = gibt es hier nicht, 'wait' = lädt, null = unbekannt
      if (!ids.includes(id) || !isToday) return undefined;
      const x = beachSources[id].get(p);
      if (x?.data && !x.error && !Object.keys(x.data).length) return undefined;
      return pick(x?.data) ?? (!x || (x.loading && !x.data) ? 'wait' : null);
    };
    const failed = [[sea, 'sea', 'Wellen und Wassertemperatur'], ...ids.map((id) => [beachSources[id], id, BEACH_SOURCES[id].label])].filter(([s]) => s.get(p)?.error);
    const problems = failed.map(([s, what, label]) => { const x = s.get(p); return `<div class="notice bad" role="alert"><strong>Nicht erreichbar: ${label}.</strong> ${esc(x.error.message)}. ${
      x.data ? `Du siehst Daten von ${dateTime(x.at, tz, now)} Uhr (${age(x.at, now)}).` : ''}<br>${retryBtn(what)}</div>`; }).join('');
    const t = tideOf(p, now);
    body = `${head}${sky?.data || sky?.error ? forecastNotice(p, now) : ''}${problems}${!e || (e.loading && !e.data) ? '<p class="card sea is-loading">Wellen werden geladen …</p>' : optional(() => beachHtml({ hours: e.data ?? [], weather: weather?.hours, key, tz, now: isToday ? now : null,
      link: station.c === 'AU' ? beachLink(p, beaches) : null, buoy: fresh('buoy', (d) => freshBuoy(d, now)), gauge: fresh('gauge', (d) => freshGauge(d, now, seaNow(e.data, now)?.temp)), beach: fresh('noaa', (d) => freshBeach(d, now, tz)), credits: ids.map((id) => BEACH_SOURCES[id].credit) }))}${
      t?.events ? `<a class="card link-row" href="#/gezeiten/${key}">${tideText(t.events, key, tz)}<span class="chev" aria-hidden="true">›</span></a>` : ''}<a class="card link-row" href="#/tag/${key}">Wetter Stunde für Stunde<span class="chev" aria-hidden="true">›</span></a>${
      optional(() => beachDays({ hours: e?.data ?? [], weatherDays: weather ? buildDays(weather, now) : null, tz, key, days }))}`;
  }
  setHtml($('view-beach'), body + tzNote(p, now));
}

// ---------- Ski ----------
/** Für Orte in den österreichischen Bergen bietet die Startseite Skiwetter an, sonst nur, wenn es eingerichtet ist */
const skiCountry = (p) => placeArea(p).country === 'Österreich' && (elevationOf(p) ?? 0) >= 450;
let skiError = '';
let skiEdit = false; // Gebiet oder Höhen ändern ist aufgeklappt
let skiAreas = null; // Liste der Skigebiete, erst beim Einrichten geladen
const avalancheOf = (p) => (statesOf(p.ski?.regions).length ? avalanche.get(p) : null);
function loadAreas() {
  if (skiAreas) return;
  skiAreas = { list: null };
  getJson('./data/ski-at.json').then((list) => { skiAreas = { list }; }, () => { skiAreas = { list: [] }; setTimeout(() => { skiAreas = null; }, 5000); })
    .then(() => { if (route().view === 'ski') render(); });
}
function setSki(p, value) {
  p.ski = value;
  skiError = ''; skiEdit = false;
  savePlaces();
  document.activeElement?.blur();
  render();
  scrollTo(0, 0);
  refresh();
}
let skiCache = null;
const needsSkiBackup = (p) => { const e = ski.get(p); return Boolean(e?.error) && (!e.data || nowSec() - e.at > 3 * 3600); };
function skiOf(p, now) {
  const [main, alt] = p.ski ? [ski.get(p), skiAlt.get(p)] : [];
  const backup = Boolean(p.ski && alt?.data && alt.at > (main?.at ?? 0) && needsSkiBackup(p));
  const e = backup ? alt : main;
  if (!e?.data) return null;
  const av = avalancheOf(p);
  const id = `${backup} ${skiKey(p)} ${avKey(p)} ${e.at} ${av?.at} ${Math.floor(now / 3600)}`;
  if (skiCache?.id !== id) skiCache = { id, days: withAvalanche(skiDays(e.data, now), av?.data), tz: e.data.tz, at: e.at, backup: backup && e.data };
  return skiCache;
}
function renderSki(p, day) {
  if ($('view-ski').contains(document.activeElement) && document.activeElement.matches('input')) return; // Eingabe nicht überschreiben
  const now = nowSec();
  const e = p.ski ? ski.get(p) : null;
  const data = skiOf(p, now);
  let html = '';
  if (data?.backup) html += skiBackupHtml(data.backup, data.tz, p.ski.peak, data.days[0]?.key !== dayKey(now, data.tz));
  else if (e?.error) {
    html += `<div class="notice bad" role="alert"><strong>Skiwetter konnte nicht geladen werden.</strong> ${esc(e.error.message)}. ${
      data ? `Du siehst Daten von ${dateTime(e.at, data.tz, now)} Uhr (${age(e.at, now)}).` : 'Es sind keine älteren Daten gespeichert.'}<br>${retryBtn('ski')}</div>`;
  }
  const chosen = data?.days.find((d) => d.key === day);
  const tz = data?.tz ?? tzOf(p);
  const danger = (k) => avalancheHtml({ ski: p.ski, entry: avalancheOf(p), today: dayKey(now, tz), day: k, now, tz, retry: retryBtn('avalanche') });
  if (chosen) {
    const i = data.days.indexOf(chosen);
    const nav = (to, dir, label) => (to ? `<a class="round" href="#/ski/${to.key}" data-act="day" aria-label="${label}: ${dayDateLong(to.key)}">${dir}</a>` : '<span class="round" aria-hidden="true"></span>');
    html += `<div class="day-head">${nav(data.days[i - 1], '‹', 'Vorheriger Tag')}<h2>Ski <small>${i < 2 && dayName(chosen.key, dayKey(now, data.tz)).length > 3 ? `${dayName(chosen.key, dayKey(now, data.tz))}, ` : ''}${dayDateLong(chosen.key)}</small></h2>${nav(data.days[i + 1], '›', 'Nächster Tag')}</div>
      ${skiDayHtml({ ski: p.ski, day: chosen, tz: data.tz, now })}${danger(chosen.key)}${skiNote(data.at, now, data.backup)}`;
  } else {
    html += `<h2>Skiwetter${p.ski?.name ? ` <small>${esc(p.ski.name)}</small>` : ''}</h2>`;
    if (data?.days.length) html += skiHomeHtml({ days: data.days, today: dayKey(now, data.tz) });
    else if (p.ski && !e?.error) html += e?.data ? '<p class="notice bad">Die gespeicherten Daten sind abgelaufen.</p>' : '<p class="notice">Skiwetter wird geladen …</p>';
    if (p.ski) html += danger();
    if (!p.ski || skiEdit) {
      loadAreas();
      const near = skiAreas.list && nearAreas(skiAreas.list, p);
      html += skiAreasHtml(near, p.ski) + skiForm(p.ski, elevationOf(p), skiError, near?.length);
    } else html += '<button type="button" class="link ski-change" data-act="ski-edit">Skigebiet oder Höhen ändern</button>';
    if (data) html += skiNote(data.at, now, data.backup);
  }
  setHtml($('view-ski'), html);
}
document.addEventListener('submit', (ev) => {
  if (ev.target.dataset.form !== 'ski') return;
  ev.preventDefault();
  const p = active();
  const heights = checkHeights(ev.target.valley.value, ev.target.peak.value);
  if (typeof heights === 'string') { skiError = heights; ev.target.querySelector('.ski-error').textContent = heights; return; }
  setSki(p, { ...p.ski, ...heights });
});

function refresh(force = false) {
  const p = active();
  if (!p) return;
  if (source !== 'auto') SOURCES_LIST[source].service.load(p, force).then(() => showStation(p));
  else loadAuto(p, force);
  alerts.load(p, force);
  nameGps(p);
  loadTides(p).then((changed) => { if (changed) onChange(p); loadSea(p, force); });
  if (['home', 'day'].includes(route().view)) accuracy.load(p); // nur Zusatz: nie erzwungen, das schont das Abfragelimit
  if (route().view === 'radar') radar.load(p, force); // Karten nur laden, wenn sie zu sehen sind
  if (route().view === 'wind') wind.load(windArea(p), force);
  if (route().view === 'around' && aroundView) around[aroundView.scope].load(p, force);
  if (p.ski && ['home', 'ski'].includes(route().view)) {
    ski.load(p, force).then(() => { if (needsSkiBackup(p)) skiAlt.load(p, force); });
    if (statesOf(p.ski.regions).length) avalanche.load(p, force);
  }
}

const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const tzOf = (p) => forecast.get(p)?.data?.tz ?? p.tz ?? Object.values(models).map((s) => s.get(p)?.data?.tz).find(Boolean) ?? (p.id === 'gps' ? deviceTz() : null) ?? DEFAULT_TZ;

// ---------- Quelle der Vorhersage ----------
/** Auswahlmenü: Name im Menü, Beschreibung darunter, Dienst */
const SOURCES_LIST = {
  auto: { group: '', name: 'Automatisch (empfohlen)' },
  om: { group: 'Open-Meteo', name: 'Beste Mischung', text: 'Open-Meteo, beste Mischung', service: forecast },
  ecmwf: { group: 'Open-Meteo', name: 'ECMWF (Europa)', text: 'Modell ECMWF', service: models.ecmwf },
  ukmo: { group: 'Open-Meteo', name: 'UKMO (Großbritannien)', text: 'Modell UKMO', service: models.ukmo },
  icon: { group: 'Open-Meteo', name: 'ICON (Deutschland)', text: 'Modell ICON', service: models.icon },
  gfs: { group: 'Open-Meteo', name: 'GFS (USA)', text: 'Modell GFS', service: models.gfs },
  met: { group: 'Norwegischer Wetterdienst', name: 'MET Norway (Yr)', text: 'MET Norway (Yr)', service: met },
  dwd: { group: 'Deutscher Wetterdienst', name: 'DWD-Station', text: 'DWD-Station', service: dwd },
};
let source = 'auto';
function loadSource() { const s = read('source'); source = Object.hasOwn(SOURCES_LIST, s ?? '') ? s : 'auto'; }
loadSource();

/** Liegt der Ort in Deutschland? Beim eigenen Standort weiß es der Warndienst, solange gilt grob der Kartenausschnitt */
function inGermany(p) {
  if (p.id !== 'gps') return placeArea(p).country === 'Deutschland';
  const e = alerts.get(p);
  return e?.data ? true : e?.error?.kind === 'uncovered' ? false : windArea(p) === GERMANY;
}
/** Reihenfolge bei "Automatisch" (Wunsch vom 29.12.2026): in Deutschland zuerst der DWD */
const autoOrder = (p) => (inGermany(p) ? ['dwd', 'om', 'met'] : ['om', 'met', 'dwd']);
const entryOf = (p, k) => SOURCES_LIST[k].service.get(p);
/** Quelle ist ausgefallen und hat nichts Brauchbares mehr */
function isDown(e) { return Boolean(e?.error) && (!e.data || nowSec() - e.at > 3 * 3600); }

/** Der Reihe nach laden, bis eine Quelle etwas liefert. So bleibt es im Normalfall bei einem Abruf */
async function loadAuto(p, force = false) {
  // Der Warndienst sagt, ob der eigene Standort in Deutschland liegt. Fernab ist das klar, und hängt er, geht es nach 4 Sekunden ohne ihn weiter
  const asked = p.id === 'gps' && windArea(p) === GERMANY && alerts.load(p, force);
  if (asked) await Promise.race([asked, new Promise((done) => { setTimeout(done, 4000); })]);
  const order = autoOrder(p);
  asked?.then?.(() => { if (autoOrder(p)[0] !== order[0] && placeKey(active() ?? {}) === placeKey(p)) loadAuto(p); }); // Antwort kam später und ändert die erste Wahl
  for (const k of order) {
    await SOURCES_LIST[k].service.load(p, force);
    if (!isDown(entryOf(p, k))) break;
  }
  if (!forecast.get(p)?.loading) showStation(p); // erst danach ist die Höhe des Ortes bekannt
}

/** Welche Vorhersage gerade zu sehen ist. backup: Name der ausgefallenen ersten Wahl, für die gerade eine andere Quelle einspringt */
function shown(p) {
  if (source !== 'auto') return { e: entryOf(p, source), used: source, backup: null };
  const order = autoOrder(p).filter((k) => entryOf(p, k)?.error?.kind !== 'uncovered'); // keine Station ist kein Ausfall
  const first = order[0];
  if (!isDown(entryOf(p, first))) return { e: entryOf(p, first), used: first, backup: null };
  const good = order.find((k) => entryOf(p, k)?.data && !isDown(entryOf(p, k)) && nowSec() - entryOf(p, k).at < 3 * 3600);
  if (good) return { e: entryOf(p, good), used: good, backup: first };
  // Alles ausgefallen: der neueste gespeicherte Stand, mit Meldung und Alter
  const used = order.filter((k) => entryOf(p, k)?.data).sort((a, b) => entryOf(p, b).at - entryOf(p, a).at)[0] ?? first;
  return { e: entryOf(p, used), used, backup: null };
}
const SHORT = { om: 'Open-Meteo', met: 'MET Norway', dwd: 'Der DWD' };

/** Auswahl offen: So lange nicht neu zeichnen, sonst klappt das Menü zu */
let picking = 0;
document.addEventListener('pointerdown', (ev) => { picking = ev.target.closest?.('.source select') ? Date.now() : 0; });
document.addEventListener('focusout', (ev) => { if (ev.target.closest?.('.source select')) picking = 0; });
document.addEventListener('change', (ev) => {
  if (!ev.target.closest?.('.source select')) return;
  picking = 0;
  const byKeyboard = ev.target.matches(':focus-visible');
  source = ev.target.value;
  if (!write('source', source)) toast('Die Auswahl gilt nur, bis du die App schließt.');
  render();
  refresh();
  if (byKeyboard) document.querySelector('main > section:not([hidden]) .source select')?.focus({ preventScroll: true });
});

const stationText = (s) => `${esc(s.name)}${s.height === null ? '' : `, ${Math.round(s.height)} m hoch`}${s.km === null ? '' : `, ${s.km < 1 ? 'unter 1' : Math.round(s.km)} km entfernt`}`;

/** Auswahl der Quelle, darunter was gerade angezeigt wird und die Wetterstation zum Ort */
function sourceHtml(view, p) {
  const { e, used } = shown(p);
  const near = stationOf(p);
  const elevation = elevationOf(p);
  const { text } = SOURCES_LIST[used];
  const lines = [];
  if (used === 'dwd') {
    // Nach einem Stationswechsel gehören ältere Daten noch zur alten Station
    const own = e?.data?.station;
    const s = !own ? near : !near ? own : near.name === own.name ? near : { ...own, km: null };
    lines.push(`<b>${e?.data ? 'Angezeigt' : 'Gewählt'}: ${text}${s ? ` ${stationText(s)}` : ''}</b>`);
    const higher = !s || s.height === null || elevation === null ? 0 : s.height - elevation;
    if (Math.abs(higher) >= 200) lines.push(`Achtung: ${Math.round(Math.abs(higher))} m ${higher > 0 ? 'höher' : 'tiefer'} als dein Ort, Temperatur und Wind weichen ab.`);
  } else {
    lines.push(`<b>${e?.data ? 'Angezeigt' : 'Gewählt'}: ${text}</b>${elevation === null ? '' : ` (${Math.round(elevation)} m)`}`);
    if (near) lines.push(`Nächste DWD-Station: ${stationText(near)}`);
  }
  const option = ([k, x]) => `<option value="${k}"${k === source ? ' selected' : ''}>${x.name}</option>`;
  const all = Object.entries(SOURCES_LIST);
  const groups = [...new Set(all.map(([, x]) => x.group))].map((g) => [g, all.filter(([, x]) => x.group === g)]);
  return `<div class="source card"><label for="source-${view}">Vorhersage von</label><select id="source-${view}">${
    groups.map(([g, list]) => (g ? `<optgroup label="${g}">${list.map(option).join('')}</optgroup>` : list.map(option).join(''))).join('')}</select><small>${lines.join('<br>')}</small></div>`;
}

// ---------- Navigation über die Adresse (#/…), damit die Zurück-Geste funktioniert ----------
/** Tag in der Adresse, undefined wenn er fehlt oder es ihn nicht gibt */
function dayIn(path, hash) {
  const key = new RegExp(`^#/${path}/(\\d{4}-\\d{2}-\\d{2})$`).exec(hash)?.[1];
  return key && addDays(key, 0) === key ? key : undefined;
}
function route() {
  const h = location.hash;
  const day = dayIn('tag', h);
  if (h === '#/orte' || h.startsWith('#/orte/') || !active()) return { view: 'places', shared: h.startsWith('#/orte/') ? LINK.exec(h)?.[1] ?? '' : undefined };
  if (day) return { view: 'day', day };
  for (const [path, view] of [['sonne', 'sky'], ['gezeiten', 'tide'], ['strand', 'beach'], ['ski', 'ski']]) {
    if (h === `#/${path}` || h.startsWith(`#/${path}/`)) return { view, day: dayIn(path, h) };
  }
  if (h === '#/radar') return { view: 'radar' };
  if (h === '#/wind') return { view: 'wind' };
  if (h === '#/umgebung' || h === '#/umgebung/karte') return { view: 'around', full: h.endsWith('karte') };
  return { view: 'home' };
}
let depth = 0; // Schritte innerhalb der App, sonst würde "Zurück" die App verlassen
let homeScroll = 0;
let lastRoute = null;

function go(hash, replace = false) {
  if (replace) { history.replaceState(history.state, '', hash); onRoute(); } else location.hash = hash;
}
/** Vollbild ist ein eigener Schritt, damit auch die Zurück-Geste es schließt */
function closeFull() { if (depth > 0) history.back(); else go('#/umgebung', true); }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && route().full) closeFull(); });
function goBack() { if (depth > 0) history.back(); else go('#/', true); }

window.addEventListener('hashchange', () => {
  if (history.state?.depth === undefined) history.replaceState({ depth: depth + 1 }, '');
  onRoute();
});

function onRoute() {
  depth = history.state?.depth ?? 0;
  if (lastRoute?.view === 'home') homeScroll = lastScroll;
  picking = 0;
  const r = route();
  const changed = r.view !== lastRoute?.view || r.day !== lastRoute?.day || r.shared !== lastRoute?.shared;
  if (r.view !== 'radar') radarView?.stop();
  if (r.view !== 'wind') windView?.leave();
  if (r.view === 'radar' && r.view !== lastRoute?.view) radarView?.latest();
  if (changed) { chartHour = null; showPast = false; openHours.clear(); }
  lastRoute = r;
  render();
  if (changed) {
    if (r.view === 'home') scrollTo(0, homeScroll);
    else scrollTo(0, 0);
    $('main').focus({ preventScroll: true });
  }
  refresh();
}
let lastScroll = 0;
addEventListener('scroll', () => { if (lastRoute?.view === 'home') lastScroll = scrollY; }, { passive: true });

// ---------- Darstellung ----------
let radarView = null;
let windView = null;
let aroundView = null;
const openAlerts = new Set();

function setHtml(el, html) { if (el.lastHtml !== html) { el.innerHTML = html; el.lastHtml = html; return true; } return false; }

function render() {
  const r = route();
  const p = active();
  for (const v of ['home', 'day', 'radar', 'wind', 'around', 'sky', 'tide', 'beach', 'ski', 'places']) $(`view-${v}`).hidden = v !== r.view;
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = a.dataset.nav === (['day', 'sky', 'tide', 'beach', 'ski'].includes(r.view) ? 'home' : r.view);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('nav').hidden = !p;
  document.body.classList.toggle('is-map', r.view === 'radar' || r.view === 'wind');
  document.body.classList.toggle('is-full', Boolean(r.full));
  for (const id of ['top', 'nav']) $(id).inert = Boolean(r.full);
  renderTop(r, p);
  const busy = Date.now() - picking < 30000;
  if (r.view === 'home' && !busy) renderHome(p);
  if (r.view === 'day' && !busy) renderDay(p, r.day);
  if (r.view === 'sky') renderSky(p, r.day);
  if (r.view === 'tide') renderTide(p, r.day);
  if (r.view === 'beach') renderBeach(p, r.day);
  if (r.view === 'ski') renderSki(p, r.day);
  if (r.view === 'places') renderPlaces();
  if (r.view === 'radar') {
    radarView ??= new RadarView($('view-radar'), { onRetry: () => radar.load(active(), true), locate, onMe: (me) => { setGps(me); render(); refresh(); } });
    radarView.update(p, radar.get(p), tzOf(p), !hasDwdRadar(p));
  }
  if (r.view === 'around') {
    aroundView ??= new AroundView($('view-around'), { onScope: () => { render(); refresh(); }, onRetry: () => around[aroundView.scope].load(active(), true), onOpen: openTown,
      onFull: (on) => (on ? go('#/umgebung/karte') : closeFull()), locate, onMe: (me) => { setGps(me); render(); refresh(); } });
    aroundView.update(p, around[aroundView.scope].get(p), tzOf(p), r.full);
  }
  if (r.view === 'wind') {
    windView ??= new WindView($('view-wind'), { onRetry: () => wind.load(windArea(active()), true), locate, onMe: (me) => { setGps(me); render(); refresh(); } });
    windView.update(p, wind.get(windArea(p)), tzOf(p), shown(p).e?.data?.hours);
  }
}

function renderTop(r, p) {
  let html;
  if (r.view === 'places') html = '<h1>Orte</h1>';
  else {
    const title = `<h1><a href="#/orte" class="place"><span class="name">${p.id === 'gps' ? '<span class="gps" aria-label="Mein Standort">◎</span> ' : ''}${esc(p.name)}</span><span aria-hidden="true" class="chev">▾</span></a></h1>`;
    html = (['day', 'sky', 'tide', 'beach', 'ski'].includes(r.view) ? '<button type="button" class="back" data-act="back" aria-label="Zurück">‹</button>' : '') + title;
    if (r.view !== 'home') html += alertBadge(p);
  }
  setHtml($('top'), html);
}

/** Kurzhinweis auf Warnungen in Tages- und Kartenansicht */
function alertBadge(p) {
  const s = alertState(alerts.get(p), nowSec());
  if (s.kind === 'none' || s.kind === 'uncovered' || (s.kind === 'checking' && !s.list.length)) return '';
  if (!s.list.length) return '<a class="badge unknown" href="#/">Warnungen unbekannt</a>';
  return `<a class="badge lv${s.list[0].level}" href="#/">⚠ ${s.list.length === 1 ? '1 Warnung' : `${s.list.length} Warnungen`}</a>`;
}

const retryBtn = (what) => `<button type="button" class="link" data-act="retry" data-what="${what}">Erneut versuchen</button>`;
const dwdLink = '<a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html" target="_blank" rel="noopener">Warnungen beim DWD ansehen</a>';

function alertsHtml(p, now) {
  const s = alertState(alerts.get(p), now);
  const e = alerts.get(p);
  const where = s.cell ? ` für ${esc(s.cell)}` : '';
  let head = '';
  if (s.kind === 'uncovered') head = '<p class="notice">Für diesen Ort gibt es keine DWD-Warnungen. Der DWD warnt nur für Deutschland.</p>';
  if (s.kind === 'failed') {
    const old = s.at === null ? '' : s.list.length ? ` Unten steht der letzte bekannte Stand (${age(s.at, now)}).`
      : ` Bei der letzten erfolgreichen Abfrage (${age(s.at, now)}) lag keine jetzt noch gültige Warnung vor. Das kann überholt sein.`;
    head = `<div class="notice bad" role="alert"><strong>Warnungen konnten nicht geprüft werden.</strong> ${esc(e.error.message)}. Es ist unbekannt, ob aktuell Warnungen gelten.${old}<br>${retryBtn('alerts')} · ${dwdLink}</div>`;
  }
  if (s.kind === 'checking') {
    head = `<p class="allclear checking"><span aria-hidden="true">…</span> Warnungen werden geprüft <small>${s.at && s.list.length ? `Unten steht der Stand ${age(s.at, now)}.` : 'DWD wird abgefragt'}</small></p>`; // gleiche Höhe wie das Ergebnis, sonst springt die Seite
  }
  if (s.kind === 'none') head = `<p class="allclear"><span aria-hidden="true">✓</span> Keine amtlichen Warnungen${where} <small>DWD, geprüft ${age(s.at, now)}</small></p>`;
  const cards = s.list.map((a) => {
    const began = a.start === null || a.start <= now;
    const period = `${a.start === null ? '' : began ? `seit ${dateTime(a.start, DEFAULT_TZ, now)}` : `ab ${dateTime(a.start, DEFAULT_TZ, now)}`}${
      a.end === null ? ', Ende offen' : ` bis ${endTime(a.end, DEFAULT_TZ, now)}`}`;
    return `<details class="alert lv${a.level}" data-alert="${esc(a.id)}"${openAlerts.has(a.id) ? ' open' : ''}>
      <summary><span class="lvl">${esc(a.label)}</span><strong>${esc(a.title)}</strong><span class="period">${period} Uhr</span><span class="more"></span></summary>
      ${a.description ? `<h3>Beschreibung</h3><p>${esc(a.description.trim())}</p>` : ''}
      <h3>Verhaltenshinweis</h3><p>${a.instruction ? esc(a.instruction.trim()) : 'Der DWD hat zu dieser Warnung keinen Hinweis veröffentlicht.'}</p></details>`;
  }).join('');
  const foot = s.kind === 'active' ? `<p class="stand">Deutscher Wetterdienst${where}, geprüft ${age(s.at, now)}</p>` : '';
  return `<section aria-label="Amtliche Warnungen">${head}${cards}${foot}</section>`;
}

function forecastNotice(p, now) {
  const { e, used, backup } = shown(p);
  const retry = retryBtn(used === 'om' ? 'forecast' : used);
  if (backup) {
    return `<div class="notice"><strong>${SHORT[backup]} ist gerade nicht verfügbar.</strong> ${esc(entryOf(p, backup).error.message)}. Du siehst stattdessen die Vorhersage von ${used === 'dwd' ? 'der DWD-Station' : SHORT[used]}, geladen ${age(e.at, now)}.<br>${retryBtn(backup === 'om' ? 'forecast' : backup)}</div>`;
  }
  if (e?.error) {
    return `<div class="notice bad" role="alert"><strong>Vorhersage konnte nicht geladen werden.</strong> ${esc(e.error.message)}. ${
      e.data ? `Du siehst Daten von ${dateTime(e.at, tzOf(p), now)} Uhr (${age(e.at, now)}).` : 'Es sind keine älteren Daten gespeichert.'}<br>${retry}</div>`;
  }
  if (e?.data && now - e.at > 2 * 3600) return `<p class="notice">Daten sind ${age(e.at, now)} geladen worden${e.loading ? ', werden aktualisiert …' : `. ${retry}`}</p>`;
  if (!e?.data) return '<p class="notice">Vorhersage wird geladen …</p>';
  return '';
}

function tzNote(p, now) {
  const tz = tzOf(p);
  const here = deviceTz();
  return time(now, tz) === time(now, here) && dayKey(now, tz) === dayKey(now, here) ? '' :
    `<p class="stand">Ortszeit, dort jetzt ${time(now, tz)} Uhr</p>`;
}

/** Lizenzen verlangen die Nennung, deshalb steht alles hier, aber eingeklappt */
const sourcesHtml = () => `<footer class="sources">${info('sources', `<p><a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0) · <a href="https://www.dwd.de/" target="_blank" rel="noopener">Deutscher Wetterdienst</a> über <a href="https://brightsky.dev/" target="_blank" rel="noopener">Bright Sky</a>, bearbeitet · <a href="https://www.met.no/en" target="_blank" rel="noopener">MET Norway</a> (CC BY 4.0), umgerechnet · <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende (ODbL) · <a href="https://openskimap.org/" target="_blank" rel="noopener">OpenSkiMap</a> (ODbL) · <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0), Auswahl · Natural Earth · <a href="https://avalanche.report/" target="_blank" rel="noopener">avalanche.report</a> (CC BY 4.0), gekürzt · <a href="https://github.com/openwatersio/neaps" target="_blank" rel="noopener">Neaps</a> · <a href="https://doi.org/10.17882/109129" target="_blank" rel="noopener">TICON-4</a>, Hart-Davis u. a. 2025 (CC BY 4.0, teils CC BY-NC 4.0), gekürzt · NOAA, Kartverket, CHS · Bojen: <a href="https://portal.aodn.org.au/" target="_blank" rel="noopener">IMOS/AODN</a> (CC BY 4.0), Auswahl · Wassertemperatur Nordsee: <a href="https://www.pegelonline.wsv.de/" target="_blank" rel="noopener">WSV Pegelonline</a> · US-Strände: <a href="https://www.weather.gov/" target="_blank" rel="noopener">NOAA</a>, umgerechnet</p>`, `Quellen<span id="version">Fassung ${VERSION}, ${VERSION_DATE}</span>`)}</footer>`;

/** Zusatzinhalte dürfen nie Warnungen oder Vorhersage mitreißen: Bei einem Fehler entfallen nur sie selbst. */
function optional(fn) { try { return fn(); } catch (e) { console.error(e); return ''; } }

/** Auf- und Untergang und Mondphase beim aktuellen Wetter, führt zur Seite "Sonne und Mond" */
function sunRow(p, now) {
  const tz = tzOf(p);
  const sun = sunTimes(p, tz, dayKey(now, tz));
  const cell = (label, arrow, t) => (t === null ? '' : `<div><dt>${label}</dt><dd><span class="sun-arrow" aria-hidden="true">${arrow}</span>${time(t + 30, tz)} Uhr</dd></div>`);
  const times = sun.always !== null ? `<div><dt>Sonne</dt><dd>${sunText(sun, tz)}</dd></div>` : cell('Sonnenaufgang', '↑', sun.rise) + cell('Sonnenuntergang', '↓', sun.set);
  return `<a class="now-sky" href="#/sonne"><dl>${times}</dl>${moonNow(p, tz, now)}<span class="chev" aria-hidden="true">›</span></a>`;
}

/** Eigene Seite für Sonne und Mond. Braucht keine Vorhersage und kein Netz. */
function renderSky(p, day) {
  const now = nowSec();
  const tz = tzOf(p);
  const today = dayKey(now, tz);
  let key = today;
  if (day > today) key = day;
  const nav = (to, dir, label) => (to < today ? '<span class="round" aria-hidden="true"></span>' : `<a class="round" href="#/sonne/${to}" data-act="day" aria-label="${label}: ${dayDateLong(to)}">${dir}</a>`);
  const rel = dayName(key, today, true);
  setHtml($('view-sky'), `<div class="day-head">${nav(addDays(key, -1), '‹', 'Vorheriger Tag')}
    <h2>${rel === 'Heute' || rel === 'Morgen' ? `${rel}, ` : ''}${dayDateLong(key)}</h2>${nav(addDays(key, 1), '›', 'Nächster Tag')}</div>
    ${optional(() => skyHtml(p, tz, key, key === today ? now : null)) || '<p class="notice bad">Sonne und Mond lassen sich gerade nicht berechnen.</p>'}${tzNote(p, now)}`);
}

function renderHome(p) {
  const now = nowSec();
  const { e, used } = shown(p);
  let html = alertsHtml(p, now) + forecastNotice(p, now);
  let picked = sourceHtml('home', p);
  if (e?.data) {
    const c = currentWeather(e.data, now);
    const days = buildDays(e.data, now);
    if (c) {
      html += `<section class="card now" aria-label="Aktuelles Wetter">
        ${icon(c.code, c.isDay, 'big', c.gust)}
        <div><div class="temp">${int(c.temp)}°</div></div>
        <div class="desc"><strong>${weatherText(c.code)}</strong>${c.feels === null ? '' : `<br>gefühlt ${int(c.feels)}°`}</div>
        <dl><div><dt>Wind</dt><dd>${windArrow(c.dir)}${int(c.wind)} km/h<small>aus ${windFrom(c.dir) || '–'}</small></dd></div>
          <div><dt>Böen</dt><dd>${int(c.gust)} km/h</dd></div>
          ${c.humidity === null ? '' : `<div><dt>Luftfeuchtigkeit</dt><dd>${int(c.humidity)} %</dd></div>`}
          </dl>${optional(() => sunRow(p, now))}${optional(() => seaRow(p, now))}${optional(() => (p.ski || skiCountry(p) ? skiRow(p.ski, skiOf(p, now)?.days, tzOf(p), now) : ''))}
        <p class="stand">${c.fromForecast ? `Aus der Vorhersage für ${time(c.t, e.data.tz)} Uhr` : `Stand ${time(c.t, e.data.tz)} Uhr`}, geladen ${age(e.at, now)} · ${used === 'om' ? 'Open-Meteo' : SOURCES_LIST[used].text}</p></section>`;
    }
    if (days.length) {
      const scale = tempScale(days);
      const today = dayKey(now, e.data.tz);
      const acc = accuracyData(p, now);
      const levels = days.map((d, i) => optional(() => dayAccuracy(acc, d.key, i)) || null);
      const row = (d, i) => `
        <li><a href="#/tag/${d.key}">
          <span class="d-name"><strong>${dayName(d.key, today)}</strong><small>${dayDate(d.key)}</small></span>
          ${icon(d.code, true, '', d.dayGust)}
          <span class="d-rain${(d.mm ?? 0) >= 0.1 ? '' : ' dry'}">${int(d.prob)} %<small>${mm(d.mm)} mm</small>${d.wetNight ? '<small>nachts</small>' : ''}</span>
          <span class="d-min">${int(d.min)}°</span>
          <span>${courseSvg(d, scale, startOfDay(d.key, e.data.tz), startOfDay(addDays(d.key, 1), e.data.tz))}${levels[i] ? dots(levels[i].level) : ''}</span>
          <span class="d-max">${int(d.max)}°</span><span class="chev" aria-hidden="true">›</span></a></li>`;
      const hourly = hourlyDays(days);
      const near = days.slice(0, hourly).map(row);
      const far = days.slice(hourly).map((d, i) => row(d, i + hourly));
      html += `<section aria-label="Tagesübersicht"><h2>${near.length === 1 ? '1 Tag' : `${near.length} Tage`} <small>Tag antippen für alle Stunden</small></h2><ul class="card days">${near.join('')}</ul>
        ${far.length ? `<h2>Danach <small>grober Trend</small></h2><ul class="card days">${far.join('')}</ul>` : ''}</section>`;
    } else html += '<p class="notice bad">Die gespeicherte Vorhersage ist abgelaufen.</p>';
    // Quelle erst nach den Tagen: Das Wetter zuerst, und die später geladene Station verschiebt nichts mehr
    html += picked + tzNote(p, now);
    picked = '';
  }
  html += picked; // ohne Vorhersage bleibt die Auswahl trotzdem erreichbar
  setHtml($('view-home'), html + sourcesHtml());
}

// ---------- Vorhersagegenauigkeit ----------
const dots = (level) => `<span class="dots" role="img" aria-label="Vorhersagegenauigkeit ${LEVEL_TEXT[level]}">${[1, 2, 3].map((n) => `<i${n <= level ? ' class="on"' : ''}></i>`).join('')}</span>`;
/** Vergleich der Modelle, höchstens 12 Stunden alt. Sonst lieber keine Angabe. */
function accuracyData(p, now) { const e = accuracy.get(p); return e?.data && now - e.at < 12 * 3600 ? e.data : null; }
const about = (v) => { const r = Math.round(v * 2) / 2; return `${Number.isInteger(r) ? r : nf1.format(r)}°`; };

function accuracyHtml(p, key, day, now) {
  const a = dayAccuracy(accuracyData(p, now), key, day);
  if (!a) {
    const e = accuracy.get(p);
    return `<p class="stand">Vorhersagegenauigkeit: ${e?.loading ? 'wird geladen …' : 'gerade unbekannt, der Vergleich der Modelle fehlt.'}</p>`;
  }
  const same = Math.round(a.lo) === Math.round(a.hi);
  const rain = day >= 7 ? 'Ob es an diesem Tag regnet, lässt sich so weit voraus kaum sagen.'
    : a.ofWet < 2 ? '' : a.wet === 0 ? 'Kein Modell erwartet nennenswerten Regen.'
      : `${a.wet === a.ofWet ? `Alle ${a.ofWet} Modelle erwarten` : `${a.wet} von ${a.ofWet} Modellen ${a.wet === 1 ? 'erwartet' : 'erwarten'}`} Regen (ab 1 mm).`;
  return `<section class="card acc" aria-label="Vorhersagegenauigkeit"><p><strong>Vorhersagegenauigkeit: ${LEVEL_TEXT[a.level]}</strong> ${dots(a.level)}</p>
    <p>Höchstwert ${same ? `${int(a.lo)}°` : `${int(a.lo)}° bis ${int(a.hi)}°`}. ${rain}</p></section>`;
}

// ---------- Tagesansicht ----------
const openHours = new Set(); // aufgeklappte Stunden
let showPast = false;
let chartHour = null; // in der Kurve angetippte Stunde

/** Zusatzangaben zu einer Stunde */
function hourMore(h, range) {
  const cells = [
    ['Gefühlt', h.feels === null ? null : `${int(h.feels)}°`],
    ['UV-Wert', h.uv === null ? null : `${int(h.uv)} <small>${uvText(h.uv)}</small>`],
    ['Sonne', h.sun === null ? null : `${int(h.sun)} Min.`],
    ['Wolken', h.cloud === null ? null : `${int(h.cloud)} %`],
    ['Wolken tief / mittel / hoch', (h.low ?? h.mid ?? h.high) === null ? null : `${int(h.low)} / ${int(h.mid)} / ${int(h.high)} %`],
    ['Modelle', !range ? null : Math.round(range.lo) === Math.round(range.hi) ? `${int(range.lo)}°` : `${int(range.lo)}° bis ${int(range.hi)}°`],
  ].filter(([, v]) => v !== null);
  return cells.length ? `<dl>${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : 'Diese Quelle liefert keine weiteren Angaben.';
}

/** Zweite Woche: vier Tagesabschnitte statt Stunden */
function partsHtml(d, tz) {
  return `<table class="hours parts"><thead><tr><th scope="col">Zeit</th><th scope="col"><span class="sr">Wetter</span></th><th scope="col">Min.</th><th scope="col">Max.</th><th scope="col" class="grp">Risiko</th><th scope="col">mm</th><th scope="col" class="grp">Böen km/h</th></tr></thead><tbody>${
    dayParts(d.hours, tz).map((x) => `<tr class="${rainClass(x.mm)}"><th scope="row">${x.name}<small>${x.from}–${x.to} Uhr</small></th><td class="ic">${icon(x.code, x.isDay, '', x.gust)}</td>
      <td class="w">${int(x.min)}°</td><td class="t">${int(x.max)}°</td><td class="grp p">${x.prob === null ? '–' : `${int(x.prob)}<i>%</i>`}</td><td class="m">${mm(x.mm)}</td><td class="grp g${gustClass(x.gust)}">${int(x.gust)}</td></tr>`).join('')}</tbody></table>`;
}

const rainClass = (v) => (v === null || v < 0.1 ? '' : v < 1 ? ' r1' : v < 4 ? ' r2' : ' r3');
const gustClass = (v) => ['', '', ' g1', ' g2'][gustLevel(v)];

function renderDay(p, key) {
  const now = nowSec();
  const { e, used } = shown(p);
  let html = forecastNotice(p, now);
  if (e?.data) {
    const { tz } = e.data;
    const days = buildDays(e.data, now);
    const i = days.findIndex((d) => d.key === key);
    if (i < 0) {
      html += `<p class="notice">Für ${dayDateLong(key)} liegt keine Vorhersage mehr vor.</p><p><button type="button" class="btn" data-act="back">Zur Übersicht</button></p>`;
    } else {
      const d = days[i];
      const today = dayKey(now, tz);
      const cur = hourAt(e.data, now);
      const labels = d.hours.map((h) => time(h.t, tz));
      const nav = (to, dir, label) => (to ? `<a class="round" href="#/tag/${to.key}" data-act="day" aria-label="${label}: ${dayDateLong(to.key)}">${dir}</a>` : '<span class="round" aria-hidden="true"></span>');
      const rel = dayName(d.key, today, true);
      const data = accuracyData(p, now);
      const range = (t) => rangeAt(data, t);
      const weekTwo = i >= hourlyDays(days);
      const past = d.hours.filter((h) => h.t + 3600 <= now);
      html += `<div class="day-head">${nav(days[i - 1], '‹', 'Vorheriger Tag')}
          <h2>${rel === 'Heute' || rel === 'Morgen' ? `${rel}, ` : ''}${dayDateLong(d.key)}</h2>${nav(days[i + 1], '›', 'Nächster Tag')}</div>
        <p class="day-sum">${int(d.min)}° bis ${int(d.max)}° · ${mm(d.mm)} mm Regen · Böen bis ${int(d.gust)} km/h<br>${optional(() => `<a href="#/sonne/${d.key}">${sunText(sunTimes(p, tz, d.key), tz)}</a>`)}${optional(() => { const t = tideOf(p, now); return t?.events && tideMatters(t.station, elevationOf(p)) ? `<br><a href="#/gezeiten/${d.key}">${tideText(t.events, d.key, t.tz)}</a>` : ''; })}</p>`;
      if (weekTwo) html += partsHtml(d, tz);
      else {
        html += `${optional(() => chartHtml(d.hours, { tz, now, picked: chartHour, range }))}
        <table class="hours"><thead>
          <tr><th scope="col" rowspan="2">Uhr</th><th scope="col" rowspan="2"><span class="sr">Wetter</span></th><th scope="col" rowspan="2">Temp.</th>
            <th scope="colgroup" colspan="2" class="grp">Regen</th><th scope="colgroup" colspan="2" class="grp">Wind km/h</th></tr>
          <tr><th scope="col" class="grp">Risiko</th><th scope="col">mm</th><th scope="col" class="grp">Mittel</th><th scope="col">Böen</th></tr></thead><tbody>${
          past.length ? `<tr class="fold"><td colspan="7"><button type="button" class="link" data-act="past" aria-expanded="${showPast}">${showPast ? 'Vergangene Stunden ausblenden' : past.length === 1 ? 'Vergangene Stunde anzeigen' : `${past.length} vergangene Stunden anzeigen`}</button></td></tr>` : ''}${
          d.hours.map((h, n) => {
            if (!showPast && h.t + 3600 <= now) return '';
            const twice = labels.indexOf(labels[n]) !== labels.lastIndexOf(labels[n]);
            const isNow = cur && h.t === cur.t;
            const open = openHours.has(h.t);
            return `<tr class="hour ${isNow ? 'is-now' : h.t < now ? 'past' : ''}${rainClass(h.mm)}${open ? ' open' : ''}"${isNow ? ' aria-current="time"' : ''} data-act="hour" data-t="${h.t}">
            <th scope="row"><button type="button" aria-expanded="${open}" aria-label="${labels[n]} Uhr, mehr Angaben">${labels[n]}</button>${twice ? `<small>${esc(tzShort(h.t, tz))}</small>` : ''}${isNow ? '<small>jetzt</small>' : ''}</th>
            <td class="ic">${icon(h.code, h.isDay, '', h.gust)}</td><td class="t">${int(h.temp)}°</td>
            <td class="grp p">${h.prob === null ? '–' : `${int(h.prob)}<i>%</i>`}</td><td class="m">${mm(h.mm)}</td>
            <td class="grp w">${windArrow(h.dir)}${int(h.wind)}</td><td class="g${gustClass(h.gust)}">${int(h.gust)}</td></tr>${
            open ? `<tr class="more-row"><td colspan="7">${hourMore(h, range(h.t))}</td></tr>` : ''}`;
          }).join('')}</tbody></table>
`;
      }
      html += `${optional(() => accuracyHtml(p, d.key, i, now))}${sourceHtml('day', p)}
        <p class="stand">Quelle: ${used === 'dwd' ? '<a href="https://www.dwd.de/" target="_blank" rel="noopener">Deutscher Wetterdienst</a> über Bright Sky' : used === 'met' ? '<a href="https://www.met.no/en" target="_blank" rel="noopener">MET Norway</a> (CC BY 4.0), umgerechnet' : `<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>${used === 'om' ? '' : `, ${SOURCES_LIST[used].text}`}`}, geladen ${age(e.at, now)}</p>${tzNote(p, now)}`;
    }
  } else html += sourceHtml('day', p);
  setHtml($('view-day'), html);
}

// ---------- Orte: Suche, GPS, Liste ----------
const search = { text: '', results: null, message: '', seq: 0, timer: 0 };
const iosBrowser = /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone;
let gpsBusy = false;
let gpsMessage = '';

function renderPlaces() {
  const root = $('view-places');
  if (!root.firstElementChild) {
    root.innerHTML = `<div id="shared"></div><div id="welcome"></div>
      <form id="search" role="search"><label for="q">Ort oder Postleitzahl suchen</label>
        <input id="q" type="search" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search" placeholder="z. B. Freiburg oder Eden Australien"></form>
      <div id="results" aria-live="polite"></div>
      <button type="button" class="btn" data-act="gps" id="gps">◎ Meinen Standort verwenden</button>
      <div id="gps-msg" role="status"></div><div id="storage-msg"></div><div id="saved"></div><div id="share"></div>${sourcesHtml()}`;
    $('q').addEventListener('input', () => {
      search.text = $('q').value;
      clearTimeout(search.timer);
      const link = LINK.exec(search.text); // auf dem iPhone öffnet sich ein Link nie in der App auf dem Home-Bildschirm, deshalb lässt er sich hier einfügen
      if (link) { $('q').value = search.text = ''; $('q').blur(); go(`#/orte/${link[1]}`); return; }
      search.timer = setTimeout(runSearch, 350);
    });
    $('search').addEventListener('submit', (ev) => { ev.preventDefault(); clearTimeout(search.timer); runSearch(); });
  }
  setHtml($('shared'), sharedHtml());
  setHtml($('share'), places.some((p) => p.id !== 'gps') ? '<button type="button" class="link share" data-act="share">Orte teilen oder sichern</button>' : '');
  setHtml($('welcome'), places.length || route().shared !== undefined ? '' : '<p class="hello"><strong>Willkommen!</strong> Suche deinen Ort oder nutze deinen Standort. Gespeichert wird nur auf diesem Gerät.</p>');
  $('gps').disabled = gpsBusy;
  setHtml($('gps-msg'), gpsBusy ? '<p class="notice">Standort wird ermittelt …</p>' : gpsMessage ? `<p class="notice bad">${esc(gpsMessage)}</p>` : '');
  setHtml($('results'), search.message ? `<p class="notice">${esc(search.message)}</p>` : search.results ? `<ul class="card list">${search.results.map((r, i) =>
    `<li><button type="button" data-act="add" data-i="${i}"><strong>${esc(r.name)}</strong><small>${esc(r.region)}</small></button></li>`).join('')}</ul>` : '');
  setHtml($('storage-msg'), storageBroken
    ? '<p class="notice bad"><strong>Orte werden nicht gespeichert.</strong> Der Browser blockiert den Speicher. Bitte privaten Modus beenden und in den Browser-Einstellungen Cookies bzw. Websitedaten erlauben.</p>'
    : iosBrowser ? '<p class="notice">Tipp: Lege die App zuerst auf den Home-Bildschirm und speichere deine Orte dort. Orte aus dem Browser werden meist nicht übernommen, und Safari kann sie nach längerer Pause löschen.</p>' : '');
  setHtml($('saved'), savedHtml());
}

/** Orte aus einem Link: erst zeigen, gespeichert wird nur auf Antippen */
function sharedHtml() {
  const { shared } = route();
  if (shared === undefined) return '';
  const all = decodePlaces(shared);
  const close = (text) => `<button type="button" class="link" data-act="shared-off">${text}</button>`;
  if (!all) return `<div class="notice bad" role="alert"><strong>Der Link ist unvollständig.</strong> Bitte noch einmal schicken lassen.<br>${close('Schließen')}</div>`;
  const fresh = newPlaces(all);
  if (!fresh.length) return `<div class="notice">Alle Orte aus dem Link sind schon gespeichert.<br>${close('Schließen')}</div>`;
  const count = fresh.length === 1 ? '1 Ort' : `${fresh.length} Orte`;
  return `<section class="card shared" aria-label="Orte aus dem Link"><h2>${count} übernehmen?</h2><p>${fresh.map((p) => esc(p.name)).join(', ')}</p>
    <button type="button" class="btn" data-act="shared-add">${count} speichern</button>${close('Nicht übernehmen')}${
    iosBrowser ? '<p class="stand">Für die App auf dem Home-Bildschirm: <button type="button" class="link" data-act="shared-copy">Link kopieren</button> und dort ins Suchfeld einfügen.</p>' : ''}</section>`;
}
const newPlaces = (list) => list.filter((x) => !places.some((p) => p.id === x.id));

function addShared() {
  loadPlaces(); // die App kann doppelt offen sein
  const fresh = newPlaces(decodePlaces(route().shared ?? '') ?? []);
  places.push(...fresh);
  activeId ??= places[0]?.id ?? null;
  placeFilter = {}; write('place-filter', placeFilter); // sonst könnten neue Orte verborgen sein
  savePlaces();
  if (!storageBroken) { navigator.storage?.persist?.().catch(() => {}); toast(fresh.length === 1 ? '1 Ort gespeichert.' : `${fresh.length} Orte gespeichert.`); }
  go('#/orte', true);
}

async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); } catch { prompt('Link zum Kopieren:', url); }
}
async function sharePlaces() {
  const url = `${location.href.split('#')[0]}#/orte/${encodePlaces(places)}`;
  if (!navigator.share) return copyLink(url);
  try { await navigator.share({ title: 'Orte für die Wetter-App', url }); } catch (e) { if (e.name !== 'AbortError') await copyLink(url); }
}

/** Vorauswahl der gespeicherten Orte: { country, state } oder leer für alle */
let placeFilter = read('place-filter', {});
function setPlaceFilter(f) { placeFilter = f; write('place-filter', f); }

function savedHtml() {
  if (!places.length) return '';
  const g = groupPlaces(places, placeFilter);
  const item = (p, sub) => `<li>
    <button type="button" data-act="pick" data-id="${esc(p.id)}"${p.id === active()?.id ? ' aria-current="true"' : ''}><strong>${p.id === 'gps' ? '◎ ' : ''}${esc(p.name)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</button>
    <button type="button" class="del" data-act="del" data-id="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">✕</button></li>`;
  const chip = (kind, name, on, n) => `<button type="button" data-act="filter" data-kind="${kind}"${name === null ? '' : ` data-name="${esc(name)}"`} aria-pressed="${on}">${name === null ? 'Alle' : esc(name)}${n ? ` <small>${n}</small>` : ''}</button>`;
  const chips = (kind, label, list, chosen) => (list.length < 2 ? '' :
    `<div class="chips" role="group" aria-label="${label}">${chip(kind, null, chosen === null)}${list.map((x) => chip(kind, x.name, x.name === chosen, x.n)).join('')}</div>`);
  let html = `<h2>Gespeicherte Orte</h2>${g.gps ? `<ul class="card list">${item(g.gps, `Mein Standort, bestimmt ${age(g.gps.at, nowSec())}`)}</ul>` : ''}${
    chips('country', 'Land wählen', g.countries, g.country)}${chips('state', 'Region wählen', g.states, g.state)}`;
  g.groups.forEach((x, i) => {
    if (g.countries.length > 1 && x.country !== g.groups[i - 1]?.country) html += `<h3 class="country">${esc(x.country)}</h3>`;
    if (x.state && x.state !== x.country) html += `<h4 class="state">${esc(x.state)}</h4>`;
    html += `<ul class="card list">${x.items.map((y) => item(y.place, y.detail)).join('')}</ul>`;
  });
  return html;
}

const isFound = (r) => Number.isFinite(r?.latitude) && Number.isFinite(r?.longitude);
/** Treffer der Ortssuche als Ort der App */
const toPlace = (r) => ({ id: `g${r.id}`, name: r.name, lat: r.latitude, lon: r.longitude, tz: r.timezone, elev: r.elevation, country: r.country ?? '', state: r.admin1 ?? '',
  region: [...new Set([r.admin3, r.admin2, r.admin1, r.country].filter((x) => x && x !== r.name))].slice(-3).join(', ') });

function addPlace(place) {
  selectPlace(place);
  // Ein neuer Ort darf nicht hinter der Vorauswahl verschwinden
  if (placeFilter.country) setPlaceFilter({ country: placeArea(place).country });
}

/** Ort aus der Umgebungskarte speichern und öffnen. Region und Höhe weiß die Ortssuche, notfalls geht es ohne */
async function openTown(t) {
  let place = places.find((p) => p.id === `g${t.id}`);
  if (!place) {
    const found = await getJson(`https://geocoding-api.open-meteo.com/v1/get?${new URLSearchParams({ id: t.id, language: 'de' })}`).catch(() => null);
    const country = regionName(t.cc);
    place = isFound(found) ? toPlace({ ...found, id: t.id }) : { id: `g${t.id}`, name: t.name, lat: t.lat, lon: t.lon, tz: t.tz, country, state: '', region: country };
  }
  addPlace(place);
  go('#/'); onRoute();
}

async function runSearch() {
  const q = search.text.trim();
  const seq = ++search.seq;
  if (q.length < 2) { search.results = null; search.message = ''; return renderPlaces(); }
  try {
    // 100 statt 10 Treffer: Eden in Australien stand erst auf Platz 13, hinter lauter Orten in den USA
    const ask = async (name, cc) => (seq !== search.seq ? [] : (await getJson(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: 100, language: 'de', format: 'json', ...(cc && { countryCode: cc }) })}`)).results ?? []).filter(isFound);
    const p = active();
    const found = await findPlaces(q, ask, p && { lat: p.lat, lon: p.lon, country: placeArea(p).country });
    if (seq !== search.seq) return; // inzwischen wurde weitergetippt
    search.results = found.map(toPlace);
    search.message = found.length ? '' : `Kein Ort zu „${q}“ gefunden. Versuche nur den Ortsnamen oder Ort und Land, zum Beispiel „Eden Australien“.`;
    if (!search.results.length) search.results = null;
  } catch (e) {
    if (seq !== search.seq) return;
    search.results = null;
    search.message = `Die Ortssuche ist nicht verfügbar. ${e.message}. Bitte später erneut versuchen.`;
  }
  renderPlaces();
}

/** fresh: Wer selbst tippt, bekommt den aktuellen Standort, sonst genügt einer von vor höchstens 5 Minuten */
const position = (fresh) => new Promise((ok, no) => {
  if (!navigator.geolocation) no(new Error('Dieses Gerät unterstützt keine Standortbestimmung.'));
  else navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, timeout: 15000, maximumAge: fresh ? 5000 : 5 * 60000 });
});
const gpsError = (e) => ({
  1: 'Der Zugriff auf den Standort ist nicht erlaubt. Bitte in den Einstellungen des Handys für diesen Browser oder diese App freigeben, oder den Ort suchen.',
  2: 'Der Standort ist gerade nicht verfügbar.',
  3: 'Die Standortbestimmung hat zu lange gedauert. Bitte erneut versuchen.',
}[e.code] ?? e.message);

/** Standort nur zum Anzeigen auf der Karte, ohne ihn zu speichern. Ungefragt nur, wenn der Zugriff schon erlaubt ist */
async function locate(asked) {
  try {
    if (!asked && (await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return null;
    return rough((await position(asked)).coords);
  } catch (e) { if (asked) toast(gpsError(e)); return null; }
}

async function useGps() {
  gpsBusy = true;
  gpsMessage = '';
  render();
  try {
    await updateGps(true);
    gpsBusy = false;
    go('#/');
    onRoute();
  } catch (e) { gpsBusy = false; gpsMessage = gpsError(e); render(); }
}

async function updateGps(asked) {
  const { coords } = await position(asked);
  // Das kann Sekunden dauern. Wurde inzwischen ein anderer Ort gewählt oder "Mein Standort" gelöscht, bleibt es dabei.
  if (!asked && active()?.id !== 'gps') return;
  setGps(rough(coords));
}

/** Rund 100 m genau reicht und schont die Privatsphäre */
const rough = ({ latitude, longitude }) => ({ lat: Number(latitude.toFixed(3)), lon: Number(longitude.toFixed(3)) });

function setGps({ lat, lon }) {
  const old = places.find((p) => p.id === 'gps');
  const moved = !old || Math.abs(old.lat - lat) > 0.005 || Math.abs(old.lon - lon) > 0.005;
  selectPlace(moved ? { id: 'gps', name: ME, region: '', lat, lon, at: nowSec() } : { ...old, at: nowSec() });
}

/** Beim Öffnen und Zurückkehren den Standort still nachführen; bei Fehler bleibt der letzte Standort sichtbar. */
async function followGps() {
  const p = active();
  if (p?.id !== 'gps' || nowSec() - p.at < 300) return;
  try {
    await updateGps(false);
    render();
    refresh();
  } catch (e) { toast(`${gpsError(e)} Du siehst den Standort von ${age(p.at, nowSec())}.`); }
}

function toast(text) {
  $('live').textContent = text;
  $('live').classList.add('toast');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('live').classList.remove('toast'); $('live').textContent = ''; }, 7000);
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act } = el.dataset;
  if (act === 'back') goBack();
  if (act === 'retry' && el.dataset.what === 'tide') { const p = active(); loadTides(p, true).then(() => onChange(p)); render(); } else if (act === 'retry' && source === 'auto' && ['forecast', 'dwd', 'met'].includes(el.dataset.what)) loadAuto(active(), true); else if (act === 'retry') ({ alerts, sea, ...beachSources, dwd, met, ski, avalanche, ...models }[el.dataset.what] ?? forecast).load(active(), true);
  if (act === 'ski-edit') { skiEdit = true; render(); }
  if (act === 'ski-area') { const a = skiAreas?.list?.find((x) => x.n === el.dataset.name); if (a) setSki(active(), areaToSki(a)); }
  if (act === 'ski-off') { skiEdit = false; delete active().ski; savePlaces(); go('#/', true); }
  if (act === 'day') { ev.preventDefault(); go(el.getAttribute('href') ?? el.dataset.href, true); scrollTo(0, 0); } // Tageswechsel ohne neuen Verlaufseintrag. Der gewählte Tag steht oben
  if (act === 'hour') {
    const t = Number(el.dataset.t);
    if (!openHours.delete(t)) openHours.add(t);
    render();
    document.querySelector(`[data-t="${t}"] button`)?.focus({ preventScroll: true });
  }
  if (act === 'past') { showPast = !showPast; render(); document.querySelector('[data-act=past]')?.focus({ preventScroll: true }); }
  if (act === 'gps') useGps();
  if (act === 'share') sharePlaces();
  if (act === 'shared-add') addShared();
  if (act === 'shared-off') go('#/orte', true);
  if (act === 'shared-copy') copyLink(location.href);
  if (act === 'add') {
    const place = search.results[Number(el.dataset.i)];
    addPlace(place);
    Object.assign(search, { text: '', results: null, message: '' });
    $('q').value = '';
    go('#/'); onRoute();
  }
  if (act === 'filter') {
    const { kind, name } = el.dataset;
    setPlaceFilter(kind === 'country' ? { country: name } : { ...placeFilter, state: name });
    render();
    [...document.querySelectorAll(`[data-kind=${kind}]`)].find((x) => x.dataset.name === name)?.focus();
  }
  if (act === 'pick') { activeId = el.dataset.id; savePlaces(); homeScroll = lastScroll = 0; go('#/'); onRoute(); followGps(); }
  if (act === 'del') {
    const p = places.find((x) => x.id === el.dataset.id);
    if (p && confirm(`${p.name} entfernen?`)) {
      places = places.filter((x) => x !== p);
      if (activeId === p.id) activeId = places[0]?.id ?? null;
      savePlaces(); render(); refresh();
    }
  }
});
/** Kurve: Finger oder Maus wählt die Stunde, die Werte stehen darüber */
function pickHour(ev) {
  const svg = ev.target.closest?.('#day-chart');
  const { day } = route();
  if (!svg || !day) return;
  const { data } = shown(active()).e;
  const d = buildDays(data, nowSec()).find((x) => x.key === day);
  const box = svg.getBoundingClientRect();
  const h = d && hourAtX(d.hours, (ev.clientX - box.left) / box.width);
  if (!h || h.t === chartHour) return;
  chartHour = h.t;
  // Nur Linie und Werte tauschen: Würde die Kurve ersetzt, bräche das Wischen mit dem Finger ab
  const now = nowSec();
  const fresh = document.createElement('template');
  fresh.innerHTML = chartHtml(d.hours, { tz: data.tz, now, picked: chartHour, range: (t) => rangeAt(accuracyData(active(), now), t) });
  for (const sel of ['.c-read', '.c-layers', '.c-cross']) {
    const next = fresh.content.querySelector(sel);
    if (next) document.querySelector(`.chart ${sel}`)?.replaceWith(next);
  }
}
document.addEventListener('pointerdown', pickHour);
document.addEventListener('pointermove', pickHour);
// Nach dem Antippen setzt die App den Fokus selbst. Den Rahmen dazu braucht nur, wer die Tastatur nutzt.
document.addEventListener('pointerdown', () => { document.documentElement.dataset.touch = ''; }, { passive: true });
document.addEventListener('keydown', () => { delete document.documentElement.dataset.touch; });
document.addEventListener('touchstart', () => {}, { passive: true }); // ohne das zeigt Safari keine Rückmeldung beim Drücken
document.addEventListener('toggle', (ev) => {
  const id = ev.target.dataset?.alert;
  if (id) { if (ev.target.open) openAlerts.add(id); else openAlerts.delete(id); }
}, true);

// ---------- Start und Aktualisierung ----------
// Jede Minute neu zeichnen: Alter der Daten, "jetzt"-Zeile und Tageswechsel stimmen dann auch bei offener App.
setInterval(() => { if (!document.hidden) { render(); refresh(); } }, 60000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) { hiddenAt = Date.now(); radarView?.stop(); windView?.leave(); } else { if (Date.now() - hiddenAt > 60000) radarView?.latest(); loadPlaces(); render(); refresh(); followGps(); } });
addEventListener('storage', (ev) => { if (ev.key === null || /:(places|active|source)$/.test(ev.key)) { loadPlaces(); loadSource(); onRoute(); } });
addEventListener('online', () => refresh(true));
addEventListener('pageshow', (ev) => { if (ev.persisted) { render(); refresh(); } });

(async () => {
  if (history.state?.depth === undefined) history.replaceState({ depth: 0 }, '');
  const p = active();
  if (p) await Promise.all([forecast.restore(p), dwd.restore(p), met.restore(p), ...Object.values(models).map((s) => s.restore(p)), alerts.restore(p), accuracy.restore(p), p.ski && ski.restore(p), p.ski && skiAlt.restore(p), statesOf(p.ski?.regions).length && avalanche.restore(p),
    // Bekannter Küstenort: kurz auf den Rechenteil warten, damit die Zeile nicht nachrutscht
    read(`tide:${placeKey(p)}`)?.station?.h && Promise.race([loadTides(p), new Promise((done) => { setTimeout(done, 300); })])]);
  onRoute();
  followGps();
})();

// Neue Fassung: Eine App, die im Hintergrund offen bleibt, lädt sonst nie neu. Beim Zurückkehren nachsehen und dann neu laden,
// aber nicht mitten im Lesen oder Tippen: nur kurz nach dem Öffnen oder solange die App verdeckt ist.
let shownAt = Date.now();
let updateReady = false;
function applyUpdate() {
  if (!updateReady || document.activeElement?.matches('input, select')) return;
  if (document.hidden || Date.now() - shownAt < 15000) { updateReady = false; location.reload(); }
}
if ('serviceWorker' in navigator) {
  const worker = navigator.serviceWorker;
  const registered = worker.register('./sw.js').catch(() => null);
  worker.addEventListener('controllerchange', async () => {
    // Läuft hier schon die neue Fassung (frisch geöffnet), ist nichts zu tun. Je neuer Fassung höchstens einmal neu laden
    // Die alte kann noch kurz gespeichert sein, deshalb zählt die höchste Nummer
    const newest = Math.max(0, ...(await caches.keys().catch(() => [])).map((k) => Number(/^wetter-app-shell-v(\d+)$/.exec(k)?.[1] ?? 0)));
    if (newest <= VERSION) return;
    try { if (Number(sessionStorage.getItem('wetter-app:updated')) === newest) return; sessionStorage.setItem('wetter-app:updated', newest); } catch { return; }
    updateReady = true;
    applyUpdate();
  });
  const look = () => registered.then((r) => r?.update()).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { shownAt = Date.now(); look(); } applyUpdate(); });
  setInterval(() => { if (!document.hidden) look(); }, 3600000);
}
