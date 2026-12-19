// Detección de caras y malla 3D con MediaPipe Face Landmarker (todo local).
import { FaceLandmarker, FilesetResolver } from '../lib/vision_bundle.mjs';
import { frontalize } from './geometry.js';

let landmarkerPromise = null;

/** @param {string} base URL base de la extensión (termina en '/') */
export function getLandmarker(base) {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(base + 'lib/wasm');
      return FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: base + 'models/face_landmarker.task', delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 12,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
        outputFacialTransformationMatrixes: false,
        outputFaceBlendshapes: true,
      });
    })();
    landmarkerPromise.catch(() => { landmarkerPromise = null; });
  }
  return landmarkerPromise;
}

const MIN_FACE_PX = 48;

/** Resume los blendshapes en los gestos que alteran las medidas. */
function expressionOf(bs) {
  const g = {};
  for (const c of bs?.categories || []) g[c.categoryName] = c.score;
  const avg = (a, b) => ((g[a] || 0) + (g[b] || 0)) / 2;
  return {
    smile: avg('mouthSmileLeft', 'mouthSmileRight'),
    jawOpen: g.jawOpen || 0,
    squint: avg('eyeSquintLeft', 'eyeSquintRight'),
    blink: avg('eyeBlinkLeft', 'eyeBlinkRight'),
    browRaise: Math.max(g.browInnerUp || 0, avg('browOuterUpLeft', 'browOuterUpRight')),
  };
}

function boxOf(p3) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p3) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function overlaps(a, b) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  return inter / Math.min(a.w * a.h, b.w * b.h) > 0.35;
}

function detectRegion(lm, source, rx, ry, rw, rh) {
  const c = document.createElement('canvas');
  c.width = rw; c.height = rh;
  c.getContext('2d').drawImage(source, rx, ry, rw, rh, 0, 0, rw, rh);
  const res = lm.detect(c);
  return (res.faceLandmarks || []).map((list, k) => ({
    p3: list.map((p) => [p.x * rw + rx, p.y * rh + ry, p.z * rw]),
    expression: expressionOf(res.faceBlendshapes?.[k]),
  }));
}

/**
 * Detecta todas las caras de la imagen (pasada completa + mosaico solapado
 * para caras pequeñas) y devuelve sus puntos frontalizados.
 * @param {HTMLCanvasElement|HTMLImageElement} source
 * @param {string} base
 */
export async function detectFaces(source, base, onProgress = null) {
  const lm = await getLandmarker(base);
  const W = source.width, H = source.height;
  const found = [];
  const add = ({ p3, expression }) => {
    const box = boxOf(p3);
    if (found.some((f) => overlaps(f.box, box))) return;
    found.push({ box, p3, expression });
  };
  detectRegion(lm, source, 0, 0, W, H).forEach(add);
  // Mosaico 2×2 y 3×3 con solape del 30 % para caras pequeñas.
  for (const n of [2, 3]) {
    if (Math.min(W, H) / n < 220) continue;
    const tw = Math.ceil(W / n * 1.3), th = Math.ceil(H / n * 1.3);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = Math.min(W - tw, Math.max(0, Math.round(i * W / n - tw * 0.115)));
      const y = Math.min(H - th, Math.max(0, Math.round(j * H / n - th * 0.115)));
      detectRegion(lm, source, x, y, tw, th).forEach(add);
    }
  }
  const faces = found.filter((f) => f.box.w >= MIN_FACE_PX).sort((a, b) => a.box.x - b.box.x);
  // Refinado: cada cara se vuelve a medir en varios recortes normalizados y se promedian
  // los puntos. Así la nota no depende del tamaño de la captura ni de en qué pasada se encontró.
  const crops = faces.length > 10 ? REFINE.slice(0, 2) : REFINE;
  const out = [];
  for (const [i, f] of faces.entries()) {
    if (onProgress) { onProgress(i + 1, faces.length); await new Promise((r) => setTimeout(r, 0)); }
    const runs = [f];
    // Las caras pequeñas son más ruidosas: más recortes.
    const list = f.box.w < 130 && faces.length <= 10 ? [...crops, ...REFINE_EXTRA] : crops;
    for (const c of list) { const r = refineOnce(lm, source, f.box, c); if (r) runs.push(r); }
    const p3 = f.p3.map((_, i) => [0, 1, 2].map((k) => median(runs.map((r) => r.p3[i][k]))));
    const expression = Object.fromEntries(Object.keys(f.expression).map((k) => [k, median(runs.map((r) => r.expression[k]))]));
    out.push({ box: boxOf(p3), p3, expression, ...frontalize(p3) });
  }
  return out;
}

// Recortes de refinado: [escala respecto a la cara, desplazamiento x, desplazamiento y].
const REFINE = [[1.7, 0, 0], [1.9, 0.04, -0.03], [1.9, -0.04, 0.03], [2.2, 0, 0.02]];
const REFINE_EXTRA = [[1.6, 0.03, 0.03], [1.6, -0.03, -0.03], [2.0, 0.05, 0], [2.0, -0.05, 0]];
const REFINE_PX = 256;

function median(a) {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function refineOnce(lm, source, box, [k, ox, oy]) {
  const side = Math.max(box.w, box.h) * k;
  const cx = box.x + box.w / 2 + ox * side, cy = box.y + box.h / 2 + oy * side;
  const x0 = cx - side / 2, y0 = cy - side / 2;
  const c = document.createElement('canvas');
  c.width = c.height = REFINE_PX;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, REFINE_PX, REFINE_PX);
  g.drawImage(source, x0, y0, side, side, 0, 0, REFINE_PX, REFINE_PX);
  const res = lm.detect(c);
  let best = null, bd = Infinity;
  (res.faceLandmarks || []).forEach((list, j) => {
    const p3 = list.map((p) => [x0 + p.x * side, y0 + p.y * side, p.z * side]);
    const b = boxOf(p3), d = Math.hypot(b.x + b.w / 2 - (box.x + box.w / 2), b.y + b.h / 2 - (box.y + box.h / 2));
    if (d < bd && d < box.w * 0.25) { bd = d; best = { p3, expression: expressionOf(res.faceBlendshapes?.[j]) }; }
  });
  return best;
}
