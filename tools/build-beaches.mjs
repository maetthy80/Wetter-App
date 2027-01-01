// Erzeugt data/beaches-au.json: nur die Adressen der Ortsseiten auf beachsafe.org.au, damit die App dorthin verlinken kann.
// Quelle ist die veröffentlichte Seitenliste (sitemap.xml). Aufruf: node tools/build-beaches.mjs, selten nötig, neun Abrufe.
// Keine Werte, Texte oder Bilder übernehmen: Dafür gibt es keine Erlaubnis von Surf Life Saving Australia.
import { writeFile } from 'node:fs/promises';

const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
const KEEP = ['nsw', 'vic', 'qld', 'sa', 'wa', 'tas', 'nt', 'jervis-bay-territory'];

const out = {};
for (const map of locs(await get('https://beachsafe.org.au/sitemap.xml')).filter((u) => u.includes('/beaches-'))) {
  for (const url of locs(await get(map))) {
    const [state, council, town] = new URL(url).pathname.split('/').slice(2);
    if (!KEEP.includes(state) || !/^[a-z0-9-]+$/.test(council) || !/^[a-z0-9-]+$/.test(town)) continue;
    ((out[state] ??= {})[council] ??= new Set()).add(town);
  }
}
const sorted = (o, f) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, f(v)]));
const json = JSON.stringify(sorted(out, (councils) => sorted(councils, (towns) => [...towns].sort().join(' '))));
if (json.length < 10000) throw new Error('Zu wenige Orte, Datei bleibt unverändert');
await writeFile(new URL('../data/beaches-au.json', import.meta.url), json);
console.log(`${json.length} Zeichen`);
