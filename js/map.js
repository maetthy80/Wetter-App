// Gemeinsames für alle Karten. Leaflet (global L) liegt lokal unter vendor/.
import { distanceKm, lonNear } from './around.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
export const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const RELOAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.500A8 8 0 1 0 18.200 17M20 5v6.500h-6.500"/></svg>';
export const LOCATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2.500V6M12 18v3.500M2.500 12H6M18 12h3.500"/></svg>';
export const RETRY = '<button type="button" class="link">Erneut versuchen</button>';
export const NO_MAP = '<p class="notice bad">Die Karte konnte nicht geladen werden. Bitte die App neu öffnen.</p>';
export const TILES_FAILED = '<p class="notice bad">Der Kartenhintergrund lädt nicht vollständig (OpenStreetMap nicht erreichbar).</p>';

/** Karte mit OpenStreetMap-Hintergrund. onTiles meldet, ob Kacheln fehlen. */
export function createMap(el, credit, onTiles, options) {
  const map = L.map(el, { minZoom: 6, maxZoom: 13, zoomControl: false, attributionControl: false, ...options });
  L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
  L.control.attribution({ prefix: false }).addTo(map)
    .addAttribution('Karte © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende');
  if (credit) map.attributionControl.addAttribution(credit);
  let failed = 0;
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 })
    .on('loading', () => { failed = 0; })
    .on('tileerror', () => { failed++; })
    .on('load', () => onTiles(failed > 0))
    .addTo(map);
  return map;
}

export const pin = (map, { lat, lon }) => L.marker([lat, lon], { icon: L.divIcon({ className: 'pin', iconSize: [18, 18] }), interactive: false, keyboard: false }).addTo(map);

/** Marken für den gewählten Ort (rot) und den eigenen Standort (blau, "Du"), beide mit Namen. Liefert ihre Lage */
export function placeMarks(map, group, place, me) {
  const here = place.id === 'gps' || (me && distanceKm(place, me) < 1);
  const marks = [{ ...place, name: here ? 'Du' : place.name, cls: here ? 'pin is-me' : 'pin' }];
  if (me && distanceKm(place, me) >= 1) marks.push({ ...me, name: 'Du', cls: 'pin is-me' });
  const spots = marks.map((m) => L.latLng(m.lat, lonNear(m.lon, place.lon)));
  if (marks[1]) {
    // Dicht beieinander steht "Du" neben der Marke, sonst verdecken sich die Namen
    const [a, b] = spots.map((at) => map.latLngToLayerPoint(at));
    if (a.distanceTo(b) < 80) marks[1].cls += b.x < a.x ? ' at-left' : ' at-right';
  }
  marks.forEach((m, i) => L.marker(spots[i], { interactive: false, keyboard: false, zIndexOffset: 2000 + 1000 * i, icon: L.divIcon({ className: m.cls, html: `<span>${esc(m.name)}</span>`, iconSize: [18, 18] }) }).addTo(group));
  return spots;
}
