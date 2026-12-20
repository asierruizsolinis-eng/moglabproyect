// Cámara frontal con comprobaciones en vivo: una sola cara, de frente y un parpadeo (para que no
// sirva enseñar una foto). Nada se graba ni se envía: la foto se queda en el móvil.
import { FaceLandmarker, FilesetResolver } from '../lib/vision_bundle.mjs';
import { frontalize } from '../src/geometry.js';
import { BASE } from './analyze.js';

let videoLm = null;
function getVideoLandmarker() {
  if (!videoLm) {
    videoLm = (async () => {
      const fs = await FilesetResolver.forVisionTasks(BASE + 'lib/wasm');
      return FaceLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: BASE + 'models/face_landmarker.task', delegate: 'CPU' },
        runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true,
      });
    })();
    videoLm.catch(() => { videoLm = null; });
  }
  return videoLm;
}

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
  let stop = false, blinked = false, closed = false, last = -1, timer = 0;
  const st = { faces: 0, front: false, blink: false, ready: false, big: false };
  const tick = () => {
    if (stop) return;
    const now = performance.now();
    if (video.readyState >= 2 && now - last > 110) {
      last = now;
      const W = video.videoWidth, H = video.videoHeight;
      const res = lm.detectForVideo(video, now);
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
        if (b > 0.5) closed = true;
        if (closed && b < 0.25) blinked = true;
        st.eyesOpen = b < 0.3;
      } else { st.front = false; st.big = false; }
      st.blink = blinked;
      st.ready = st.faces === 1 && st.front && st.big && st.blink && st.eyesOpen;
      onState({ ...st });
    }
    timer = requestAnimationFrame(tick);
  };
  timer = requestAnimationFrame(tick);
  return {
    snap() {
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      return c;
    },
    stop() { stop = true; cancelAnimationFrame(timer); for (const t of stream.getTracks()) t.stop(); video.srcObject = null; },
  };
}
export const warmCamera = () => getVideoLandmarker().catch(() => null);
