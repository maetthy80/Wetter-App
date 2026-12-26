// Erzeugt data/ski-at.json: Skigebiete in Österreich mit Höhen und Lawinenregionen.
// Aufruf: node tools/build-ski.mjs <ski_areas.geojson> <Ordner mit AT-02.json bis AT-08.json> <JJJJ-MM-TT>
// Quellen: https://tiles.openskimap.org/geojson/ski_areas.geojson (OpenStreetMap-Mitwirkende, ODbL)
//          https://gitlab.com/eaws/eaws-regions, public/micro-regions (CC0)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const [, , areasFile, regionDir, today] = process.argv;
const polygons = ({ type, coordinates: c }) => (type === 'Polygon' ? [c] : type === 'MultiPolygon' ? c : []);
const inRing = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const inside = (p, geometry) => polygons(geometry).some(([outer, ...holes]) => inRing(p, outer) && !holes.some((h) => inRing(p, h)));

const regions = readdirSync(regionDir).filter((f) => /^AT-\d\d\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(`${regionDir}/${f}`)).features)
  .filter(({ properties: p }) => (!p.start_date || p.start_date <= today) && (!p.end_date || p.end_date > today));
const km = (a, b) => Math.hypot((a[1] - b[1]) * 111.2, (a[0] - b[0]) * 111.2 * Math.cos((a[1] * Math.PI) / 180));

/** Punkte im Skigebiet: Ecken und ein Raster, damit jede berührte Lawinenregion erfasst wird */
function samples(geometry, length) {
  if (geometry.type === 'Point') { // Viele große Gebiete sind nur als Punkt erfasst: Umkreis nach Pistenlänge, lieber eine Region zu viel
    const [x, y] = geometry.coordinates;
    const radius = Math.min(6, 0.45 * Math.sqrt(length)) / 111.2;
    return [[x, y], ...[0.5, 1].flatMap((f) => Array.from({ length: 24 }, (_, i) => [x + (f * radius * Math.sin(i * Math.PI / 12)) / Math.cos((y * Math.PI) / 180), y + f * radius * Math.cos(i * Math.PI / 12)]))];
  }
  const corners = polygons(geometry).flatMap(([outer]) => outer).map(([x, y]) => [x, y]);
  const [xs, ys] = [0, 1].map((k) => corners.map((c) => c[k]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const grid = [];
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) { const p = [x0 + ((x1 - x0) * i) / 24, y0 + ((y1 - y0) * j) / 24]; if (inside(p, geometry)) grid.push(p); }
  return [...corners, ...grid];
}

const list = [];
for (const { geometry, properties: p } of JSON.parse(readFileSync(areasFile)).features) {
  const countries = (p.places ?? []).map((x) => x.localized?.en?.country);
  if (!p.name || p.status !== 'operating' || !p.activities?.includes('downhill') || !countries.includes('Austria')) continue;
  const { minElevation: lo, maxElevation: hi, lifts, runs } = p.statistics ?? {};
  const count = Object.values(lifts?.byType ?? {}).reduce((s, x) => s + x.count, 0);
  const length = Object.values(runs?.byActivity?.downhill?.byDifficulty ?? {}).reduce((s, x) => s + (x.lengthInKm ?? 0), 0);
  if (!lo || !hi || hi - lo < 150 || count < 2) continue;
  const points = samples(geometry, length);
  // Verbünde über 40 km Breite taugen nicht für ein Wetter an einem Ort, ihre Teilgebiete stehen einzeln in der Liste
  const mid = [0, 1].map((k) => { const v = points.map((q) => q[k]); return (Math.min(...v) + Math.max(...v)) / 2; });
  const ids = [...new Set(points.flatMap((q) => regions.filter((r) => inside(q, r.geometry)).map((r) => r.properties.id)))].sort();
  const r = Math.round(Math.max(...points.map((q) => km(mid, q))));
  if (r > 20) continue;
  const abroad = countries.some((c) => c !== 'Austria');
  if (abroad && !ids.length) continue; // liegt praktisch im Ausland
  list.push({ n: String(p.name).split(',')[0].trim(), lat: +mid[1].toFixed(3), lon: +mid[0].toFixed(3), r,
    v: Math.round(lo), p: Math.round(hi), km: Math.round(length), a: ids.map((id) => id.slice(3)), ...(abroad && { x: 1 }) });
}
list.sort((a, b) => a.n.localeCompare(b.n, 'de'));
writeFileSync(new URL('../data/ski-at.json', import.meta.url), `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
console.log(`${list.length} Skigebiete, ohne Lawinenregion: ${list.filter((x) => !x.a.length).map((x) => x.n).join(', ') || 'keins'}`);
