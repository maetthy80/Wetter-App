// Gespeicherte Orte nach Land und Region gliedern.
const byName = new Intl.Collator('de', { numeric: true }).compare;

/** Land, Region und der Rest der Ortsangabe. Früher gespeicherte Orte haben nur den Text "Kreis, Region, Land". */
export function placeArea(p) {
  const parts = (p.region ?? '').split(', ').filter(Boolean);
  // Gleichnamige Teile fehlen im Text: Hamburg hat nur "Deutschland", Singapur gar nichts
  const country = p.country || parts.at(-1) || p.name;
  const state = p.state ?? (parts.length > 1 ? parts.at(-2) : parts.length ? p.name : '');
  return { country, state, detail: parts.filter((x) => x !== country && x !== state).join(', ') };
}

/**
 * Gliedert die Orte alphabetisch und wendet die Vorauswahl an. "Mein Standort" steht immer oben, außerhalb der Gliederung.
 * Eine Vorauswahl, zu der es keinen Ort mehr gibt, entfällt.
 */
export function groupPlaces(places, filter) {
  const all = places.filter((p) => p.id !== 'gps').map((p) => ({ place: p, ...placeArea(p) }))
    .sort((a, b) => byName(a.country, b.country) || byName(a.state, b.state) || byName(a.place.name, b.place.name));
  const count = (list, key) => [...list.reduce((m, x) => m.set(x[key], (m.get(x[key]) ?? 0) + 1), new Map())].map(([name, n]) => ({ name, n }));
  const countries = count(all, 'country');
  const country = countries.some((c) => c.name === filter?.country) ? filter.country : null;
  const inCountry = country === null ? all : all.filter((x) => x.country === country);
  const states = country !== null || countries.length === 1 ? count(inCountry, 'state').filter((s) => s.name) : [];
  const state = states.some((s) => s.name === filter?.state) ? filter.state : null;
  const groups = [];
  for (const x of state === null ? inCountry : inCountry.filter((y) => y.state === state)) {
    const last = groups.at(-1);
    if (last?.country === x.country && last.state === x.state) last.items.push(x); else groups.push({ country: x.country, state: x.state, items: [x] });
  }
  return { gps: places.find((p) => p.id === 'gps') ?? null, countries, states, country, state, groups };
}

/** Deutscher Name zum Länderkürzel, z. B. AU */
export const regionName = (cc) => { try { return new Intl.DisplayNames('de', { type: 'region' }).of(cc) ?? ''; } catch { return ''; } };
