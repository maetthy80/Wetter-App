// Seite "Gezeiten" und die kurzen Angaben auf Start- und Tagesseite.
import { addDays, dayDate, dayDateLong, dayKey, dayName, startOfDay, time } from './time.js';

const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const metres = (v) => `${nf.format(Math.abs(v) < 0.05 ? 0 : v).replace('-', '−')} m`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Uhrzeit, auf die Minute gerundet */
const clock = (t, tz) => time(t + 30, tz);
const NAME = { true: 'Hochwasser', false: 'Niedrigwasser' };
const arrow = (high) => `<span class="tide-arrow" aria-hidden="true">${high ? '↑' : '↓'}</span>`;
const WAVES = '<svg class="tide-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9c2.500 0 2.500-2 5-2s2.500 2 5 2 2.500-2 5-2 2.500 2 5 2M2 15c2.500 0 2.500-2 5-2s2.500 2 5 2 2.500-2 5-2 2.500 2 5 2"/></svg>';

const onDay = (events, key, tz) => events.filter((e) => dayKey(e.t + 30, tz) === key);
const where = (s) => `Pegel ${esc(s.n)}${s.km >= 1 ? `, ${Math.round(s.km)} km entfernt` : ''}`;

/** Zeile auf der Startseite mit den nächsten beiden Ereignissen. events = null: wird noch geladen, gleiche Höhe */
export function tideRow(station, events, tz, now) {
  const today = dayKey(now, tz);
  const next = events?.filter((e) => e.t > now).slice(0, 2);
  const cell = (e) => `<div><dt>${NAME[e.high]}${dayKey(e.t + 30, tz) === today ? '' : ' morgen'}</dt><dd>${arrow(e.high)}${clock(e.t, tz)} Uhr</dd></div>`;
  const cells = next ? next.map(cell).join('') : '<div><dt>Hochwasser</dt><dd>…</dd></div><div><dt>Niedrigwasser</dt><dd>…</dd></div>';
  return `<a class="now-sky" href="#/gezeiten"><dl>${cells}${station.km >= 10 ? `<small>${where(station)}</small>` : ''}</dl>${WAVES}<span class="sr">Mehr zu den Gezeiten</span><span class="chev" aria-hidden="true">›</span></a>`;
}

/** 'Hochwasser 05:39 und 18:16 Uhr' für die Tagesansicht */
export function tideText(events, key, tz) {
  const high = onDay(events, key, tz).filter((e) => e.high).map((e) => clock(e.t, tz));
  return high.length ? `Hochwasser ${high.join(' und ')} Uhr` : 'Gezeiten';
}

/** Wasserstand über den Tag: x = Uhrzeit, y = Höhe. Uhrzeiten stehen an Hoch- und Niedrigwasser */
function curve(levels, events, start, end, tz, now) {
  const [W, H, TOP, LOW] = [320, 132, 24, 92];
  const all = levels.map(([, v]) => v);
  const lo = Math.min(...all); const hi = Math.max(...all);
  const x = (t) => ((t - start) / (end - start)) * W;
  const y = (v) => LOW - ((v - lo) / Math.max(0.1, hi - lo)) * (LOW - TOP);
  const line = levels.map(([t, v]) => `${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('L');
  const hours = [0, 6, 12, 18].map((h) => {
    const t = levels.find(([s]) => Number(time(s, tz).slice(0, 2)) === h)?.[0] ?? start;
    return `<path class="tide-grid" d="M${x(t).toFixed(1)} 8V112"/><text class="tide-hour" x="${(x(t) + (h ? 0 : 1)).toFixed(1)}" y="127"${h ? ' text-anchor="middle"' : ''}>${String(h).padStart(2, '0')} Uhr</text>`;
  }).join('');
  const marks = events.map((e) => `<circle class="tide-dot" cx="${x(e.t).toFixed(1)}" cy="${y(e.level).toFixed(1)}" r="3.500"/><text class="tide-time" text-anchor="middle" x="${Math.min(W - 17, Math.max(17, x(e.t))).toFixed(1)}" y="${(y(e.level) + (e.high ? -9 : 17)).toFixed(1)}">${clock(e.t, tz)}</text>`).join('');
  const cur = now === null ? null : levels.findLast(([t]) => t <= now);
  const dot = cur ? `<path class="tide-now" d="M${x(now).toFixed(1)} 8V112"/><circle class="tide-now-dot" cx="${x(now).toFixed(1)}" cy="${y(cur[1]).toFixed(1)}" r="6"/>` : '';
  return `<svg class="tide-curve" viewBox="0 0 ${W} ${H}" aria-hidden="true">${hours}<path class="tide-area" d="M${line}L${W} 112L0 112z"/><path class="tide-line" d="M${line}"/>${marks}${dot}</svg>`;
}

const OFFICIAL = {
  DE: '<a href="https://wasserstand.bsh.de/" target="_blank" rel="noopener">Wasserstandsvorhersage des BSH</a>',
  AU: '<a href="https://www.bom.gov.au/australia/tides/" target="_blank" rel="noopener">Gezeitentafel des BOM</a>',
};

/** Tage zum Antippen. path: Seite in der Adresse, cells(Tag) liefert die Spalten passend zu heads */
export function dayTable({ path, heads, cells, key, days }) {
  const body = days.map((k) => `<tr data-act="day" data-href="#/${path}/${k}"${k === key ? ' class="on" aria-current="date"' : ''}><th scope="row"><a href="#/${path}/${k}" data-act="day" aria-label="${dayDateLong(k)}">${dayName(k, days[0])}<small>${dayDate(k)}</small></a></th>
      ${cells(k).map((c) => `<td>${c}</td>`).join('')}<td class="chev" aria-hidden="true">›</td></tr>`).join('');
  return `<table class="card tide-days"><thead><tr><th scope="col">Tag</th>${heads.map((h, i) => `<th scope="col"${i === heads.length - 1 ? ' colspan="2"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
}

const dayLink = (key) => `<a class="tide-hours" href="#/tag/${key}">Wetter Stunde für Stunde<span class="chev" aria-hidden="true">›</span></a>`;

/** Ganze Seite für einen Tag. days: wählbare Tage, days[0] ist heute, beach: Link zur Strandseite anbieten */
export function tideHtml({ station, model, events, tz, key, days, now, beach }) {
  const times = (list) => list.map((e) => `<span>${clock(e.t, tz)}</span>`).join('') || '–';
  const start = startOfDay(key, tz);
  const end = startOfDay(addDays(key, 1), tz);
  const isToday = key === days[0];
  const levels = model.levels(start, end);
  const own = onDay(events, key, tz);
  const next = events.find((e) => e.t > now);
  const level = levels.findLast(([t]) => t <= now)?.[1];
  const state = isToday && next ? `<p class="tide-state"><strong>Wasser ${next.high ? 'steigt' : 'fällt'} bis ${clock(next.t, tz)} Uhr</strong><br>jetzt etwa ${metres(level)}</p>` : '';
  const row = (e) => `<li>${arrow(e.high)}<span>${NAME[e.high]}</span><strong>${clock(e.t, tz)} Uhr</strong><span class="tide-m">${metres(e.level)}</span></li>`;
  return `<section aria-label="Gezeiten"><div class="card tide">${state}${curve(levels, own, start, end, tz, isToday ? now : null)}<ul class="tide-list">${own.map(row).join('')}</ul>${dayLink(key)}${beach ? `<a class="tide-hours" href="#/strand/${key}">Strand<span class="chev" aria-hidden="true">›</span></a>` : ''}</div>
    <p class="notice tide-warn"><strong>Ohne Wind und Sturm.</strong> Maßgeblich: ${OFFICIAL[station.c] ?? 'amtliche Gezeitentafel vor Ort'}</p>
    ${dayTable({ path: 'gezeiten', heads: ['Hoch&shy;wasser', 'Niedrig&shy;wasser'], key, days, cells: (k) => { const d = onDay(events, k, tz); return [times(d.filter((e) => e.high)), times(d.filter((e) => !e.high))]; } })}
    <p class="stand">${where(station)}</p></section>`;
}
