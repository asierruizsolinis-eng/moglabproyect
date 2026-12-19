// Geometría facial: frontalización de la malla 3D de MediaPipe (478 puntos)
// y cálculo de las medidas usadas en el análisis PSL. Módulo puro (sin DOM).

// Índices de la malla de MediaPipe Face Mesh / Face Landmarker.
export const LM = {
  top: 10, glabella: 9, nasion: 168, noseTip: 1, subnasale: 2,
  upperLipTop: 0, upperLipIn: 13, lowerLipIn: 14, lowerLipBottom: 17, menton: 152,
  mouthR: 61, mouthL: 291,
  eyeROuter: 33, eyeRInner: 133, eyeRTop: 159, eyeRBottom: 145,
  eyeLOuter: 263, eyeLInner: 362, eyeLTop: 386, eyeLBottom: 374,
  irisR: 468, irisRSide1: 469, irisRSide2: 471, irisL: 473, irisLSide1: 474, irisLSide2: 476,
  browRInnerUp: 107, browROuterUp: 70, browRLowMid: 52, browRLowMid2: 65,
  browLInnerUp: 336, browLOuterUp: 300, browLLowMid: 282, browLLowMid2: 295,
  zygR: 234, zygL: 454, gonR: 172, gonL: 397, gonR2: 58, gonL2: 288,
  alarR: 64, alarL: 294, foreheadR: 54, foreheadL: 284,
};

// Pares simétricos (derecha del sujeto, izquierda del sujeto).
export const PAIRS = [
  [33, 263], [133, 362], [159, 386], [145, 374], [234, 454], [127, 356], [93, 323],
  [132, 361], [58, 288], [172, 397], [136, 365], [150, 379], [149, 378], [176, 400],
  [148, 377], [61, 291], [64, 294], [129, 358], [70, 300], [63, 293], [105, 334],
  [66, 296], [107, 336], [46, 276], [53, 283], [52, 282], [65, 295], [55, 285],
  [54, 284], [103, 332], [67, 297], [109, 338], [21, 251], [162, 389], [40, 270],
  [37, 267], [84, 314], [91, 321], [146, 375], [98, 327], [48, 278], [116, 345],
  [123, 352], [50, 280], [205, 425], [187, 411], [147, 376], [213, 433], [192, 416],
];

export const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 11, 12, 13, 14, 15, 16, 17, 18, 200, 199, 175, 152];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => scale(a, 1 / (norm(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const DEG = 180 / Math.PI;

/**
 * Quita la rotación de la cabeza (yaw, pitch, roll) usando un sistema de ejes
 * propio de la cara: X = derecha→izquierda del sujeto (media de los pares
 * simétricos), Y = frente→mentón ortogonalizado. Devuelve puntos 2D frontales.
 * @param {number[][]} p3 puntos [x, y, z] en píxeles (y hacia abajo)
 */
export function frontalize(p3) {
  let ex = [0, 0, 0];
  for (const [r, l] of PAIRS) ex = [ex[0] + p3[l][0] - p3[r][0], ex[1] + p3[l][1] - p3[r][1], ex[2] + p3[l][2] - p3[r][2]];
  ex = unit(ex);
  let down = sub(p3[LM.menton], p3[LM.top]);
  down = unit(sub(down, scale(ex, dot(down, ex))));
  const ez = cross(ex, down);
  const c = p3[LM.nasion];
  const pts = p3.map((p) => {
    const v = sub(p, c);
    return { x: dot(v, ex), y: dot(v, down), z: dot(v, ez) };
  });
  const pose = {
    yaw: Math.atan2(ex[2], ex[0]) * DEG,
    roll: Math.atan2(ex[1], ex[0]) * DEG,
    pitch: Math.atan2(down[2], down[1]) * DEG,
  };
  return { pts, pose };
}

const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Distancia con signo de p a la recta a→b: positiva hacia fuera de la cara (lejos de c). */
function bulge(p, a, b, c) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  const dp = ((p.x - a.x) * dy - (p.y - a.y) * dx) / L;
  const dc = ((c.x - a.x) * dy - (c.y - a.y) * dx) / L;
  return Math.sign(dc) === Math.sign(dp) ? -Math.abs(dp) : Math.abs(dp);
}
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Ángulo (grados) de la línea medial→lateral; positivo si el extremo lateral está más alto. */
function tilt(inner, outer) {
  return Math.atan2(inner.y - outer.y, Math.abs(outer.x - inner.x)) * DEG;
}

function angleAt(v, a, b) {
  const ax = a.x - v.x, ay = a.y - v.y, bx = b.x - v.x, by = b.y - v.y;
  const c = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
  return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
}

/** Simetría: refleja cada par sobre la línea media ajustada (x = a + b·y). 100 = perfecta. */
export function symmetryScore(pts) {
  // Ajuste por mínimos cuadrados de la línea media.
  const ms = MIDLINE.map((i) => pts[i]);
  const n = ms.length;
  const my = ms.reduce((s, p) => s + p.y, 0) / n;
  const mx = ms.reduce((s, p) => s + p.x, 0) / n;
  let num = 0, den = 0;
  for (const p of ms) { num += (p.y - my) * (p.x - mx); den += (p.y - my) ** 2; }
  const b = den ? num / den : 0;
  const a = mx - b * my;
  const width = Math.abs(pts[LM.zygL].x - pts[LM.zygR].x) || 1;
  let err = 0;
  for (const [r, l] of PAIRS) {
    const R = pts[r], L = pts[l];
    const midR = a + b * R.y, midL = a + b * L.y;
    const dxErr = Math.abs((L.x - midL) - (midR - R.x));
    const dyErr = Math.abs(L.y - R.y);
    err += Math.hypot(dxErr, dyErr) / width;
  }
  err /= PAIRS.length;
  // err≈0.01 → ~97 ; err≈0.05 → ~85
  return Math.max(0, 100 - err * 300);
}

/**
 * Indicadores de deformidad/asimetría local (no puntuados como medidas):
 *  dyst  – ojos a distinta altura (distopía orbitaria), / IPD
 *  chinDev, noseDev, mouthDev – desviación lateral respecto a la línea media superior, / anchura
 *  mouthCant – inclinación de la boca respecto a la línea de los ojos (grados; parálisis facial)
 *  strabH, strabV – desalineación de los iris (estrabismo); la mirada conjugada se anula
 *  ptosis – diferencia relativa de apertura entre ojos (párpado caído)
 *  chinProj – retrusión del mentón en profundidad (z mentón − z labio inferior) / IPD
 */
export function deformityFeatures(pts) {
  const P = (i) => pts[i];
  const up = [10, 151, 9, 8, 168, 6, 197].map(P);
  const my = up.reduce((s, p) => s + p.y, 0) / up.length, mx = up.reduce((s, p) => s + p.x, 0) / up.length;
  let num = 0, den = 0;
  for (const p of up) { num += (p.y - my) * (p.x - mx); den += (p.y - my) ** 2; }
  const b = den ? num / den : 0;
  const midX = (y) => mx + b * (y - my);
  const bizyg = Math.abs(P(LM.zygL).x - P(LM.zygR).x) || 1;
  const irisR = P(LM.irisR), irisL = P(LM.irisL);
  const ipd = d(irisR, irisL) || 1;
  const cen = (ids) => ({ x: ids.reduce((s, i) => s + P(i).x, 0) / ids.length, y: ids.reduce((s, i) => s + P(i).y, 0) / ids.length });
  const cR = cen([33, 133, 159, 145, 160, 144, 158, 153]), cL = cen([263, 362, 386, 374, 387, 373, 385, 380]);
  const wR = d(P(33), P(133)), wL = d(P(263), P(362));
  const frac = (iris, inner, outer) => (iris.x - inner.x) / ((outer.x - inner.x) || 1);
  const apR = (d(P(159), P(145)) + d(P(158), P(153)) + d(P(160), P(144))) / 3 / wR;
  const apL = (d(P(386), P(374)) + d(P(385), P(380)) + d(P(387), P(373))) / 3 / wL;
  const ang = (a, c) => Math.atan2(c.y - a.y, c.x - a.x) * DEG;
  const stom = mid(P(13), P(14));
  return {
    dyst: (cR.y - cL.y) / ipd,
    chinDev: (P(152).x - midX(P(152).y)) / bizyg,
    noseDev: (P(1).x - midX(P(1).y)) / bizyg,
    mouthDev: (stom.x - midX(stom.y)) / bizyg,
    mouthCant: ang(P(61), P(291)) - ang(P(33), P(263)),
    strabH: frac(irisR, P(133), P(33)) + frac(irisL, P(362), P(263)) - 1,
    strabV: (irisR.y - cR.y) / wR - (irisL.y - cL.y) / wL,
    ptosis: (apR - apL) / (((apR + apL) / 2) || 1),
    apMin: Math.min(apR, apL),
    chinProj: ((P(199).z ?? 0) - (P(17).z ?? 0)) / ipd,
  };
}

/**
 * Calcula todas las medidas a partir de puntos frontalizados.
 * Devuelve un objeto {id: valor}. Las unidades se anulan (son ratios o grados).
 */
export function computeMetrics(pts) {
  const P = (i) => pts[i];
  const irisR = P(LM.irisR), irisL = P(LM.irisL);
  const ipd = d(irisR, irisL);
  const bizyg = Math.abs(P(LM.zygL).x - P(LM.zygR).x);
  const bigonial = Math.abs(P(LM.gonL).x - P(LM.gonR).x);
  const eyeWR = d(P(LM.eyeROuter), P(LM.eyeRInner));
  const eyeWL = d(P(LM.eyeLOuter), P(LM.eyeLInner));
  const eyeW = (eyeWR + eyeWL) / 2;
  const icd = d(P(LM.eyeRInner), P(LM.eyeLInner));
  const pupilY = (irisR.y + irisL.y) / 2;
  const browLowY = (P(LM.browRLowMid).y + P(LM.browLLowMid).y + P(LM.browRLowMid2).y + P(LM.browLLowMid2).y) / 4;
  const stomion = mid(P(LM.upperLipIn), P(LM.lowerLipIn));
  const yTop = P(LM.top).y, yGlab = P(LM.glabella).y, ySub = P(LM.subnasale).y;
  const yLip = P(LM.upperLipTop).y, yLow = P(LM.lowerLipBottom).y, yMen = P(LM.menton).y;
  const midThird = ySub - yGlab;
  const lowerThird = yMen - ySub;
  const noseW = d(P(LM.alarR), P(LM.alarL));
  const mouthW = d(P(LM.mouthR), P(LM.mouthL));
  const foreheadW = d(P(LM.foreheadR), P(LM.foreheadL));

  // Radio del iris (media de ambos ojos) para el scleral show.
  const irisRad = (d(P(LM.irisRSide1), P(LM.irisRSide2)) + d(P(LM.irisLSide1), P(LM.irisLSide2))) / 4;
  const sclR = (P(LM.eyeRBottom).y - (irisR.y + irisRad)) / (2 * irisRad);
  const sclL = (P(LM.eyeLBottom).y - (irisL.y + irisRad)) / (2 * irisRad);

  const canthalR = tilt(P(LM.eyeRInner), P(LM.eyeROuter));
  const canthalL = tilt(P(LM.eyeLInner), P(LM.eyeLOuter));
  const browTiltR = tilt(P(LM.browRInnerUp), P(LM.browROuterUp));
  const browTiltL = tilt(P(LM.browLInnerUp), P(LM.browLOuterUp));

  const eyeTopY = (P(LM.eyeRTop).y + P(LM.eyeLTop).y) / 2;
  const browR = { x: (P(LM.browRLowMid).x + P(LM.browRLowMid2).x) / 2, y: (P(LM.browRLowMid).y + P(LM.browRLowMid2).y) / 2 };

  return {
    canthalTilt: (canthalR + canthalL) / 2,
    eyeAspect: (d(P(LM.eyeRTop), P(LM.eyeRBottom)) / eyeWR + d(P(LM.eyeLTop), P(LM.eyeLBottom)) / eyeWL) / 2,
    esr: ipd / bizyg,
    icdRatio: icd / eyeW,
    scleralShow: Math.max(sclR, sclL),
    midfaceRatio: ipd / (yLip - pupilY),
    fwhr: bizyg / (yLip - browLowY),
    cheekbones: bizyg / ((foreheadW + bigonial) / 2),
    facialIndex: (yMen - P(LM.nasion).y) / bizyg,
    noseIcd: noseW / icd,
    noseFace: noseW / bizyg,
    mouthNose: mouthW / noseW,
    thirds: lowerThird / midThird,
    foreheadRatio: (yGlab - yTop) / midThird,
    lowerSplit: (yMen - stomion.y) / (stomion.y - ySub),
    chinPhiltrum: (yMen - yLow) / (yLip - ySub),
    lipRatio: (yLow - P(LM.lowerLipIn).y) / Math.max(1e-6, P(LM.upperLipIn).y - yLip),
    jawRatio: bigonial / bizyg,
    chinAngle: angleAt(P(LM.menton), P(LM.gonR), P(LM.gonL)),
    browEye: (eyeTopY - browLowY) / eyeW,
    browTilt: (browTiltR + browTiltL) / 2,
    fifths: bizyg / eyeW,
    symmetry: symmetryScore(pts),
    // auxiliares (no puntuadas): abombamiento de mejillas y papada/mandíbula (grasa facial)
    _cheekBulge: (bulge(P(132), P(LM.zygR), P(LM.gonR), P(LM.noseTip)) + bulge(P(58), P(LM.zygR), P(LM.gonR), P(LM.noseTip))
      + bulge(P(361), P(LM.zygL), P(LM.gonL), P(LM.noseTip)) + bulge(P(288), P(LM.zygL), P(LM.gonL), P(LM.noseTip))) / 4 / bizyg,
    _jowlBulge: (bulge(P(150), P(LM.gonR), P(LM.menton), P(LM.noseTip)) + bulge(P(149), P(LM.gonR), P(LM.menton), P(LM.noseTip))
      + bulge(P(379), P(LM.gonL), P(LM.menton), P(LM.noseTip)) + bulge(P(378), P(LM.gonL), P(LM.menton), P(LM.noseTip))) / 4 / bizyg,
    _browRight: browR,
    _def: deformityFeatures(pts),
  };
}
