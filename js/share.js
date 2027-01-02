// Orte als Link weitergeben oder sichern. Alles steht hinter dem # der Adresse: Dieser Teil geht nie an einen Server.
// Ein Link kann von jedem stammen, deshalb wird beim Lesen jede Angabe geprüft. "Mein Standort" ist nie dabei.
import { isValidTz } from './time.js';

const MAX = 200; // Orte
export const LINK = /#\/orte\/([\w-]+)/;

export function encodePlaces(places) {
  const list = places.filter((p) => p.id !== 'gps').map((p) => [p.id, p.name, p.lat, p.lon, p.tz ?? 0, p.elev ?? null, p.country ?? 0, p.state ?? 0, p.region ?? '', ...(p.ski ? [p.ski] : [])]);
  const bytes = new TextEncoder().encode(JSON.stringify(list));
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const text = (v) => (typeof v === 'string' ? v.slice(0, 120) : null);
const within = (v, max) => Number.isFinite(v) && Math.abs(v) <= max;
function readSki(s) {
  if (!s || !within(s.valley, 9000) || !within(s.peak, 9000) || s.peak <= s.valley) return null;
  const regions = Array.isArray(s.regions) ? s.regions.filter((r) => /^[\w-]{1,20}$/.test(r)).slice(0, 20) : null;
  return { valley: s.valley, peak: s.peak, ...(text(s.name) && { name: text(s.name) }), ...(within(s.lat, 90) && within(s.lon, 180) && { lat: s.lat, lon: s.lon }), ...(regions && { regions }), ...(s.abroad === true && { abroad: true }) };
}

/** Orte aus dem Code im Link. Ungültige Orte fehlen, null = der Link ist beschädigt oder leer */
export function decodePlaces(code) {
  try {
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const seen = new Set();
    const places = list.slice(0, MAX).map(([id, name, lat, lon, tz, elev, country, state, region, ski]) => {
      if (typeof id !== 'string' || !/^[\w-]{1,30}$/.test(id) || id === 'gps' || seen.has(id) || !text(name)?.trim() || !within(lat, 90) || !within(lon, 180)) return null;
      seen.add(id);
      const s = readSki(ski);
      return { id, name: text(name), lat, lon, region: text(region) ?? '', ...(typeof tz === 'string' && isValidTz(tz) && { tz }), ...(within(elev, 9000) && { elev }),
        ...(text(country) !== null && { country: text(country) }), ...(text(state) !== null && { state: text(state) }), ...(s && { ski: s }) };
    }).filter(Boolean);
    return places.length ? places : null;
  } catch { return null; }
}
