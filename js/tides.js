// Gezeiten: passenden Pegel zum Ort finden. Gerechnet wird auf dem Gerät aus den Gezeitenkonstanten des Pegels
// (data/tides, erzeugt von tools/build-tides.mjs) mit dem Rechenteil von Neaps (vendor/neaps).
import { TIDE_DATA, TILES } from './tide-tiles.js';

export { TIDE_DATA };
const NEAR = 15; // km: so nah gilt der Pegel immer
const FAR = 40; // km: weiter weg nur für tief gelegene Orte, sonst sähe man im Binnenland Gezeiten
const LOW = 30; // m

/** Entfernung in km, genau genug für die Umgebung */
export const distanceKm = (a, b) => {
  const lon = ((a.lon - b.lon + 540) % 360) - 180;
  return Math.hypot(a.lat - b.lat, lon * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
};

/** Dateien, in denen Pegel in Reichweite liegen können. Leer im Binnenland weitab der Küste */
export function tilesFor({ lat, lon }) {
  const dLat = FAR / 111.2;
  const dLon = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const out = new Set();
  for (let y = Math.floor((lat - dLat) / 5); y <= Math.floor((lat + dLat) / 5); y++) {
    for (let x = Math.floor((lon - dLon) / 5); x <= Math.floor((lon + dLon) / 5); x++) out.add(`${y}_${((x + 108) % 72) - 36}`);
  }
  return [...out].filter((k) => TILES.has(k));
}

/** Nächster Pegel mit Gezeiten. Liegt einer ohne nennenswerte Gezeiten klar näher (Ostsee), gilt der. null = keiner in Reichweite */
export function pickTide(rows, place) {
  const near = (list) => list.map((r) => ({ ...r, km: Math.round(distanceKm(place, r) * 10) / 10 })).sort((a, b) => a.km - b.km)[0];
  const tidal = near(rows.filter((r) => r.h));
  const flat = near(rows.filter((r) => r.flat));
  if (flat && flat.km <= FAR && (!tidal || flat.km < tidal.km - 5)) return flat;
  return tidal && tidal.km <= FAR ? tidal : null;
}

/** Gehören die Gezeiten auf Start- und Tagesseite? */
export const tideMatters = (station, elevation) => Boolean(station?.h) && atCoast(station, elevation);
/** Liegt der Ort am Meer, auch ohne nennenswerte Gezeiten? */
export const atCoast = (station, elevation) => Boolean(station) && (station.km <= NEAR || (elevation !== null && elevation <= LOW));

/** Rechenmodell eines Pegels. Höhen in Metern über dem niedrigsten Gezeitenwasserstand (LAT) */
export function tideModel({ createTidePredictor }, station) {
  const parts = station.h.split(',').map((x) => { const [name, a, phase] = x.split(' '); return { name, amplitude: a / 1000, phase: phase / 10 }; });
  const model = createTidePredictor(parts, { offset: station.z / 1000 });
  const span = (from, to) => ({ start: new Date(from * 1000), end: new Date(to * 1000) });
  return {
    /** Hoch- und Niedrigwasser als { t, high, level } */
    events: (from, to) => model.getExtremesPrediction(span(from, to)).map((e) => ({ t: e.time.getTime() / 1000, high: e.high, level: e.level })),
    /** Wasserstand alle 10 Minuten als [t, Höhe] */
    levels: (from, to) => model.getTimelinePrediction({ ...span(from, to), timeFidelity: 600 }).map((x) => [x.time.getTime() / 1000, x.level]),
  };
}
