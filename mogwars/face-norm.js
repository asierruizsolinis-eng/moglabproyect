// Normaliza una malla facial de 478 puntos: quita la rotación de la cabeza, centra en el nasion
// y escala por la distancia entre los rabillos externos de los ojos. Devuelve Float32Array(478*3).
// Es lo único de la cara que se envía (y solo para sumarlo a la media del país): no permite
// reconstruir la foto.
import { frontalize } from '../src/geometry.js';

const EYE_R = 33, EYE_L = 263;

export function normalizeFace(p3) {
  const { pts } = frontalize(p3);
  const s = Math.hypot(pts[EYE_L].x - pts[EYE_R].x, pts[EYE_L].y - pts[EYE_R].y, pts[EYE_L].z - pts[EYE_R].z) || 1;
  const out = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => { out[i * 3] = p.x / s; out[i * 3 + 1] = p.y / s; out[i * 3 + 2] = p.z / s; });
  return out;
}

/** Redondea a 3 decimales para enviar menos datos. */
export const packFace = (f) => Array.from(f, (v) => Math.round(v * 1000) / 1000);
