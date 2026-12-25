// Windkarte mit Zeitregler: weiche Farbfläche, fließende Linien und wenige Werte in km/h.
import { NO_MAP, PAUSE, PLAY, RETRY, TILES_FAILED, calm, createMap, pin } from './map.js';
import { nowSec, placeKey, read, write } from './store.js';
import { age, dateTime } from './time.js';
import { windArrow, windFrom } from './weather.js';
import { HOURS_SHOWN, WIND_SCALE, blend, gridPoint, labelSpots, mixValue, neighbours, windArea, windGrid, windPainter } from './wind-data.js';
import { WindFlow } from './wind-flow.js';

const PIXELS = 22500; // Bildpunkte der Farbfläche
const MARK_PX = 58; // Mindestabstand der Zahlen auf dem Bildschirm
const STEP_MS = 600; // Dauer einer Stunde in der Animation
const HOLD_MS = 1000;
const int = (v) => (Number.isFinite(v) ? String(Math.round(v)) : '–');

export class WindView {
  constructor(root, { onRetry }) {
    root.innerHTML = `
      <div class="map-box"><div class="map" role="region" aria-label="Windkarte"></div>
        <div class="map-switch" role="group" aria-label="Anzeige"><button type="button" data-layer="speed">Wind</button><button type="button" data-layer="gust">Böen</button></div></div>
      <div class="radar-panel">
        <div id="wind-msg" role="status"></div>
        <div class="radar-row">
          <button type="button" id="wind-play" class="round" aria-label="Abspielen" disabled>${PLAY}</button>
          <div class="radar-when"><strong id="wind-time">–</strong><span id="wind-kind"></span></div>
          <div class="radar-here"><span>Am Ort</span><strong id="wind-here">–</strong><span id="wind-more"></span></div>
        </div>
        <input type="range" id="wind-slider" class="map-slider" min="0" max="${HOURS_SHOWN}" step="1" value="0" aria-label="Zeitpunkt der Windvorhersage" disabled>
        <div class="radar-ticks" aria-hidden="true"><span class="tick-now">jetzt</span><span>+12 Std.</span><span>+24 Std.</span><span>+36 Std.</span><span>+48 Std.</span></div>
        <div class="legend wind-legend" aria-label="Farbskala in Kilometer pro Stunde"><i style="background:linear-gradient(90deg,${
          WIND_SCALE.map((s) => `rgb(${s.rgb.join(' ')})`).join(',')},rgb(${WIND_SCALE.at(-1).rgb.join(' ')}))"></i>${WIND_SCALE.map((s) => `<span>${s.label}</span>`).join('')}<span class="unit">km/h</span></div>
        <p class="stand" id="wind-stand"></p>
      </div>`;
    this.$ = (id) => root.querySelector(`#${id}`);
    this.root = root;
    this.slider = this.$('wind-slider');
    this.layerName = read('wind-layer') === 'gust' ? 'gust' : 'speed';
    this.frames = [];
    this.selected = null; // gewählte Stunde, null = jetzt
    this.pos = 0;
    this.slider.addEventListener('input', () => { this.stop(); this.show(Number(this.slider.value), true); });
    this.$('wind-play').addEventListener('click', () => (this.playing ? this.stop() : this.play()));
    this.$('wind-msg').addEventListener('click', (e) => { if (e.target.closest('button')) onRetry(); });
    root.querySelector('.map-switch').addEventListener('click', (e) => {
      const name = e.target.closest('button')?.dataset.layer;
      if (!name) return;
      this.layerName = name;
      write('wind-layer', name);
      this.pressed();
      if (this.frames.length) this.draw(this.pos);
    });
    this.pressed();
  }

  pressed() { for (const b of this.root.querySelectorAll('[data-layer]')) b.setAttribute('aria-pressed', b.dataset.layer === this.layerName); }

  /** hours: Stunden der Ortsvorhersage, damit "Am Ort" dieselben Werte zeigt wie die Stundenliste */
  update(place, entry, tz, hours) {
    if (typeof L === 'undefined') { this.$('wind-msg').innerHTML = NO_MAP; return; }
    this.map ??= createMap(this.root.querySelector('.map'), 'Wind: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>',
      (failed) => { this.tilesFailed = failed; this.message(); }, { minZoom: 4, zoomSnap: 0.25 })
      .on('moveend', () => this.putNumbers()).on('zoomstart dragstart', () => { this.moved ||= !this.fitting; });
    this.flow ??= new WindFlow(this.map);
    Object.assign(this, { tz, entry, hours });
    if (!this.place || placeKey(this.place) !== placeKey(place)) this.setPlace(place);
    // Vergangene Stunden entfallen: Der Regler beginnt immer bei der laufenden Stunde
    const now = nowSec();
    const frames = (entry?.data?.frames ?? []).filter((f) => f.t + 3600 > now).slice(0, HOURS_SHOWN + 1);
    if (frames[0] !== this.frames[0] || frames.length !== this.frames.length) this.setFrames(frames);
    else if (frames.length && !this.playing) this.label(this.index);
    this.message();
    requestAnimationFrame(() => { this.map.invalidateSize(); this.fit(); this.flow.place(); });
    if (this.frames.length && !document.hidden) this.flow.start();
  }

  setPlace(place) {
    this.stop();
    this.place = place;
    this.selected = null;
    const area = windArea(place);
    const same = this.area && placeKey(area) === placeKey(this.area); // anderer Ort in Deutschland: Karte bleibt
    if (!same) {
      this.area = area;
      this.grid = windGrid(area);
      this.frames = [];
      this.group?.remove();
      this.group = null;
      this.flow.reset();
      this.moved = false;
      this.size = null;
      this.fit();
    }
    this.near = neighbours(this.grid, place);
    this.marker?.remove();
    this.marker = pin(this.map, place);
    if (same && this.frames.length) { this.putNumbers(); this.show(0); }
  }

  /** Das ganze Gebiet zeigen, solange niemand die Karte verschoben hat */
  fit() {
    const size = String(this.map.getSize());
    if (this.moved || size === this.size) return;
    this.size = size;
    const b = this.area.box ?? this.grid.bounds;
    const box = L.latLngBounds([b.south, b.west], [b.north, b.east]);
    this.fitting = true;
    this.map.fitBounds(box, { animate: false, padding: this.area.box ? [4, 4] : [20, 20] });
    this.fitting = false;
  }

  /** Farbfläche und Zahlen einmal je Ort anlegen, danach nur noch ändern */
  build() {
    const { bounds: b, cols, rows } = this.grid;
    const width = Math.round(Math.sqrt(PIXELS * (cols - 1) / (rows - 1)));
    const height = Math.round(PIXELS / width);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(width, height);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.paint = windPainter(width, height, this.grid);
    const box = [[b.south, b.west], [b.north, b.east]];
    this.group = L.layerGroup([L.svgOverlay(canvas, box, { className: 'wind-layer' })]).addTo(this.map);
    this.marks = [];
    this.numbers = L.layerGroup().addTo(this.group);
    this.putNumbers();
  }

  /** Zahlen für den sichtbaren Ausschnitt verteilen, etwas darüber hinaus fürs Verschieben. Unter der Ortsmarke steht keine. */
  putNumbers() {
    if (!this.group) return;
    const { map, grid } = this;
    const cell = grid.step * 256 * 2 ** map.getZoom();
    const o = map.latLngToContainerPoint([grid.bounds.north, grid.bounds.west]);
    const { x: w, y: h } = map.getSize();
    const here = map.latLngToContainerPoint(this.marker.getLatLng());
    this.numbers.clearLayers();
    this.marks = [];
    for (const [gx, gy] of labelSpots(grid, cell, MARK_PX, { x0: (-0.3 * w - o.x) / cell, y0: (-0.3 * h - o.y) / cell, x1: (1.3 * w - o.x) / cell, y1: (1.3 * h - o.y) / cell })) {
      if (Math.hypot(o.x + gx * cell - here.x, o.y + gy * cell - here.y) < 30) continue;
      const { lat, lon } = gridPoint(grid, gx, gy);
      const icon = L.divIcon({ className: 'wind-mark', iconSize: [40, 24] });
      this.marks.push({ el: L.marker([lat, lon], { icon, interactive: false, keyboard: false }).addTo(this.numbers).getElement(), from: blend(gx, gy, grid) });
    }
    if (this.frames.length) this.draw(this.pos);
  }

  setFrames(frames) {
    this.frames = frames;
    this.slider.disabled = this.$('wind-play').disabled = frames.length < 2;
    if (!frames.length) {
      this.stop();
      this.group?.remove();
      this.group = null;
      this.flow.reset();
      for (const id of ['wind-time', 'wind-here']) this.$(id).textContent = '–';
      for (const id of ['wind-kind', 'wind-more']) this.$(id).textContent = '';
      return;
    }
    if (!this.group) { this.build(); this.flow.setGrid(this.grid); }
    this.slider.max = HOURS_SHOWN; // feste Skala, damit die Beschriftung stimmt
    if (this.playing) { this.pos = Math.min(this.pos, frames.length - 1); return; }
    this.show(Math.max(0, frames.findIndex((f) => f.t === this.selected)));
    if (!document.hidden) this.flow.start();
  }

  show(i, chosen = false) {
    i = Math.min(i, this.frames.length - 1);
    if (i < 0) return;
    this.pos = i;
    if (chosen) this.selected = i === 0 ? null : this.frames[i].t; // "jetzt" wandert mit der Uhr mit
    this.draw(i);
    this.label(i);
  }

  draw(pos) {
    const i = Math.min(Math.floor(pos), this.frames.length - 1);
    const a = this.frames[i];
    const b = this.frames[Math.min(i + 1, this.frames.length - 1)];
    const f = pos - i;
    this.paint(this.pixels, a[this.layerName], b[this.layerName], f);
    this.ctx.putImageData(this.image, 0, 0);
    this.flow.setField(a, b, f);
    for (const { el, from } of this.marks) {
      const text = int(from.reduce((sum, [k, w]) => sum + mixValue(a[this.layerName][k], b[this.layerName][k], f) * w, 0));
      if (el.textContent !== text) el.textContent = text;
    }
  }

  label(i) {
    const f = this.frames[i];
    this.index = i;
    const own = this.hours?.find((h) => h.t === f.t);
    const near = (values) => this.near.reduce((sum, [k, w]) => sum + values[k] * w, 0);
    const speed = own?.wind ?? near(f.speed);
    const gust = own?.gust ?? near(f.gust);
    const to = Math.atan2(near(f.u), near(f.v)) * 180 / Math.PI;
    const from = own?.dir ?? (Number.isNaN(to) ? null : (to + 540) % 360);
    const when = dateTime(f.t, this.tz, nowSec());
    const label = i === 0 ? 'aktuelle Stunde' : `Vorhersage, +${i} Std.`;
    this.$('wind-time').textContent = `${when[0].toUpperCase()}${when.slice(1)}`;
    this.$('wind-kind').textContent = label;
    this.$('wind-kind').classList.toggle('fc', i > 0);
    this.$('wind-here').textContent = `${int(speed)} km/h`;
    this.$('wind-more').innerHTML = `${from === null ? '' : `${windArrow(from)}aus ${windFrom(from)}, `}Böen ${int(gust)}`;
    this.slider.value = i;
    this.slider.setAttribute('aria-valuetext', `${when} Uhr, ${label}`);
  }

  message() {
    const e = this.entry;
    const now = nowSec();
    let html = '';
    if (e?.error) {
      html = `<p class="notice bad"><strong>Windkarte nicht verfügbar.</strong> ${e.error.message}. ${
        this.frames.length ? `Du siehst den letzten Stand (${age(e.at, now)}).` : 'Es gibt keine brauchbaren älteren Daten.'} ${RETRY}</p>`;
    } else if (!e?.data) html = '<p class="notice">Wind wird geladen …</p>';
    else if (now - e.at > 3 * 3600) html = `<p class="notice bad">Windkarte ist alt: geladen ${age(e.at, now)}. ${e.loading ? 'Wird aktualisiert …' : RETRY}</p>`;
    if (this.tilesFailed) html += TILES_FAILED;
    if (this.lastMessage !== html) { this.$('wind-msg').innerHTML = html; this.lastMessage = html; }
    this.$('wind-stand').textContent = `${e?.at ? `Geladen ${age(e.at, now)}. ` : ''}Vorhersage etwa alle ${Math.round(this.area.km / 5) * 5} km, dazwischen geschätzt. Berge und Täler können abweichen.`;
  }

  play() {
    if (this.frames.length < 2 || this.playing) return;
    this.button(PAUSE, 'Anhalten');
    this.playing = true;
    if (this.pos >= this.frames.length - 1) this.show(0);
    let last = null;
    let hold = 0;
    const tick = (now) => {
      if (!this.playing) return;
      this.raf = requestAnimationFrame(tick);
      const dt = last === null ? 0 : Math.min(now - last, 100);
      last = now;
      const end = this.frames.length - 1;
      if (this.pos >= end) {
        hold += dt;
        if (hold < HOLD_MS) return;
        hold = 0;
        this.pos = 0;
      } else this.pos = Math.min(end, this.pos + dt / STEP_MS);
      const nearest = calm.matches ? Math.floor(this.pos) : Math.round(this.pos);
      if (!calm.matches) this.draw(this.pos);
      else if (nearest !== this.index) this.draw(nearest); // reduzierte Bewegung: nur ganze Stunden
      if (nearest !== this.index) this.label(nearest);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** Seite verlassen oder App im Hintergrund: Nichts läuft weiter */
  leave() { this.flow?.stop(); this.stop(); }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.button(PLAY, 'Abspielen');
    if (this.frames.length) this.show(Math.round(this.pos), true);
  }

  button(svg, label) {
    this.$('wind-play').innerHTML = svg;
    this.$('wind-play').setAttribute('aria-label', label);
  }
}
