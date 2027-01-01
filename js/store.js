// Speicher nur auf diesem Gerät (localStorage) und Abfragen mit Alter und Fehlerzustand.

const PREFIX = 'wetter-app:'; // github.io teilt den Speicher mit anderen Seiten desselben Kontos

export function read(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  const text = JSON.stringify(value);
  for (;;) {
    try { localStorage.setItem(PREFIX + key, text); return true; } catch (e) { if (e.name !== 'QuotaExceededError' || !dropOldest(key)) return false; }
  }
}
/** Speicher voll (rund 200 KB je Ort in Deutschland, iPhones erlauben wenige MB): Die ältesten Wetterdaten weichen, nie Orte oder Einstellungen */
function dropOldest(except) {
  let oldest = null;
  for (const k of storedKeys()) {
    const m = k !== except && /^\{"key":"[^"]*","at":([\d.]+)/.exec(localStorage.getItem(PREFIX + k)?.slice(0, 300) ?? ''); // so speichert Service
    if (m && (!oldest || Number(m[1]) < oldest.at)) oldest = { k, at: Number(m[1]) };
  }
  if (oldest) drop(oldest.k);
  return Boolean(oldest);
}
export function drop(key) { try { localStorage.removeItem(PREFIX + key); } catch { /* egal */ } }
export function storedKeys() {
  try { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length)); } catch { return []; }
}

export const nowSec = () => Date.now() / 1000;
const STUCK = 60; // Sekunden: Legt das Handy die App mitten im Laden schlafen, endet die Abfrage womöglich nie
export const placeKey = (p) => `${p.lat},${p.lon}`;

class ServiceError extends Error {
  constructor(message, kind = 'error') { super(message); this.kind = kind; }
}

export async function getJson(url) {
  let res;
  try {
    // no-store: Das angezeigte Alter der Daten soll stimmen
    res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' });
  } catch (e) {
    if (navigator.onLine === false) throw new ServiceError('Keine Internetverbindung', 'offline');
    throw new ServiceError(e.name === 'TimeoutError' ? 'Der Dienst antwortet nicht' : 'Der Dienst ist nicht erreichbar');
  }
  if (res.status === 429) throw new ServiceError('Das Abfragelimit des Dienstes ist erreicht', 'limit');
  if (res.status === 404 && url.includes('api.brightsky.dev')) {
    const detail = String((await res.json().catch(() => null))?.detail ?? '');
    if (/not covered|outside/i.test(detail)) throw new ServiceError('Ort liegt außerhalb des Gebiets', 'uncovered');
    if (/no sources/i.test(detail)) throw new ServiceError('Der DWD hat keine Station in der Nähe dieses Ortes', 'uncovered');
  }
  if (!res.ok) throw Object.assign(new ServiceError(`Der Dienst meldet einen Fehler (${res.status})`), { status: res.status });
  try { return await res.json(); } catch { throw new ServiceError('Die Antwort des Dienstes ist unlesbar'); }
}

/**
 * Ein Datendienst mit Zwischenspeicher je Ort.
 * Eintrag: { data, at, error, tried, loading }. Bei Fehlern bleiben data und at der letzten guten Abfrage erhalten.
 */
export class Service {
  /** saves(place) = false: Antwort nicht auf dem Gerät speichern, weil sie allein nicht reicht */
  constructor({ name, url, parse, maxAge, onChange, keepOnlyLatest = false, saves = () => true, keyOf = placeKey, fetch = async (p, now) => getJson(await url(p, now)) }) {
    Object.assign(this, { name, url, parse, maxAge, onChange, keepOnlyLatest, saves, keyOf, fetch });
    this.entries = new Map();
  }

  async restore(place) {
    const key = this.keyOf(place);
    if (this.entries.has(key)) return;
    const entry = { data: null, at: null, error: null, tried: 0, loading: false };
    this.entries.set(key, entry);
    const saved = this.saves(place) && read(this.cacheKey(key));
    if (saved && saved.key === key) {
      try {
        const data = await this.parse(saved.json, place);
        if (!entry.data) { entry.data = data; entry.at = saved.at; }
      } catch { drop(this.cacheKey(key)); }
    }
  }

  cacheKey(key) { return `${this.name}:${this.keepOnlyLatest ? 'latest' : key}`; }
  get(place) { return this.entries.get(this.keyOf(place)) ?? null; }

  maxAgeOf(place) { return typeof this.maxAge === 'function' ? this.maxAge(place) : this.maxAge; }

  /** Lädt, wenn die Daten zu alt sind. Nach Fehlern höchstens alle 2 Minuten, beim Limit alle 30 Minuten. */
  async load(place, force = false) {
    const key = this.keyOf(place);
    const known = this.entries.has(key);
    await this.restore(place);
    const entry = this.entries.get(key);
    if (!known && entry.data) this.onChange(place); // gespeicherten Stand sofort zeigen
    if (this.keepOnlyLatest) { // Radar und Karten brauchen mehrere MB: nur die drei zuletzt benutzten Orte im Arbeitsspeicher halten
      this.entries.delete(key);
      this.entries.set(key, entry);
      for (const old of [...this.entries.keys()].slice(0, -3)) this.entries.delete(old);
    }
    const now = nowSec();
    if (entry.loading && now - entry.since < STUCK && now >= entry.since) return;
    if (!force) {
      if (entry.error && now - entry.tried < (entry.error.kind === 'limit' || entry.error.kind === 'uncovered' ? 1800 : 120)) return;
      if (!entry.error && entry.at && now - entry.at < this.maxAgeOf(place) && now >= entry.at) return;
    }
    const run = entry.run = {}; // eine hängengebliebene ältere Abfrage darf später nichts mehr überschreiben
    entry.loading = true;
    entry.since = now;
    this.onChange(place);
    try {
      const json = await this.fetch(place, now);
      const data = await this.parse(json, place);
      if (entry.run !== run) return;
      Object.assign(entry, { data, at: nowSec(), error: null });
      if (this.saves(place)) write(this.cacheKey(key), { key, at: entry.at, json });
    } catch (e) {
      if (entry.run !== run) return;
      entry.error = { message: e.message, kind: e.kind ?? 'error' };
      if (e.kind === 'uncovered') { entry.data = null; entry.at = null; }
    } finally {
      if (entry.run === run) {
        entry.loading = false;
        entry.tried = nowSec();
        this.onChange(place);
      }
    }
  }
}
