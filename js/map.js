// Gemeinsames für Radar- und Windkarte. Leaflet (global L) liegt lokal unter vendor/.
export const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
export const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const RELOAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.500A8 8 0 1 0 18.200 17M20 5v6.500h-6.500"/></svg>';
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
