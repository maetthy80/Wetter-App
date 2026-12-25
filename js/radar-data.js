// Radardaten von Bright Sky: Adresse, Entpacken, Farben.
import { toGrid } from './projection.js';

export const RADAR_DISTANCE = 100000; // 100 km in jede Richtung: je nach Wetter etwa 20 bis 120 KB
const canInflate = () => typeof DecompressionStream === 'function';

export function radarUrl({ lat, lon }, now) {
  // Ohne last_date endet die Antwort schon nach +1 Stunde. 10 Minuten Reserve, danach wird gekürzt.
  const last = new Date((now + 130 * 60) * 1000).toISOString().slice(0, 16) + 'Z';
  return `https://api.brightsky.dev/radar?${new URLSearchParams({
    lat, lon, distance: RADAR_DISTANCE, last_date: last, format: canInflate() ? 'compressed' : 'plain',
  })}`;
}

async function unpack(raw) {
  if (Array.isArray(raw)) return Uint16Array.from(raw.flat());
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  return new Uint16Array(buf);
}

export async function parseRadar(json) {
  const bbox = json?.bbox;
  if (!Array.isArray(bbox) || bbox.length !== 4 || !Array.isArray(json.radar) || !json.radar.length) {
    throw new Error('Unerwartete Antwort des Radardienstes');
  }
  const size = (bbox[2] - bbox[0] + 1) * (bbox[3] - bbox[1] + 1);
  const frames = await Promise.all(json.radar.map(async (f) => {
    const t = Date.parse(f.timestamp) / 1000;
    // "RADARCOMP::RV::<Messzeitpunkt>": Liegt das Bild nach der Messung, ist es Vorhersage.
    const measured = Date.parse(String(f.source ?? '').split('::').pop()) / 1000;
    const values = await unpack(f.precipitation_5);
    if (values.length !== size) throw new Error('Radarbild hat eine unerwartete Größe');
    return { t, measured: Number.isNaN(measured) ? null : measured, values };
  }));
  const bases = frames.map((f) => f.measured).filter((v) => v !== null);
  const base = bases.length ? Math.max(...bases) : frames[Math.min(12, frames.length - 1)].t;
  return {
    bbox, base,
    frames: frames.filter((f) => f.t >= base - 3600 && f.t <= base + 7200).map((f) => ({ ...f, forecast: f.t > base })),
  };
}

/** 0,01 mm je 5 Minuten -> mm pro Stunde */
export const toMmPerHour = (value) => value * 0.12;

export const SCALE = [
  { from: 0.1, rgb: [85, 185, 255], label: '0,1' },
  { from: 0.5, rgb: [25, 125, 240], label: '0,5' },
  { from: 1, rgb: [25, 70, 200], label: '1' },
  { from: 2, rgb: [35, 25, 125], label: '2' },
  { from: 5, rgb: [245, 200, 40], label: '5' },
  { from: 10, rgb: [240, 125, 25], label: '10' },
  { from: 25, rgb: [215, 35, 40], label: '25' },
  { from: 50, rgb: [160, 30, 160], label: '50' },
];

const ALPHA = 215;
// Farbtabelle für alle 16-Bit-Werte als RGBA (Bytefolge R,G,B,A im Speicher)
export const palette = new Uint32Array(65536);
{
  const bytes = new Uint8Array(palette.buffer);
  for (let v = 1; v < 65536; v++) {
    const mm = toMmPerHour(v);
    let c = null;
    for (const s of SCALE) if (mm >= s.from) c = s.rgb;
    if (c) bytes.set([...c, ALPHA], v * 4);
  }
}

/** Farbstufe je Wert (0 = durchsichtig) und die Farbe jeder Stufe: Die Animation mischt nur diese wenigen Farben. */
export const levelOf = new Uint8Array(65536);
export const levelColor = new Uint32Array(SCALE.length + 1);
for (let v = 1; v < 65536; v++) {
  let l = 0;
  while (l < SCALE.length && toMmPerHour(v) >= SCALE[l].from) l++;
  levelOf[v] = l;
  levelColor[l] = palette[v];
}

export function paint(target, lookup, values) {
  const { index } = lookup;
  for (let i = 0; i < index.length; i++) target[i] = index[i] < 0 ? 0 : palette[values[index[i]]];
}

/** Wert am Ort in mm/h oder null, wenn außerhalb des Ausschnitts. */
export function valueAt(bbox, values, lat, lon) {
  const g = toGrid(lat, lon);
  const w = bbox[3] - bbox[1] + 1;
  const c = Math.round(g.col) - bbox[1];
  const r = Math.round(g.row) - bbox[0];
  if (c < 0 || c >= w || r < 0 || r > bbox[2] - bbox[0]) return null;
  return toMmPerHour(values[r * w + c]);
}
