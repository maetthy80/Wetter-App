// Zeitfunktionen. Alle Zeitpunkte sind Unix-Sekunden (UTC); angezeigt wird immer die Zeitzone des Ortes.

const cache = new Map();
function fmt(tz, options) {
  const key = tz + JSON.stringify(options);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat('de-DE', { timeZone: tz, ...options }));
  return cache.get(key);
}

export const DEFAULT_TZ = 'Europe/Berlin';

export function isValidTz(tz) {
  try { new Intl.DateTimeFormat('de-DE', { timeZone: tz }); return Boolean(tz); } catch { return false; }
}

const toDate = (t) => new Date(t * 1000);

/** Kalendertag am Ort als 'JJJJ-MM-TT'. */
export function dayKey(t, tz) {
  const p = {};
  for (const { type, value } of fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(toDate(t))) p[type] = value;
  return `${p.year}-${p.month}-${p.day}`;
}

/** Rechnet rein im Kalender, damit 23- und 25-Stunden-Tage nicht stören. */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Beginn des Kalendertags am Ort. Gibt es 0 Uhr wegen einer Zeitumstellung nicht, der erste Moment des Tages. */
export function startOfDay(key, tz) {
  let lo = Date.parse(`${key}T00:00:00Z`) / 1000 - 15 * 3600;
  let hi = lo + 30 * 3600;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (dayKey(mid, tz) < key) lo = mid; else hi = mid; }
  return hi;
}

const keyToDate = (key) => new Date(`${key}T12:00:00Z`);

export function dayName(key, todayKey, long = false) {
  if (key === todayKey) return 'Heute';
  if (key === addDays(todayKey, 1)) return 'Morgen';
  return fmt('UTC', { weekday: long ? 'long' : 'short' }).format(keyToDate(key));
}
export const weekday = (key) => fmt('UTC', { weekday: 'short' }).format(keyToDate(key));
export const dayDate = (key) => fmt('UTC', { day: '2-digit', month: '2-digit' }).format(keyToDate(key));
export const dayDateLong = (key) => fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long' }).format(keyToDate(key));

export const time = (t, tz) => fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(toDate(t));

/** Kürzel wie MEZ/MESZ, um die doppelte Stunde bei der Zeitumstellung zu unterscheiden. */
export const tzShort = (t, tz) =>
  fmt(tz, { hour: '2-digit', timeZoneName: 'short' }).formatToParts(toDate(t)).find((p) => p.type === 'timeZoneName')?.value ?? '';

/** 'heute 14:00', 'morgen 08:00', 'Sa. 27.12. 08:00' */
export function dateTime(t, tz, now) {
  const key = dayKey(t, tz);
  const today = dayKey(now, tz);
  if (key === today) return `heute ${time(t, tz)}`;
  if (key === addDays(today, 1)) return `morgen ${time(t, tz)}`;
  if (key === addDays(today, -1)) return `gestern ${time(t, tz)}`;
  return `${dayName(key, today)} ${dayDate(key)} ${time(t, tz)}`;
}

/** Ende eines Zeitraums: Mitternacht heißt '24:00' des Vortags statt '00:00' des nächsten Tages. */
export const endTime = (t, tz, now) =>
  (time(t, tz) === '00:00' ? dateTime(t - 60, tz, now).replace(/\d\d:\d\d$/, '24:00') : dateTime(t, tz, now));

/** Alter in Worten: 'gerade eben', 'vor 12 Min.', 'vor 3 Std.', 'vor 2 Tagen' */
export function age(t, now) {
  const min = Math.max(0, Math.floor((now - t) / 60));
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  if (min < 48 * 60) return `vor ${Math.floor(min / 60)} Std.`;
  return `vor ${Math.floor(min / 1440)} Tagen`;
}
