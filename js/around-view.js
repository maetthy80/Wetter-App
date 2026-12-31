// Seite "Umgebung": Karte mit dem Wetter an vielen Orten und die Antwort auf "Wo ist es am schönsten?".
import { LEVELS, SCOPES, WISHES, answer, distanceKm, levelOf, lonNear, ranking, wayTo } from './around.js';
import { NO_MAP, RETRY, TILES_FAILED, createMap } from './map.js';
import { regionName } from './places.js';
import { nowSec, placeKey, read, write } from './store.js';
import { age, dayDate, dayDateLong, dayKey, dayName, time } from './time.js';
import { STORM_GUST, STRONG_GUST, gustLevel, gustText, icon, weatherText } from './weather.js';

const TOP = 10; // Zeilen der Rangliste
const PILL = [62, 36]; // Platz für Symbol und Temperatur in Bildpunkten
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const int = (v) => (Number.isFinite(v) ? String(Math.round(v) || 0).replace('-', '−') : '–');
const nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

const sunText = (d) => (d.sun < 0.5 ? 'keine Sonne' : `${int(d.sun)} Std. Sonne`);
const wetText = (d) => (d.mm < 0.1 ? 'trocken' : `${d.mm >= 9.95 ? int(d.mm) : nf1.format(d.mm)} mm`);
const facts = (d, wish) => [sunText(d), wetText(d), ...(wish === 'calm' || gustLevel(d.gust) ? [`Böen ${int(d.gust)} km/h`] : [])].join(' · ');
const where = (own, t) => (t.own ? 'hier' : `${t.km < 10 ? nf1.format(t.km) : int(t.km)} km ${wayTo(own, t)}`);

const hourNow = (tz) => Number(time(nowSec(), tz).slice(0, 2));
const idOf = (t) => t.id ?? 'own';
const ME = 'me'; // angetippt ist der eigene Standort
const TAP = 44; // so weit daneben (Bildpunkte) darf man tippen
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const EXPAND = svg('M4 9.500V4h5.500M20 9.500V4h-5.500M4 14.500V20h5.500M20 14.500V20h-5.500');
const SHRINK = svg('M9.500 4v5.500H4M14.500 4v5.500H20M9.500 20v-5.500H4M14.500 20v-5.500H20');
const LOCATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2.500V6M12 18v3.500M2.500 12H6M18 12h3.500"/></svg>';

export class AroundView {
  /** onScope: anderes Gebiet laden, onOpen: Ort speichern und Vorhersage öffnen, onFull: Vollbild an oder aus,
   *  locate(gefragt): eigener Standort oder null, onMe: Umgebung des eigenen Standorts zeigen */
  constructor(root, { onScope, onRetry, onOpen, onFull, locate, onMe }) {
    root.innerHTML = `
      <div class="around-stage">
      <div class="chips day-chips" role="group" aria-label="Tag"></div>
      <div class="card around-box"><div class="map" role="region" aria-label="Wetterkarte der Umgebung"></div>
        <div class="map-switch" role="group" aria-label="Umkreis">${Object.entries(SCOPES).map(([k, s]) => `<button type="button" data-scope="${k}" aria-label="${s.km ? `${s.km} km` : 'Ganzes Land'}">${s.name}</button>`).join('')}</div>
        <div class="map-tools"><button type="button" data-tool="full"></button><button type="button" data-tool="me" aria-label="Meinen Standort zeigen">${LOCATE}</button></div>
        <div class="spot-info" role="status" hidden></div></div>
      <p class="stand around-legend">${[2, 1, 0].map((l) => `<span><i class="lv${l}"></i>${LEVELS[l]}</span>`).join('')}<span>Ort antippen für mehr</span></p>
      <div id="around-msg" role="status"></div>
      </div>
      <section id="around-best" hidden>
        <h2><label for="around-wish">Wo ist es am</label> <select id="around-wish">${Object.entries(WISHES).map(([k, w]) => `<option value="${k}">${w.name}</option>`).join('')}</select>?</h2>
        <p class="card around-answer"></p><ol class="card list around-list"></ol>
      </section>
      <p class="stand" id="around-stand"></p>`;
    this.$ = (sel) => root.querySelector(sel);
    this.root = root;
    Object.assign(this, { onOpen, locate });
    this.me = null; // eigener Standort, bleibt auf dem Gerät
    this.$('.map-tools').addEventListener('click', (e) => {
      const tool = e.target.closest('button')?.dataset.tool;
      if (tool === 'full') onFull(!this.full);
      if (tool === 'me') this.findMe(true);
    });
    this.scope = Object.hasOwn(SCOPES, read('around-scope') ?? '') ? read('around-scope') : 'region';
    this.wish = Object.hasOwn(WISHES, read('around-wish') ?? '') ? read('around-wish') : 'nice';
    this.day = null; // gewählter Tag, null = der erste
    this.chosen = null; // angetippter Ort (Name und Lage)
    this.$('.spot-info').addEventListener('click', (e) => {
      const what = e.target.closest('button')?.dataset.do;
      if (what === 'close') this.select(null);
      if (what === 'open') { e.target.disabled = true; this.onOpen(this.find()); }
      if (what === 'here') { e.target.disabled = true; onMe(this.me); }
    });
    this.$('select').value = this.wish;
    this.$('select').addEventListener('change', (e) => { this.wish = e.target.value; write('around-wish', this.wish); this.draw(); });
    this.$('.map-switch').addEventListener('click', (e) => {
      const scope = e.target.closest('button')?.dataset.scope;
      if (!scope || scope === this.scope) return;
      this.scope = scope;
      write('around-scope', scope);
      onScope();
    });
    this.$('.day-chips').addEventListener('click', (e) => {
      const key = e.target.closest('button')?.dataset.day;
      if (!key) return;
      this.day = key;
      this.draw();
    });
    this.$('.around-list').addEventListener('click', (e) => {
      const i = e.target.closest('button')?.dataset.i;
      if (i === undefined) return;
      this.$('.around-box').scrollIntoView({ block: 'center' }); // die Karte zeigt, wo es ist
      this.select(this.list[Number(i)]);
    });
    this.$('#around-msg').addEventListener('click', (e) => { if (e.target.closest('button')) onRetry(); });
  }

  update(place, entry, tz, full = false) {
    if (typeof L === 'undefined') { this.$('#around-msg').innerHTML = NO_MAP; return; }
    this.map ??= createMap(this.$('.map'), 'Wetter: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>',
      (failed) => { this.tilesFailed = failed; this.message(); }, { minZoom: 2, maxZoom: 12, zoomSnap: 0.25 }).on('zoomend', () => this.putSpots()).on('click', (e) => this.tap(e.containerPoint));
    const resized = full !== this.full;
    if (resized) {
      this.full = full;
      const b = this.$('[data-tool=full]');
      b.innerHTML = full ? SHRINK : EXPAND;
      b.setAttribute('aria-label', full ? 'Vollbild schließen' : 'Karte im Vollbild');
    }
    const area = `${this.scope} ${placeKey(place)}`;
    const moved = area !== this.area;
    if (moved && this.place && placeKey(this.place) !== placeKey(place)) this.day = null;
    Object.assign(this, { place, entry, tz, area });
    if (moved) {
      this.chosen = null;
      this.drawn = null;
    }
    for (const b of this.root.querySelectorAll('[data-scope]')) b.setAttribute('aria-pressed', b.dataset.scope === this.scope);
    this.map.invalidateSize();
    const stamp = `${area} ${entry?.data ? entry.at : ''} ${dayKey(nowSec(), tz)} ${hourNow(tz)}`;
    if (stamp !== this.drawn) {
      this.drawn = stamp;
      this.draw();
      if (moved || !this.fitted) this.fit();
    } else if (resized) this.fit();
    this.message();
    this.findMe(false);
  }

  /** Alle Orte des Gebiets zeigen */
  fit() {
    const towns = this.entry?.data?.towns;
    this.fitted = Boolean(towns);
    const { lat, lon } = this.place;
    const { km } = SCOPES[this.scope];
    const points = (towns ?? []).map((t) => [t.lat, lonNear(t.lon, lon)]);
    if (points.length > 2) this.map.fitBounds(L.latLngBounds(points), { animate: false, paddingTopLeft: [40, 84], paddingBottomRight: [40, 40] });
    else this.map.fitBounds(L.latLng(lat, lon).toBounds((km ?? 300) * 1400), { animate: false });
    this.putSpots();
  }

  draw() {
    const data = this.entry?.data;
    const today = dayKey(nowSec(), this.tz);
    const own = data?.towns[0];
    // Ohne Werte am eigenen Ort (Dienst hat Lücken) zählen die Tage aller Orte
    const days = data ? Object.keys(own.days).length ? Object.keys(own.days) : [...new Set(data.towns.flatMap((t) => Object.keys(t.days)))].sort() : [];
    // Ab 18 Uhr sind keine drei Stunden mehr übrig, auch wenn ältere Werte noch da sind
    const evening = hourNow(this.tz) >= 18;
    const shown = days.filter((d) => d > today || (d === today && !evening));
    const key = shown.includes(this.day) ? this.day : shown[0];
    this.key = key;
    this.list = key ? ranking(data, key, this.wish) : [];
    this.$('.day-chips').innerHTML = shown.map((d) => `<button type="button" data-day="${d}" aria-pressed="${d === key}" aria-label="${dayDateLong(d)}">${dayName(d, today)}<small>${dayDate(d)}</small></button>`).join('');
    const { list } = this;
    this.$('#around-best').hidden = !list.length;
    if (list.length) {
      const from = key === today ? Number(time((list.find((t) => t.own) ?? list[0]).d.t, this.tz).slice(0, 2)) : 0; // vergangene Stunden zählen nicht
      const when = `${dayName(key, today, true)}${from > 7 ? ` ab ${from} Uhr` : ''}`;
      this.$('.around-answer').innerHTML = this.answerHtml(when);
      const rows = list.slice(0, TOP);
      const mine = list.findIndex((t) => t.own);
      if (mine >= TOP) rows.push(list[mine]);
      this.$('.around-list').innerHTML = rows.map((t) => {
        const i = list.indexOf(t);
        return `<li><button type="button" data-i="${i}"><span class="a-rank">${i + 1}</span><i class="lv${levelOf(t.d.score)}"><span class="sr">${LEVELS[levelOf(t.d.score)]}</span></i>${icon(t.d.code, true, '', t.d.gust)}
          <span class="a-name"><strong>${esc(t.own ? this.place.name : t.name)}</strong><small>${where(own, t)}</small><small>${facts(t.d, this.wish)}</small></span><b>${int(t.d.max)}°</b></button></li>`;
      }).join('');
    }
    this.showInfo();
    this.putSpots();
  }

  answerHtml(when) {
    const { kind, best, own } = answer(this.list, this.wish);
    const name = `<b>${esc(best.name)}</b> (${where(own ?? this.entry.data.towns[0], best)})`;
    const say = (t) => `${int(t.d.max)}°, ${sunText(t.d)}, ${wetText(t.d)}${this.wish === 'calm' ? `, Böen ${int(t.d.gust)} km/h` : ''}`;
    const { text } = SCOPES[this.scope];
    const in_ = this.scope === 'land' && this.entry.data.cc ? `in ${regionName(this.entry.data.cc) || 'diesem Land'}` : text;
    if (kind === 'stay') return `${esc(when)} ist es bei dir schon mit am <b>${WISHES[this.wish].name}</b> ${in_}: ${say(own)}.`;
    const start = kind === 'bad' ? `${esc(when)} ist das Wetter ${in_} überall eher schlecht. Am besten noch: ` : `${esc(when)} ${in_}: `;
    return `${start}${name} mit ${say(best)}.${own ? ` Bei dir: ${say(own)}.` : ''}`;
  }

  /** Symbol mit Temperatur, wo Platz ist, sonst ein farbiger Punkt. Die besten Orte zuerst, beim Vergrößern passen mehr */
  putSpots() {
    if (!this.map || !this.map._loaded) return;
    this.spots ??= L.layerGroup().addTo(this.map);
    this.spots.clearLayers();
    const taken = this.putMe();
    const { lon } = this.place;
    this.shownSpots = [];
    const first = (t) => (t.own ? 2 : idOf(t) === this.chosen ? 1 : 0); // eigener und angetippter Ort immer mit Symbol
    for (const t of [...this.list ?? []].sort((a, b) => first(b) - first(a))) {
      const at = L.latLng(t.lat, lonNear(t.lon, lon));
      const p = this.map.latLngToLayerPoint(at);
      if (t.own) p.y -= 30; // über der Ortsmarke
      const free = t.own || taken.every((o) => Math.abs(o.x - p.x) >= PILL[0] || Math.abs(o.y - p.y) >= PILL[1]);
      if (free) taken.push(p);
      this.shownSpots.push({ t, at });
      const level = levelOf(t.d.score);
      const label = `${t.own ? 'Hier' : t.name}: ${weatherText(t.d.code)}${gustLevel(t.d.gust) ? `, ${gustText(t.d.gust)}` : ''}, ${int(t.d.max)}°, ${LEVELS[level]}`;
      const size = free ? PILL : [30, 30];
      L.marker(at, { alt: label, title: label, riseOnHover: true, zIndexOffset: free ? 1000 : 0,
        icon: L.divIcon({ className: `${free ? 'spot' : 'spot-dot'} lv${level}${idOf(t) === this.chosen ? ' is-on' : ''}`, html: free ? `${icon(t.d.code, true, '', t.d.gust)}<b>${int(t.d.max)}°</b>` : '<i></i>', iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2 + (t.own ? 30 : 0)] }) })
        .on('click', () => this.select(t)).addTo(this.spots);
    }
  }

  /** Marken für den gewählten Ort und den eigenen Standort, beide mit Namen. Liefert die Plätze, die sie belegen */
  putMe() {
    const { place, me } = this;
    const here = place.id === 'gps' || (me && distanceKm(place, me) < 1);
    const marks = [{ ...place, name: here ? 'Du' : place.name, cls: here ? 'pin is-me' : 'pin' }];
    if (me && distanceKm(place, me) >= 1) marks.push({ ...me, name: 'Du', cls: 'pin is-me' });
    const spots = marks.map((m) => L.latLng(m.lat, lonNear(m.lon, place.lon)));
    if (marks[1]) {
      // Dicht beieinander steht "Du" neben der Marke, sonst verdecken sich die Namen
      const [a, b] = spots.map((at) => this.map.latLngToLayerPoint(at));
      if (a.distanceTo(b) < 80) marks[1].cls += b.x < a.x ? ' at-left' : ' at-right';
    }
    return marks.map((m, i) => {
      const at = spots[i];
      L.marker(at, { interactive: false, keyboard: false, zIndexOffset: 2000 + 1000 * i, icon: L.divIcon({ className: m.cls, html: `<span>${esc(m.name)}</span>`, iconSize: [18, 18] }) }).addTo(this.spots);
      return this.map.latLngToLayerPoint(at).add([0, 14]);
    });
  }

  /** Eigenen Standort holen. Ohne Tippen (asked = false) nur, wenn der Zugriff schon erlaubt ist, höchstens alle 5 Minuten */
  async findMe(asked) {
    const now = nowSec();
    if (this.finding || (!asked && now - (this.triedAt ?? -Infinity) < 300)) return;
    this.triedAt = now;
    this.finding = true;
    const button = this.$('[data-tool=me]');
    if (asked) button.classList.add('is-busy');
    const me = await this.locate(asked);
    this.finding = false;
    button.classList.remove('is-busy');
    if (me) this.me = me;
    if (me && asked) this.showMe(); else if (me) this.putSpots();
  }

  showMe() {
    this.chosen = ME;
    this.showInfo();
    const { me, place } = this;
    const at = L.latLng(me.lat, lonNear(me.lon, place.lon));
    // Etwas außerhalb: Ausschnitt erweitern. Weit weg bleibt die Karte stehen, dafür gibt es den Knopf
    if (distanceKm(me, place) < 2 * (SCOPES[this.scope].km ?? 1000)) {
      if (this.map.getBounds().contains(at)) this.panTo(at);
      else this.map.fitBounds(this.map.getBounds().extend(at), { animate: false });
    }
    this.putSpots();
  }

  /** Daneben getippt: der nächste Ort in Reichweite des Fingers, sonst schließt sich die Leiste */
  tap(point) {
    const near = (this.shownSpots ?? []).map(({ t, at }) => ({ t, px: this.map.latLngToContainerPoint(at).distanceTo(point) })).filter((x) => x.px <= TAP).sort((a, b) => a.px - b.px)[0];
    if (near || this.chosen) this.select(near?.t ?? null);
  }

  panTo(at) {
    const under = this.$('.spot-info').offsetHeight + 40;
    this.map.panInside(at, { paddingTopLeft: [70, 110], paddingBottomRight: [70, under], animate: false });
  }

  find() { return this.list?.find((t) => idOf(t) === this.chosen) ?? null; }

  /** Ort antippen: Angaben unten in der Karte, null schließt sie */
  select(t) {
    this.chosen = t && idOf(t);
    this.showInfo();
    if (t) this.panTo([t.lat, lonNear(t.lon, this.place.lon)]);
    this.putSpots();
  }

  showInfo() {
    const t = this.find();
    const box = this.$('.spot-info');
    const me = this.chosen === ME && this.me;
    box.hidden = !t && !me;
    const close = '<button type="button" class="round" data-do="close" aria-label="Schließen">✕</button>';
    if (me) {
      const km = distanceKm(this.place, me);
      const same = this.place.id === 'gps' && km < 1;
      box.innerHTML = `<div><strong>Dein Standort</strong><span>${same || km < 1 ? 'Die Karte zeigt schon deine Umgebung.' : `${where(this.place, { ...me, km })} von ${esc(this.place.id === 'gps' ? 'der letzten Stelle' : this.place.name)}`}</span></div>
        ${close}${same || km < 1 ? '' : '<button type="button" class="btn" data-do="here">Umgebung von hier zeigen</button>'}`;
    }
    if (!t) return;
    const { d } = t;
    box.innerHTML = `<div><strong>${esc(t.own ? this.place.name : t.name)}</strong><small>${where(this.entry.data.towns[0], t)}</small>
      <span>${weatherText(d.code)}, ${int(d.min)}° bis ${int(d.max)}°</span><span>${sunText(d)} · ${wetText(d)} · Böen ${int(d.gust)} km/h</span></div>
      ${close}${t.own ? '' : '<button type="button" class="btn" data-do="open">Speichern und Vorhersage öffnen</button>'}`;
  }

  message() {
    const e = this.entry;
    const now = nowSec();
    let html = '';
    if (e?.error) {
      html = `<p class="notice bad"><strong>Wetter der Umgebung nicht verfügbar.</strong> ${esc(e.error.message)}. ${
        this.list?.length ? `Du siehst den letzten Stand (${age(e.at, now)}).` : 'Es gibt keine brauchbaren älteren Daten.'} ${RETRY}</p>`;
    } else if (!e?.data) html = '<p class="notice">Wetter der Umgebung wird geladen …</p>';
    else if (now - e.at > 6 * 3600) html = `<p class="notice bad">Die Werte sind alt: geladen ${age(e.at, now)}. ${e.loading ? 'Wird aktualisiert …' : RETRY}</p>`;
    else if (e.data.towns.length < 4) html = `<p class="notice">${e.data.towns.length === 1 ? 'Hier kennt die App keine anderen Orte' : 'Hier gibt es nur wenige Orte'}. Wähle ein größeres Gebiet.</p>`;
    if (this.tilesFailed) html += TILES_FAILED;
    if (this.lastMessage !== html) { this.$('#around-msg').innerHTML = html; this.lastMessage = html; }
    this.$('#around-stand').textContent = `${e?.at ? `Geladen ${age(e.at, now)}. ` : ''}Werte von 7 bis 20 Uhr, Entfernung in Luftlinie. „Schön“ ist eine Faustregel der App: viel Sonne und trocken, Abzug für Kälte, Hitze über 30° und Wind; ab ${STRONG_GUST} km/h Böen (Windlinien am Symbol) oder mit Gewitter höchstens „mittel“, ab ${STORM_GUST} km/h (roter Windsack) „schlecht“. Immer von Open-Meteo, deshalb kann die Wetterseite für deinen Ort etwas andere Werte zeigen.`;
  }
}
