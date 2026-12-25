// Fließende Linien auf der Windkarte: Teilchen treiben mit dem Wind und ziehen einen verblassenden Schweif.
import { calm } from './map.js';
import { Particles, RIM, TAIL, TICK } from './wind-particles.js';

const AREA = 620; // Bildpunkte je Teilchen
const MOST = 480;
const FRAME = 14; // ms: auf Bildschirmen mit 120 Hz nur jedes zweite Bild rechnen

/** Gleichmäßig verteilte, immer gleiche Startpunkte für das stehende Bild */
function seeded() { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

export class WindFlow {
  constructor(map) {
    this.map = map;
    map.createPane('flow').style.zIndex = 450; // über der Farbfläche, unter Zahlen und Ortsmarke
    this.canvas = L.DomUtil.create('canvas', 'wind-flow leaflet-zoom-hide', map.getPane('flow'));
    this.ctx = this.canvas.getContext('2d');
    map.on('moveend zoomend resize', () => this.place());
    calm.addEventListener('change', () => { if (this.on) { this.stop(); this.start(); } });
  }

  setGrid(grid) {
    this.grid = grid;
    this.points = null;
    this.place();
  }

  setField(a, b, f) {
    this.field = [a, b, f];
    this.points?.setField(a, b, f);
    if (this.on && calm.matches) this.still();
  }

  /** Leinwand auf den sichtbaren Ausschnitt legen */
  place() {
    const { map, grid, canvas } = this;
    if (!grid) return;
    const { x: w, y: h } = map.getSize();
    if (!w || !h) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    }
    this.ratio = ratio;
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    const o = map.latLngToContainerPoint([grid.bounds.north, grid.bounds.west]);
    const cell = grid.step * 256 * 2 ** map.getZoom();
    Object.assign(this, { ox: o.x, oy: o.y, cell, w, h });
    const view = { x0: Math.max(RIM, -o.x / cell), y0: Math.max(RIM, -o.y / cell), x1: Math.min(grid.cols - 1 - RIM, (w - o.x) / cell), y1: Math.min(grid.rows - 1 - RIM, (h - o.y) / cell) };
    this.seen = view.x1 > view.x0 && view.y1 > view.y0;
    if (!this.seen) { this.clear(); return; }
    this.count = Math.min(MOST, Math.round((view.x1 - view.x0) * (view.y1 - view.y0) * cell * cell / AREA));
    this.points ??= new Particles(grid);
    if (this.field) this.points.setField(...this.field);
    this.points.fill(this.count, view);
    if (this.on && calm.matches) this.still();
  }

  start() {
    if (this.on || !this.field) return;
    this.on = true;
    if (calm.matches) { this.still(); return; }
    let last = null;
    const tick = (now) => {
      if (!this.on) return;
      this.raf = requestAnimationFrame(tick);
      if (last !== null && now - last < FRAME) return;
      const dt = last === null ? 0 : Math.min(now - last, 50) / 1000;
      last = now;
      if (!this.seen) return;
      this.points.step(dt, this.cell);
      this.paint(this.points);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() { this.on = false; cancelAnimationFrame(this.raf); }
  clear() { this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); }
  reset() { this.stop(); this.field = null; this.clear(); }

  /** Reduzierte Bewegung: stehende Linien mit Pfeilspitze */
  still() {
    if (!this.seen || !this.field) return;
    const p = new Particles(this.grid, seeded());
    p.setField(...this.field);
    p.fill(Math.round(this.count / 2.5), this.points.view);
    p.life.fill(99);
    for (let i = 0; i < TAIL * 2; i++) p.step(TICK / 2 + 1e-4, this.cell);
    this.paint(p, true);
  }

  paint(p, heads = false) {
    const { ctx, cell, ox, oy, ratio } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.clear();
    ctx.setTransform(cell * ratio, 0, 0, cell * ratio, ox * ratio, oy * ratio); // zeichnet direkt in Rasterkoordinaten
    const px = 1 / cell;
    const age = (a) => (p.tick - a + TAIL) % TAIL;
    const segment = (fromX, fromY, toX, toY) => {
      for (let i = 0; i < p.n; i++) if (fromX[i] !== toX[i] || fromY[i] !== toY[i]) { ctx.moveTo(fromX[i], fromY[i]); ctx.lineTo(toX[i], toY[i]); }
    };
    // Dunkler Saum, damit die hellen Linien auch auf Gelb und auf der hellen Karte zu sehen sind
    ctx.strokeStyle = '#0a1c2c38'; ctx.lineWidth = 3.4 * px;
    ctx.beginPath();
    segment(p.hx[age(0)], p.hy[age(0)], p.x, p.y);
    for (let a = 0; a < TAIL / 2; a++) segment(p.hx[age(a + 1)], p.hy[age(a + 1)], p.hx[age(a)], p.hy[age(a)]);
    ctx.stroke();
    ctx.lineWidth = 1.7 * px;
    for (let a = -1; a < TAIL - 1; a++) {
      ctx.strokeStyle = `rgba(255,255,255,${(0.95 * (1 - (a + 1) / TAIL) ** 1.2).toFixed(2)})`;
      ctx.beginPath();
      if (a < 0) segment(p.hx[age(0)], p.hy[age(0)], p.x, p.y); else segment(p.hx[age(a + 1)], p.hy[age(a + 1)], p.hx[age(a)], p.hy[age(a)]);
      ctx.stroke();
    }
    if (!heads) return;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0a1c2c80'; ctx.lineWidth = px;
    ctx.beginPath();
    for (let i = 0; i < p.n; i++) {
      const dx = p.x[i] - p.hx[age(3)][i]; const dy = p.y[i] - p.hy[age(3)][i]; const d = Math.hypot(dx, dy);
      if (!d) continue;
      const [ax, ay] = [dx / d * 4 * px, dy / d * 4 * px];
      ctx.moveTo(p.x[i] + ax * 1.4, p.y[i] + ay * 1.4); ctx.lineTo(p.x[i] - ax - ay * 0.9, p.y[i] - ay + ax * 0.9); ctx.lineTo(p.x[i] - ax + ay * 0.9, p.y[i] - ay - ax * 0.9); ctx.closePath();
    }
    ctx.stroke(); ctx.fill();
  }
}
