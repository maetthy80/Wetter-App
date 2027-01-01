// Seite "Strand": Wasser, Wellen und Wetter für den Strandtag, dazu die Zeile auf der Startseite.
import { RIP_TEXT } from './beach-sources.js';
import { seaDay, seaNow, waveText } from './sea.js';
import { dayKey, time } from './time.js';
import { dayTable } from './tide-view.js';
import { uvText, windFrom } from './weather.js';

const HOURS = [8, 11, 14, 17, 20]; // Spalten der Tagestabelle, Ortszeit
const int = (v) => (v === null || v === undefined ? '–' : String(Math.round(v) || 0).replace('-', '−'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hourOf = (t, tz) => Number(time(t, tz).slice(0, 2));
const PARASOL = '<svg class="tide-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 7.500 0 0 1 18 0zM12 11v9M12 3.500V2M5 20.500h14"/></svg>';

/** Zeile auf der Startseite. sea: { temp, wave } als Text */
export const beachRow = (sea) => `<a class="now-sky" href="#/strand"><dl><div><dt>Wasser</dt><dd>${sea.temp}</dd></div><div><dt>Offenes Meer</dt><dd>${sea.wave}</dd></div></dl>${PARASOL}<span class="sr">Mehr zum Strand</span><span class="chev" aria-hidden="true">›</span></a>`;

/**
 * Karte für einen Tag. hours: Meer, weather: Wettervorhersage, now = null an anderen Tagen, link: { url, name } bei BeachSafe (nur Australien).
 * buoy, gauge und beach kommen aus js/beach-sources.js: undefined = gibt es hier nicht, null = unbekannt, 'wait' = lädt
 */
export function beachHtml({ hours, weather, key, tz, now, link = null, buoy, gauge, beach, credits = [] }) {
  const day = seaDay(hours, key, tz);
  const cur = now === null ? null : seaNow(hours, now);
  const find = (list, x) => list?.find((h) => dayKey(h.t, tz) === key && hourOf(h.t, tz) === x) ?? null;
  const cols = HOURS.map((x) => ({ x, sea: find(hours, x), sky: find(weather, x) }));
  const row = (name, unit, value, title = () => '') => {
    const cells = cols.map(value);
    return cells.every((v) => v === '–') ? '' : `<tr><th scope="row">${name}${unit ? ` <small>${unit}</small>` : ''}</th>${cells.map((v, i) => `<td${title(cols[i])}>${v}</td>`).join('')}</tr>`;
  };
  const rows = [row('Wellen', 'm', (c) => waveText(c.sea?.wave)), row('Luft', '', (c) => (c.sky ? `${int(c.sky.temp)}°` : '–')), row('Regen', '%', (c) => int(c.sky?.prob)),
    row('Böen', 'km/h', (c) => int(c.sky?.gust)), row('UV', '', (c) => int(c.sky?.uv), (c) => (c.sky?.uv ? ` title="${uvText(c.sky.uv)}"` : ''))].join('');
  if (!day && !cur && !rows) return '<p class="notice">Für diesen Tag gibt es noch keine Werte.</p>';
  const range = day && waveText(day.lo) !== waveText(day.hi) ? `${waveText(day.lo)} bis ${waveText(day.hi)}` : waveText(day?.hi);
  const wave = cur ? waveText(cur.wave) : range;
  const temp = cur?.temp ?? day?.temp ?? null;
  const from = cur?.dir ?? null;
  const more = cur && cur.period !== null ? `<small>alle ${int(cur.period)} Sek.${from === null ? '' : `, aus ${windFrom(from)}`}</small>` : '';
  const known = beach && beach !== 'wait' ? beach : null;
  const shore = beach !== undefined ? `<div><dt>Wellen am Strand</dt><dd class="at-beach">${beach === 'wait' ? '…' : known?.surf?.text ?? 'unbekannt'}</dd>${known ? `<small>${esc(known.name)}</small>` : ''}</div>`
    : link ? `<div><dt>Wellen am Strand</dt><dd class="at-beach"><a href="${link.url}" target="_blank" rel="noopener">${link.name}<span aria-hidden="true"> ›</span></a></dd>${link.name === 'BeachSafe' ? '' : '<small>BeachSafe</small>'}</div>` : '';
  const rip = beach === undefined ? '' : `<div><dt>Strömungsrisiko</dt><dd class="at-beach${known?.rip === 3 ? ' is-high' : ''}">${beach === 'wait' ? '…' : RIP_TEXT[known?.rip ?? 0] ?? 'unbekannt'}</dd></div>`;
  const line = (kind, x, value) => (x === 'wait' ? `<p class="buoy">${kind} …</p>` : x ? `<p class="buoy">${kind} ${esc(x.name)}: <strong>${value(x)}</strong> <small>${Math.round(x.km)} km entfernt, ${time(x.t, tz)} Uhr</small></p>` : '');
  const measured = line('Boje', buoy, (x) => `${waveText(x.wave)} m`) + line('Pegel', gauge, (x) => `Wasser ${int(x.temp)}°`);
  return `<section class="card sea" aria-label="Strandwetter"><dl><div><dt>Wasser</dt><dd>${int(temp)}${temp === null ? '' : '°'}</dd></div><div><dt>Wellen offenes Meer</dt><dd>${wave}${wave === '–' ? '' : ' m'}</dd>${more}</div>${shore}${rip}</dl>${measured}
    <table><thead><tr><th scope="col">Uhr</th>${cols.map((c) => `<th scope="col">${c.x}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <p class="stand">${beach === undefined ? 'Strömung unbekannt · ' : ''}${['<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>', ...credits].join(' · ')}</p></section>`;
}

/** Tage zum Antippen: höchste Wellen, Wasser und Luft. weatherDays: Tage der Wettervorhersage */
export const beachDays = ({ hours, weatherDays, tz, key, days }) => dayTable({ path: 'strand', heads: ['Offenes Meer', 'Wasser', 'Luft'], key, days, cells: (k) => {
  const s = seaDay(hours, k, tz);
  const max = weatherDays?.find((d) => d.key === k)?.max ?? null;
  return [s?.hi == null ? '–' : `${waveText(s.hi)} m`, s?.temp == null ? '–' : `${int(s.temp)}°`, max === null ? '–' : `${int(max)}°`];
} });
