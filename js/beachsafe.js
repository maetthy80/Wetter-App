// Link zur passenden Seite der australischen Rettungsschwimmer (BeachSafe), nur die Adresse, keine Werte.
import { distanceKm } from './tides.js';

const HOME = 'https://beachsafe.org.au/';
const AT_BEACH = 1; // km, so nah gilt der Strand auf jeden Fall
const NEAR_BEACH = 3; // km, wenn er zum nächsten Ort gehört
const NEAR_TOWN = 25;
const words = (slug) => slug.replace(/-\d+$/, '').split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const beachName = (slug) => (/(beach|bay|cove|point|harbour|inlet|pool)(-\d+)?$/.test(slug) ? words(slug) : `${words(slug)} Beach`);

/**
 * Nächstgelegene Seite nach Koordinaten, damit es auch bei "Mein Standort" klappt: der Strand selbst, sonst die Ortsseite mit allen Stränden dort, sonst die Startseite.
 * list = data/beaches-au.json oder null: { Staat: { Gemeinde: { Ort: [[lat, lon] | null, { Strand: [lat, lon] }] } } }. Ergebnis: { url, name }
 */
export function beachLink(place, list) {
  let town = null;
  let beach = null;
  const km = ([lat, lon]) => (Math.abs(lat - place.lat) > 0.5 ? Infinity : distanceKm(place, { lat, lon }));
  for (const [state, areas] of Object.entries(list ?? {})) for (const [area, towns] of Object.entries(areas)) for (const [name, [centre, beaches]] of Object.entries(towns)) {
    const path = `${state}/${area}/${name}`;
    const d = centre ? km(centre) : Infinity;
    if (d <= NEAR_TOWN && d < (town?.km ?? Infinity)) town = { km: d, path, name };
    for (const [b, spot] of Object.entries(beaches)) { const x = km(spot); if (x <= NEAR_BEACH && x < (beach?.km ?? Infinity)) beach = { km: x, path, name: b }; }
  }
  if (beach && (beach.km <= AT_BEACH || !town || town.path === beach.path)) return { url: `${HOME}beach/${beach.path}/${beach.name}`, name: beachName(beach.name) };
  return town ? { url: HOME + town.path, name: words(town.name) } : { url: HOME, name: 'BeachSafe' };
}
