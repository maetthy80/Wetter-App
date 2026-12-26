// Amtliche Lawinenstufen der österreichischen Lawinenwarndienste, veröffentlicht über avalanche.report.
// Grundsatz: Fehlt etwas, heißt es "unbekannt", nie "keine Gefahr".
import { addDays, dayKey, startOfDay } from './time.js';

export const AV_TZ = 'Europe/Vienna';
const LEVEL = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
export const LEVEL_NAME = { 1: 'gering', 2: 'mäßig', 3: 'erheblich', 4: 'groß', 5: 'sehr groß' };
const PROBLEM = { new_snow: 'Neuschnee', wind_slab: 'Triebschnee', persistent_weak_layers: 'Altschnee', wet_snow: 'Nassschnee', gliding_snow: 'Gleitschnee', cornices: 'Wechten' };
/** Warndienste je Bundesland */
export const OFFICE = {
  '02': ['Kärnten', 'https://lawinenwarndienst.ktn.gv.at/'], '03': ['Niederösterreich', 'https://www.lawinenwarndienst-niederoesterreich.at/'], '04': ['Oberösterreich', 'https://oberoesterreich.avalanche-warnings.eu/'],
  '05': ['Salzburg', 'https://lawine.salzburg.at/'], '06': ['Steiermark', 'https://www.lawine-steiermark.at/'], '07': ['Tirol', 'https://lawinen.report/'], '08': ['Vorarlberg', 'https://warnung.vorarlberg.at/'],
};
export const avKey = ({ ski }) => `${ski?.name},${(ski?.regions ?? []).join('+')}`;
export const statesOf = (regions) => [...new Set((regions ?? []).map((r) => r.slice(0, 2)))].filter((s) => OFFICE[s]);
export const bulletinUrl = (day, state) => `https://static.avalanche.report/eaws_bulletins/${day}/${day}-AT-${state}.json`;

const PERIOD = { earlier: 'vormittags', later: 'nachmittags' };
const height = (v) => (v === 'treeline' ? 'der Waldgrenze' : `${Number(v)} m`);
function where({ lowerBound: lo, upperBound: hi } = {}) {
  if (lo && hi) return `zwischen ${height(lo)} und ${height(hi)}`;
  return lo ? `über ${height(lo)}` : hi ? `unter ${height(hi)}` : 'in allen Höhen';
}

/** Stufe eines Tages: das höchste aus allen Regionen des Skigebiets. files: Berichte je Bundesland, null = noch nicht erschienen */
export function dayLevel(files, regions, day) {
  const noon = startOfDay(day, AV_TZ) + 43200;
  const valid = ({ validTime: v }) => Date.parse(v?.startTime) / 1000 <= noon && Date.parse(v?.endTime) / 1000 >= noon; // alte Berichte nie als aktuell zeigen
  const hits = [];
  let known = 0;
  for (const id of regions) {
    const list = files[id.slice(0, 2)];
    if (list === null || list === undefined) continue;
    if (!Array.isArray(list.bulletins)) throw new Error('Unerwartete Antwort des Lawinenwarndienstes');
    const own = list.bulletins.filter((b) => valid(b) && b.regions?.some((r) => r.regionID === `AT-${id}`));
    const rated = own.flatMap((b) => (b.dangerRatings ?? []).filter((r) => LEVEL[r.mainValue]).map((r) => ({ b, level: LEVEL[r.mainValue], where: where(r.elevation ?? {}), when: PERIOD[r.validTimePeriod] ?? '' })));
    if (rated.length) known++;
    hits.push(...rated);
  }
  if (!hits.length) return null;
  const level = Math.max(...hits.map((h) => h.level));
  const top = hits.filter((h) => h.level === level);
  // Höhenangaben aus einem Bericht, damit sie zusammenpassen. Mehrere Regionen haben oft denselben Bericht
  const same = [...new Map(hits.filter((h) => h.b === top[0].b).sort((a, b) => b.level - a.level).map((h) => [`${h.level} ${h.where} ${h.when}`, h])).values()];
  return { level, parts: same.map(({ level: l, where: w, when }) => ({ level: l, where: w, when })), complete: known === regions.length,
    problems: [...new Set(top.flatMap((h) => (h.b.avalancheProblems ?? []).map((p) => PROBLEM[p.problemType]).filter(Boolean)))],
    published: Math.max(...top.map((h) => Date.parse(h.b.publicationTime) / 1000 || 0)) || null };
}

/** Lädt die Berichte für heute und morgen. Der Bericht für morgen erscheint am späten Nachmittag */
export async function fetchAvalanche({ ski }, now, getJson) {
  const today = dayKey(now, AV_TZ);
  const days = {};
  for (const day of [today, addDays(today, 1)]) {
    const files = {};
    try {
      await Promise.all(statesOf(ski.regions).map(async (s) => {
        try { files[s] = await getJson(bulletinUrl(day, s)); } catch (e) { if (e.status !== 404) throw e; files[s] = null; }
      }));
      days[day] = Object.values(files).every((f) => f === null) ? { state: 'none' } : { state: 'ok', ...(dayLevel(files, ski.regions, day) ?? { state: 'unrated' }) };
    } catch (e) { if (day === today) throw e; days[day] = { state: 'error' }; }
  }
  return { days };
}
export function parseAvalanche(json) { if (!json?.days) throw new Error('Unerwartete Antwort des Lawinenwarndienstes'); return json; }

/** Bei großer Lawinengefahr ist ein Skitag nie "gut", bei sehr großer immer "schlecht" */
export function withAvalanche(days, data) {
  return days.map((d) => {
    const level = data?.days[d.key]?.level ?? null;
    if (level === null || level < 4) return { ...d, avalanche: level };
    return { ...d, avalanche: level, level: level === 5 ? 1 : Math.min(2, d.level), points: level === 5 ? -9 : Math.min(1, d.points), why: [`Lawinengefahr ${LEVEL_NAME[level]}`, ...d.why] };
  });
}
