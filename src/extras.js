// Factores extra: grasa facial, envejecimiento (age-pill) y deformidad/asimetría.
// Solo los casos considerables restan puntos.

// Media y desviación por sexo del abombamiento de mejillas y mandíbula (calibrado con caras reales).
const FAT_NORM = {
  m: { cheek: [0.0268, 0.0035], jowl: [0.0521, 0.0063] },
  f: { cheek: [0.0252, 0.004], jowl: [0.0466, 0.006] },
};

const r2 = (x) => Math.round(x * 100) / 100;

/** Grasa facial: z combinado de mejillas + línea mandibular redondeadas. */
export function assessFat(metrics, sex = 'm') {
  const n = FAT_NORM[sex] || FAT_NORM.m;
  if (!Number.isFinite(metrics._cheekBulge) || !Number.isFinite(metrics._jowlBulge)) return { level: 'unknown', z: null, penalty: 0 };
  const z = (metrics._cheekBulge - n.cheek[0]) / n.cheek[1] + (metrics._jowlBulge - n.jowl[0]) / n.jowl[1];
  // En hombres la barba infla el índice: umbrales algo más altos.
  const hi = sex === 'm' ? 2.8 : 2.4, md = sex === 'm' ? 1.8 : 1.4;
  // Resta continua: 0 en el umbral moderado, 0,3 en el alto y +0,2 por unidad después (máx. 0,7).
  const pen = z <= md ? 0 : z <= hi ? 0.3 * (z - md) / (hi - md) : Math.min(0.7, 0.3 + 0.2 * (z - hi));
  if (z >= hi) return { level: 'high', z, penalty: r2(pen) };
  if (z >= md) return { level: 'mod', z, penalty: r2(pen) };
  if (z <= -1.4) return { level: 'low', z, penalty: 0 };
  return { level: 'normal', z, penalty: 0 };
}

/** Age-pill: solo cuenta a partir de una edad estimada considerable (≥40). */
export function assessAge(age) {
  if (!Number.isFinite(age)) return { level: 'unknown', age: null, penalty: 0 };
  const a = Math.round(age);
  // Resta continua con la edad (sin saltos entre 54 y 55, por ejemplo).
  const AG = [[40, 0], [47, 0.22], [55, 0.5], [63, 0.78], [72, 0.95]];
  let pen = 0;
  if (age >= AG[AG.length - 1][0]) pen = AG[AG.length - 1][1];
  else for (let i = 1; i < AG.length; i++) if (age < AG[i][0]) { if (age > AG[0][0]) pen = AG[i - 1][1] + (AG[i][1] - AG[i - 1][1]) * (age - AG[i - 1][0]) / (AG[i][0] - AG[i - 1][0]); break; }
  const level = a >= 63 ? 'strong' : a >= 55 ? 'mod' : a >= 47 ? 'mild' : a >= 40 ? 'slight' : 'none';
  return { level, age: a, penalty: r2(pen) };
}

// Indicadores de deformidad: residuo tras corregir el giro (a + b·yaw + c·(pitch−10)) y su desviación
// típica en caras normales (calibrado con ~140 caras reales).
export const DEF_NORM = {
  dyst: { c: [-0.0004, -0.00081, -0.00006], sd: 0.0125, t: 2.4, r: 'dyst' },
  mouthCant: { c: [-0.29, -0.023, 0.0008], sd: 2.09, t: 2.4, r: 'palsy', mouth: true },
  chinDev: { c: [-0.00196, 0.00105, -0.00014], sd: 0.0139, t: 2.6, r: 'jaw', mouth: true },
  mouthDev: { c: [-0.0012, -0.00004, -0.00017], sd: 0.0114, t: 2.8, r: 'jaw', mouth: true },
  noseDev: { c: [0.00009, 0.00017, -0.00002], sd: 0.00476, t: 3.2, r: 'nose' },
  ptosis: { c: [-0.0047, -0.0014, -0.0014], sd: 0.0697, t: 2.8, r: 'ptosis', eyes: true },
  strabH: { c: [0.0993, -0.0009, 0.0021], sd: 0.074, t: 3.5, r: 'strab', eyes: true },
  chinProj: { c: [0.0625, -0.00006, 0.00007], sd: 0.0149, t: 3.0, r: 'retro', mouth: true, oneSided: 1 },
};

const COMBO = ['dyst', 'mouthCant', 'chinDev', 'mouthDev', 'noseDev', 'ptosis'];

/** z de cada indicador corregido por la pose. */
export function deformityZ(def, pose = {}) {
  const yaw = pose.yaw || 0, pt = (pose.pitch ?? 10) - 10;
  const out = {};
  for (const [k, n] of Object.entries(DEF_NORM)) {
    if (!Number.isFinite(def?.[k])) continue;
    out[k] = (def[k] - n.c[0] - n.c[1] * yaw - n.c[2] * pt) / n.sd;
  }
  return out;
}

/**
 * Deformidad / asimetría: distopía orbitaria, parálisis/boca caída, desviación de mandíbula o nariz,
 * ptosis, estrabismo, mentón retraído, asimetría global y proporciones muy atípicas.
 * Funciona con giros moderados (|yaw| < 25°); los gestos solo anulan los indicadores que afectan.
 * @param {{id:string, score:number, w:number, reliable:boolean}[]} items
 */
export function assessDeformity(metrics, items, pose = {}, expressions = [], faceWidthPx = 300) {
  const yaw = Math.abs(pose.yaw || 0), pitch = Math.abs((pose.pitch ?? 10) - 10);
  if (yaw >= 25 || pitch >= 22) return { level: 'unknown', penalty: 0, reasons: [], z: {} };
  const mouthBusy = expressions.includes('smile') || expressions.includes('jawOpen');
  const eyesBusy = expressions.includes('squint') || expressions.includes('blink');
  const z = deformityZ(metrics._def, pose);
  // Caras pequeñas = malla más ruidosa: umbrales más altos.
  const tk = faceWidthPx < 110 ? 1.25 : 1;
  const found = {};
  const add = (r, sev) => { if (sev > 0) found[r] = Math.max(found[r] || 0, sev); };
  // Rampa: 0 hasta 1 por debajo del umbral, 0,25 en el umbral y +0,2 por unidad (máx. 0,8).
  const ramp = (v, t) => (v <= t - 1 ? 0 : v <= t ? 0.25 * (v - t + 1) : Math.min(0.8, 0.25 + 0.2 * (v - t)));
  for (const [k, n] of Object.entries(DEF_NORM)) {
    if (z[k] == null || (n.mouth && mouthBusy) || (n.eyes && eyesBusy)) continue;
    const v = n.oneSided ? z[k] * n.oneSided : Math.abs(z[k]);
    add(n.r, ramp(v, n.t * tk));
  }
  // Índice combinado: varios rasgos algo desviados a la vez (típico de una deformidad real).
  const ks = COMBO.filter((k) => z[k] != null && !((DEF_NORM[k].mouth && mouthBusy) || (DEF_NORM[k].eyes && eyesBusy)));
  const D = ks.length >= 3 ? Math.sqrt(ks.reduce((s, k) => s + Math.min(6, z[k]) ** 2, 0) / ks.length) : 0;
  // Solo si ningún rasgo concreto destaca ya (evita contar dos veces lo mismo).
  if (Math.max(0, ...Object.values(found)) < 0.1) add('asym', Math.min(0.7, D >= 1.55 * tk ? 0.2 * (D - 1.55 * tk) / 0.2 + (D > 1.75 * tk ? 0.15 * (D - 1.75 * tk) / 0.2 : 0) : 0));
  // Asimetría global (la simetría medida baja con el giro: se compensa).
  const symAdj = (metrics.symmetry ?? 100) + 0.6 * Math.max(0, yaw - 5);
  if (!mouthBusy && !eyesBusy) {
    add('asym', Math.max(0, Math.min(0.6, (88 - symAdj) * 0.06)));
  }
  const extreme = items.filter((x) => x.reliable && x.w >= 0.8 && x.score < 1);
  if (extreme.length >= 3) add('atyp', 0.25 + 0.1 * (extreme.length - 3));
  // Todas las contribuciones suman (rampas continuas); solo se nombran las que pesan algo.
  const penalty = Math.min(1.5, Object.values(found).reduce((s, v) => s + v, 0));
  const reasons = Object.keys(found).filter((r) => found[r] >= 0.1).sort((a, b) => found[b] - found[a]);
  const level = penalty < 0.1 || !reasons.length ? 'none' : penalty >= 0.9 ? 'severe' : penalty >= 0.45 ? 'mod' : 'mild';
  // Por debajo de 0,05 se considera ruido; entre 0,05 y 0,15 entra suavemente (sin saltos).
  const eff = penalty < 0.05 ? 0 : penalty < 0.15 ? 1.5 * (penalty - 0.05) : penalty;
  return { level, penalty: r2(eff), reasons, z, combo: D };
}
