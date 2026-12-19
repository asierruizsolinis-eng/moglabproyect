// Línea del pelo: calvicie, entradas y frente alta.
// Aprende el color de piel de la propia cara (frente + mejillas) y, columna a
// columna, sube desde lo alto de la frente hasta que la piel se acaba: esa
// altura es la línea del pelo. Módulo puro: recibe sample(x, y) → [r, g, b] | null.

const ycc = ([r, g, b]) => [
  0.299 * r + 0.587 * g + 0.114 * b,
  128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
  128 + 0.5 * r - 0.418688 * g - 0.081312 * b,
];
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const mad = (a, m) => median(a.map((v) => Math.abs(v - m)));
const std = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

/** Marco de la cara en la imagen: s = lateral (× ancho de pómulos), t = hacia arriba (× alto frente-mentón). */
export function faceFrame(p3) {
  const O = p3[10], C = p3[152], L = p3[454], R = p3[234];
  let ux = O[0] - C[0], uy = O[1] - C[1];
  const Hf = Math.hypot(ux, uy) || 1; ux /= Hf; uy /= Hf;
  let rx = L[0] - R[0], ry = L[1] - R[1];
  const Wf = Math.hypot(rx, ry) || 1; rx /= Wf; ry /= Wf;
  return { at: (s, t) => [O[0] + rx * s * Wf + ux * t * Hf, O[1] + ry * s * Wf + uy * t * Hf], Wf, Hf };
}

/** Clasificador de piel aprendido de la cara. */
export function skinModel(sample, p3, fr = faceFrame(p3)) {
  const pts = [];
  for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) pts.push(fr.at(-0.14 + 0.28 * (i + 0.5) / 10, -0.11 + 0.08 * (j + 0.5) / 4));
  for (const idx of [50, 280, 101, 330]) {
    const [cx, cy] = p3[idx], r = fr.Wf * 0.03;
    for (let k = 0; k < 9; k++) pts.push([cx + r * ((k % 3) - 1), cy + r * (Math.floor(k / 3) - 1)]);
  }
  const skin = pts.map(([x, y]) => sample(x, y)).filter(Boolean).map(ycc);
  if (skin.length < 20) return null;
  // Textura de la piel: variación de luminancia entre puntos vecinos de la frente.
  const rr = Math.max(1, fr.Wf * 0.012);
  const tex = [];
  for (let i = 0; i < 12; i++) {
    const [x, y] = fr.at(-0.12 + 0.24 * i / 11, -0.07);
    const ys = [[0, 0], [rr, 0], [-rr, 0], [0, rr], [0, -rr]].map(([dx, dy]) => sample(x + dx, y + dy)).filter(Boolean).map((c) => ycc(c)[0]);
    if (ys.length >= 4) tex.push(std(ys));
  }
  const texMax = Math.max(7, 2.5 * (median(tex) ?? 3));
  const mY = median(skin.map((c) => c[0])), mCb = median(skin.map((c) => c[1])), mCr = median(skin.map((c) => c[2]));
  const tCb = Math.max(7, 3 * mad(skin.map((c) => c[1]), mCb));
  const tCr = Math.max(7, 3 * mad(skin.map((c) => c[2]), mCr));
  // El cuero cabelludo brilla: un píxel más claro cuyo croma va de la piel hacia
  // el gris neutro también cuenta como piel. El pelo suele ser más oscuro o de otro croma.
  const fn = (rgb) => {
    const [Y, cb, cr] = ycc(rgb);
    if (Y < mY * 0.72) return false;
    if (Math.hypot((cb - mCb) / tCb, (cr - mCr) / tCr) <= 1) return true;
    if (Y <= mY * 1.05) return false;
    const vx = 128 - mCb, vy = 128 - mCr, len2 = vx * vx + vy * vy || 1;
    const k = Math.max(0, Math.min(1, ((cb - mCb) * vx + (cr - mCr) * vy) / len2));
    return Math.hypot((cb - mCb - k * vx) / tCb, (cr - mCr - k * vy) / tCr) <= 1;
  };
  fn.texMax = texMax;
  fn.mY = mY;
  return fn;
}

export const COLUMNS = [-0.3, -0.24, -0.18, -0.12, -0.06, 0, 0.06, 0.12, 0.18, 0.24, 0.3];
const T_MAX = 0.5, T_STEP = 0.01;

/** Altura (t) donde termina la piel en cada columna; null si se sale de la imagen. */
export function hairlineProfile(sample, p3) {
  const fr = faceFrame(p3);
  const isSkin = skinModel(sample, p3, fr);
  if (!isSkin) return null;
  const r = Math.max(1, fr.Wf * 0.012);
  return COLUMNS.map((s) => {
    let miss = 0;
    // Las columnas laterales empiezan algo más abajo (la frente se curva).
    for (let t = Math.abs(s) > 0.2 ? -0.06 : -0.02; t <= T_MAX; t += T_STEP) {
      const [x, y] = fr.at(s, t);
      let skin = 0, n = 0;
      const ys = [];
      for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
        const c = sample(x + dx, y + dy);
        if (!c) continue;
        n++; if (isSkin(c)) skin++;
        ys.push(ycc(c)[0]);
      }
      if (n < 3) return null;
      const textured = std(ys) > isSkin.texMax; // mechones de pelo
      if (skin / n < 0.5 || textured) { if (++miss >= 3) return Math.max(0, t - 2 * T_STEP); } else miss = 0;
    }
    return T_MAX;
  });
}

/**
 * @returns {{status:'full'|'high'|'receding'|'balding'|'bald'|'unknown', center:number|null, temples:number|null, score:number|null, penalty:number, profile:(number|null)[]}}
 */
/** Interpolación lineal por tramos, constante fuera de los extremos. */
function lerp(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + (vb - va) * (x - a) / (b - a); }
  return pts[pts.length - 1][1];
}

export function analyzeHair(sample, p3) {
  const profile = hairlineProfile(sample, p3);
  const none = { status: 'unknown', center: null, temples: null, score: null, penalty: 0, profile: profile || [] };
  if (!profile) return none;
  const at = (c) => profile[COLUMNS.indexOf(c)];
  const center = median([-0.06, 0, 0.06].map(at).filter((v) => v != null));
  if (center == null) return none;
  // Cada sien = la menor de sus dos columnas (más conservador frente al ruido).
  const side = (a, b) => (at(a) == null || at(b) == null ? null : Math.min(at(a), at(b)));
  const sides = [side(0.24, 0.3), side(-0.24, -0.3)].filter((v) => v != null);
  const temple = sides.length ? Math.max(...sides) : null;

  // La resta es continua (sin saltos en los umbrales) para que la nota no oscile entre capturas.
  const centerPen = lerp(center, [[0.18, 0], [HAIR_T.high, 0.2], [HAIR_T.balding, 0.5], [HAIR_T.bald, 0.75]]);
  const rec = temple == null ? 0 : temple - center;
  const recPen = temple == null ? 0 : lerp(rec, [[HAIR_T.mDepth - 0.025, 0], [HAIR_T.mDepth, 0.25], [HAIR_T.mDepth + 0.15, 0.5]])
    * lerp(temple, [[HAIR_T.templeMin - 0.03, 0], [HAIR_T.templeMin, 1]]);
  let status = 'full', score = 10 - 12 * Math.max(0, center - HAIR_T.normal);
  const penalty = Math.round(Math.max(centerPen, recPen) * 100) / 100;
  if (center >= HAIR_T.bald) { status = 'bald'; score = 1.5; }
  else if (center >= HAIR_T.balding) { status = 'balding'; score = 3; }
  else if (temple != null && rec >= HAIR_T.mDepth && temple >= HAIR_T.templeMin) {
    status = 'receding';
    score = 5.5 - 2.5 * Math.max(0, Math.min(1, (rec - HAIR_T.mDepth) / 0.15));
  } else if (center >= HAIR_T.high) { status = 'high'; score = 6; }
  return { status, center, temples: temple, score: Math.max(0, Math.min(10, score)), penalty, profile };
}

// Umbrales (fracción del alto frente-mentón por encima del punto 10 de la malla).
export const HAIR_T = { normal: 0.12, high: 0.205, balding: 0.24, bald: 0.3, mDepth: 0.07, templeMin: 0.2 };
