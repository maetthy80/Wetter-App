// Erzeugt data/beaches-au.json: Adressen der Orte und Strände auf beachsafe.org.au mit ihrer Lage, damit die App direkt zum nächsten Strand verlinken kann.
// Adressen aus der veröffentlichten Seitenliste (sitemap.xml), Lage aus GeoNames (CC BY 4.0), nicht von BeachSafe. Selten nötig, neun Abrufe.
//   AU.zip von https://download.geonames.org/export/dump/ entpacken, dann: node tools/build-beaches.mjs AU.txt
// Keine Werte, Texte, Bilder oder Koordinaten von BeachSafe übernehmen: Dafür gibt es keine Erlaubnis von Surf Life Saving Australia.
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { distanceKm } from '../js/tides.js';

const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const STATE = { nsw: '02', nt: '03', qld: '04', sa: '05', tas: '06', vic: '07', wa: '08', 'jervis-bay-territory': null };
const FAR = 12; // km zwischen Ort und Strand gleichen Namens

const rows = readFileSync(process.argv[2], 'utf8').split('\n').map((l) => l.split('\t')).filter((l) => l.length > 11);
const council = new Map(rows.filter((l) => l[7] === 'ADM2').map((l) => [`${l[10]}.${l[11]}`, slug(l[1])]));
const index = (test) => { const m = new Map(); for (const l of rows) if (test(l)) { const k = slug(l[1]); if (!m.has(k)) m.set(k, []); m.get(k).push({ lat: +l[4], lon: +l[5], st: l[10], area: council.get(`${l[10]}.${l[11]}`) ?? '' }); } return m; };
const towns = index((l) => l[6] === 'P' || ['LCTY', 'ADM3', 'ADM4', 'AREA', 'RGN'].includes(l[7]));
const sands = index((l) => l[7] === 'BCH' || l[7] === 'BCHS');

const tree = {};
const uses = new Map();
for (const map of locs(await get('https://beachsafe.org.au/sitemap.xml')).filter((u) => u.includes('/beaches-'))) {
  for (const url of locs(await get(map))) {
    const [state, area, town, beach] = new URL(url).pathname.split('/').slice(2);
    if (!(state in STATE) || ![area, town, beach].every((x) => /^[a-z0-9-]+$/.test(x ?? ''))) continue;
    const key = `${state}.${beach.replace(/-\d+$/, '').replace(/-beach$/, '')}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
    (((tree[state] ??= {})[area] ??= {})[town] ??= []).push(beach);
  }
}
const inArea = (c, area) => `-${c.area}-`.includes(`-${area}-`);
const pick = (list, area) => { const own = list.filter((c) => inArea(c, area)); return own.length ? own[0] : list.length === 1 ? list[0] : null; };
const at = (c) => [+c.lat.toFixed(3), +c.lon.toFixed(3)];
const count = { towns: 0, located: 0, beaches: 0, found: 0 };
const out = {};
for (const [state, areas] of Object.entries(tree).sort()) for (const [area, list] of Object.entries(areas).sort()) for (const [town, beaches] of Object.entries(list).sort()) {
  const here = (m, name) => (m.get(name) ?? []).filter((c) => !STATE[state] || c.st === STATE[state]);
  const centre = pick(here(towns, town), area);
  const found = {};
  for (const b of beaches.sort((x, y) => x.length - y.length)) {
    const base = b.replace(/-\d+$/, ''); // "burns-bay-2": Nummer nur zur Unterscheidung der Adressen
    const all = [...new Set([base, `${base}-beach`])].flatMap((n) => here(sands, n));
    const only = all.length === 1 && uses.get(`${state}.${base.replace(/-beach$/, '')}`) === 1; // im ganzen Staat eindeutig
    const near = only && (!centre || distanceKm(centre, all[0]) <= 40) ? all[0] : centre ? all.map((c) => ({ c, km: distanceKm(centre, c) })).filter((x) => x.km <= FAR).sort((x, y) => x.km - y.km)[0]?.c : all.filter((c) => inArea(c, area)).length === 1 ? pick(all, area) : null;
    if (near && !Object.values(found).some((f) => f[0] === at(near)[0] && f[1] === at(near)[1])) found[b] = at(near);
  }
  count.towns++; count.beaches += beaches.length; count.found += Object.keys(found).length; if (centre) count.located++;
  if (centre || Object.keys(found).length) ((out[state] ??= {})[area] ??= {})[town] = [centre ? at(centre) : null, found];
}
const json = JSON.stringify(out);
if (count.found < 800) throw new Error(`Zu wenige Strände, Datei bleibt unverändert: ${JSON.stringify(count)}`);
await writeFile(new URL('../data/beaches-au.json', import.meta.url), json);
console.log(`${json.length} Zeichen`, count);
