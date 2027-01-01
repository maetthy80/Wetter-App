// Ortssuche: Der Dienst kennt nur den bloßen Ortsnamen. "Eden Australien" oder "Eden NSW" zerlegt die App deshalb selbst.
import { distanceKm } from './around.js';

const SHOWN = 10;
const WORDS_MAX = 4; // so viele Wörter kann ein Zusatz haben (Vereinigte Staaten von Amerika)
export const plain = (s) => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Abkürzungen und englische Namen, die in den deutschen Angaben des Dienstes nicht vorkommen
const AU = [['nsw', 'new south wales', 'neusudwales'], ['vic', 'victoria'], ['qld', 'queensland'], ['sa', 'south australia', 'sudaustralien'], ['wa', 'western australia', 'westaustralien'],
  ['tas', 'tasmania', 'tasmanien'], ['nt', 'northern territory', 'nordterritorium'], ['act', 'australian capital territory', 'hauptstadtterritorium']];
const EXTRA = { usa: 'US', us: 'US', amerika: 'US', uk: 'GB', grossbritannien: 'GB', england: 'GB', schottland: 'GB', wales: 'GB', holland: 'NL', tschechien: 'CZ', nz: 'NZ', turkei: 'TR' };

let countries = null;
/** Ländername (deutsch oder englisch) zum Kürzel */
function countryCode(name) {
  if (!countries) {
    countries = new Map();
    for (const lang of ['en', 'de']) {
      const names = new Intl.DisplayNames(lang, { type: 'region', fallback: 'none' });
      for (let i = 0; i < 676; i++) {
        const cc = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
        if (new Intl.Locale(`und-${cc}`).region !== cc) continue; // veraltete Kürzel wie DD
        const n = names.of(cc);
        if (n && !countries.has(plain(n))) countries.set(plain(n), cc);
      }
    }
    for (const [k, v] of Object.entries(EXTRA)) countries.set(k, v);
  }
  return countries.get(name) ?? null;
}

/** Zusatz verstehen: Land, australischer Bundesstaat oder ein Wort, das in der Ortsangabe stehen muss */
function readHint(text) {
  const hint = plain(text);
  const state = AU.find((names) => names.includes(hint));
  if (state) return { cc: 'AU', words: state };
  const cc = countryCode(hint);
  if (cc) return { cc, words: null };
  // "NSW Australien": Staat und Land zusammen
  const parts = hint.split(' ');
  for (let i = 1; i < parts.length; i++) {
    const land = countryCode(parts.slice(i).join(' '));
    if (land) return { cc: land, words: AU.find((names) => land === 'AU' && names.includes(parts.slice(0, i).join(' '))) ?? [parts.slice(0, i).join(' ')] };
  }
  return { cc: null, words: [hint] };
}

/** Mögliche Aufteilungen in Ortsname und Zusatz, die wahrscheinlichste zuerst */
export function splitQuery(text) {
  const comma = text.indexOf(',');
  if (comma > 0) {
    const hint = text.slice(comma + 1);
    return plain(hint) ? [{ name: text.slice(0, comma).trim(), ...readHint(hint) }] : [];
  }
  const w = text.trim().split(/\s+/);
  const known = []; const guess = [];
  for (let n = Math.min(WORDS_MAX, w.length - 1); n >= 1; n--) {
    const end = { name: w.slice(0, -n).join(' '), ...readHint(w.slice(-n).join(' ')) };
    if (end.cc) known.push(end); else if (n <= 2) guess.unshift(end);
    const start = { name: w.slice(n).join(' '), ...readHint(w.slice(0, n).join(' ')) };
    if (start.cc) known.push(start);
  }
  return [...known, ...guess].slice(0, 2);
}

/** Passt ein Treffer zum Zusatz? Wortanfänge genügen, damit es schon beim Tippen klappt */
const fits = (r, { words }) => !words || [r.country, r.admin1, r.admin2, r.admin3, r.admin4].some((a) => words.some((x) => ` ${plain(a)}`.includes(` ${x}`)));

/** Genaue Namen, große Orte und solche im Land oder in der Nähe des gewählten Ortes nach oben */
export function rankPlaces(results, name, near) {
  if (/^\d+$/.test(name.trim())) return results; // Postleitzahl
  const want = plain(name);
  const score = (r) => Math.log10((r.population ?? 0) + 10) + (plain(r.name) === want ? 2 : 0)
    + (near && ((r.country && r.country === near.country) || distanceKm(near, { lat: r.latitude, lon: r.longitude }) < 1000) ? 1.5 : 0);
  return results.map((r) => [score(r), r]).sort((a, b) => b[0] - a[0]).map(([, r]) => r);
}

/** ask(name, Länderkürzel): Abfrage beim Dienst. Der Zusatz kommt erst ins Spiel, wenn der ganze Text nichts ergibt (Mount Victoria ist ein Ort) */
export async function findPlaces(text, ask, near = null) {
  if (!text.includes(',')) {
    const all = await ask(text, null);
    if (all.length) return rankPlaces(all, text, near).slice(0, SHOWN);
  }
  for (const s of splitQuery(text)) {
    if (s.name.length < 2) continue;
    const hits = (await ask(s.name, s.cc)).filter((r) => fits(r, s));
    if (hits.length) return rankPlaces(hits, s.name, near).slice(0, SHOWN);
  }
  return [];
}
