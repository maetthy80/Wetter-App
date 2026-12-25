// Teilchen für die fließenden Linien der Windkarte, ohne Zeichnen, damit sich die Bewegung prüfen lässt.
// Orte sind in Rasterkoordinaten gespeichert, deshalb passen sie beim Verschieben und Zoomen von selbst.
export const TAIL = 16; // Punkte je Schweif
export const TICK = 0.06; // Sekunden zwischen zwei Punkten, der Schweif zeigt also etwa die letzte Sekunde
export const RIM = 0.45; // Rasterfelder: Am Rand läuft die Farbe aus, dort enden auch die Linien

export class Particles {
  constructor({ cols, rows }, random = Math.random) {
    Object.assign(this, { cols, rows, random, n: 0, tick: 0, wait: 0 });
    this.u = new Float32Array(cols * rows);
    this.v = new Float32Array(cols * rows);
  }

  /** Wind zwischen den Stunden a und b */
  setField(a, b, f) {
    for (let k = 0; k < this.u.length; k++) {
      this.u[k] = a.u[k] + (b.u[k] - a.u[k]) * f;
      this.v[k] = a.v[k] + (b.v[k] - a.v[k]) * f;
    }
  }

  /** view: sichtbarer Ausschnitt { x0, y0, x1, y1 } in Rasterkoordinaten */
  fill(n, view) {
    this.view = view;
    if (n === this.n) return;
    this.n = n;
    for (const k of ['x', 'y', 'life']) this[k] = new Float32Array(n);
    this.hx = Array.from({ length: TAIL }, () => new Float32Array(n));
    this.hy = Array.from({ length: TAIL }, () => new Float32Array(n));
    for (let i = 0; i < n; i++) { this.spawn(i); this.life[i] *= this.random(); }
  }

  spawn(i) {
    // Jedes Teilchen beginnt immer in seinem eigenen Feld, sonst sammeln sich die Linien an einer Stelle
    const { x0, y0, x1, y1 } = this.view;
    const across = Math.max(1, Math.round(Math.sqrt(this.n * (x1 - x0) / (y1 - y0)))); const down = Math.ceil(this.n / across);
    this.x[i] = x0 + (i % across + this.random()) / across * (x1 - x0);
    this.y[i] = y0 + (Math.floor(i / across) + this.random()) / down * (y1 - y0);
    this.life[i] = 0.8 + this.random() * 1.6;
    for (let a = 0; a < TAIL; a++) { this.hx[a][i] = this.x[i]; this.hy[a][i] = this.y[i]; }
  }

  /** cell: Bildpunkte je Rasterfeld. Die Geschwindigkeit auf dem Bildschirm hängt nur vom Wind ab, nicht vom Zoom */
  step(dt, cell) {
    this.wait += dt;
    if (this.wait >= TICK) {
      this.wait %= TICK;
      this.tick = (this.tick + 1) % TAIL;
      this.hx[this.tick].set(this.x);
      this.hy[this.tick].set(this.y);
    }
    const { cols, rows, u, v, x, y, life } = this;
    for (let i = 0; i < this.n; i++) {
      life[i] -= dt;
      if (life[i] <= 0) { // Kopf bleibt stehen, bis der Schweif aufgeholt hat. Erst dann woanders neu beginnen
        if (life[i] < -TICK * (TAIL + 1)) this.spawn(i);
        continue;
      }
      const c = Math.min(cols - 2, Math.floor(x[i])); const r = Math.min(rows - 2, Math.floor(y[i]));
      const fx = x[i] - c; const fy = y[i] - r; const k = r * cols + c;
      const mix = (w) => (w[k] * (1 - fx) + w[k + 1] * fx) * (1 - fy) + (w[k + cols] * (1 - fx) + w[k + cols + 1] * fx) * fy;
      const du = mix(u); const dv = mix(v);
      const speed = Math.hypot(du, dv);
      if (!(speed > 0)) { life[i] = 0; continue; } // auch fehlende Werte
      const go = ((6 + speed * 1.1) / speed) * dt / cell;
      const nx = x[i] + du * go; const ny = y[i] - dv * go;
      if (nx < RIM || ny < RIM || nx > cols - 1 - RIM || ny > rows - 1 - RIM) { life[i] = 0; continue; }
      x[i] = nx; y[i] = ny;
    }
  }
}
