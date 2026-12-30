// Baut die Ortslisten für js/around.js: je 5°-Feld eine Datei und je Land eine Datei mit gut verteilten Orten in data/towns/.
// Nur nötig, wenn die Liste erneuert werden soll:
//   cities500.json aus dem Python-Paket geonamescache (GeoNames, CC BY 4.0)
//   ne_10m_populated_places.geojson aus github.com/nvkelso/natural-earth-vector (gemeinfrei) für die deutschen Namen
//   node tools/build-towns.mjs cities500.json ne_10m_populated_places.geojson
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const tilesFile = `${root}/js/town-tiles.js`;
if (!existsSync(tilesFile)) writeFileSync(tilesFile, 'export const TOWN_TILES = new Set();\n'); // around.js braucht sie beim Laden
const { SCOPES, distanceKm, spread } = await import('../js/around.js');

const GAP = 4; // km, dichter stehen auf der Karte nie zwei Orte
const german = new Map(JSON.parse(readFileSync(process.argv[3])).features.map(({ properties: p }) => [p.GEONAMESID, p.NAME_DE]).filter(([id, n]) => id > 0 && n));
const all = Object.values(JSON.parse(readFileSync(process.argv[2]))).filter((t) => t.countrycode && t.population > 0)
  .map((t) => ({ id: t.geonameid, name: String(german.get(t.geonameid) ?? t.name).replace(/ \(.*\)$/, ''), cc: t.countrycode, lat: +t.latitude.toFixed(3), lon: +t.longitude.toFixed(3), pop: t.population }))
  .sort((a, b) => b.pop - a.pop || a.id - b.id);

const cells = new Map(); // Zellen von 0,1° für die schnelle Suche nach Nachbarn
const kept = all.filter((t) => {
  const [y, x] = [Math.floor(t.lat * 10), Math.floor(t.lon * 10)];
  const r = Math.min(20, Math.ceil(1 / Math.max(0.05, Math.cos((t.lat * Math.PI) / 180))));
  for (let i = y - 1; i <= y + 1; i++) for (let j = x - r; j <= x + r; j++) if (cells.get(`${i}_${j}`)?.some((o) => distanceKm(o, t) < GAP)) return false;
  const k = `${y}_${x}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); return true;
});
const group = (list, key) => list.reduce((m, t) => { const k = key(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); return m; }, new Map());
const save = (name, list) => writeFileSync(`${root}/data/towns/${name}.json`, `[\n${list.map((t) => JSON.stringify([t.id, t.name, t.cc, t.lat, t.lon])).join(',\n')}\n]\n`);

mkdirSync(`${root}/data/towns`, { recursive: true });
for (const f of readdirSync(`${root}/data/towns`)) if (/^(-?\d+_-?\d+|[A-Z]{2})\.json$/.test(f)) rmSync(`${root}/data/towns/${f}`);
const tiles = group(kept, (t) => `${Math.floor(t.lat / 5)}_${Math.floor(t.lon / 5)}`);
for (const [k, list] of tiles) save(k, list);
const lands = group(kept, (t) => t.cc);
for (const [cc, list] of lands) save(cc, spread(list, SCOPES.land.max)); // immer nach Einwohnern sortiert
writeFileSync(tilesFile, `// Erzeugt von tools/build-towns.mjs. Felder von 5° mit Orten: Breite_Länge\nexport const TOWN_TILES = new Set('${[...tiles.keys()].sort().join(' ')}'.split(' '));\n`);
console.log(all.length, 'Orte,', kept.length, 'behalten,', tiles.size, 'Felder,', lands.size, 'Länder');
