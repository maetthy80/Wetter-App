// Link zur passenden Seite der australischen Rettungsschwimmer (BeachSafe), nur die Adresse, keine Werte.
import { placeArea } from './places.js';

const HOME = 'https://beachsafe.org.au/';
const STATES = { 'new south wales': 'nsw', victoria: 'vic', queensland: 'qld', 'south australia': 'sa', südaustralien: 'sa', 'western australia': 'wa', westaustralien: 'wa',
  tasmania: 'tas', tasmanien: 'tas', 'northern territory': 'nt', nordterritorium: 'nt', 'jervis bay territory': 'jervis-bay-territory' };
const slug = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Genaueste vorhandene Seite: Ort, sonst Gemeinde, sonst Bundesstaat, sonst Startseite. list = data/beaches-au.json oder null */
export function beachUrl(place, list) {
  const { state, detail } = placeArea(place);
  const code = STATES[state.toLowerCase()];
  if (!code) return HOME;
  const councils = Object.entries(list?.[code] ?? {});
  const area = `-${slug(detail)}-`;
  const own = councils.find(([c]) => area.includes(`-${c}-`) || c === slug(place.name)); // "Shoalhaven City Council" gehört zu "shoalhaven"
  const name = slug(place.name);
  const hits = (own ? [own] : councils).filter(([, towns]) => towns.split(' ').includes(name));
  if (hits.length === 1) return `${HOME}${code}/${hits[0][0]}/${name}`; // gleichnamige Orte in zwei Gemeinden: lieber nicht raten
  return `${HOME}${code}${own ? `/${own[0]}` : ''}`;
}
