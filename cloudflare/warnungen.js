// Zwischenstation für amtliche Warnungen im Ausland (Cloudflare Worker).
// Der Warnserver alerts.kde.org lässt Webseiten nicht direkt zugreifen. Diese Datei reicht nur zwei Abfragen von dort
// an die Wetter-App weiter, ändert nichts am Inhalt und speichert nichts. Sie enthält keine Schlüssel oder Passwörter.
const APP = 'https://maetthy80.github.io';
const SERVER = 'https://alerts.kde.org';
const EDGES = ['min_lat', 'max_lat', 'min_lon', 'max_lon'];

const reply = (body, status = 200, extra = {}) => new Response(body, { status, headers: {
  'access-control-allow-origin': APP, vary: 'Origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': 'text/plain; charset=utf-8', ...extra } });

/** Welche Adresse beim Warnserver gemeint ist, sonst null: das Gebiet um einen Ort oder eine einzelne Warnung */
function target(url) {
  if (url.pathname === '/area') {
    const text = EDGES.map((k) => url.searchParams.get(k) ?? '');
    if (!text.every((v) => /^-?\d{1,3}(\.\d{1,3})?$/.test(v))) return null;
    const [south, north, west, east] = text.map(Number);
    if (south < -90 || north > 90 || west < -180 || east > 180 || !(north > south && north - south <= 2) || !(east > west && east - west <= 4)) return null;
    return { url: `${SERVER}/alert/area?${EDGES.map((k, i) => `${k}=${text[i]}`).join('&')}`, type: 'application/json', keep: 300 };
  }
  const id = /^\/alert\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(url.pathname)?.[1];
  return id ? { url: `${SERVER}/alert/${id}`, type: 'application/xml; charset=utf-8', keep: 3600 } : null;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return reply('Nur Lesen erlaubt', 405);
    if (url.pathname === '/') return reply('Die Zwischenstation läuft.');
    if (request.headers.get('origin') !== APP) return reply('Nur für die Wetter-App', 403);
    const t = target(url);
    if (!t) return reply('Unbekannte Abfrage', 400);
    try {
      const res = await fetch(t.url, { headers: { 'user-agent': 'wetter-app-privat/1.0' }, signal: AbortSignal.timeout(15000) });
      // Fehler als Fehler weitergeben, damit die App nie fälschlich "keine Warnungen" anzeigt
      if (!res.ok) return reply('Warnserver meldet einen Fehler', res.status === 404 ? 404 : 502);
      return reply(res.body, 200, { 'content-type': t.type, 'cache-control': `max-age=${t.keep}` });
    } catch { return reply('Warnserver nicht erreichbar', 504); }
  },
};
