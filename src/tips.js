// Consejos de looksmaxxing según los puntos débiles detectados.

// Medida → grupo de consejo.
const METRIC_TIP = {
  canthalTilt: 'eyes', eyeAspect: 'eyes', scleralShow: 'eyes', esr: 'eyes', icdRatio: 'eyes',
  browEye: 'brows', browTilt: 'brows',
  foreheadRatio: 'forehead',
  midfaceRatio: 'midface', facialIndex: 'midface',
  fwhr: 'cheeks', cheekbones: 'cheeks',
  noseIcd: 'nose', noseFace: 'nose', mouthNose: 'nose',
  thirds: 'chin', lowerSplit: 'chin', chinPhiltrum: 'chin',
  jawRatio: 'jaw', chinAngle: 'jaw',
  lipRatio: 'lips',
  symmetry: 'symmetry', fifths: 'symmetry',
};
// Grupo → zona (para el título del consejo).
export const TIP_REGION = {
  hair: 'hair', eyes: 'eyes', brows: 'upper', forehead: 'upper', midface: 'mid', cheeks: 'mid',
  nose: 'nose', chin: 'lower', jaw: 'lower', lips: 'lower', symmetry: 'harmony', age: 'age', deform: 'deform', bodyfat: 'fat',
};
// Grupos sin opción quirúrgica destacada.
const GENERAL = ['bodyfat', 'skin', 'grooming', 'sleep'];

/**
 * @param {ReturnType<import('./scoring.js').scoreFace>} result
 * @returns {{key:string, hard:boolean, region:string|null}[]} de más a menos prioritario
 */
export function getTips(result, max = 5) {
  const loss = new Map();
  for (const it of result.items) {
    if (!it.reliable || it.score >= 7.5) continue;
    const k = METRIC_TIP[it.id];
    loss.set(k, (loss.get(k) || 0) + (10 - it.score) * it.w);
  }
  const keys = [...loss.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const hairBad = result.hair && ['bald', 'balding', 'receding', 'high'].includes(result.hair.status);
  if (result.deformity && ['mod', 'severe'].includes(result.deformity.level)) keys.unshift('deform');
  if (result.age && result.age.penalty > 0) keys.unshift('age');
  if (hairBad) keys.unshift('hair');
  const fatHigh = result.fat && ['high', 'mod'].includes(result.fat.level);
  const picked = keys.slice(0, max - 1);
  // La grasa corporal va primero si la cara está hinchada o fallan mandíbula, pómulos u ojos.
  const fatHelps = fatHigh || picked.some((k) => ['jaw', 'cheeks', 'eyes', 'chin'].includes(k));
  const general = fatHelps ? 'bodyfat' : GENERAL[(Math.round(result.psl * 10)) % 3 + 1];
  const tips = picked.map((key) => ({ key, hard: true, region: TIP_REGION[key] }));
  tips.splice(fatHigh ? 0 : Math.min(hairBad ? 1 : 0, tips.length), 0, { key: general, hard: false, region: fatHigh ? 'fat' : null });
  if (tips.length < 3) for (const g of GENERAL) if (!tips.some((t) => t.key === g) && tips.length < 3) tips.push({ key: g, hard: false, region: null });
  return tips.slice(0, max);
}
