// Cámara frontal con comprobaciones en vivo: una sola cara, de frente y un parpadeo (para que no
// sirva enseñar una foto). Nada se graba ni se envía: la foto se queda en el móvil.
import { getLandmarker } from '../src/detector.js';
import { frontalize } from '../src/geometry.js';
import { BASE } from './analyze.js';

// Un solo modelo para la cámara y para el análisis: en iPhone, cargar dos copias de
// MediaPipe a la vez agota la memoria de Safari y la página se recarga sin analizar.
const getVideoLandmarker = () => getLandmarker(BASE);

// Apertura de un ojo (alto / ancho) a partir de la malla: sirve de respaldo al parpadeo
// cuando los blendshapes vienen flojos (pasa en algunos iPhone).
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const openness = (p) => (dist(p[159], p[145]) / dist(p[33], p[133]) + dist(p[386], p[374]) / dist(p[362], p[263])) / 2;

/**
 * Abre la cámara en <video> y llama a onState({faces, front, blink, ready}) unas 8 veces por segundo.
 * @returns {Promise<{snap:()=>HTMLCanvasElement, stop:()=>void}>}
 */
export async function openCamera(video, onState) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
  video.srcObject = stream;
  video.setAttribute('playsinline', ''); video.muted = true;
  await video.play();
  const lm = await getVideoLandmarker();
  let stop = false, blinked = false, closed = false, last = -1, timer = 0, maxOpen = 0, busy = false;
  const st = { faces: 0, front: false, blink: false, ready: false, big: false };
  const tick = () => {
    if (stop) return;
    const now = performance.now();
    if (video.readyState >= 2 && !busy && now - last > 140) {
      busy = true;
      last = now;
      const W = video.videoWidth, H = video.videoHeight;
      let res = {};
      try { res = lm.detect(video); } catch (e) { console.warn(e); }
      const faces = res.faceLandmarks || [];
      st.faces = faces.length;
      if (faces.length === 1) {
        const p3 = faces[0].map((p) => [p.x * W, p.y * H, p.z * W]);
        const { pose } = frontalize(p3);
        let x0 = Infinity, x1 = -Infinity;
        for (const p of p3) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; }
        st.big = (x1 - x0) / W > 0.28;
        st.front = Math.abs(pose.yaw) < 10 && Math.abs(pose.pitch - 10) < 14 && Math.abs(pose.roll) < 10;
        const g = {};
        for (const c of res.faceBlendshapes?.[0]?.categories || []) g[c.categoryName] = c.score;
        const b = ((g.eyeBlinkLeft || 0) + (g.eyeBlinkRight || 0)) / 2;
        const o = openness(p3);
        maxOpen = Math.max(maxOpen * 0.995, o);
        const shut = b > 0.45 || (maxOpen > 0 && o < maxOpen * 0.55);
        const open = b < 0.3 && o > maxOpen * 0.75;
        if (shut) closed = true;
        if (closed && open) blinked = true;
        st.eyesOpen = open;
      } else { st.front = false; st.big = false; }
      st.blink = blinked;
      st.ready = st.faces === 1 && st.front && st.big && st.blink && st.eyesOpen;
      onState({ ...st });
      busy = false;
    }
    timer = requestAnimationFrame(tick);
  };
  timer = requestAnimationFrame(tick);
  return {
    snap() {
      const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      return c;
    },
    stop() { stop = true; cancelAnimationFrame(timer); for (const t of stream.getTracks()) t.stop(); video.srcObject = null; },
  };
}
export const warmCamera = () => getVideoLandmarker().catch(() => null);
