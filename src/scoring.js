// Puntuación PSL: cada medida → 0-10 según su rango ideal (por sexo),
// medias ponderadas por zona, efecto halo/failo y conversión a escala PSL 1-8.

/**
 * Definición de cada medida.
 * ideal: {m:[min,max], f:[min,max]} rango ideal; sd: tolerancia fuera del rango;
 * w: peso (los rasgos con más peso en la comunidad PSL pesan más: zona de los
 * ojos, tercio medio, mandíbula, simetría); fmt: cómo mostrar el valor.
 * Los rangos están adaptados a cómo mide la malla de MediaPipe (calibrado con caras reales).
 */
export const METRICS = [
  // Tercio superior
  { id: 'foreheadRatio', region: 'upper', w: 0.3, sd: 0.08, ideal: { m: [0.42, 0.52], f: [0.42, 0.54] }, fmt: 'ratio' },
  { id: 'browEye', region: 'upper', w: 0.8, sd: 0.1, ideal: { m: [0.3, 0.46], f: [0.45, 0.62] }, fmt: 'ratio' },
  { id: 'browTilt', region: 'upper', w: 0.5, sd: 4, ideal: { m: [-10, -4], f: [-15, -8] }, fmt: 'deg' },
  // Ojos / zona periocular
  { id: 'canthalTilt', region: 'eyes', w: 1.5, sd: 3, ideal: { m: [4, 8], f: [5, 10] }, fmt: 'deg' },
  { id: 'eyeAspect', region: 'eyes', w: 1.1, sd: 0.06, ideal: { m: [0.25, 0.33], f: [0.32, 0.41] }, fmt: 'ratio' },
  { id: 'esr', region: 'eyes', w: 1.0, sd: 0.018, ideal: { m: [0.45, 0.47], f: [0.45, 0.475] }, fmt: 'ratio' },
  { id: 'icdRatio', region: 'eyes', w: 0.7, sd: 0.12, ideal: { m: [1.05, 1.2], f: [1.05, 1.2] }, fmt: 'ratio' },
  { id: 'scleralShow', region: 'eyes', w: 0.7, sd: 0.1, ideal: { m: [-1, -0.08], f: [-1, -0.06] }, fmt: 'ratio' },
  // Tercio medio
  { id: 'midfaceRatio', region: 'mid', w: 1.3, sd: 0.08, ideal: { m: [1.0, 1.1], f: [1.0, 1.12] }, fmt: 'ratio' },
  { id: 'fwhr', region: 'mid', w: 1.1, sd: 0.14, ideal: { m: [1.85, 2.1], f: [1.7, 1.92] }, fmt: 'ratio' },
  { id: 'cheekbones', region: 'mid', w: 0.9, sd: 0.03, ideal: { m: [1.21, 1.3], f: [1.22, 1.32] }, fmt: 'ratio' },
  { id: 'facialIndex', region: 'mid', w: 0.6, sd: 0.05, ideal: { m: [0.86, 0.93], f: [0.82, 0.89] }, fmt: 'ratio' },
  // Nariz
  { id: 'noseIcd', region: 'nose', w: 0.8, sd: 0.12, ideal: { m: [1.0, 1.15], f: [0.92, 1.06] }, fmt: 'ratio' },
  { id: 'noseFace', region: 'nose', w: 0.6, sd: 0.025, ideal: { m: [0.24, 0.27], f: [0.22, 0.255] }, fmt: 'ratio' },
  { id: 'mouthNose', region: 'nose', w: 0.5, sd: 0.12, ideal: { m: [1.5, 1.68], f: [1.5, 1.68] }, fmt: 'ratio' },
  // Tercio inferior
  { id: 'thirds', region: 'lower', w: 0.8, sd: 0.1, ideal: { m: [1.0, 1.12], f: [0.95, 1.06] }, fmt: 'ratio' },
  { id: 'lowerSplit', region: 'lower', w: 0.6, sd: 0.25, ideal: { m: [1.9, 2.25], f: [1.85, 2.15] }, fmt: 'ratio' },
  { id: 'chinPhiltrum', region: 'lower', w: 0.8, sd: 0.45, ideal: { m: [2.2, 2.8], f: [1.9, 2.45] }, fmt: 'ratio' },
  { id: 'jawRatio', region: 'lower', w: 1.3, sd: 0.04, ideal: { m: [0.84, 0.9], f: [0.76, 0.82] }, fmt: 'ratio' },
  { id: 'chinAngle', region: 'lower', w: 0.7, sd: 7, ideal: { m: [122, 135], f: [112, 122] }, fmt: 'deg' },
  { id: 'lipRatio', region: 'lower', w: 0.5, sd: 0.3, ideal: { m: [1.4, 1.8], f: [1.3, 1.7] }, fmt: 'ratio' },
  // Armonía global
  { id: 'symmetry', region: 'harmony', w: 1.4, sd: 5, ideal: { m: [96, 100], f: [96, 100] }, fmt: 'pct' },
  { id: 'fifths', region: 'harmony', w: 0.6, sd: 0.3, ideal: { m: [4.8, 5.2], f: [4.8, 5.2] }, fmt: 'ratio' },
];

// Medidas que cada gesto distorsiona (su peso baja si el gesto está presente).
const EXPRESSION_EFFECTS = {
  smile: ['lipRatio', 'mouthNose', 'eyeAspect', 'scleralShow', 'lowerSplit', 'chinPhiltrum', 'canthalTilt'],
  jawOpen: ['lipRatio', 'lowerSplit', 'chinPhiltrum', 'thirds', 'facialIndex', 'chinAngle', 'jawRatio'],
  squint: ['eyeAspect', 'scleralShow'],
  blink: ['eyeAspect', 'scleralShow', 'canthalTilt'],
  browRaise: ['browEye', 'browTilt', 'foreheadRatio'],
};
const EXPRESSION_START = { smile: 0.3, jawOpen: 0.1, squint: 0.45, blink: 0.4, browRaise: 0.4 };

/** Factor de peso (0.2-1) por medida según la expresión facial detectada. */
export function expressionWeights(expr = {}) {
  const f = {};
  for (const [g, ids] of Object.entries(EXPRESSION_EFFECTS)) {
    const v = expr[g] || 0, s0 = EXPRESSION_START[g];
    if (v <= s0) continue;
    const k = Math.max(0.2, 1 - (v - s0) / (1 - s0) * 1.6);
    for (const id of ids) f[id] = Math.min(f[id] ?? 1, k);
  }
  return f;
}

/** Gestos presentes (para avisar al usuario). */
export function expressionFlags(expr = {}) {
  return Object.keys(EXPRESSION_START).filter((g) => (expr[g] || 0) > EXPRESSION_START[g]);
}

/** <1 = más estricto fuera del rango ideal. */
export const STRICTNESS = 0.8;

import { assessFat, assessAge, assessDeformity } from './extras.js';

/** Corrección por sexo: las caras femeninas salían ~1 punto de armonía más altas con los mismos criterios. */
export const SEX_SHIFT = { m: 0.4, f: -1.15 };

export const REGIONS = ['upper', 'eyes', 'mid', 'nose', 'lower', 'harmony'];

/** Puntuación 0-10 de un valor respecto a su rango ideal (campana fuera del rango). */
export function scoreMetric(value, [lo, hi], sd) {
  if (!Number.isFinite(value)) return null;
  // Dentro del rango: 10 en el centro y 8,5 en los bordes; fuera: campana estricta desde 8,5.
  if (value >= lo && value <= hi) {
    const half = (hi - lo) / 2 || 1;
    return 10 - 1.5 * ((value - (lo + hi) / 2) / half) ** 2;
  }
  const dist = value < lo ? lo - value : value - hi;
  return 8.5 * Math.exp(-0.5 * (dist / (sd * STRICTNESS)) ** 2);
}

/** Valoración cualitativa de una puntuación 0-10. */
export function verdict(s) {
  if (s >= 8.5) return 'ideal';
  if (s >= 6.5) return 'good';
  if (s >= 4) return 'average';
  return 'weak';
}

/** Dirección de la desviación (para explicar si sobra o falta). */
function direction(value, [lo, hi]) {
  return value < lo ? 'low' : value > hi ? 'high' : 'in';
}

// Categorías PSL (límite inferior incluido).
const TIERS = [
  { min: 7.5, m: 'Gigachad / Adam', f: 'Gigastacy / Eve', key: 't7' },
  { min: 6.5, m: 'Chad', f: 'Stacy', key: 't6' },
  { min: 5.5, m: 'Chadlite', f: 'Stacylite', key: 't5' },
  { min: 4.5, m: 'HTN', f: 'HTB', key: 't4' },
  { min: 3.5, m: 'MTN', f: 'MTB', key: 't3' },
  { min: 2.5, m: 'LTN', f: 'LTB', key: 't2' },
  { min: -Infinity, m: 'Sub3', f: 'Sub3', key: 't1' },
];
export const TIER_LIST = TIERS.slice().reverse();

export function tierFor(psl, sex = 'm') {
  const t = TIERS.find((t) => psl >= t.min);
  return { name: t[sex], key: t.key, min: t.min };
}

/** Percentil aproximado: la escala PSL se modela como normal (media 4, sd 1). */
export function percentile(psl) {
  const z = (psl - 4) / 1;
  // aproximación de la función de error (Abramowitz-Stegun)
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  const cdf = 0.5 * (1 + Math.sign(z) * y);
  return Math.round(cdf * 1000) / 10;
}

/**
 * Armonía (0-10) → PSL (1-8). Tramos calibrados para que una cara media
 * quede en MTN (~4) y solo caras casi perfectas lleguen a 7.5+.
 */
const ANCHORS = [[0, 1], [3.5, 1.95], [5, 2.85], [6.5, 3.65], [7.5, 4.4], [8.3, 5.3], [8.9, 6.1], [9.4, 6.9], [9.75, 7.5], [10, 8]];
export function harmonyToPsl(h) {
  for (let i = 1; i < ANCHORS.length; i++) {
    const [x0, y0] = ANCHORS[i - 1], [x1, y1] = ANCHORS[i];
    if (h <= x1) return y0 + (y1 - y0) * (h - x0) / (x1 - x0);
  }
  return 8;
}

/**
 * Puntúa una cara.
 * @param {Object<string,number>} metrics salida de computeMetrics
 * @param {'m'|'f'} sex
 * @param {{yaw:number,pitch:number,roll:number}} pose
 * @param {number} faceWidthPx
 */
export function scoreFace(metrics, sex = 'm', pose = { yaw: 0, pitch: 0 }, faceWidthPx = 300, expression = {}, hair = null, age = null) {
  const items = [];
  const ew = expressionWeights(expression);
  for (const def of METRICS) {
    const value = metrics[def.id];
    const ideal = def.ideal[sex];
    const score = scoreMetric(value, ideal, def.sd);
    if (score === null) continue;
    items.push({ id: def.id, region: def.region, value, ideal, score, w: def.w * (ew[def.id] ?? 1), reliable: (ew[def.id] ?? 1) > 0.6, fmt: def.fmt, verdict: verdict(score), dir: direction(value, ideal) });
  }
  const wmean = (list) => {
    const W = list.reduce((s, x) => s + x.w, 0);
    return W ? list.reduce((s, x) => s + x.score * x.w, 0) / W : 0;
  };
  const regions = {};
  for (const r of REGIONS) {
    const list = items.filter((x) => x.region === r);
    regions[r] = { score: wmean(list), verdict: verdict(wmean(list)), items: list };
  }
  let harmony = wmean(items);
  // Efecto failo: un rasgo muy malo con peso alto arrastra la nota más que la media.
  // (Todo continuo: sin saltos cuando un valor roza un umbral, para que la nota sea estable.)
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  for (const x of items) {
    const def = METRICS.find((m) => m.id === x.id);
    if (def.w < 1 || x.score >= 3) continue;
    const rel = clamp01((x.w / def.w - 0.4) / 0.4); // gestos fuertes → no cuenta como failo
    harmony -= (3 - x.score) * 0.12 * x.w * rel;
  }
  // Efecto halo: zona de ojos y tercio medio sobresalientes suman un poco.
  harmony += 0.25 * clamp01((regions.eyes.score - 8) / 0.5) * clamp01((regions.mid.score - 7.5) / 0.5);
  // La corrección por sexo se diluye cerca de la perfección (una cara perfecta sigue siéndolo).
  harmony = Math.max(0, Math.min(10, harmony));
  harmony = Math.max(0, harmony + (SEX_SHIFT[sex] || 0) * Math.min(1, (10 - harmony) / 2));
  // Pelo: calvicie / entradas / frente alta restan directamente de la nota PSL.
  const hairPenalty = hair && hair.status !== 'unknown' ? hair.penalty * (sex === 'f' ? 0.8 : 1) : 0;
  // Factores extra (solo restan si son considerables).
  const exprFlags = expressionFlags(expression);
  const fat = assessFat(metrics, sex);
  const ageF = assessAge(age);
  const deformity = assessDeformity(metrics, items, pose, exprFlags, faceWidthPx);
  const extraPenalty = fat.penalty + ageF.penalty + deformity.penalty;
  const psl = Math.round(Math.max(1, harmonyToPsl(harmony) - hairPenalty - extraPenalty) * 10) / 10;

  // Confianza según pose y resolución.
  const yaw = Math.abs(pose.yaw || 0), pitch = Math.abs((pose.pitch || 0) - 10);
  let confidence = 100 - Math.max(0, yaw - 6) * 2.5 - Math.max(0, pitch - 10) * 1.5 - Math.max(0, 140 - faceWidthPx) * 0.25;
  confidence -= expressionFlags(expression).length * 6;
  confidence = Math.round(Math.max(15, Math.min(100, confidence)));

  const ranked = items.slice().sort((a, b) => b.score * b.w - a.score * a.w);
  const strengths = ranked.filter((x) => x.score >= 8 && x.reliable).slice(0, 3);
  const weaknesses = items.slice().sort((a, b) => (a.score - 10) * a.w - (b.score - 10) * b.w).filter((x) => x.score < 6 && x.reliable).slice(0, 3);

  return { psl, harmony, hair, hairPenalty, fat, age: ageF, deformity, extraPenalty, expressions: exprFlags, tier: tierFor(psl, sex), percentile: percentile(psl), regions, items, strengths, weaknesses, confidence, sex };
}
