// Kartenansicht mit Zeitregler. Leaflet (global L) liegt lokal unter vendor/.
import { buildLookup, outline } from './projection.js';
import { SCALE, paint, valueAt } from './radar-data.js';
import { Tween, estimateMotion, smoothInTime } from './radar-motion.js';
import { age, time } from './time.js';
import { nowSec, placeKey } from './store.js';

const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
const STEP_MS = 420; // Dauer eines 5-Minuten-Schritts in der Animation
const HOLD_MS = 1000; // Pause am Ende, bevor es von vorn beginnt
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export class RadarView {
  constructor(root, { onRetry }) {
    root.innerHTML = `
      <div id="map" role="region" aria-label="Karte mit Regenradar"></div>
      <div class="radar-panel">
        <div id="radar-msg" role="status"></div>
        <div class="radar-row">
          <button type="button" id="radar-play" class="round" aria-label="Abspielen">${PLAY}</button>
          <div class="radar-when"><strong id="radar-time">–</strong><span id="radar-kind"></span></div>
          <div class="radar-here"><span>Am Ort</span><strong id="radar-here">–</strong></div>
        </div>
        <input type="range" id="radar-slider" min="0" max="36" step="1" value="12" aria-label="Zeitpunkt des Radarbildes" disabled>
        <div class="radar-ticks" aria-hidden="true"><span>−1 Std.</span><span class="tick-now">jetzt</span><span>+1 Std.</span><span>+2 Std.</span></div>
        <div class="legend" aria-label="Farbskala Regen in Millimeter pro Stunde">${
          SCALE.map((s) => `<span><i style="background:rgb(${s.rgb.join(' ')})"></i>${s.label}</span>`).join('')}<span class="unit">mm/Std.</span></div>
        <p class="stand">Beim Abspielen berechnet die App Zwischenbilder. Angehalten siehst du das echte 5-Minuten-Bild.</p>
      </div>`;
    this.$ = (id) => root.querySelector(`#${id}`);
    this.onRetry = onRetry;
    this.slider = this.$('radar-slider');
    this.data = null;
    this.place = null;
    this.selected = null; // Zeitpunkt des gewählten Bildes
    this.slider.addEventListener('input', () => { this.stop(); this.show(Number(this.slider.value)); });
    this.$('radar-play').addEventListener('click', () => (this.playing ? this.stop() : this.play()));
    this.$('radar-msg').addEventListener('click', (e) => { if (e.target.closest('button')) this.onRetry(); });
  }

  initMap() {
    if (this.map) return;
    const map = this.map = L.map(this.$('map'), { minZoom: 6, maxZoom: 13, zoomControl: false, attributionControl: false });
    L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
    L.control.attribution({ prefix: false }).addTo(map)
      .addAttribution('Karte © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende')
      .addAttribution('Radar: <a href="https://www.dwd.de" target="_blank" rel="noopener">DWD</a>');
    let failed = 0;
    this.tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 })
      .on('loading', () => { failed = 0; })
      .on('tileerror', () => { failed++; })
      .on('load', () => { this.tilesFailed = failed > 0; this.message(); })
      .addTo(map);
    this.canvas = document.createElement('canvas');
  }

  /** entry: Eintrag des Radardienstes, place: aktueller Ort, tz: Zeitzone des Ortes */
  update(place, entry, tz) {
    if (typeof L === 'undefined') { this.$('radar-msg').innerHTML = '<p class="notice bad">Die Karte konnte nicht geladen werden. Bitte die App neu öffnen.</p>'; return; }
    this.initMap();
    this.tz = tz;
    this.entry = entry;
    if (!this.place || placeKey(this.place) !== placeKey(place)) {
      this.place = place;
      this.selected = null;
      this.stop();
      this.map.setView([place.lat, place.lon], 8, { animate: false });
      this.marker?.remove();
      this.marker = L.marker([place.lat, place.lon], { icon: L.divIcon({ className: 'pin', iconSize: [18, 18] }), interactive: false, keyboard: false }).addTo(this.map);
    }
    if ((entry?.data ?? null) !== this.data) this.setData(entry?.data ?? null);
    this.message();
    requestAnimationFrame(() => this.map.invalidateSize());
  }

  setData(data) {
    this.data = data;
    this.layer?.remove();
    this.border?.remove();
    this.layer = this.border = null;
    this.slider.disabled = this.$('radar-play').disabled = !data;
    if (!data) {
      this.stop();
      this.$('radar-time').textContent = '–';
      this.$('radar-kind').textContent = '';
      this.$('radar-here').textContent = '–';
      return;
    }
    const k = this.lookup = buildLookup(data.bbox);
    this.gridW = data.bbox[3] - data.bbox[1] + 1;
    this.gridH = data.bbox[2] - data.bbox[0] + 1;
    this.tween = new Tween(k, this.gridW, this.gridH);
    this.computeMotion();
    Object.assign(this.canvas, { width: k.width, height: k.height });
    this.ctx = this.canvas.getContext('2d');
    this.image = this.ctx.createImageData(k.width, k.height);
    this.pixels = new Uint32Array(this.image.data.buffer);
    const b = [[k.bounds.south, k.bounds.west], [k.bounds.north, k.bounds.east]];
    this.layer = L.svgOverlay(this.canvas, b, { className: 'radar-layer' }).addTo(this.map); // nimmt jedes Element, auch canvas
    this.border = L.polygon(outline(data.bbox), { fill: false, weight: 1.5, dashArray: '4 5', className: 'radar-border', interactive: false }).addTo(this.map);
    this.slider.max = data.frames.length - 1;
    const baseIndex = data.frames.findIndex((f) => f.t === data.base);
    let i = this.selected === null ? -1 : data.frames.findIndex((f) => f.t === this.selected);
    if (i < 0) i = Math.max(0, baseIndex);
    this.show(i);
  }

  show(i) {
    const f = this.data?.frames[i];
    if (!f) return;
    this.pos = i;
    paint(this.pixels, this.lookup, f.values);
    this.ctx.putImageData(this.image, 0, 0);
    this.label(i);
  }

  label(i) {
    const f = this.data.frames[i];
    this.index = i;
    this.selected = f.t === this.data.base ? null : f.t; // "jetzt" wandert bei neuen Daten mit
    const min = Math.round((f.t - this.data.base) / 60);
    const label = min === 0 ? 'letzte Messung' : f.forecast ? `Vorhersage, +${min} Min.` : `gemessen, −${-min} Min.`;
    this.$('radar-time').textContent = `${time(f.t, this.tz)} Uhr`;
    this.$('radar-kind').textContent = label;
    this.$('radar-kind').classList.toggle('fc', f.forecast);
    const v = valueAt(this.data.bbox, f.values, this.place.lat, this.place.lon);
    this.$('radar-here').textContent = v === null ? 'keine Daten' : v === 0 ? 'trocken' : `${nf.format(v)} mm/Std.`;
    this.slider.value = i;
    this.slider.setAttribute('aria-valuetext', `${time(f.t, this.tz)} Uhr, ${label}`);
  }

  message() {
    const e = this.entry;
    const now = nowSec();
    const retry = '<button type="button" class="link">Erneut versuchen</button>';
    let html = '';
    if (e?.error?.kind === 'uncovered') html = '<p class="notice">Für diesen Ort gibt es kein Radar. Es deckt nur Deutschland und den nahen Rand ab.</p>';
    else if (e?.error) {
      html = `<p class="notice bad"><strong>Radar nicht verfügbar.</strong> ${e.error.message}. ${
        e.data ? `Du siehst den letzten Stand (${age(e.data.base, now)}).` : 'Es ist unbekannt, ob es regnet.'} ${retry}</p>`;
    } else if (!e?.data) html = '<p class="notice">Radar wird geladen …</p>';
    else if (now - e.data.base > 1200) html = `<p class="notice bad">Radarbild ist alt: letzte Messung ${age(e.data.base, now)}. ${e.loading ? 'Wird aktualisiert …' : retry}</p>`;
    if (this.tilesFailed) html += '<p class="notice bad">Der Kartenhintergrund lädt nicht vollständig (OpenStreetMap nicht erreichbar).</p>';
    if (this.lastMessage !== html) { this.$('radar-msg').innerHTML = html; this.lastMessage = html; }
  }

  /** Lässt alle Bewegungsfelder im Hintergrund berechnen. */
  computeMotion() {
    const motion = this.motion = [];
    const steps = this.data.frames.length - 1;
    let ready = 0;
    this.smooth = new Map();
    this.worker?.terminate();
    this.worker = null;
    if (calm.matches) return;
    try {
      const worker = this.worker = new Worker(new URL('./motion-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { motion[data.i] = data.field; if (++ready >= steps) worker.terminate(); };
      worker.onerror = () => worker.terminate(); // dann rechnet motionAt() bei Bedarf selbst
      worker.postMessage({ frames: this.data.frames.map((f) => f.values), w: this.gridW, h: this.gridH, first: Math.max(0, this.data.frames.findIndex((f) => f.t === this.data.base) - 2) });
    } catch { /* alter Browser: motionAt() rechnet selbst */ }
  }

  /** Zeitlich geglättetes Bewegungsfeld zwischen Bild i und i + 1, einmal berechnet und gemerkt */
  motionAt(i) {
    const { frames } = this.data;
    const { motion, smooth } = this;
    if (!smooth.has(i)) {
      motion[i] ??= estimateMotion(frames[i].values, frames[i + 1].values, this.gridW, this.gridH);
      const field = smoothInTime(motion, i);
      // Erst merken, wenn auch die Nachbarn fertig sind
      for (let k = Math.max(0, i - 2); k <= Math.min(frames.length - 2, i + 2); k++) if (!motion[k]) return field;
      smooth.set(i, field);
    }
    return smooth.get(i);
  }

  /** Zwischenbild zeichnen: f zwischen 0 und 1 liegt zwischen Bild i und i + 1 */
  drawBetween(i, f) {
    const { frames } = this.data;
    const at = (k) => frames[Math.max(0, Math.min(frames.length - 1, k))].values;
    this.tween.draw(this.pixels, at(i - 1), at(i), at(i + 1), at(i + 2), this.motionAt(i), f);
    this.ctx.putImageData(this.image, 0, 0);
  }

  play() {
    if (!this.data || this.playing) return;
    this.button(PAUSE, 'Anhalten');
    this.playing = true;
    if (this.index >= this.data.frames.length - 1) this.show(0);
    let last = null;
    let hold = 0;
    const tick = (now) => {
      if (!this.playing) return;
      this.raf = requestAnimationFrame(tick);
      const dt = last === null ? 0 : Math.min(now - last, 100);
      last = now;
      const { frames } = this.data;
      const end = frames.length - 1;
      if (end < 1) return;
      if (this.pos >= end) {
        hold += dt;
        if (hold < HOLD_MS) return;
        hold = 0;
        this.pos = 0;
      } else this.pos = Math.min(end, this.pos + dt / STEP_MS);
      if (calm.matches) { // reduzierte Bewegung: nur echte Bilder zeigen
        const { pos } = this;
        if (Math.floor(pos) !== this.index) { this.show(Math.floor(pos)); this.pos = pos; }
        return;
      }
      const i = Math.min(end - 1, Math.floor(this.pos));
      this.drawBetween(i, this.pos - i);
      const nearest = Math.round(this.pos);
      if (nearest !== this.index) this.label(nearest);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Hält an und zeigt wieder ein echtes Radarbild statt eines Zwischenbilds. */
  stop() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.button(PLAY, 'Abspielen');
    if (this.data) this.show(Math.round(this.pos));
  }

  button(svg, label) {
    this.$('radar-play').innerHTML = svg;
    this.$('radar-play').setAttribute('aria-label', label);
  }
}
