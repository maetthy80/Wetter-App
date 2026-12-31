// Regenradar auf der Karte mit Zeitregler.
import { distanceKm, wayTo } from './around.js';
import { LOCATE, NO_MAP, PAUSE, PLAY, RELOAD, RETRY, TILES_FAILED, calm, createMap, esc, placeMarks } from './map.js';
import { buildLookup, outline } from './projection.js';
import { lookupFor } from './radar-abroad.js';
import { SCALE, paint, toMmPerHour, valueAt } from './radar-data.js';
import { Tween, estimateMotion, smoothInTime } from './radar-motion.js';
import { age, time } from './time.js';
import { nowSec, placeKey } from './store.js';

const STEP_MS = 420; // Dauer von 5 Minuten in der Animation
const CREDIT = { dwd: 'Radar: <a href="https://www.dwd.de" target="_blank" rel="noopener">DWD</a>', abroad: 'Radar: <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a>' };
const HOLD_MS = 1000; // Pause am Ende, bevor es von vorn beginnt
const nf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export class RadarView {
  /** locate(gefragt): eigener Standort oder null, onMe: Radar und Vorhersage am eigenen Standort zeigen */
  constructor(root, { onRetry, locate, onMe }) {
    root.innerHTML = `
      <div class="map-box"><div class="map" role="region" aria-label="Karte mit Regenradar"></div>
        <div class="map-tools radar-tools"><button type="button" id="radar-reload" aria-label="Radar aktualisieren">${RELOAD}</button><button type="button" id="radar-me" aria-label="Meinen Standort zeigen">${LOCATE}</button></div>
        <p id="radar-toast" role="status"></p></div>
      <div class="radar-panel">
        <div id="radar-msg" role="status"></div>
        <div class="radar-row">
          <button type="button" id="radar-play" class="round" aria-label="Abspielen">${PLAY}</button>
          <div class="radar-when"><strong id="radar-time">–</strong><span id="radar-kind"></span></div>
          <div class="radar-here"><span>Am Ort</span><strong id="radar-here">–</strong></div>
        </div>
        <input type="range" id="radar-slider" class="map-slider" min="0" max="36" step="1" value="12" aria-label="Zeitpunkt des Radarbildes" disabled>
        <div class="radar-ticks" id="radar-ticks" aria-hidden="true"></div>
        <div class="legend" aria-label="Farbskala Regen in Millimeter pro Stunde">${
          SCALE.map((s) => `<span><i style="background:rgb(${s.rgb.join(' ')})"></i>${s.label}</span>`).join('')}<span class="unit">mm/Std.</span></div>
        <p class="stand"><span id="radar-checked"></span> <span id="radar-stand"></span></p>
      </div>`;
    this.$ = (id) => root.querySelector(`#${id}`);
    this.root = root;
    this.onRetry = onRetry;
    this.locate = locate;
    this.me = null; // eigener Standort, bleibt auf dem Gerät
    this.slider = this.$('radar-slider');
    this.data = null;
    this.place = null;
    this.selected = null; // Zeitpunkt des gewählten Bildes
    this.slider.addEventListener('input', () => { this.stop(); this.show(Number(this.slider.value)); });
    this.$('radar-play').addEventListener('click', () => (this.playing ? this.stop() : this.play()));
    this.$('radar-reload').addEventListener('click', () => this.reload());
    this.$('radar-me').addEventListener('click', () => this.findMe(true));
    this.$('radar-toast').addEventListener('click', (e) => { if (e.target.closest('button')) { this.toast(''); onMe(this.me); } });
    this.$('radar-msg').addEventListener('click', (e) => { if (e.target.closest('button')) this.onRetry(); });
  }

  initMap() {
    if (this.map) return;
    this.map = createMap(this.root.querySelector('.map'), null,
      (failed) => { this.tilesFailed = failed; this.message(); }).on('zoomend', () => this.putMarks());
    this.marks = L.layerGroup().addTo(this.map);
    this.canvas = document.createElement('canvas');
  }

  /** Beschriftung je Quelle: DWD mit Vorhersage oder RainViewer mit den letzten 2 Stunden */
  setSource(abroad) {
    if (this.abroad === abroad) return;
    this.map.attributionControl.removeAttribution(CREDIT[abroad ? 'dwd' : 'abroad']).addAttribution(CREDIT[abroad ? 'abroad' : 'dwd']);
    this.abroad = abroad;
    const now = '<span class="tick-now">jetzt</span>';
    this.$('radar-ticks').innerHTML = abroad ? `<span>−2 Std.</span><span>−1 Std.</span>${now}<span>+1 Std.</span>` : `<span>−1 Std.</span>${now}<span>+1 Std.</span><span>+2 Std.</span>`;
    this.$('radar-stand').textContent = abroad
      ? 'Vorhersage: von der App aus der Zugrichtung geschätzt, neue Schauer fehlen darin. Mengen aus dem Radarbild geschätzt, feiner Niesel kann fehlen. Graue Flächen: unbekannt.'
      : 'Beim Abspielen berechnet die App Zwischenbilder. Angehalten siehst du das echte 5-Minuten-Bild.';
  }

  /** entry: Eintrag des Radardienstes, place: aktueller Ort, tz: Zeitzone des Ortes, abroad: außerhalb der DWD-Radare */
  update(place, entry, tz, abroad) {
    if (typeof L === 'undefined') { this.$('radar-msg').innerHTML = NO_MAP; return; }
    this.initMap();
    this.setSource(abroad);
    this.tz = tz;
    this.entry = entry;
    if (!this.place || placeKey(this.place) !== placeKey(place)) {
      this.place = place;
      this.selected = null;
      this.stop();
      this.map.setView([place.lat, place.lon], 8, { animate: false });
      this.putMarks();
    }
    if ((entry?.data ?? null) !== this.data) this.setData(entry?.data ?? null);
    this.message();
    this.$('radar-reload').classList.toggle('is-busy', Boolean(entry?.loading));
    this.$('radar-checked').textContent = entry?.at ? `Geprüft ${time(entry.at, tz)} Uhr, neue Bilder alle ${abroad ? 10 : 5} Minuten.` : '';
    if (this.asked && !entry?.loading) this.answer();
    requestAnimationFrame(() => this.map.invalidateSize());
    this.findMe(false);
  }

  putMarks() {
    if (!this.place || !this.map._loaded) return;
    this.marks.clearLayers();
    placeMarks(this.map, this.marks, this.place, this.me);
  }

  /** Eigenen Standort holen. Ohne Tippen (asked = false) nur, wenn der Zugriff schon erlaubt ist, höchstens alle 5 Minuten */
  async findMe(asked) {
    const now = nowSec();
    if (this.finding || (!asked && now - (this.triedAt ?? -Infinity) < 300)) return;
    this.triedAt = now;
    this.finding = true;
    if (asked) this.$('radar-me').classList.add('is-busy');
    const me = await this.locate(asked);
    this.finding = false;
    this.$('radar-me').classList.remove('is-busy');
    if (!me) return;
    this.me = me;
    this.putMarks();
    if (asked) this.showMe();
  }

  showMe() {
    const { me, place, lookup } = this;
    const km = distanceKm(place, me);
    const name = place.id === 'gps' ? 'der letzten Stelle' : place.name;
    const far = `Du bist ${Math.round(km)} km ${wayTo(place, me)} von ${esc(name)}`;
    const b = this.data && lookup.bounds;
    // Außerhalb des geladenen Radarbilds wäre "kein Regen" zu sehen, obwohl die App dort nichts weiß
    if (b ? me.lat < b.south || me.lat > b.north || me.lon < b.west || me.lon > b.east : km > 100) {
      this.toast(`${far}, außerhalb dieses Radarbilds. <button type="button" class="link">Radar an meinem Standort zeigen</button>`, 15000);
      return;
    }
    if (this.map.getBounds().contains(me)) this.map.panInside(me, { padding: [60, 60], animate: false });
    else this.map.fitBounds(this.map.getBounds().extend(me), { animate: false });
    this.toast(km < 1 ? 'Du bist hier.' : `${far}.`);
  }

  /** Kurze Antwort oben in der Karte, html muss schon entschärft sein */
  toast(html, ms = 4000) {
    this.$('radar-toast').innerHTML = html;
    clearTimeout(this.toastTimer);
    if (html) this.toastTimer = setTimeout(() => this.toast(''), ms);
  }

  /** Zum neuesten Bild springen: Ein vorher gewähltes älteres sähe nach dem Zurückkehren wie ein veraltetes Radar aus */
  latest() {
    this.stop();
    this.selected = null;
    if (this.data) this.show(Math.max(0, this.data.frames.findIndex((f) => f.t === this.data.base)));
  }

  /** Von Hand aktualisieren. Wer mehrmals tippt, löst höchstens alle 15 Sekunden eine Abfrage aus */
  reload() {
    this.latest();
    this.toast('');
    this.asked = { base: this.data?.base };
    const e = this.entry;
    if (e?.at && !e.error && !e.loading && nowSec() - e.at < 15) this.answer(); else this.onRetry();
  }

  /** Sagen, was das Aktualisieren gebracht hat. Fehler stehen schon unter der Karte */
  answer() {
    const { base } = this.asked;
    this.asked = null;
    if (!this.data || this.entry.error) return;
    this.toast(this.data.base === base ? `Noch kein neueres Bild als ${time(base, this.tz)} Uhr` : `Neues Bild: ${time(this.data.base, this.tz)} Uhr`);
  }

  setData(data) {
    this.data = data;
    this.layer?.remove();
    this.border?.remove();
    this.gaps?.remove();
    this.layer = this.border = this.gaps = null;
    this.slider.disabled = this.$('radar-play').disabled = !data;
    if (!data) {
      this.stop();
      this.$('radar-time').textContent = '–';
      this.$('radar-kind').textContent = '';
      this.$('radar-here').textContent = '–';
      return;
    }
    const { crop } = data;
    const k = this.lookup = crop ? lookupFor(crop, data.covered) : buildLookup(data.bbox);
    this.gridW = crop ? crop.n : data.bbox[3] - data.bbox[1] + 1;
    this.gridH = crop ? crop.n : data.bbox[2] - data.bbox[0] + 1;
    this.tween = new Tween(k, this.gridW, this.gridH);
    this.computeMotion();
    Object.assign(this.canvas, { width: k.width, height: k.height });
    this.ctx = this.canvas.getContext('2d');
    this.image = this.ctx.createImageData(k.width, k.height);
    this.pixels = new Uint32Array(this.image.data.buffer);
    const b = [[k.bounds.south, k.bounds.west], [k.bounds.north, k.bounds.east]];
    if (crop) this.gaps = L.svgOverlay(this.gapsCanvas = Object.assign(document.createElement('canvas'), { width: k.width, height: k.height }), b, { className: 'radar-gaps' }).addTo(this.map);
    this.layer = L.svgOverlay(this.canvas, b, { className: 'radar-layer' }).addTo(this.map); // nimmt jedes Element, auch canvas
    this.border = L.polygon(crop ? [b[0], [b[0][0], b[1][1]], b[1], [b[1][0], b[0][1]]] : outline(data.bbox), { fill: false, weight: 1.5, dashArray: '4 5', className: 'radar-border', interactive: false }).addTo(this.map);
    this.slider.max = data.frames.length - 1;
    const baseIndex = data.frames.findIndex((f) => f.t === data.base);
    let i = this.selected === null ? -1 : data.frames.findIndex((f) => f.t === this.selected);
    if (i < 0) i = Math.max(0, baseIndex);
    this.show(i);
  }

  /** Graue Flächen, wo kein Radar misst oder die Schätzung nichts wissen kann: Dort wäre "kein Regen" falsch */
  paintGaps({ known = null }) {
    if (!this.gaps || this.gapsCanvas.known === known) return;
    this.gapsCanvas.known = known;
    const { width, height, index } = this.lookup;
    const ctx = this.gapsCanvas.getContext('2d');
    const image = ctx.createImageData(width, height);
    const px = new Uint32Array(image.data.buffer);
    for (let i = 0; i < px.length; i++) if (index[i] < 0 || (known && !known[index[i]])) px[i] = 0x90808080;
    ctx.putImageData(image, 0, 0);
  }

  /** Text zum Ort: Regenmenge, trocken oder kein Radar */
  hereText({ values, known }) {
    const { crop, covered, bbox } = this.data;
    if (crop) {
      if (!covered[crop.here]) return 'kein Radar';
      if (known && !known[crop.here]) return 'unbekannt';
      return values[crop.here] ? `ca. ${nf.format(toMmPerHour(values[crop.here]))} mm/Std.` : 'kein Regen';
    }
    const v = valueAt(bbox, values, this.place.lat, this.place.lon);
    return v === null ? 'keine Daten' : v === 0 ? 'trocken' : `${nf.format(v)} mm/Std.`;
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
    this.paintGaps(f);
    this.selected = f.t === this.data.base ? null : f.t; // "jetzt" wandert bei neuen Daten mit
    const min = Math.round((f.t - this.data.base) / 60);
    const label = min === 0 ? 'letzte Messung' : f.forecast ? `${!this.abroad ? 'Vorhersage' : min > 30 ? 'grob geschätzt' : 'geschätzt'}, +${min} Min.` : `gemessen, −${-min} Min.`;
    this.$('radar-time').textContent = `${time(f.t, this.tz)} Uhr`;
    this.$('radar-kind').textContent = label;
    this.$('radar-kind').classList.toggle('fc', f.forecast);
    this.$('radar-here').textContent = this.hereText(f);
    this.slider.value = i;
    this.slider.setAttribute('aria-valuetext', `${time(f.t, this.tz)} Uhr, ${label}`);
  }

  message() {
    const e = this.entry;
    const now = nowSec();
    let html = '';
    if (e?.error?.kind === 'uncovered') html = '<p class="notice">Für diesen Ort gibt es kein Radar in der Nähe. Es ist unbekannt, ob es regnet.</p>';
    else if (e?.error) {
      html = `<p class="notice bad"><strong>Radar nicht verfügbar.</strong> ${e.error.message}. ${
        e.data ? `Du siehst den letzten Stand (${age(e.data.base, now)}).` : 'Es ist unbekannt, ob es regnet.'} ${RETRY}</p>`;
    } else if (!e?.data) html = '<p class="notice">Radar wird geladen …</p>';
    else if (now - e.data.base > (this.abroad ? 1800 : 1200)) html = `<p class="notice bad">Radarbild ist alt: letzte Messung ${age(e.data.base, now)}. ${e.loading ? 'Wird aktualisiert …' : RETRY}</p>`;
    if (this.tilesFailed) html += TILES_FAILED;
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
      worker.postMessage({ frames: this.data.frames.map((f) => f.values), w: this.gridW, h: this.gridH, step: this.data.step, first: Math.max(0, this.data.frames.findIndex((f) => f.t === this.data.base) - 2) });
    } catch { /* alter Browser: motionAt() rechnet selbst */ }
  }

  /** Zeitlich geglättetes Bewegungsfeld zwischen Bild i und i + 1, einmal berechnet und gemerkt */
  motionAt(i) {
    const { frames } = this.data;
    const { motion, smooth } = this;
    if (!smooth.has(i)) {
      motion[i] ??= estimateMotion(frames[i].values, frames[i + 1].values, this.gridW, this.gridH, this.data.step);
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
      } else this.pos = Math.min(end, this.pos + (dt / STEP_MS) * (300 / (this.data.step ?? 300)));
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
