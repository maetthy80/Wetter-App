// Karte "Sonne und Mond" für einen Tag.
import { moonDay, moonPhase, moonPosition, nextPhase, sunDay, sunPosition } from './astro.js';
import { addDays, dayDate, dayKey, startOfDay, time, weekday } from './time.js';
import { windFrom } from './weather.js';

const deg = (v) => `${String(Math.round(v) || 0).replace('-', '−')}°`;
/** Uhrzeit, auf die Minute gerundet */
const clock = (t, tz) => (t === null ? '–' : time(t + 30, tz));
const duration = (s) => { const min = Math.round(s / 60); return `${Math.floor(min / 60)} Std. ${min % 60} Min.`; };

export const sunTimes = (place, tz, key) => sunDay(startOfDay(key, tz), startOfDay(addDays(key, 1), tz), place);

/** 'Sonne ab 08:31 bis 16:34 Uhr' oder der Hinweis auf Polartag und Polarnacht */
export function sunText(sun, tz) {
  if (sun.always !== null) return sun.always ? 'Sonne geht nicht unter' : 'Sonne geht nicht auf';
  return `Sonne${sun.rise === null ? '' : ` ab ${clock(sun.rise, tz)}`}${sun.set === null ? '' : ` bis ${clock(sun.set, tz)}`} Uhr`;
}

/** Tageslauf der Sonne: x = Uhrzeit, y = Höhe über dem Horizont */
function curve(place, start, end, sun, now) {
  const W = 320; const H = 84;
  const low = -14;
  const high = Math.max(sun.noonAlt, 6);
  const x = (t) => ((t - start) / (end - start)) * W;
  const y = (alt) => 10 + ((high - Math.max(alt, low)) / (high - low)) * (H - 14);
  const pos = (t) => sunPosition(t, place).alt;
  const cuts = [start, sun.rise, sun.set, end].filter((t) => t !== null).sort((a, b) => a - b);
  let paths = '';
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    if (b - a < 1) continue;
    const n = Math.max(2, Math.ceil((b - a) / 1200));
    const pts = Array.from({ length: n + 1 }, (_, k) => { const t = a + ((b - a) * k) / n; return `${x(t).toFixed(1)} ${y(pos(t)).toFixed(1)}`; });
    paths += `<path class="${pos((a + b) / 2) > -0.833 ? 'sky-day' : 'sky-night'}" d="M${pts.join('L')}"/>`;
  }
  const h = y(-0.833).toFixed(1);
  const alt = now === null ? 0 : pos(now);
  const dot = now === null ? '' : `<circle class="${alt > -0.833 ? 'sky-sun' : 'sky-sun down'}" cx="${x(now).toFixed(1)}" cy="${y(alt).toFixed(1)}" r="6"/>`;
  return `<svg class="sky-curve" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="sky-line" d="M0 ${h}H${W}"/>${paths}${dot}</svg>`;
}

/** Mondscheibe mit beleuchtetem Anteil. Auf der Südhalbkugel erscheint sie gespiegelt. */
export function moonIcon({ light, waxing }, south) {
  const r = 20;
  const rx = (r * Math.abs(1 - 2 * light)).toFixed(2);
  const flip = waxing === south ? ' transform="scale(-1 1)"' : '';
  return `<svg class="moon" viewBox="-22 -22 44 44" aria-hidden="true"><circle class="moon-dark" r="${r}"/><path class="moon-light"${flip} d="M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx} ${r} 0 0 ${light > 0.5 ? 1 : 0} 0 ${-r}z"/></svg>`;
}

const pair = (ev, tz) => `<dl class="sky-times"><div><dt><span aria-hidden="true">↑</span> Aufgang</dt><dd>${clock(ev.rise, tz)}</dd></div><div><dt><span aria-hidden="true">↓</span> Untergang</dt><dd>${clock(ev.set, tz)}</dd></div></dl>`;

/** Kleine Mondscheibe für die Startseite */
export function moonNow(place, tz, now) {
  const key = dayKey(now, tz);
  const phase = moonPhase(now, startOfDay(key, tz), startOfDay(addDays(key, 1), tz));
  return `${moonIcon(phase, place.lat < 0)}<span class="sr">${phase.name}. Mehr zu Sonne und Mond</span>`;
}

/** now = null zeigt den Tag ohne aktuellen Stand */
export function skyHtml(place, tz, key, now) {
  const start = startOfDay(key, tz);
  const end = startOfDay(addDays(key, 1), tz);
  const sun = sunDay(start, end, place);
  const moon = moonDay(start, end, place);
  const at = now ?? (start + end) / 2;
  const phase = moonPhase(at, start, end);

  let sunNow = '';
  if (now !== null) {
    const p = sunPosition(now, place);
    if (p.alt > -0.833) sunNow = p.alt < 1 ? 'Jetzt am Horizont' : `Jetzt ${deg(p.alt)} hoch, Richtung ${windFrom(p.az)}`;
    else sunNow = p.alt > -6 ? 'Jetzt Dämmerung' : 'Jetzt unter dem Horizont';
    sunNow += '<br>';
  }
  const sunMore = sun.always !== null ? `${sunText(sun, tz)} an diesem Tag` : `${sun.length === null ? '' : `Tageslänge ${duration(sun.length)}<br>`}Höchststand ${deg(sun.noonAlt)} um ${clock(sun.noon, tz)} Uhr`;

  let moonLine = '';
  if (now !== null) {
    const p = moonPosition(now, place);
    const visible = moon.always !== null ? moon.always : p.alt > 0;
    moonLine = visible ? `Jetzt ${p.alt < 1 ? 'am Horizont' : `${deg(p.alt)} hoch`}, Richtung ${windFrom(p.az)}<br>` : 'Jetzt unter dem Horizont<br>';
  }
  const missing = moon.always !== null ? `Mond geht an diesem Tag nicht ${moon.always ? 'unter' : 'auf'}<br>`
    : moon.rise === null ? 'Kein Mondaufgang an diesem Tag<br>' : moon.set === null ? 'Kein Monduntergang an diesem Tag<br>' : '';
  const next = [['Vollmond', nextPhase(end, 180)], ['Neumond', nextPhase(end, 0)]].filter(([, t]) => t !== null).sort((a, b) => a[1] - b[1])
    .map(([name, t]) => { const k = dayKey(t, tz); return `${name} ${weekday(k)} ${dayDate(k)}`; }).join(', ');

  return `<section aria-label="Sonne und Mond"><div class="card sky">
    <h3>Sonne</h3>${pair(sun, tz)}${curve(place, start, end, sun, now)}<p>${sunNow}${sunMore}</p>
    <div class="sky-moon"><h3>Mond</h3>${pair(moon, tz)}
      <div class="sky-phase">${moonIcon(phase, place.lat < 0)}<p><strong>${phase.name}</strong>${phase.at === null ? '' : ` um ${clock(phase.at, tz)} Uhr`}<br>${Math.round(phase.light * 100)} % beleuchtet<br>${moonLine}${missing}Danach: ${next}</p></div></div>
    <p class="stand">Auf dem Gerät berechnet, für freien Horizont. Berge und Häuser verschieben die Zeiten.</p></div></section>`;
}
