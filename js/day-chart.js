// Tageskurve über der Stundenliste: Wolkenschichten, Temperatur, Regen und Wind untereinander, gemeinsame Zeitachse.
import { time } from './time.js';

const W = 340; const LEFT = 40; const RIGHT = 6;
const PANELS = { temp: { top: 28, h: 50 }, rain: { top: 114, h: 30 }, wind: { top: 166, h: 36 } };
const BOTTOM = 220;
const LAYERS = [['high', 'hoch', '&gt; 8 km'], ['mid', 'mittel', '3–8 km'], ['low', 'tief', '&lt; 3 km']]; // Reihenfolge wie am Himmel
const ROW = 12; const SKY_TOP = 2; const SKY = SKY_TOP + 3 * ROW + 6; // Platz für die Wolkenschichten
const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const int = (v) => String(Math.round(v) || 0).replace('-', '−');

/** Linie durch die vorhandenen Werte. Lücken bleiben Lücken. */
function line(points) {
  let d = '';
  let pen = false;
  for (const [x, y] of points) {
    if (y === null) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** Stunde (Unix-Sekunden) an einer Stelle der Kurve, frac = 0 bis 1 über die Bildbreite */
export function hourAtX(hours, frac) {
  const n = hours.length;
  return hours[Math.max(0, Math.min(n - 1, Math.floor(((frac * W - LEFT) / (W - LEFT - RIGHT)) * n)))] ?? null;
}

/** Stundenweise Spanne der Modelle. range(t) liefert { lo, hi } oder null. */
export function chartHtml(hours, { tz, now, picked, range = () => null }) {
  const n = hours.length;
  if (hours.filter((h) => h.temp !== null).length < 2) return '';
  const slot = (W - LEFT - RIGHT) / n;
  const x = (i) => LEFT + (i + 0.5) * slot; // Mitte des Stundenfelds, damit Linien und Balken übereinander stehen
  const scale = ({ top, h }, lo, hi) => (v) => (v === null || v === undefined ? null : top + h - ((v - lo) / (hi - lo || 1)) * h);

  const band = hours.map((h) => range(h.t));
  const temps = hours.map((h) => h.temp).filter((v) => v !== null);
  let lo = Math.min(...temps, ...band.map((b) => b?.lo ?? Infinity));
  let hi = Math.max(...temps, ...band.map((b) => b?.hi ?? -Infinity));
  if (hi - lo < 6) { const mid = (hi + lo) / 2; lo = mid - 3; hi = mid + 3; } // kleine Schwankungen nicht aufblasen
  const yT = scale(PANELS.temp, lo, hi);
  const rainMax = Math.max(2, ...hours.map((h) => h.mm ?? 0));
  const yR = scale(PANELS.rain, 0, rainMax);
  const windMax = Math.max(30, ...hours.map((h) => Math.max(h.wind ?? 0, h.gust ?? 0)));
  const yW = scale(PANELS.wind, 0, windMax);

  // Beschriftet werden nur Höchst- und Tiefstwert
  const mark = (v, up) => {
    const i = hours.findIndex((h) => h.temp === v);
    const px = Math.max(LEFT + 8, Math.min(W - RIGHT - 8, x(i)));
    return `<circle class="c-dot" cx="${x(i).toFixed(1)}" cy="${yT(v).toFixed(1)}" r="4"/><text class="c-val" x="${px.toFixed(1)}" y="${(yT(v) + (up ? -8 : 15)).toFixed(1)}" text-anchor="middle">${int(v)}°</text>`;
  };
  const max = Math.max(...temps); const min = Math.min(...temps);

  const have = band.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
  const area = have.length > 1 ? `<path class="c-band" d="M${have.map((i) => `${x(i).toFixed(1)} ${yT(band[i].hi).toFixed(1)}`).join('L')}L${have.reverse().map((i) => `${x(i).toFixed(1)} ${yT(band[i].lo).toFixed(1)}`).join('L')}z"/>` : '';

  const base = PANELS.rain.top + PANELS.rain.h;
  const bars = hours.map((h, i) => {
    if (!(h.mm > 0)) return '';
    const top = Math.min(yR(h.mm), base - 1.5);
    const w = slot - 2; const r = Math.min(3, w / 2, base - top);
    const l = x(i) - w / 2;
    return `<path class="c-rain" d="M${l.toFixed(1)} ${base}V${(top + r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${base}z"/>`;
  }).join('');
  const dry = hours.every((h) => !(h.mm > 0));

  // Wolken: je Schicht eine Zeile, je dichter die Bedeckung, desto kräftiger das Feld
  const sky = hours.some((h) => LAYERS.some(([k]) => (h[k] ?? null) !== null));
  const cells = !sky ? '' : LAYERS.map(([k, , km], r) => {
    const y = SKY_TOP + r * ROW;
    return `<text class="c-axis" x="${LEFT - 4}" y="${y + ROW - 3}" text-anchor="end">${km}</text>${hours.map((h, i) => ((h[k] ?? 0) < 5 ? '' : `<rect class="c-cloud" x="${(x(i) - slot / 2).toFixed(1)}" y="${y}" width="${slot.toFixed(1)}" height="${ROW - 2}" opacity="${(h[k] / 100).toFixed(2)}"/>`)).join('')}<path class="c-base" d="M${LEFT} ${y + ROW - 1}H${W - RIGHT}"/>`;
  }).join('');
  const off = sky ? SKY : 0;
  const from = sky ? SKY_TOP - off : PANELS.temp.top - 6; // Zeitlinien reichen bis in die Wolken

  const labels = hours.map((h) => time(h.t, tz));
  const ticks = labels.map((l, i) => (/^(00|06|12|18):00$/.test(l) && labels.indexOf(l) === i ? `<path class="c-grid" d="M${(x(i) - slot / 2).toFixed(1)} ${from}V${BOTTOM - 14}"/><text class="c-axis" x="${(x(i) - slot / 2).toFixed(1)}" y="${BOTTOM - 1}" text-anchor="${i ? 'middle' : 'start'}">${l.slice(0, 2)} Uhr</text>` : '')).join('');
  const panel = ({ top, h }, name, high, low = '0', nameY = top - 9) => `<path class="c-base" d="M${LEFT} ${top + h}H${W - RIGHT}"/><text class="c-name" x="${LEFT}" y="${nameY}">${name}</text><text class="c-axis" x="${LEFT - 4}" y="${top + 8}" text-anchor="end">${high}</text><text class="c-axis" x="${LEFT - 4}" y="${top + h}" text-anchor="end">${low}</text>`;

  const cur = hours.findIndex((h) => h.t <= now && now < h.t + 3600);
  const pick = hours.findIndex((h) => h.t === picked);
  const show = pick >= 0 ? pick : cur >= 0 ? cur : labels.indexOf('12:00') >= 0 ? labels.indexOf('12:00') : 0;
  const h = hours[show];
  const item = (kind, texts) => (texts.length ? `<span><i class="k k-${kind}"></i>${texts.join(', ')}</span>` : '');
  const some = (v, text) => (v === null ? [] : [text(v)]);
  const read = `<b>${labels[show]}</b>${item('temp', some(h.temp, (v) => `${int(v)}°`))}${item('rain', [...some(h.mm, (v) => `${nf.format(v)} mm`), ...some(h.prob, (v) => `${int(v)} %`)])}${item('wind', some(h.wind, int))}${item('gust', some(h.gust, (v) => `${int(v)} km/h`))}`;

  const layers = sky ? `<p class="c-layers">Wolken: ${[...LAYERS].reverse().map(([k, name]) => `${name} ${(h[k] ?? null) === null ? '–' : `${int(h[k])} %`}`).join(' · ')}</p>` : '';
  const key = (kind, dx, w, text) => `<rect class="c-key-${kind}" x="${LEFT + dx}" y="${kind === 'band' ? -8 : -5}" width="${w}" height="${kind === 'band' ? 8 : 2}" rx="1"/><text class="c-name" x="${LEFT + dx + w + 4}" y="0">${text}</text>`;

  return `<figure class="card chart"><p class="c-read" id="chart-read">${read}</p>${layers}
    <svg id="day-chart" viewBox="0 0 ${W} ${BOTTOM + 2 + off}" role="img" aria-label="Tageskurve: Temperatur ${int(min)} bis ${int(max)} Grad. Alle Werte stehen in der Stundenliste darunter.">
      <g transform="translate(0 ${off})">${ticks}</g>${cells}<g transform="translate(0 ${off})">${panel(PANELS.temp, '', `${int(hi)}°`, `${int(lo)}°`, 10)}${panel(PANELS.rain, dry ? 'Regen: keiner erwartet' : 'Regen in mm', nf.format(rainMax))}${panel(PANELS.wind, '', int(windMax))}
      <g transform="translate(0 8)">${key('temp', 0, 12, 'Temperatur')}${area ? key('band', 84, 12, 'Spanne der Modelle') : ''}</g><g transform="translate(0 ${PANELS.wind.top - 9})">${key('wind', 0, 12, 'Wind')}${key('gust', 54, 12, 'Böen in km/h')}</g>
      <path class="c-cross" d="M${x(show).toFixed(1)} ${from}V${BOTTOM - 14}"/>
      ${area}<path class="c-temp" d="${line(hours.map((q, i) => [x(i), yT(q.temp)]))}"/>${mark(max, true)}${max === min ? '' : mark(min, false)}
      ${bars}<path class="c-gust" d="${line(hours.map((q, i) => [x(i), yW(q.gust)]))}"/><path class="c-wind" d="${line(hours.map((q, i) => [x(i), yW(q.wind)]))}"/></g></svg></figure>`;
}
