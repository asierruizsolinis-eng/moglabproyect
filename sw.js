// MogLab 1.3.1: caché sin conexión (generado por tools/web/build.mjs)
const CACHE = 'moglab-1.3.1';
const ASSETS = ["./","apple-touch-icon.png","icon-192.png","icon-512.png","icons/icon128.png","icons/icon16.png","icons/icon32.png","icons/icon48.png","index.html","lib/face-api.esm.js","lib/vision_bundle.mjs","lib/wasm/vision_wasm_internal.js","lib/wasm/vision_wasm_internal.wasm","manifest.webmanifest","models/age_gender/age_gender_model-weights_manifest.json","models/age_gender/age_gender_model.bin","models/face_landmarker.task","popup.css?v=1.3.1","popup.js?v=1.3.1","src/ads.js","src/agegender.js","src/detector.js","src/extras.js","src/geometry.js","src/hair.js","src/i18n-extra.js","src/i18n-extra2.js","src/i18n-extra3.js","src/i18n-extra4.js","src/i18n.js","src/mog.js","src/scoring.js","src/tips.js"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then((r) => r || fetch(e.request)));
});
