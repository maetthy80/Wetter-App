// Seite "Ski": Überblick über die nächsten Tage und ein Tag Stunde für Stunde, jeweils für Berg und Tal.
import { LEVEL_NAME, OFFICE, statesOf } from './avalanche.js';
import { CLOSE, OPEN, bestDay } from './ski.js';
import { addDays, age, dateTime, dayDate, dayDateLong, dayKey, dayName, time } from './time.js';
import { icon, weatherText } from './weather.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const int = (v) => (v === null || v === undefined ? '–' : String(Math.round(v) || 0).replace('-', '−'));
const metres = (v) => new Intl.NumberFormat('de-DE').format(v);
/** Neuschnee: unter 1 cm ist kaum messbar, große Mengen auf 5 cm runden */
export const cm = (v) => (v === null ? '–' : v < 0.1 ? '0' : v < 1 ? '<1' : v < 10 ? String(Math.round(v)) : v < 20 ? String(Math.round(v)) : String(Math.round(v / 5) * 5));
const span = ([a, b]) => (Math.round(a) === Math.round(b) ? `${int(a)}°` : `${int(a)}° bis ${int(b)}°`);
const FLAKE = '<svg class="ski-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500v19M3.800 7.200l16.400 9.600M20.200 7.200L3.800 16.800M9.500 4L12 6.500 14.500 4M9.500 20l2.500-2.500 2.500 2.500M3.500 10.700l3.400-.9-.9-3.400M20.500 13.300l-3.400.9.9 3.400M20.500 10.700l-3.400-.9.9-3.400M3.500 13.300l3.400.9-.9 3.400"/></svg>';
const WORD = { 3: 'gut', 2: 'mittel', 1: 'schlecht' };
const dots = (l) => `<span class="dots" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= l ? ' class="on"' : ''}></i>`).join('')}</span>`;
const zeroText = (d) => { const [a, b] = [d.zeroLo, d.zeroHi].map((v) => (v === null ? null : Math.round(v / 100) * 100)); return a === null ? '–' : a === b ? `${metres(a)} m` : `${metres(a)} bis ${metres(b)} m`; };

/** Zeile auf der Startseite. data = null: noch nicht geladen, gleiche Höhe */
export function skiRow(ski, days, tz, now) {
  const link = (dl) => `<a class="now-sky" href="#/ski"><dl>${dl}</dl>${FLAKE}<span class="chev" aria-hidden="true">›</span></a>`;
  if (!ski) return link('<div><dt>Ski</dt><dd>Berg und Tal einrichten</dd></div>');
  const d = days?.find((x) => !x.over);
  const best = days && bestDay(days);
  const today = dayKey(now, tz); // beim Ersatz fehlt der heutige Tag
  return link(`<div><dt>Berg ${metres(ski.peak)} m${d && d.key !== today ? `, ${/^(Heute|Morgen)$/.test(dayName(d.key, today)) ? dayName(d.key, today).toLowerCase() : dayName(d.key, today)}` : ''}</dt><dd>${d ? span(d.peak) : '…'}</dd></div><div><dt>Bester Skitag</dt><dd>${!days ? '…' : best ? dayName(best.key, today, true) : 'keiner in Sicht'}</dd></div>`);
}

const pair = (ski, d) => `<table class="ski-pair"><thead><tr><td></td><th scope="col">Berg<small>${metres(ski.peak)} m</small></th><th scope="col">Tal<small>${metres(ski.valley)} m</small></th></tr></thead><tbody>
  <tr><th scope="row">Temperatur</th><td><strong>${span(d.peak)}</strong></td><td><strong>${span(d.valley)}</strong></td></tr>
  <tr><th scope="row">Neuschnee</th><td>${cm(d.snowPeak)} cm</td><td>${cm(d.snowValley)} cm</td></tr>
  <tr><th scope="row">Gefühlt</th><td>${d.feels === null ? '–' : `bis ${int(d.feels)}°`}</td><td></td></tr>
  <tr><th scope="row">Wind</th><td colspan="2">${d.gust === null ? 'unbekannt' : `bis ${int(d.wind)}, Böen ${int(d.gust)} km/h`}</td></tr>
  <tr><th scope="row">Nullgrad&shy;grenze</th><td colspan="2">${zeroText(d)}</td></tr></tbody></table>`;

const lifts = (d) => (d.gust >= 75 ? '<p class="notice bad"><strong>Sturm am Berg.</strong> Viele Lifte stehen dann vermutlich still. Bitte beim Skigebiet nachsehen.</p>' : d.gust >= 55 ? '<p class="notice">Bei diesen Böen können einzelne Lifte stehen. Bitte beim Skigebiet nachsehen.</p>' : '');

/** Überblick: bester Tag und die nächsten Tage */
export function skiHomeHtml({ days, today }) {
  const best = bestDay(days);
  const row = (d) => `<li><a href="#/ski/${d.key}"><span class="d-name"><strong>${dayName(d.key, today)}</strong><small>${dayDate(d.key)}</small></span>
    <strong>${dots(d.level)} ${WORD[d.level]}</strong><span class="ski-snow${d.snowPeak >= 1 ? '' : ' none'}">${cm(d.snowPeak)} cm</span><span class="ski-temp">${int(d.peak[0])}°</span><span class="chev" aria-hidden="true">›</span><small class="ski-why">${d.why.join(', ')}</small></a></li>`;
  const total = days.reduce((s, d) => s + (d.snowPeak ?? 0), 0);
  return `<section class="card ski-best"><p>${best ? `Bester Skitag: <a href="#/ski/${best.key}"><strong>${dayDateLong(best.key)}</strong></a><br>${best.why.join(', ')}` : '<strong>Kein guter Skitag in Sicht</strong>'}</p>
      <p class="stand">Neuschnee am Berg in ${days.length} Tagen: ${cm(total)} cm</p></section>
    <section aria-label="Skitage"><h2>${days.length} Tage <small>Tag antippen für alle Stunden</small></h2><p class="ski-head" aria-hidden="true"><span>Neuschnee</span><span>Berg</span></p><ul class="card days ski-days">${days.map(row).join('')}</ul></section>`;
}

/** Ein Tag: Berg und Tal, dann die Stunden */
export function skiDayHtml({ ski, day, tz, now }) {
  const hours = day.hours.filter((h) => { const x = Number(time(h.t, tz).slice(0, 2)); return x >= 6 && x < 19; });
  const row = (h) => `<tr class="${h.t <= now && now < h.t + 3600 ? 'is-now' : h.t + 3600 <= now ? 'past' : ''}"><th scope="row">${time(h.t, tz)}</th><td class="ic">${icon(h.peak.code, h.isDay, '', h.peak.gust)}<span class="sr">${weatherText(h.peak.code)}</span></td>
    <td class="t">${int(h.peak.temp)}°</td><td>${int(h.valley.temp)}°</td><td class="grp m">${h.peak.rain >= 0.1 && h.peak.rain * 0.7 > h.peak.snow ? 'Regen' : cm(h.peak.snow)}</td><td class="grp${h.peak.gust >= 75 ? ' g2' : h.peak.gust >= 55 ? ' g1' : ''}">${int(h.peak.gust)}</td></tr>`;
  return `<section class="card ski-day" aria-label="Berg und Tal"><p>${dots(day.level)} <strong>Skitag: ${WORD[day.level]}</strong><br>${day.why.join(', ')}</p>${pair(ski, day)}</section>${lifts(day)}
    <table class="hours ski-hours"><thead><tr><th scope="col">Zeit</th><th scope="col"><span class="sr">Wetter am Berg</span></th><th scope="col">Berg</th><th scope="col">Tal</th><th scope="col" class="grp">Neuschnee cm</th><th scope="col" class="grp">Böen Berg</th></tr></thead><tbody>${hours.map(row).join('')}</tbody></table>
    <p class="stand">Temperatur und Wind oben gelten für ${OPEN} bis ${CLOSE} Uhr, Neuschnee für den ganzen Tag. „Frischer Schnee“ zählt die 24 Stunden vor ${OPEN} Uhr. Böen in km/h.</p>`;
}

// ---------- Lawinen ----------
const ext = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const badge = (l) => `<span class="av-level l${l}">${l}</span>`;
const NOT_SAFE = 'Das heißt nicht, dass keine Gefahr besteht.';

function avalancheDay(d, label, evening) {
  const line = (text) => `<div class="av-day"><p><strong>${label}</strong></p><p>${text}</p></div>`;
  if (!d || d.state === 'error') return line(`Der Bericht konnte nicht geladen werden. ${NOT_SAFE}`);
  if (d.state === 'none') return line(evening ? 'Der Bericht erscheint meist am späten Nachmittag des Vortags.' : `Es ist kein Bericht veröffentlicht. ${NOT_SAFE}`);
  if (!d.level) return line(`Der Bericht nennt für dieses Gebiet keine Stufe. ${NOT_SAFE}`);
  const parts = d.parts.length > 1 || d.parts[0].where !== 'in allen Höhen' || d.parts[0].when ? d.parts.map((x) => `Stufe ${x.level} ${[x.where, x.when].filter(Boolean).join(' ')}`).join('<br>') : '';
  return `<div class="av-day">${badge(d.level)}<p><strong>${label}: ${LEVEL_NAME[d.level]}</strong> <small>(Stufe ${d.level} von 5)</small>${parts ? `<br>${parts}` : ''}${d.problems.length ? `<br>Problem: ${d.problems.join(', ')}` : ''}${d.complete ? '' : '<br>Für einen Teil des Gebiets fehlt die Stufe.'}</p></div>`;
}

/** Lawinengefahr für heute und morgen oder für einen Tag. entry: Stand des Dienstes, null ohne gewähltes Skigebiet */
export function avalancheHtml({ ski, entry, today, day, now, tz, retry }) {
  const states = statesOf(ski?.regions);
  const box = (inner) => `<section class="card avalanche" aria-label="Lawinengefahr"><h2>Lawinengefahr <small>abseits gesicherter Pisten</small></h2>${inner}</section>`;
  const official = states.length ? states.map((x) => ext(OFFICE[x][1], `Bericht ${OFFICE[x][0]}`)).join(' · ') : ext('https://www.lawinen.at/', 'Amtlicher Lawinenbericht');
  if (!states.length) return box(`<p>${ski?.name ? 'Für dieses Skigebiet kennt die App keinen Lawinenbericht.' : 'Die Stufe zeigt die App nur für ein ausgewähltes Skigebiet in Österreich.'} ${NOT_SAFE}</p><p>${official}</p>`);
  const [data, error] = [entry?.data, entry?.error];
  const bad = error ? `<p class="av-bad" role="alert"><strong>Der Lawinenbericht konnte nicht ${data ? 'aktualisiert' : 'geladen'} werden.</strong> ${data ? `Stand der Daten: ${dateTime(entry.at, tz, now)} Uhr.` : NOT_SAFE} ${retry}</p>` : '';
  if (!data) return box(`${bad || '<p>Lawinenbericht wird geladen …</p>'}<p>${official}</p>`);
  const next = addDays(today, 1);
  const known = [today, next];
  if (day && !known.includes(day)) return box(`<p>Für diesen Tag gibt es noch keinen Bericht. Er erscheint meist am späten Nachmittag des Vortags.</p><p>${official}</p>`);
  const shown = day ? [day] : known;
  const at = Math.max(0, ...shown.map((k) => data.days[k]?.published ?? 0));
  return box(`${bad}${shown.map((k) => avalancheDay(data.days[k], dayName(k, today), k === next)).join('')}
    ${ski.abroad ? '<p>Gilt nur für den österreichischen Teil des Skigebiets.</p>' : ''}<p>${official}</p>
    <p class="stand">${at ? `Ausgegeben ${dateTime(at, tz, now)} Uhr. ` : ''}Quelle: Lawinenwarndienst ${states.map((x) => OFFICE[x][0]).join(', ')} über ${ext('https://avalanche.report/', 'avalanche.report')}, ${ext('https://creativecommons.org/licenses/by/4.0/deed.de', 'CC BY 4.0')}, gekürzt. Gezeigt ist die höchste Stufe im Bereich des Skigebiets.</p>`);
}

// ---------- Einrichten ----------
export function skiAreasHtml(areas, ski) {
  if (areas === null) return '<p class="notice">Skigebiete werden geladen …</p>';
  if (!areas.length) return '';
  return `<section aria-label="Skigebiete in der Nähe"><h2>Skigebiet wählen</h2><ul class="card ski-areas">${areas.map((a) => `<li><button type="button" data-act="ski-area" data-name="${esc(a.n)}"${a.n === ski?.name ? ' aria-current="true"' : ''}><strong>${esc(a.n)}</strong><small>${metres(a.v)} bis ${metres(a.p)} m${a.slopes ? ` · ${a.slopes} km Pisten` : ''} · ${a.km < 1 ? 'hier' : `${Math.round(a.km)} km entfernt`}</small></button></li>`).join('')}</ul>
    <p class="stand">Skigebiete: ${ext('https://openskimap.org/', 'OpenSkiMap')}, © ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}-Mitwirkende (ODbL). Höhen und Längen ohne Gewähr.</p></section>`;
}

export function skiForm(ski, elevation, message, listed) {
  const field = (id, label, value, hint) => `<label for="ski-${id}">${label}</label><input id="ski-${id}" name="${id}" type="number" inputmode="numeric" min="0" max="4000" step="1" required value="${value ?? ''}" placeholder="${hint}">`;
  return `<form class="card ski-form" data-form="ski" novalidate><h2>${ski ? 'Höhen ändern' : listed ? 'Nicht dabei? Höhen eingeben' : 'Skigebiet einrichten'}</h2><p>Höhe der Tal- und der Bergstation in Metern. Sie stehen auf dem Pistenplan.</p>
    <div>${field('valley', 'Tal', ski?.valley ?? (elevation === null ? null : Math.round(elevation)), 'z. B. 1300')}</div><div>${field('peak', 'Berg', ski?.peak, 'z. B. 2800')}</div>
    <p class="ski-error" role="alert">${esc(message)}</p><button class="btn">${ski ? 'Speichern' : 'Skiwetter anzeigen'}</button>${ski ? '<button type="button" class="link" data-act="ski-off">Skiwetter für diesen Ort ausschalten</button>' : ''}</form>`;
}

/** Hinweis, dass gerade der Ersatz zu sehen ist */
export const skiBackupHtml = ({ station: s, coarseFrom }, tz, peak, noToday) => `<p class="notice">Open-Meteo antwortet gerade nicht. Du siehst Ersatzwerte: Temperatur und Schnee von MET Norway, ${s ? `Wind und Sonne von der DWD-Station ${esc(s.name)} (${metres(Math.round(s.height))} m, ${Math.round(s.km)} km entfernt)${peak - s.height > 300 ? '. Sie liegt deutlich tiefer, am Gipfel ist der Wind meist stärker' : ''}` : 'der Wind am Berg ist unbekannt'}. ${noToday ? 'Der heutige Tag fehlt. ' : ''}${coarseFrom ? `Ab ${dayDateLong(dayKey(coarseFrom, tz))} sind die Stundenwerte grob.` : ''}</p>`;

export const skiNote = (at, now, backup) => `<p class="stand">Geladen ${age(at, now)} · ${backup ? `${ext('https://www.met.no/en', 'MET Norway')} (CC BY 4.0) und ${ext('https://www.dwd.de/', 'Deutscher Wetterdienst')} über ${ext('https://brightsky.dev/', 'Bright Sky')}, umgerechnet` : ext('https://open-meteo.com/', 'Open-Meteo.com')}. Einschätzung nach einer Faustregel dieser App aus Sonne, Neuschnee, Wind, Wolken und Regen. Ab Lawinenstufe 4 gilt ein Tag nie als gut. Ob Lifte und Pisten offen sind, weiß die App nicht. Neuschnee ist gerechnet, nicht gemessen.</p>`;
