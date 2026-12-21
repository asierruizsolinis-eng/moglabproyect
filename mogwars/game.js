// Reglas de Mog Wars (sin interfaz: se usan igual en la demo y en el servidor real).

export const CONFIG = {
  FALL_HOURS: [9, 21], // caídas cada 12 h (hora de Madrid)
  TZ: 'Europe/Madrid',
  INIT_MIN: 2.6, INIT_MAX: 3.6, // PSL inicial sorteado (provisional)
  REAL_FROM: 1, // con 1 jugador ya cuenta su nota real (sin "provisional")
  FACE_FROM: 2, // la cara media solo con 2 o más (con 1 sería la cara de una persona)
};

// Países donde se pregunta (opcional) el origen, por su mezcla de poblaciones.
export const ETH_COUNTRIES = ['US', 'CA', 'GB', 'BR', 'ZA', 'AU'];
export const ETHS = ['asian', 'african', 'caucasian', 'latino', 'mena', 'mixed'];
export const REGIONS6 = ['upper', 'eyes', 'mid', 'nose', 'lower', 'harmony'];

/** Generador pseudoaleatorio con semilla (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

/** PSL inicial de un país: sorteo uniforme entre 2,6 y 3,6, distinto en cada temporada. */
export function initialPsl(seed, code) {
  const r = rng(hash(code) ^ seed)();
  return Math.round((CONFIG.INIT_MIN + r * (CONFIG.INIT_MAX - CONFIG.INIT_MIN)) * 100) / 100;
}

/** Defensa = media PSL de sus jugadores (desde 1); si nadie ha jugado, la inicial sorteada (provisional). */
export function defenseOf(c) {
  if (c.n >= CONFIG.REAL_FROM) return { psl: c.sum / c.n, real: true, prov: false };
  return { psl: c.init, real: false, prov: true };
}
/**
 * Notas por zona provisionales de un país sin jugadores: aleatorias (con semilla de temporada),
 * en línea con su PSL inicial sorteado. Se marcan siempre como provisionales y aleatorias.
 */
export function provisionalZones(st, code) {
  const c = st.countries[code];
  const r = rng(hash(code + ':z') ^ st.seed);
  const base = 5.8 + (c.init - CONFIG.INIT_MIN) * 2;
  return REGIONS6.map(() => Math.round(Math.min(9.6, Math.max(4.5, base + (r() - 0.5) * 2.6)) * 10) / 10);
}
export const power = (psl) => 2 ** (psl - 4);
export const damageOf = (psl) => Math.round(2 ** (psl - 4) * 100) / 100;
/** Peligro: daño recibido frente a la fuerza de su defensa. Sin ataques, cae la defensa más baja. */
export const dangerOf = (c) => (1 + c.dmg) / power(defenseOf(c).psl);

export function newSeason(world, number = 1, now = Date.now(), seed = (Math.random() * 2 ** 31) | 0) {
  const countries = {};
  for (const k of world.countries) {
    countries[k.c] = { code: k.c, init: initialPsl(seed, k.c), n: 0, sum: 0, feat: [0, 0, 0, 0, 0, 0], alive: true, owner: k.c, dmg: 0, dmgBy: {}, fellAt: null, fellTo: null, faces: {} };
  }
  return { season: number, seed, start: now, lastFall: now, falls: [], countries, champion: null };
}

export const alive = (st) => Object.values(st.countries).filter((c) => c.alive);

/** Ranking por peligro (el primero es el que caería ahora). */
export function byDanger(st) {
  return alive(st).sort((a, b) => dangerOf(b) - dangerOf(a) || defenseOf(a).psl - defenseOf(b).psl || a.code.localeCompare(b.code));
}
export function byDefense(st) {
  return alive(st).sort((a, b) => defenseOf(b).psl - defenseOf(a).psl || a.code.localeCompare(b.code));
}

/** Países a los que puede atacar un jugador: vecinos (de su territorio, conquistas incluidas). */
export function targetsFor(st, world, code) {
  const mine = st.countries[code];
  const owner = mine?.alive ? code : null;
  const set = new Set();
  if (owner) {
    for (const k of world.countries) if (st.countries[k.c].owner === owner) for (const n of k.nb) {
      const o = st.countries[n];
      const tgt = st.countries[o.owner];
      if (tgt && tgt.alive && tgt.code !== owner) set.add(tgt.code);
    }
  }
  const list = set.size ? [...set] : alive(st).map((c) => c.code).filter((c) => c !== code);
  return list.map((c) => st.countries[c]).sort((a, b) => dangerOf(b) - dangerOf(a));
}

/**
 * Ataque de un país a otro = daño medio de sus jugadores × (1 + log2 de cuántos atacan).
 * Así los países grandes pegan más, pero no aplastan por pura cantidad: 1000 jugadores
 * pegan unas 5 veces más que 2, no 500 veces más. Lo que más cuenta es la nota.
 */
export const hitValue = (h) => (h.n ? (h.s / h.n) * (1 + Math.log2(h.n)) : 0);
export function addHit(tgt, by, d) {
  const h = tgt.dmgBy[by] && typeof tgt.dmgBy[by] === 'object' ? tgt.dmgBy[by] : (tgt.dmgBy[by] = { s: 0, n: 0 });
  h.s += d; h.n += 1;
  tgt.dmg = Object.values(tgt.dmgBy).reduce((a, x) => a + hitValue(x), 0);
}

/** Suma un selfie: nota, notas por zona, cara normalizada y daño al país atacado. */
export function applyVote(st, v) {
  const c = st.countries[v.country];
  c.n += 1; c.sum += v.psl;
  v.regions.forEach((x, i) => { c.feat[i] += x; });
  if (v.face) {
    const keys = [v.sex];
    if (v.eth) keys.push(`${v.sex}:${v.eth}`);
    for (const key of keys) {
      const g = c.faces[key] || (c.faces[key] = { n: 0, sum: new Array(v.face.length).fill(0) });
      g.n += 1;
      for (let i = 0; i < v.face.length; i++) g.sum[i] += v.face[i];
    }
  }
  const tgt = st.countries[v.target];
  if (tgt && tgt.alive) {
    addHit(tgt, c.alive ? c.code : c.owner, damageOf(v.psl));
  }
}

/** Quita la aportación anterior de un jugador (su nota nueva sustituye a la vieja en la media). */
export function removeVote(st, v) {
  const c = st.countries[v.country];
  if (!c || c.n <= 0) return;
  c.n -= 1; c.sum -= v.psl;
  v.regions.forEach((x, i) => { c.feat[i] -= x; });
  if (v.face) {
    const keys = [v.sex];
    if (v.eth) keys.push(`${v.sex}:${v.eth}`);
    for (const key of keys) {
      const g = c.faces[key];
      if (!g) continue;
      g.n -= 1;
      for (let i = 0; i < v.face.length; i++) g.sum[i] -= v.face[i];
      if (g.n <= 0) delete c.faces[key];
    }
  }
}

/** Caída: el país con más peligro cae y su territorio pasa a quien más daño le hizo. */
export function resolveFall(st, world, t = Date.now()) {
  const order = byDanger(st);
  if (order.length <= 1) return null;
  const fall = order[0];
  const nbs = new Set();
  for (const k of world.countries) if (st.countries[k.c].owner === fall.code) for (const n of k.nb) nbs.add(st.countries[n].owner);
  let to = Object.entries(fall.dmgBy).filter(([c]) => c !== fall.code && st.countries[c]?.alive).sort((a, b) => hitValue(b[1]) - hitValue(a[1]))[0]?.[0];
  if (!to) to = [...nbs].filter((c) => c !== fall.code && st.countries[c]?.alive).sort((a, b) => defenseOf(st.countries[b]).psl - defenseOf(st.countries[a]).psl)[0];
  if (!to) to = order[order.length - 1].code;
  fall.alive = false; fall.fellAt = t; fall.fellTo = to;
  for (const c of Object.values(st.countries)) if (c.owner === fall.code) c.owner = to;
  const ev = { code: fall.code, to, t, danger: Math.round(dangerOf(fall) * 100) / 100, dmg: Math.round(fall.dmg * 100) / 100 };
  st.falls.push(ev);
  for (const c of Object.values(st.countries)) { c.dmg = 0; c.dmgBy = {}; }
  st.lastFall = t;
  const left = alive(st);
  if (left.length === 1) st.champion = left[0].code;
  return ev;
}

// --- horario de caídas (09:00 y 21:00 en Madrid) ---
function tzOffset(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
/** Próxima hora de caída estrictamente posterior a t. */
export function nextFall(t, hours = CONFIG.FALL_HOURS, tz = CONFIG.TZ) {
  const local = new Date(t + tzOffset(t, tz));
  let best = Infinity;
  for (let d = 0; d <= 1; d++) for (const h of hours) {
    const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d, h);
    const utc = guess - tzOffset(guess, tz);
    if (utc > t && utc < best) best = utc;
  }
  return best;
}

/** Media de la cara de un grupo (o null). */
export function avgFace(c, key) {
  const g = c.faces[key];
  if (!g || g.n < 1) return null;
  return Float32Array.from(g.sum, (v) => v / g.n);
}
