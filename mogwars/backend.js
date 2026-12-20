// Fuente de datos del juego.
//  - DemoBackend: todo en este móvil (localStorage). Los ataques de otros países son simulados.
//  - LiveBackend: servidor real (Cloudflare). Se conecta antes del lanzamiento; hasta entonces
//    la web muestra «Próximamente» y el contador no corre.
import { newSeason, applyVote, removeVote, resolveFall, nextFall, alive, damageOf, rng, addHit } from './game.js';

// En github.io (y en local) se juega en modo prueba; en la dirección real, contra el servidor.
// ?demo / ?live fuerzan uno u otro (para pruebas).
const QS = new URLSearchParams(location.search);
const DEMO_HOST = /(^|\.)github\.io$/.test(location.hostname) || ['localhost', '127.0.0.1', ''].includes(location.hostname);
export const MODE = QS.has('live') ? 'live' : QS.has('demo') || DEMO_HOST ? 'demo' : 'live';

const KEY = 'mogwars-demo-v3';

export class DemoBackend {
  constructor(world) { this.world = world; this.demo = true; }

  load() {
    try { this.st = JSON.parse(localStorage.getItem(KEY)); } catch { this.st = null; }
    if (!this.st || !this.st.countries) this.reset(false);
    this.me = this.st.me || (this.st.me = {});
    return this.catchUp();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.st)); } catch { /* lleno o bloqueado */ } }
  reset(keepNumber = true) {
    const n = keepNumber && this.st ? this.st.season + 1 : 1;
    this.st = newSeason(this.world, n);
    this.st.me = {};
    this.me = this.st.me;
    this.simulate(this.st.start, nextFall(this.st.start));
    this.save();
  }
  get state() { return this.st; }
  nextFallAt() { return nextFall(this.st.lastFall); }

  /** Ataques simulados de «otros jugadores» durante una ventana de 12 h (solo en la demo). */
  simulate(from, to, frac = 1) {
    const r = rng((from / 1000) ^ this.st.seed);
    const live = alive(this.st);
    for (const c of live) {
      const k = this.world.countries.find((w) => w.c === c.code);
      const attackers = k.nb.map((n) => this.st.countries[this.st.countries[n].owner]).filter((a) => a && a.alive && a.code !== c.code);
      const hits = Math.floor(r() * 4 * frac);
      for (let i = 0; i < hits; i++) {
        const a = attackers.length ? attackers[Math.floor(r() * attackers.length)] : live[Math.floor(r() * live.length)];
        if (!a || a.code === c.code) continue;
        const psl = Math.max(2, Math.min(7, 4 + (r() + r() + r() - 1.5) * 1.4));
        const d = damageOf(psl);
        addHit(c, a.code, d);
      }
    }
  }

  /** Aplica las caídas que tocaban mientras la web estaba cerrada. Devuelve las nuevas caídas. */
  catchUp(now = Date.now()) {
    const evs = [];
    let next = nextFall(this.st.lastFall);
    while (next <= now && !this.st.champion) {
      const ev = resolveFall(this.st, this.world, next);
      if (ev) evs.push(ev);
      this.simulate(next, nextFall(next));
      next = nextFall(next);
    }
    if (evs.length) this.save();
    return evs;
  }

  /** Solo demo: adelanta la siguiente caída. */
  forceFall() {
    const ev = resolveFall(this.st, this.world, Date.now());
    this.simulate(Date.now(), nextFall(Date.now()));
    this.save();
    return ev;
  }

  /** Un ataque por ronda: se puede volver a atacar después de cada caída (cada 12 h). */
  canVote() { return !this.me.voted || this.me.voted.t < this.st.lastFall; }
  async vote(v) {
    // la nota nueva sustituye a la anterior en la media del país (una persona = un voto en la media)
    if (this.me.contrib) removeVote(this.st, this.me.contrib);
    applyVote(this.st, v);
    this.me.contrib = { country: v.country, psl: v.psl, regions: v.regions, face: v.face, sex: v.sex, eth: v.eth };
    this.me.voted = { country: v.country, target: v.target, psl: v.psl, sex: v.sex, regions: v.regions, t: Date.now() };
    this.save();
    return { ok: true };
  }
  /** Solo demo: permite volver a votar para probar. */
  clearVote() { if (this.me.voted) this.me.voted.t = 0; this.save(); }
}

/** Servidor real (Cloudflare): una sola partida para todos los jugadores. */
const PID = 'wmb-player', LAST = 'wmb-last-face';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* */ } },
};
export class LiveBackend {
  constructor(world) { this.world = world; this.demo = false; this.st = newSeason(world, 1, Date.now() + 864e5, 1); this.me = {}; this.cfg = null; this.skew = 0; this.country = null; }
  pid() {
    let id = store.get(PID);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) { id = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); store.set(PID, id); }
    return id;
  }
  now() { return Date.now() + this.skew; }
  take(j) { this.cfg = j.cfg; this.st = j.st; this.skew = j.cfg.now - Date.now(); }
  async load() {
    const [st, me] = await Promise.all([fetch('/api/state').then((r) => r.json()), fetch('/api/me?id=' + encodeURIComponent(this.pid())).then((r) => r.json())]);
    this.take(st);
    this.country = me.country;
    this.me = { voted: me.voted };
    return [];
  }
  /** Vuelve a pedir el estado; devuelve las caídas nuevas desde la última vez. */
  async refresh() {
    const before = this.st.falls.length;
    const j = await fetch('/api/state', { cache: 'no-store' }).then((r) => r.json());
    const season = this.st.season;
    this.take(j);
    return j.st.season === season ? j.st.falls.slice(before) : [];
  }
  /** Sumas de las caras medias de un país (se piden solo al abrir su ficha). */
  async loadFaces(c) {
    const j = await fetch('/api/face?c=' + c.code).then((r) => r.json());
    for (const [k, g] of Object.entries(j)) if (c.faces[k]) { c.faces[k].sum = g.sum; c.faces[k].n = g.n; }
  }
  get state() { return this.st; }
  get started() { return !!this.cfg?.start && this.now() >= this.cfg.start; }
  nextFallAt() { if (!this.cfg?.start || this.st.champion) return null; return this.started ? nextFall(this.st.lastFall) : this.cfg.start; }
  canVote() { return this.started && !this.st.champion && (!this.me.voted || this.me.voted.t < this.st.lastFall); }
  async vote(v) {
    let prev = null;
    try { prev = JSON.parse(store.get(LAST) || 'null'); } catch { /* */ }
    const body = { id: this.pid(), country: v.country, psl: v.psl, sex: v.sex, regions: v.regions, target: v.target, eth: v.eth || null, face: v.face ? Array.from(v.face, (x) => Math.round(x * 1e5) / 1e5) : null, prev };
    const r = await fetch('/api/vote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: 'server' }));
    if (!r.ok) { const e = new Error(j.error || 'server'); e.code = j.error; throw e; }
    // la forma de la cara solo se guarda en este móvil, para poder restarla de la media al volver a atacar
    if (j.faceAdded) store.set(LAST, JSON.stringify({ face: body.face, sex: v.sex, eth: body.eth }));
    else if (j.faceRemoved) store.set(LAST, null);
    this.take(j);
    this.me = { voted: j.voted };
    return { ok: true };
  }
}
