// Baut die Pegeldaten für js/tides.js: je 5°-Feld eine kleine Datei in data/tides/ und die Liste der Felder.
// Nur nötig, wenn die Datenbank erneuert werden soll:
//   mkdir ordner && cd ordner && npm init -y && npm i --ignore-scripts @neaps/tide-database
//   node tools/build-tides.mjs ordner
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const pkg = resolve(process.argv[2], 'node_modules/@neaps/tide-database');
const { stations } = await import(pathToFileURL(`${pkg}/dist/node/index.js`));
const { version } = JSON.parse(readFileSync(`${pkg}/package.json`));
const root = resolve(import.meta.dirname, '..');

// Der Quelle fehlen die Umlaute in den Namen deutscher Pegel
const NAMES = { bakea: 'Bake A', bhvalterleuchtturm: 'Bremerhaven Alter Leuchtturm', borkumfischerbalje: 'Borkum Fischerbalje', borkumsdstrand: 'Borkum Südstrand', bremervrdeuw: 'Bremervörde',
  brunsbttelmpm: 'Brunsbüttel', bsum: 'Büsum', buttelerhrne: 'Buttelerhörne', dagebll: 'Dagebüll', eidersperrwerkap: 'Eidersperrwerk außen', eidersperrwerkbp: 'Eidersperrwerk binnen', elmshornhafen: 'Elmshorn Hafen',
  elsflethohrt: 'Elsfleth Ohrt', emdenneueseeschleuse: 'Emden Neue Seeschleuse', emshrn: 'Emshörn', esteinneressperrwerkbp: 'Este, Inneres Sperrwerk', fahrenholzup: 'Fahrenholz', friedrichstadtstrassenbrcke: 'Friedrichstadt',
  glckstadt: 'Glückstadt', grauerortreede: 'Grauerort Reede', grnhude: 'Grönhude', grosseweserbrcke: 'Bremen Große Weserbrücke', helgolandbinnenhafen: 'Helgoland Binnenhafen', helgolandsdhafen: 'Helgoland Südhafen',
  herbrumhafendamm: 'Herbrum Hafendamm', hrnum: 'Hörnum', huntebrck: 'Huntebrück', ilmenausperrwerkap: 'Ilmenau-Sperrwerk', itzehoehafen: 'Itzehoe Hafen', jadeweserport: 'JadeWeserPort', krautsandreede: 'Krautsand Reede',
  krckausperrwerkap: 'Krückau-Sperrwerk', ledasperrwerkup: 'Leda-Sperrwerk', leuchtturmalteweser: 'Leuchtturm Alte Weser', lhort: 'Lühort', listaufsylt: 'List auf Sylt', norderneyriffgat: 'Norderney Riffgat',
  nordfeldunterwasser: 'Nordfeld', oldenburgdrielake: 'Oldenburg-Drielake', oslebshausen: 'Bremen-Oslebshausen', osteriffmpm: 'Osteriff', otterndorfmpm: 'Otterndorf', pellwormanleger: 'Pellworm Anleger',
  pinnausperrwerkbp: 'Pinnau-Sperrwerk', reithrne: 'Reithörne', robbensdsteert: 'Robbensüdsteert', scharhrn: 'Scharhörn', 'stpaulitg-stp': 'Hamburg St. Pauli', tnning: 'Tönning', vegesack: 'Bremen-Vegesack',
  wangeroogenord: 'Wangerooge Nord', wangeroogewest: 'Wangerooge West', wehrgeesthachtup: 'Geesthacht Wehr', weserwehruw: 'Bremen Weserwehr', whvaltervorhafen: 'Wilhelmshaven Alter Vorhafen',
  whvneuervorhafen: 'Wilhelmshaven Neuer Vorhafen', wittdn: 'Wittdün' };
const nameOf = (s) => {
  if (s.country_code !== 'DE') return s.name;
  const id = s.id.replace('ticon/', '');
  return NAMES[Object.keys(NAMES).find((k) => id.startsWith(`${k}-`))] ?? s.name;
};

const km = (a, b) => Math.hypot(a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180)) * 111.2;
const MAIN = ['M2', 'S2', 'N2', 'K1', 'O1'];
const tiles = new Map();
const kept = [];
// Beste Qualität zuerst: Von zwei Pegeln am selben Fleck bleibt der bessere
for (const s of stations.filter((x) => x.kind === 'tide' && x.type === 'reference').sort((a, b) => (b.quality?.score ?? 0) - (a.quality?.score ?? 0) || (a.id < b.id ? -1 : 1))) {
  const { MSL, LAT } = s.datums ?? {};
  if (!Number.isFinite(MSL) || !Number.isFinite(LAT)) continue;
  const list = s.harmonic_constituents;
  const range = 2 * MAIN.reduce((sum, n) => sum + (list.find((c) => c.name === n)?.amplitude ?? 0), 0);
  const flat = range < 0.35; // etwa Ostsee: Der Wind bewegt das Wasser dort stärker als der Mond
  if (kept.some((k) => k.flat === flat && Math.abs(k.s.latitude - s.latitude) < 0.02 && km(k.s, s) < 1)) continue;
  kept.push({ s, flat });
  const key = `${Math.floor(s.latitude / 5)}_${Math.floor(s.longitude / 5)}`;
  if (!tiles.has(key)) tiles.set(key, []);
  const row = { n: nameOf(s), c: s.country_code, lat: +s.latitude.toFixed(3), lon: +s.longitude.toFixed(3) };
  if (flat) row.flat = 1;
  else {
    row.z = Math.round((MSL - LAT) * 1000); // Mittelwasser über LAT in mm
    row.h = list.filter((c) => c.amplitude >= 0.002).map((c) => `${c.name} ${Math.round(c.amplitude * 1000)} ${Math.round(((c.phase % 360) + 360) % 360 * 10)}`).join(','); // mm, Zehntelgrad
  }
  tiles.get(key).push(row);
}
mkdirSync(`${root}/data/tides`, { recursive: true });
for (const f of readdirSync(`${root}/data/tides`)) if (/^-?\d+_-?\d+\.json$/.test(f)) rmSync(`${root}/data/tides/${f}`);
for (const [key, rows] of tiles) writeFileSync(`${root}/data/tides/${key}.json`, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
writeFileSync(`${root}/js/tide-tiles.js`, `// Erzeugt von tools/build-tides.mjs. Felder von 5° mit Pegeln: Breite_Länge\nexport const TIDE_DATA = '${version}';\nexport const TILES = new Set('${[...tiles.keys()].sort().join(' ')}'.split(' '));\n`);
console.log(kept.length, 'Pegel,', kept.filter((k) => k.flat).length, 'fast ohne Gezeiten,', tiles.size, 'Felder');
