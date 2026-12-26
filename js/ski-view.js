// Seite "Ski": Überblick über die nächsten Tage und ein Tag Stunde für Stunde, jeweils für Berg und Tal.
import { CLOSE, OPEN, bestDay } from './ski.js';
import { age, dayDate, dayDateLong, dayName, time } from './time.js';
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
  return link(`<div><dt>Berg ${metres(ski.peak)} m</dt><dd>${d ? span(d.peak) : '…'}</dd></div><div><dt>Bester Skitag</dt><dd>${!days ? '…' : best ? dayName(best.key, days[0].key, true) : 'keiner in Sicht'}</dd></div>`);
}

const pair = (ski, d) => `<table class="ski-pair"><thead><tr><td></td><th scope="col">Berg<small>${metres(ski.peak)} m</small></th><th scope="col">Tal<small>${metres(ski.valley)} m</small></th></tr></thead><tbody>
  <tr><th scope="row">Temperatur</th><td><strong>${span(d.peak)}</strong></td><td><strong>${span(d.valley)}</strong></td></tr>
  <tr><th scope="row">Neuschnee</th><td>${cm(d.snowPeak)} cm</td><td>${cm(d.snowValley)} cm</td></tr>
  <tr><th scope="row">Gefühlt</th><td>bis ${int(d.feels)}°</td><td></td></tr>
  <tr><th scope="row">Wind</th><td colspan="2">bis ${int(d.wind)}, Böen ${int(d.gust)} km/h</td></tr>
  <tr><th scope="row">Nullgrad&shy;grenze</th><td colspan="2">${zeroText(d)}</td></tr></tbody></table>`;

const lifts = (d) => (d.gust >= 75 ? '<p class="notice bad"><strong>Sturm am Berg.</strong> Viele Lifte stehen dann vermutlich still. Bitte beim Skigebiet nachsehen.</p>' : d.gust >= 55 ? '<p class="notice">Bei diesen Böen können einzelne Lifte stehen. Bitte beim Skigebiet nachsehen.</p>' : '');

/** Überblick: bester Tag und die nächsten Tage */
export function skiHomeHtml({ ski, days }) {
  const today = days[0].key;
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
  const row = (h) => `<tr class="${h.t <= now && now < h.t + 3600 ? 'is-now' : h.t + 3600 <= now ? 'past' : ''}"><th scope="row">${time(h.t, tz)}</th><td class="ic">${icon(h.peak.code, h.isDay)}<span class="sr">${weatherText(h.peak.code)}</span></td>
    <td class="t">${int(h.peak.temp)}°</td><td>${int(h.valley.temp)}°</td><td class="grp m">${h.peak.rain >= 0.1 && h.peak.rain * 0.7 > h.peak.snow ? 'Regen' : cm(h.peak.snow)}</td><td class="grp${h.peak.gust >= 75 ? ' g2' : h.peak.gust >= 55 ? ' g1' : ''}">${int(h.peak.gust)}</td></tr>`;
  return `<section class="card ski-day" aria-label="Berg und Tal"><p>${dots(day.level)} <strong>Skitag: ${WORD[day.level]}</strong><br>${day.why.join(', ')}</p>${pair(ski, day)}</section>${lifts(day)}
    <table class="hours ski-hours"><thead><tr><th scope="col">Zeit</th><th scope="col"><span class="sr">Wetter am Berg</span></th><th scope="col">Berg</th><th scope="col">Tal</th><th scope="col" class="grp">Schnee cm</th><th scope="col" class="grp">Böen Berg</th></tr></thead><tbody>${hours.map(row).join('')}</tbody></table>
    <p class="stand">Temperatur und Wind oben gelten für ${OPEN} bis ${CLOSE} Uhr, Neuschnee für den ganzen Tag. „Frischer Schnee“ zählt die 24 Stunden vor ${OPEN} Uhr. Böen in km/h.</p>`;
}

export const AVALANCHE = '<p class="notice"><strong>Lawinenlage:</strong> Diese App zeigt keine Lawinengefahr. Abseits gesicherter Pisten gilt der <a href="https://www.lawinen.at/" target="_blank" rel="noopener">amtliche Lawinenbericht</a>.</p>';

export function skiForm(ski, elevation, message) {
  const field = (id, label, value, hint) => `<label for="ski-${id}">${label}</label><input id="ski-${id}" name="${id}" type="number" inputmode="numeric" min="0" max="4000" step="1" required value="${value ?? ''}" placeholder="${hint}">`;
  return `<form class="card ski-form" data-form="ski" novalidate><h2>${ski ? 'Höhen ändern' : 'Skigebiet einrichten'}</h2><p>Höhe der Tal- und der Bergstation in Metern. Sie stehen auf dem Pistenplan.</p>
    <div>${field('valley', 'Tal', ski?.valley ?? (elevation === null ? null : Math.round(elevation)), 'z. B. 1300')}</div><div>${field('peak', 'Berg', ski?.peak, 'z. B. 2800')}</div>
    <p class="ski-error" role="alert">${esc(message)}</p><button class="btn">${ski ? 'Speichern' : 'Skiwetter anzeigen'}</button>${ski ? '<button type="button" class="link" data-act="ski-off">Skiwetter für diesen Ort ausschalten</button>' : ''}</form>`;
}

export const skiNote = (at, now) => `<p class="stand">Geladen ${age(at, now)} · <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>. Einschätzung nach einer Faustregel dieser App aus Sonne, Neuschnee, Wind, Wolken und Regen. Ob Lifte und Pisten offen sind, weiß die App nicht. Neuschnee ist gerechnet, nicht gemessen.</p>`;
