// Wettercodes (WMO, wie von Open-Meteo benutzt): deutscher Text und Symbol.

const CODES = {
  0: ['Klar', 'clear'], 1: ['Überwiegend klar', 'mostly'], 2: ['Teils bewölkt', 'partly'], 3: ['Bedeckt', 'cloud'],
  45: ['Nebel', 'fog'], 48: ['Nebel mit Reif', 'fog'],
  51: ['Leichter Nieselregen', 'drizzle'], 53: ['Nieselregen', 'drizzle'], 55: ['Starker Nieselregen', 'drizzle'],
  56: ['Gefrierender Nieselregen', 'ice'], 57: ['Starker gefrierender Nieselregen', 'ice'],
  61: ['Leichter Regen', 'rain1'], 63: ['Regen', 'rain2'], 65: ['Starker Regen', 'rain3'],
  66: ['Gefrierender Regen', 'ice'], 67: ['Starker gefrierender Regen', 'ice'],
  68: ['Schneeregen', 'sleet'],
  71: ['Leichter Schneefall', 'snow1'], 73: ['Schneefall', 'snow2'], 75: ['Starker Schneefall', 'snow2'], 77: ['Schneegriesel', 'snow1'],
  80: ['Leichte Schauer', 'shower'], 81: ['Regenschauer', 'shower'], 82: ['Heftige Schauer', 'rain3'],
  85: ['Schneeschauer', 'snowshower'], 86: ['Starke Schneeschauer', 'snow2'],
  89: ['Hagel', 'hail'],
  // Eigene Zeichen der App für mehrere Stunden, siehe dayCode: mehr Sonne als Regen
  180: ['Meist freundlich, zeitweise Regen', 'sunrain'], 185: ['Meist freundlich, zeitweise Schnee', 'sunsnow'],
  95: ['Gewitter', 'thunder'], 96: ['Gewitter mit Hagel', 'hail'], 99: ['Schweres Gewitter mit Hagel', 'hail'],
};

export const weatherText = (code) => CODES[code]?.[0] ?? 'Unbekannt';

const CLOUD = '<path class="i-cloud" d="M14 34a8 8 0 0 1-.6-16A11 11 0 0 1 34.6 16 9 9 0 0 1 35 34z"/>';
const LOW = `<g transform="translate(0 -5)">${CLOUD}</g>`;
const rays = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M24 5v5" transform="rotate(${a} 24 24)"/>`).join('');
const SUN = `<g class="i-sun"><circle cx="24" cy="24" r="9"/><g class="i-ray">${rays}</g></g>`;
const MOON = '<path class="i-moon" d="M30 33.5A13 13 0 1 1 23 10a10.500 10.500 0 0 0 7 23.500z"/>';
const MOON_BIG = `<g transform="translate(2 2)">${MOON}</g>`;
const back = (day) => `<g transform="translate(${day ? '12 -5' : '15 -5'}) scale(.75)">${day ? SUN : MOON}</g>`;
const small = '<g transform="translate(-1 7) scale(.88)">';
const drop = (x, y, l = 6) => `<path class="i-rain" d="M${x} ${y}l-${l / 3} ${l}"/>`;
const flake = (x, y) => `<circle class="i-snow" cx="${x}" cy="${y}" r="2.200"/>`;
const BOLT = '<path class="i-bolt" d="M25 28l-6 9h5l-2 8 8-11h-5l3-6z"/>';

// Große Sonne vorn, kleine Wolke dahinter: Wo die Sonne liegt, ist die Wolke ausgeschnitten
const FRONT = `<g class="i-sun" transform="translate(-5 -5)"><circle cx="24" cy="24" r="11"/><g class="i-ray">${[0, 45, 180, 225, 270, 315].map((a) => `<path d="M24 6.500v3" transform="rotate(${a} 24 24)"/>`).join('')}</g></g>`;
const BEHIND = '<path class="i-cloud" transform="translate(17 13) scale(.7)" d="M14 34A8 8 0 0 1 5.750 26.920 18.570 18.570 0 0 0 21.420 9.120 11 11 0 0 1 34.6 16 9 9 0 0 1 35 34z"/>';
const front = (day) => BEHIND + (day ? FRONT : `<g transform="translate(-6 -4)">${MOON}</g>`);

const ART = {
  clear: (d) => (d ? SUN : MOON_BIG),
  mostly: (d) => `${d ? SUN : MOON_BIG}<g transform="translate(19 22) scale(.6)">${CLOUD}</g>`,
  partly: (d) => `${back(d)}${small}${CLOUD}</g>`,
  cloud: () => `<g class="i-far" transform="translate(12 -3) scale(.75)">${CLOUD}</g><g transform="translate(-1 3)">${CLOUD}</g>`,
  fog: () => `${LOW}<path class="i-fog" d="M9 35h30M13 41h22"/>`,
  drizzle: () => LOW + drop(17, 34, 4) + drop(25, 38, 4) + drop(33, 34, 4),
  rain1: () => LOW + drop(20, 34) + drop(30, 34),
  rain2: () => LOW + drop(16, 34) + drop(25, 34) + drop(34, 34),
  rain3: () => LOW + drop(15, 33, 11) + drop(22, 33, 11) + drop(29, 33, 11) + drop(36, 33, 11),
  ice: () => LOW + drop(18, 34) + drop(33, 34) + '<path class="i-ice" d="M25 33v9M21.100 35.250l7.800 4.500M28.900 35.250l-7.800 4.500"/>',
  sleet: () => LOW + drop(18, 34) + flake(25, 39) + drop(34, 34),
  snow1: () => LOW + flake(19, 36) + flake(29, 36) + flake(24, 42),
  snow2: () => LOW + flake(15, 35) + flake(24, 35) + flake(33, 35) + flake(19.500, 42) + flake(28.500, 42),
  shower: (d) => `<g transform="translate(0 -4)">${back(d)}${small}${CLOUD}</g></g>${drop(18, 36)}${drop(28, 36)}`,
  snowshower: (d) => `<g transform="translate(0 -4)">${back(d)}${small}${CLOUD}</g></g>${flake(17, 39)}${flake(27, 39)}`,
  sunrain: (d) => front(d) + drop(33, 39, 5.5) + drop(41, 39, 5.5),
  sunsnow: (d) => front(d) + flake(31, 42) + flake(40, 42),
  thunder: () => LOW + drop(15, 34) + BOLT + drop(36, 34),
  hail: () => LOW + flake(15, 37) + BOLT + flake(35, 37),
};

/** Drei Stufen für Böen in km/h: ab 30 spürbar (eine graue Linie), ab 45 unangenehm (zwei kräftige Linien), ab 65 Sturmböen wie beim DWD
 *  (roter Windsack). Es zählt der angezeigte, gerundete Wert */
export const GUSTS = [30, 45, 65];
export const gustLevel = (gust) => GUSTS.filter((v) => Math.round(gust ?? 0) >= v).length;
/** In Worten, ab 65 mit den Grenzen des DWD */
export const gustText = (gust) => { const v = Math.round(gust ?? 0); return v >= 120 ? 'Orkanböen' : v >= 105 ? 'orkanartige Böen' : v >= 90 ? 'schwere Sturmböen' : ['', 'windig', 'starke Böen', 'Sturmböen'][gustLevel(gust)]; };
const GUST = ['', '<path class="i-breeze" d="M9 45h26a3 3 0 1 0-3-3"/>',
  '<path class="i-gust" d="M5 41h33a3.400 3.400 0 1 0-3.400-3.400M13 46h17"/>',
  '<path class="i-pole" d="M6 34.500v13"/><path class="i-storm" d="M8 34.500l9 .8v11.400l-9 .8zM22 35.750l9 .8v8.900l-9 .8zM36 37l8 .7v6.600l-8 .7z"/><path class="i-sock" d="M17 35.300l5 .45v10.500l-5 .45zM31 36.550l5 .45v8l-5 .45z"/>'];
const ROOM = ['', 'translate(4.5 -1) scale(.82)', 'translate(6 2.5) scale(.74)', 'translate(6 0) scale(.74)']; // Platz für das Windzeichen
/** Erklärung der drei Zeichen */
export const gustKey = `<span class="gust-key">Böen: ${GUSTS.map((v, i) => `<span><svg viewBox="2 32 44 16" aria-hidden="true">${GUST[i + 1]}</svg><span class="sr">${['graue Linie', 'zwei Linien', 'Windsack'][i]}</span> ab ${v}</span>`).join(' ')} km/h</span>`;

/** gust: Böen in km/h, ab 30 steht ein Windzeichen unter dem etwas kleineren Symbol */
export function icon(code, isDay = true, cls = '', gust = null) {
  const art = ART[CODES[code]?.[1]];
  const body = art ? art(isDay) : '<path class="i-fog" d="M18 24h12"/>';
  const level = gustLevel(gust);
  return `<svg class="wx ${cls}" viewBox="0 0 48 48" role="img" aria-label="${weatherText(code)}${level ? `, ${gustText(gust)}` : ''}">${level ? `<g transform="${ROOM[level]}">${body}</g>${GUST[level]}` : body}</svg>`;
}

/** UV-Index in Worten, Stufen der Weltgesundheitsorganisation */
export const uvText = (v) => { const n = Math.round(v); return n < 3 ? 'niedrig' : n < 6 ? 'mäßig' : n < 8 ? 'hoch' : n < 11 ? 'sehr hoch' : 'extrem'; };

const DIRS = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
export const windFrom = (deg) => (deg === null ? '' : DIRS[Math.round(deg / 45) % 8]);
/** Pfeil zeigt, wohin der Wind weht. */
export const windArrow = (deg) => (deg === null ? '' :
  `<svg class="arrow" viewBox="0 0 12 12" aria-hidden="true"><path transform="rotate(${Math.round(deg + 180) % 360} 6 6)" d="M6 1l3.500 9L6 8l-3.500 2z"/></svg>`);
