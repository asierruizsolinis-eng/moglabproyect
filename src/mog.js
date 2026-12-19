// Mog battle: compara dos caras zona a zona.
import { REGIONS } from './scoring.js';

export const MOG_EVEN = 0.3;  // diferencia PSL por debajo de la cual nadie moggea
export const MOG_HARD = 1.2;  // a partir de aquí, mog total

/**
 * @param {{result:object}} a
 * @param {{result:object}} b
 */
export function mogBattle(a, b) {
  const zones = REGIONS.map((key) => {
    const sa = a.result.regions[key].score, sb = b.result.regions[key].score;
    return { key, a: sa, b: sb, winner: Math.abs(sa - sb) < 0.25 ? null : sa > sb ? 'a' : 'b' };
  });
  const ha = a.result.hair?.score, hb = b.result.hair?.score;
  if (ha != null && hb != null) zones.push({ key: 'hair', a: ha, b: hb, winner: Math.abs(ha - hb) < 0.5 ? null : ha > hb ? 'a' : 'b' });
  const diff = Math.round((a.result.psl - b.result.psl) * 10) / 10;
  const level = Math.abs(diff) < MOG_EVEN ? 'even' : Math.abs(diff) >= MOG_HARD ? 'hard' : 'mog';
  return {
    zones, diff: Math.abs(diff), level,
    winner: level === 'even' ? null : diff > 0 ? 'a' : 'b',
    winsA: zones.filter((z) => z.winner === 'a').length,
    winsB: zones.filter((z) => z.winner === 'b').length,
  };
}

/** Índices de caras ordenados de mayor a menor PSL. */
export function ranking(faces) {
  return faces.map((f, i) => i).sort((i, j) => faces[j].result.psl - faces[i].result.psl);
}
