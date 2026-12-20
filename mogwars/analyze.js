// Análisis del selfie con el mismo motor que MogLab (todo en el móvil).
import { detectFaces, getLandmarker } from '../src/detector.js';
import { computeMetrics } from '../src/geometry.js';
import { scoreFace } from '../src/scoring.js';
import { analyzeHair } from '../src/hair.js';
import { estimateAgeGender, loadAgeGender } from '../src/agegender.js';
import { normalizeFace, packFace } from './face-norm.js';
import { REGIONS6 } from './game.js';

export const BASE = new URL('../', import.meta.url).href;
export const preload = () => Promise.all([getLandmarker(BASE), loadAgeGender(BASE).catch(() => null)]);

function sampler(canvas) {
  const W = canvas.width, H = canvas.height;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  return (x, y) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    const i = (y * W + x) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  };
}

/**
 * @param {HTMLCanvasElement} canvas selfie
 * @returns {Promise<{error?:string, face?:object}>}
 */
export async function analyzeSelfie(canvas, onProgress) {
  await preload();
  const faces = await detectFaces(canvas, BASE, onProgress);
  if (!faces.length) return { error: 'noface' };
  const big = faces.filter((f) => f.box.w > faces[0].box.w * 0.45 || f.box.w > canvas.width * 0.12);
  if (big.length > 1) return { error: 'many' };
  const f = faces.sort((a, b) => b.box.w - a.box.w)[0];
  if (Math.abs(f.pose.yaw) > 14 || Math.abs(f.pose.pitch - 10) > 18 || Math.abs(f.pose.roll) > 14) return { error: 'front' };
  const metrics = computeMetrics(f.pts);
  const hair = analyzeHair(sampler(canvas), f.p3);
  const ag = await estimateAgeGender(canvas, f.box, BASE).catch(() => null);
  const sex = ag?.sex || 'm';
  const score = (s) => scoreFace(metrics, s, f.pose, f.box.w, f.expression, hair, ag?.age);
  // A la cara media solo se suman gestos neutros (boca cerrada, sin gran sonrisa): si no, la media
  // del país saldría con la boca abierta. La nota sí cuenta siempre (MogLab ya corrige el gesto).
  const e = f.expression || {};
  const neutral = (e.jawOpen ?? 0) < 0.15 && (e.smile ?? 0) < 0.5;
  return { face: { f, metrics, hair, ag, sex, score, result: score(sex), shape: neutral ? packFace(normalizeFace(f.p3)) : null } };
}

/** Las 6 notas por zona (0–10) en el orden de REGIONS6. */
export const regionScores = (result) => REGIONS6.map((r) => Math.round(result.regions[r].score * 10) / 10);
