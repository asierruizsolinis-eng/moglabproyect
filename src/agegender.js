// Edad y sexo estimados con la red age-gender de face-api (tfjs, todo local).
import * as faceapi from '../lib/face-api.esm.js';

let ready = null;
export function loadAgeGender(base) {
  if (!ready) {
    ready = (async () => {
      await faceapi.tf.ready();
      // Se cargan los pesos a mano: loadFromUri de face-api rompe las URL chrome-extension://.
      const dir = base + 'models/age_gender/';
      const manifest = await (await fetch(dir + 'age_gender_model-weights_manifest.json')).json();
      const specs = [], buffers = [];
      for (const group of manifest) {
        specs.push(...group.weights);
        for (const file of group.paths) buffers.push(await (await fetch(dir + file)).arrayBuffer());
      }
      const total = buffers.reduce((n, b) => n + b.byteLength, 0);
      const all = new Uint8Array(total);
      let off = 0;
      for (const b of buffers) { all.set(new Uint8Array(b), off); off += b.byteLength; }
      await faceapi.nets.ageGenderNet.loadFromWeightMap(faceapi.tf.io.decodeWeights(all.buffer, specs));
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

/** Recorte cuadrado de la cara (112 px) a partir de la caja de la malla. */
function crop(source, box) {
  const s = Math.max(box.w, box.h) * 1.15, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const c = document.createElement('canvas');
  c.width = c.height = 112;
  c.getContext('2d').drawImage(source, cx - s / 2, cy - s / 2, s, s, 0, 0, 112, 112);
  return c;
}

/**
 * @returns {Promise<{age:number, sex:'m'|'f', sexProb:number}|null>}
 */
export async function estimateAgeGender(source, box, base) {
  try {
    await loadAgeGender(base);
    const c = crop(source, box);
    // Media con la imagen reflejada: más estable.
    const m = document.createElement('canvas'); m.width = m.height = 112;
    const g = m.getContext('2d'); g.translate(112, 0); g.scale(-1, 1); g.drawImage(c, 0, 0);
    const [a, b] = [await faceapi.nets.ageGenderNet.predictAgeAndGender(c), await faceapi.nets.ageGenderNet.predictAgeAndGender(m)];
    const pf = ((a.gender === 'female' ? a.genderProbability : 1 - a.genderProbability) + (b.gender === 'female' ? b.genderProbability : 1 - b.genderProbability)) / 2;
    return { age: (a.age + b.age) / 2, sex: pf >= 0.5 ? 'f' : 'm', sexProb: pf >= 0.5 ? pf : 1 - pf };
  } catch (e) {
    console.warn('age/gender', e);
    return null;
  }
}
