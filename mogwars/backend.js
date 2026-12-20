// Fuente de datos del juego.
//  - DemoBackend: todo en este móvil (localStorage). Los ataques de otros países son simulados.
//  - LiveBackend: servidor real (Cloudflare). Se conecta antes del lanzamiento; hasta entonces
//    la web muestra «Próximamente» y el contador no corre.
import { newSeason, applyVote, removeVote, resolveFall, nextFall, alive, damageOf, rng, addHit } from './game.js';

export const MODE = 'demo'; // 'demo' | 'live'
export const LIVE = { api: '', seasonStart: null }; // fecha de inicio (ms) que decide el dueño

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

/** Servidor real: aún sin conectar (se hace al lanzar). */
export class LiveBackend {
  constructor(world) { this.world = world; this.demo = false; }
  load() { this.st = newSeason(this.world, 1, Date.now(), 1); this.me = {}; return []; }
  get state() { return this.st; }
  get started() { return !!LIVE.seasonStart && Date.now() >= LIVE.seasonStart; }
  nextFallAt() { return this.started ? nextFall(Math.max(LIVE.seasonStart, Date.now())) : null; }
  canVote() { return false; }
  async vote() { throw new Error('not-started'); }
}
