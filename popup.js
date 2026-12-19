import { LANGS, t as tr, langInfo, guessLang } from './src/i18n.js';
import { detectFaces, getLandmarker } from './src/detector.js';
import { computeMetrics } from './src/geometry.js';
import { scoreFace, TIER_LIST, REGIONS, METRICS } from './src/scoring.js';
import { analyzeHair, faceFrame, COLUMNS } from './src/hair.js';
import { getTips } from './src/tips.js';
import { mogBattle, ranking } from './src/mog.js';
import { estimateAgeGender, loadAgeGender } from './src/agegender.js';
import { ADS_CONFIG, loadAds, pickAd } from './src/ads.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
// Safari expone `browser` (con promesas); Chrome expone `chrome`.
// Fuera de una extensión (versión web para iPhone/Android/PC) no hay ninguna de las dos.
const ext = [globalThis.browser, globalThis.chrome].find((x) => x?.runtime?.id) || null;
const WEB = !ext;
const BASE = WEB ? new URL('./', location.href).href : ext.runtime.getURL('');
const params = new URLSearchParams(location.search);
const TEST_IMAGE = params.get('test');
if (TEST_IMAGE || params.has('page') || WEB) document.body.classList.add('page');
if (WEB) document.body.classList.add('web');
// iPhone/iPad (Safari): la ventana de la extensión ocupa toda la pantalla.
const IS_MOBILE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
if (IS_MOBILE) document.body.classList.add('mobile');

const TIER_COLORS = { t1: '#f43f5e', t2: '#fb923c', t3: '#facc15', t4: '#a3e635', t5: '#34d399', t6: '#22d3ee', t7: '#a78bfa' };
const VERDICT_COLORS = { ideal: '#34d399', good: '#a3e635', average: '#fbbf24', weak: '#f87171' };
const TIER_RANGES = ['< 2.5', '2.5–3.4', '3.5–4.4', '4.5–5.4', '5.5–6.4', '6.5–7.4', '7.5+'];

const state = { lang: 'en', sex: 'm', image: null, faces: [], sel: 0, detailOpen: false, mesh: false, view: 'face', battle: [0, 1] };
const t = (k, v) => tr(state.lang, k, v);

// ---------- utilidades ----------
function show(id) {
  $$('.screen').forEach((s) => { s.hidden = s.id !== id; });
  window.scrollTo(0, 0);
}
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
function icon(id, cls = 'ic') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls);
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#' + id);
  s.append(u);
  return s;
}
function num(v, digits = 2) {
  return new Intl.NumberFormat(state.lang === 'ar' || state.lang === 'ur' ? state.lang + '-u-nu-latn' : state.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}
function fmtValue(v, fmt, id) {
  if (fmt === 'deg') return num(v, 1) + '°';
  if (fmt === 'pct') return num(v, 1) + '%';
  return num(v, id === 'esr' || id === 'noseFace' ? 3 : 2);
}
const LS_KEY = 'moglab';
const lsAll = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; } };
const storage = WEB ? {
  async get(keys) { const all = lsAll(); return Object.fromEntries([].concat(keys).filter((k) => k in all).map((k) => [k, all[k]])); },
  async set(obj) { try { localStorage.setItem(LS_KEY, JSON.stringify({ ...lsAll(), ...obj })); } catch { /* sin almacenamiento */ } },
} : {
  async get(keys) { try { return await ext.storage.local.get(keys); } catch { return {}; } },
  async set(obj) { try { await ext.storage.local.set(obj); } catch { /* sin almacenamiento */ } },
};

// ---------- idioma ----------
function applyI18n() {
  const info = langInfo(state.lang);
  document.documentElement.lang = info.code;
  document.documentElement.dir = info.dir;
  $$('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  $$('.lang-code').forEach((n) => { n.textContent = info.code; });
  renderLegend();
}

function renderLangGrid() {
  const grid = $('#lang-grid');
  grid.replaceChildren(...LANGS.map((l) => el('button', {
    class: 'lang-opt' + (l.code === state.lang ? ' sel' : ''), dir: l.dir, 'data-code': l.code,
    onclick: () => { state.lang = l.code; applyI18n(); renderLangGrid(); },
  }, el('span', {}, l.name), el('span', {}, l.code))));
}

function renderLegend() {
  const sex = state.sex;
  const row = el('div', { class: 'legend-row' }, TIER_LIST.map((tier, i) => el('div', { class: 'legend-cell' },
    el('i', { style: `background:${TIER_COLORS[tier.key]}` }),
    el('b', {}, tier[sex].split(' / ')[0]),
    el('em', {}, TIER_RANGES[i]))));
  $('#legend-scale').replaceChildren(row);
}

// ---------- captura ----------
const RESTRICTED = /^(chrome|chrome-extension|edge|about|view-source|devtools|chrome-search|safari-web-extension|safari-resource|favorites|bookmarks|history):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/;

async function captureFrame(picked) {
  if (picked) return picked;
  if (TEST_IMAGE) return TEST_IMAGE;
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  if (!tab || RESTRICTED.test(tab.url || '')) throw Object.assign(new Error('restricted'), { code: 'restricted' });
  return ext.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
}

const MAX_SIDE = 3000; // fotos de 12 MP del móvil: se reducen para no agotar la memoria
async function loadImage(src) {
  const img = new Image();
  img.src = src;
  try { await img.decode(); } catch { throw Object.assign(new Error('image'), { code: 'image' }); }
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** Lector de píxeles de la captura. */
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

/** ¿Fotograma casi negro? (vídeo protegido con DRM) */
function isBlackFrame(canvas) {
  const s = document.createElement('canvas');
  s.width = 32; s.height = 18;
  const g = s.getContext('2d');
  g.drawImage(canvas, 0, 0, 32, 18);
  const d = g.getImageData(0, 0, 32, 18).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
  return sum / (d.length / 4) / 3 < 6;
}

// ---------- análisis ----------
async function start(picked) {
  if (typeof picked !== 'string') picked = null; // desde un clic llega el evento
  show('screen-loading');
  const status = $('#loading-text');
  try {
    status.textContent = t('capturing');
    const modelReady = Promise.all([getLandmarker(BASE), loadAgeGender(BASE).catch(() => null)]); // carga en paralelo
    renderAd($('#ad-loading'), 'loading');
    const src = await captureFrame(picked);
    state.image = await loadImage(src);
    if (picked?.startsWith('blob:')) URL.revokeObjectURL(picked);
    status.textContent = t('loadingModel');
    await modelReady;
    status.textContent = t('analyzing');
    await new Promise((r) => setTimeout(r, 30));
    const faces = await detectFaces(state.image, BASE, (i, n) => { status.textContent = `${t('analyzing')} ${i}/${n}`; });
    const sample = sampler(state.image);
    state.faces = [];
    battleSeen.clear();
    for (const f of faces) {
      await new Promise((r) => setTimeout(r, 0));
      const metrics = computeMetrics(f.pts);
      const hair = analyzeHair(sample, f.p3);
      const ag = await estimateAgeGender(state.image, f.box, BASE);
      const sex = ag?.sex || state.sex;
      state.faces.push({ ...f, metrics, hair, ag, sex, result: scoreFace(metrics, sex, f.pose, f.box.w, f.expression, hair, ag?.age) });
    }
    state.sel = 0;
    state.view = 'face';
    const rk = ranking(state.faces);
    state.battle = [rk[0], rk[1] ?? 0];
    state.detailOpen = false;
    if (!state.faces.length) {
      const black = isBlackFrame(state.image);
      if (WEB) return showError(t('noFaces'), t('noFacesHint'), true);
      return showError(black ? t('captureError') : t('noFaces'), black ? t('restricted') : t('noFacesHint'), !black);
    }
    renderResults();
  } catch (e) {
    console.error(e);
    if (e.code === 'image') return showError(t('imageError'), '', false);
    const restricted = e.code === 'restricted' || /cannot be captured|Cannot access|permission/i.test(e.message || '');
    showError(t('captureError'), restricted ? t('restricted') : (e.message || ''), false);
  }
}

function showError(title, text, withShot) {
  $('#error-title').textContent = title;
  $('#error-text').textContent = text;
  const c = $('#error-shot');
  c.hidden = !(withShot && state.image);
  if (!c.hidden) {
    const w = 360, h = Math.round(state.image.height * w / state.image.width);
    c.width = w * 2; c.height = h * 2; c.style.width = w + 'px';
    c.getContext('2d').drawImage(state.image, 0, 0, c.width, c.height);
  }
  show('screen-error');
}

// ---------- resultados ----------
function renderResults() {
  $('#faces-count').textContent = t('facesFound', { n: state.faces.length });
  drawShot();
  renderTabs();
  if (state.view === 'battle') renderBattle(); else renderFace();
  show('screen-results');
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function drawShot() {
  const c = $('#shot'), img = state.image;
  const W = 776, H = Math.round(img.height * W / img.width);
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  g.fillStyle = 'rgba(5,6,12,.35)';
  g.fillRect(0, 0, W, H);
  const k = W / img.width;
  state.faces.forEach((f, i) => {
    const { x, y, w, h } = f.box;
    const bx = x * k, by = y * k, bw = w * k, bh = h * k;
    g.save();
    roundRect(g, bx, by, bw, bh, Math.min(14, bw / 6));
    g.clip();
    g.drawImage(img, x, y, w, h, bx, by, bw, bh);
    g.restore();
    const col = TIER_COLORS[f.result.tier.key];
    g.lineWidth = i === state.sel ? 4 : 2.5;
    g.strokeStyle = col;
    g.shadowColor = col; g.shadowBlur = i === state.sel ? 14 : 0;
    roundRect(g, bx, by, bw, bh, Math.min(14, bw / 6));
    g.stroke();
    g.shadowBlur = 0;
    const label = `${i + 1} · ${num(f.result.psl, 1)}`;
    g.font = '700 22px system-ui, sans-serif';
    const tw = g.measureText(label).width + 18;
    const ly = by - 34 < 0 ? by + bh + 4 : by - 34;
    g.fillStyle = col;
    roundRect(g, bx, ly, tw, 30, 9); g.fill();
    g.fillStyle = '#0a0b12';
    g.fillText(label, bx + 9, ly + 22);
  });
  c.onclick = (ev) => {
    const r = c.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * img.width, py = (ev.clientY - r.top) / r.height * img.height;
    const i = state.faces.findIndex((f) => px >= f.box.x && px <= f.box.x + f.box.w && py >= f.box.y - f.box.h * 0.2 && py <= f.box.y + f.box.h);
    if (i >= 0) selectFace(i);
  };
}

function selectFace(i) {
  state.sel = i;
  state.view = 'face';
  drawShot();
  renderTabs();
  renderFace();
}

function drawCrop(canvas, face, size, mesh) {
  const { x, y, w, h } = face.box;
  const s = Math.max(w, h) * 1.3, cx = x + w / 2, cy = y + h / 2;
  const sx = cx - s / 2, sy = cy - s / 2;
  canvas.width = canvas.height = size * 2;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, size * 2, size * 2);
  g.drawImage(state.image, sx, sy, s, s, 0, 0, size * 2, size * 2);
  if (!mesh) return;
  const k = size * 2 / s;
  const P = (i) => [(face.p3[i][0] - sx) * k, (face.p3[i][1] - sy) * k];
  g.fillStyle = 'rgba(34,211,238,.55)';
  for (let i = 0; i < 468; i++) { const [px, py] = P(i); g.fillRect(px - 0.8, py - 0.8, 1.6, 1.6); }
  const line = (a, b, col, wd = 2) => { const [x1, y1] = P(a), [x2, y2] = P(b); g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  line(234, 454, '#a78bfa'); line(172, 397, '#f472b6'); line(172, 152, '#f472b6'); line(397, 152, '#f472b6');
  line(133, 33, '#facc15', 2.5); line(362, 263, '#facc15', 2.5); line(468, 473, '#22d3ee');
  line(9, 2, '#34d399'); line(2, 152, '#fb923c');
  line(64, 294, '#e2e8f0', 1.5); line(61, 291, '#e2e8f0', 1.5);
  // Línea del pelo detectada
  if (face.hair?.profile?.length) {
    const fr = faceFrame(face.p3);
    g.fillStyle = '#f43f5e';
    face.hair.profile.forEach((tv, i) => {
      if (tv == null) return;
      const [hx, hy] = fr.at(COLUMNS[i], tv);
      g.beginPath(); g.arc((hx - sx) * k, (hy - sy) * k, 3, 0, Math.PI * 2); g.fill();
    });
  }
}

function renderTabs() {
  const box = $('#face-tabs');
  box.hidden = state.faces.length < 2;
  const battleBtn = el('button', { class: 'face-tab battle-tab' + (state.view === 'battle' ? ' sel' : ''), onclick: () => { state.view = 'battle'; renderTabs(); renderBattle(); } },
    el('span', { class: 'swords' }, '⚔'), el('div', {}, el('b', {}, t('mogBattle')), el('small', {}, t('mogTitle'))));
  box.replaceChildren(battleBtn, ...state.faces.map((f, i) => {
    const c = el('canvas');
    drawCrop(c, f, 30, false);
    return el('button', { class: 'face-tab' + (i === state.sel && state.view === 'face' ? ' sel' : ''), onclick: () => selectFace(i) },
      c, el('div', {}, el('b', {}, num(f.result.psl, 1)), el('small', {}, `${t('face')} ${i + 1} · ${f.result.tier.name.split(' / ')[0]}`)));
  }));
}

function setSex(sex) {
  const f = state.faces[state.sel];
  f.sex = sex;
  f.result = scoreFace(f.metrics, sex, f.pose, f.box.w, f.expression, f.hair, f.ag?.age);
  drawShot(); renderTabs(); renderFace();
}

function list(items) {
  return items.map((x) => t('m_' + x.id)).join(', ');
}

function renderFace() {
  const f = state.faces[state.sel];
  const r = f.result;
  const tierCol = TIER_COLORS[r.tier.key];

  // Cabecera: cara + nota
  const crop = el('canvas');
  drawCrop(crop, f, 112, state.mesh);
  const meshBtn = el('button', { class: 'mesh-toggle' + (state.mesh ? ' on' : ''), onclick: () => { state.mesh = !state.mesh; renderFace(); } }, t('mesh'));
  const head = el('div', { class: 'card fc-head' },
    el('div', { class: 'fc-crop' }, crop, meshBtn),
    el('div', {},
      el('div', { class: 'psl-tag' }, 'PSL'),
      el('div', { class: 'score-line' }, el('span', { class: 'score-big' }, num(r.psl, 1)), el('span', { class: 'score-max' }, '/ 8')),
      el('div', { class: 'tier-pill', style: `background:${tierCol}22;color:${tierCol}` }, el('i', { style: `background:${tierCol}` }), r.tier.name),
      el('div', { class: 'pct' }, t('better', { p: num(r.percentile, 1) })),
      el('div', { class: 'seg' },
        ['m', 'f'].map((sx) => el('button', { class: f.sex === sx ? 'on' : '', onclick: () => setSex(sx) },
          (sx === 'm' ? '♂ ' + t('male') : '♀ ' + t('female')), f.ag?.sex === sx ? el('i', { class: 'auto-badge' }, t('auto')) : null))),
      f.ag ? el('div', { class: 'sex-det' }, t('sexDetected', { s: t(f.ag.sex === 'm' ? 'male' : 'female'), p: Math.round(f.ag.sexProb * 100) })) : null));

  // Barra de la escala PSL
  // Cada categoría ocupa el mismo ancho en la barra: posición dentro de su tramo.
  const B = [1, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8];
  const v = Math.max(1, Math.min(8, r.psl));
  const seg = Math.min(6, B.findIndex((b, i) => v < B[i + 1]));
  const pos = (seg + (v - B[seg]) / (B[seg + 1] - B[seg])) / 7 * 100;
  const scale = el('div', { class: 'card scale-card' },
    el('div', { class: 'legend-title' }, t('scale')),
    el('div', { class: 'scale-bar' },
      TIER_LIST.map((tier) => el('i', { class: tier.key === r.tier.key ? 'cur' : '', style: `background:${TIER_COLORS[tier.key]};color:${TIER_COLORS[tier.key]}` })),
      el('div', { class: 'scale-marker', style: `left:${pos}%` })),
    el('div', { class: 'scale-labels' }, TIER_LIST.map((tier) => el('span', { class: tier.key === r.tier.key ? 'cur' : '' }, tier[f.sex].split(' / ')[0]))));

  // KPIs
  const kpis = el('div', { class: 'kpis' },
    el('div', { class: 'card kpi' }, el('span', {}, t('harmony')), el('b', {}, num(r.harmony, 1), el('small', {}, ' / 10')), el('div', { class: 'meter' }, el('i', { style: `width:${r.harmony * 10}%` }))),
    el('div', { class: 'card kpi' }, el('span', {}, t('confidence')), el('b', {}, r.confidence + '%'), el('div', { class: 'meter' }, el('i', { style: `width:${r.confidence}%` }))));

  // Avisos
  const warns = [];
  if (Math.abs(f.pose.yaw) > 12 || Math.abs(f.pose.pitch - 10) > 18) warns.push(t('poseWarn', { deg: Math.round(Math.max(Math.abs(f.pose.yaw), Math.abs(f.pose.pitch - 10))) }));
  if (r.expressions.length) warns.push(t('exprWarn', { list: r.expressions.map((e) => t('expr_' + e)).join(', ') }));
  if (f.box.w < 140) warns.push(t('smallWarn'));
  if (r.extraPenalty >= 0.05) {
    const parts = [];
    if (r.age.penalty >= 0.05) parts.push(`${t('age_' + r.age.level)} (${t('years', { n: r.age.age })})`);
    if (r.fat.penalty >= 0.05) parts.push(`${t('r_fat')}: ${t('fat_' + r.fat.level)}`);
    if (r.deformity.penalty >= 0.05) parts.push(r.deformity.reasons.map((x) => t('def_' + x)).join(', '));
    if (parts.length) warns.push(`${parts.join(' · ')} · ${t('penalty', { p: num(r.extraPenalty, 1) })}`);
  }
  if (r.hairPenalty >= 0.05) warns.push(`${t('hair_' + f.hair.status)} · ${t('hairPenalty', { p: num(r.hairPenalty, 1) })}`);
  const warnBox = warns.length ? el('div', { class: 'warns' }, warns.map((w) => el('div', { class: 'warn' }, icon('i-alert'), el('span', {}, w)))) : null;

  // Resumen
  const summary = el('div', { class: 'card summary' },
    el('p', { class: 'lead' }, t(r.tier.key)),
    r.strengths.length ? el('div', { class: 'sw s' }, icon('i-up'), el('span', {}, el('b', {}, t('strengths') + ': '), list(r.strengths))) : null,
    r.weaknesses.length ? el('div', { class: 'sw w' }, icon('i-down'), el('span', {}, el('b', {}, t('weaknesses') + ': '), list(r.weaknesses)))
      : el('div', { class: 'sw s' }, icon('i-up'), el('span', {}, t('summaryBalanced'))));

  // Zonas (visión general)
  const regionsGrid = el('div', { class: 'regions-grid' }, REGIONS.map((rg) => {
    const R = r.regions[rg];
    return el('div', { class: 'card rtile' },
      el('div', { class: 'ring-s', style: `--p:${R.score * 10};--c:${VERDICT_COLORS[R.verdict]}` }, el('b', {}, num(R.score, 1))),
      el('span', {}, t('r_' + rg)));
  }));

  // Línea del pelo (visión general)
  const hairCard = renderFactorsCard(f);
  const adResults = renderAd(el('div'), 'results');

  // Consejos de looksmaxxing
  const tips = renderTips(r);

  // Botón ver más + detalle
  const adDetails = el('div');
  const detail = el('div', { class: 'detail', hidden: !state.detailOpen }, adDetails, REGIONS.map((rg) => renderRegion(r.regions[rg], rg, f.sex)), renderHairDetail(f), renderFactorsDetail(f));
  if (state.detailOpen) renderAd(adDetails, 'details');
  const moreBtn = el('button', {
    class: 'btn btn-ghost more-btn' + (state.detailOpen ? ' open' : ''),
    onclick: () => {
      state.detailOpen = !state.detailOpen;
      detail.hidden = !state.detailOpen;
      moreBtn.classList.toggle('open', state.detailOpen);
      moreBtn.querySelector('span').textContent = state.detailOpen ? t('seeLess') : t('seeMore');
      if (state.detailOpen) { renderAd(adDetails, 'details'); detail.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    },
  }, el('span', {}, state.detailOpen ? t('seeLess') : t('seeMore')), icon('i-chev'));

  $('#face-card').replaceChildren(el('div', { class: 'fc' }, head, scale, kpis, warnBox, summary, adResults, regionsGrid, hairCard, tips, moreBtn, detail));
  if (r.tier.key === 't1' && !f.brutalShown) { f.brutalShown = true; brutalDude(); }
}

const HAIR_VERDICT = { full: 'ideal', high: 'average', receding: 'weak', balding: 'weak', bald: 'weak', unknown: 'average' };

const AGE_VERDICT = { none: 'ideal', slight: 'good', mild: 'average', mod: 'weak', strong: 'weak', unknown: 'average' };
const FAT_VERDICT = { low: 'ideal', normal: 'good', mod: 'average', high: 'weak', unknown: 'average' };
const DEF_VERDICT = { none: 'ideal', mild: 'average', mod: 'weak', severe: 'weak', unknown: 'average' };

/** Tarjeta "Factores extra": pelo, edad, grasa facial y deformidad. */
function renderFactorsCard(f) {
  const r = f.result, h = f.hair || { status: 'unknown' };
  const row = (icon, label, value, verdict, pen) => el('div', { class: 'factor' },
    el('span', { class: 'f-ic', style: `color:${VERDICT_COLORS[verdict]}` }, icon),
    el('span', { class: 'f-label' }, label),
    el('span', { class: 'vpill v-' + verdict }, value),
    pen >= 0.05 ? el('span', { class: 'hair-pen' }, '−' + num(pen, 2).replace(/0$/, '')) : el('span', { class: 'f-zero' }, '0'));
  return el('div', { class: 'card factors' },
    el('div', { class: 'legend-title' }, t('r_factors')),
    row('✂', t('r_hair'), t('hair_' + h.status), HAIR_VERDICT[h.status], r.hairPenalty),
    row('⌛', t('r_age'), r.age.age != null ? `${t('years', { n: r.age.age })} · ${t('age_' + r.age.level)}` : t('age_unknown'), AGE_VERDICT[r.age.level], r.age.penalty),
    row('◍', t('r_fat'), t('fat_' + r.fat.level), FAT_VERDICT[r.fat.level], r.fat.penalty),
    row('⚖', t('r_deform'), r.deformity.reasons.length ? `${t('deform_' + r.deformity.level)} · ${t('def_' + r.deformity.reasons[0])}` : t('deform_' + r.deformity.level), DEF_VERDICT[r.deformity.level], r.deformity.penalty),
    r.deformity.reasons.length > 1 ? el('div', { class: 'f-sub' }, r.deformity.reasons.map((x) => t('def_' + x)).join(' · ')) : null);
}

function renderFactorsDetail(f) {
  return el('div', { class: 'card region' },
    el('div', { class: 'region-h' }, el('h3', {}, t('r_factors')),
      f.result.extraPenalty > 0 ? el('span', { class: 'hair-pen' }, t('penalty', { p: num(f.result.extraPenalty, 1) })) : null),
    el('div', { class: 'metric' }, el('p', { class: 'metric-desc' }, t('d_factors'))));
}

// ---------- anuncios ----------
let adSlots = null;
function renderAd(container, slot) {
  if (!ADS_CONFIG.enabled || !container) return container;
  const ad = pickAd(adSlots, slot);
  const url = ad ? ad.url : ADS_CONFIG.contactUrl;
  const open = url ? () => (WEB ? window.open(url, '_blank', 'noopener') : ext.tabs.create({ url })) : null;
  const card = el('div', { class: 'ad-card' + (url ? ' link' : ''), onclick: open },
    el('span', { class: 'ad-label' }, t('ad')),
    ad?.image ? el('img', { class: 'ad-img', src: ad.image, alt: '' }) : el('div', { class: 'ad-ph' }, '★'),
    el('div', { class: 'ad-body' },
      el('b', {}, ad ? ad.title : t('adTitle')),
      el('p', {}, ad ? ad.text : t('adText'))),
    url ? el('span', { class: 'ad-cta' }, ad?.cta || t('adCta')) : null);
  container.replaceChildren(card);
  return container;
}

function renderHairDetail(f) {
  const h = f.hair || { status: 'unknown' };
  const v = HAIR_VERDICT[h.status];
  return el('div', { class: 'card region' },
    el('div', { class: 'region-h' }, el('h3', {}, t('r_hair')),
      el('div', { style: 'display:flex;gap:8px;align-items:center' }, el('span', { class: 'vpill v-' + v }, t('hair_' + h.status)),
        h.score != null ? el('span', { class: 'rscore', style: `color:${VERDICT_COLORS[v]}` }, num(h.score, 1)) : null)),
    el('div', { class: 'metric' },
      f.result.hairPenalty > 0 ? el('div', { class: 'metric-vals' }, el('span', {}, el('b', {}, t('hairPenalty', { p: num(f.result.hairPenalty, 1) })))) : null,
      el('p', { class: 'metric-desc' }, t('d_hair'))));
}

function renderTips(r) {
  const tips = getTips(r);
  return el('div', { class: 'card tips' },
    el('div', { class: 'tips-h' }, el('span', { class: 'tips-ic' }, '✦'), el('h3', {}, t('tipsTitle'))),
    tips.map((tp, i) => el('div', { class: 'tip' },
      el('div', { class: 'tip-n' }, String(i + 1)),
      el('div', {},
        tp.region ? el('div', { class: 'tip-area' }, t('r_' + tp.region)) : null,
        el('p', {}, el('span', { class: 'tag soft' }, t('softmax')), ' ', t('tip_' + tp.key)),
        tp.hard ? el('p', { class: 'hard' }, el('span', { class: 'tag hard' }, t('hardmax')), ' ', t('tipH_' + tp.key)) : null))),
    el('p', { class: 'tips-note' }, t('tipsNote')));
}

/** Animación "BRUTAL DUDE" para Sub3. */
function brutalDude() {
  document.querySelector('.brutal')?.remove();
  const o = el('div', { class: 'brutal', onclick: () => o.remove() },
    el('div', { class: 'brutal-flash' }),
    el('div', { class: 'brutal-text', 'data-text': 'BRUTAL DUDE' }, 'BRUTAL DUDE'),
    el('div', { class: 'brutal-sub' }, 'Sub3 💀'));
  document.body.append(o);
  setTimeout(() => o.classList.add('out'), 2600);
  setTimeout(() => o.remove(), 3200);
}

// ---------- mog battle ----------
function faceLabel(i) { return `${t('face')} ${i + 1}`; }

function renderBattle() {
  const [ia, ib] = state.battle;
  const A = state.faces[ia], B = state.faces[ib];
  const res = mogBattle(A, B);
  const picker = (slot) => el('div', { class: 'picker' }, state.faces.map((f, i) => {
    const c = el('canvas'); drawCrop(c, f, 26, false);
    return el('button', {
      class: 'pick' + (state.battle[slot] === i ? ' sel' : ''), disabled: state.battle[1 - slot] === i,
      onclick: () => { state.battle[slot] = i; renderBattle(); },
    }, c, String(i + 1));
  }));
  const fighter = (f, i, side) => {
    const c = el('canvas'); drawCrop(c, f, 120, false);
    const win = res.winner === side;
    const lose = res.winner && !win;
    return el('div', { class: 'fighter side-' + side + (win ? ' win' : lose ? ' lose' : '') },
      el('div', { class: 'fighter-img' }, c, win ? el('span', { class: 'crown' }, '👑') : null,
        lose && res.level !== 'even' ? el('span', { class: 'mogged' }, 'MOGGED') : null),
      el('b', {}, faceLabel(i)),
      el('div', { class: 'f-psl', 'data-to': f.result.psl, style: `color:${TIER_COLORS[f.result.tier.key]}` }, num(f.result.psl, 1)),
      el('small', {}, f.result.tier.name.split(' / ')[0]));
  };
  const nameA = faceLabel(ia), nameB = faceLabel(ib);
  const [w, l] = res.winner === 'a' ? [nameA, nameB] : [nameB, nameA];
  const verdictTxt = res.level === 'even' ? t('mogEven') : t(res.level === 'hard' ? 'mogsHard' : 'mogs', { a: w, b: l });
  const banner = el('div', { class: 'mog-banner ' + res.level }, el('div', { class: 'mog-v' }, verdictTxt),
    el('small', {}, t('diff', { d: num(res.diff, 1) }) + ' · ' + t('zonesWon', { a: res.winsA >= res.winsB ? nameA : nameB, n: Math.max(res.winsA, res.winsB), m: res.zones.length })));
  const zones = el('div', { class: 'card zones' }, res.zones.map((z, zi) => el('div', { class: 'zone-row', style: `--zi:${zi}` },
    el('span', { class: 'zv' + (z.winner === 'a' ? ' w' : '') }, num(z.a, 1)),
    el('div', { class: 'zbar' },
      el('div', { class: 'zl' }, el('i', { style: `width:${z.a * 10}%` + (z.winner === 'a' ? ';background:var(--grad)' : '') })),
      el('div', { class: 'zname' }, t('r_' + z.key)),
      el('div', { class: 'zr' }, el('i', { style: `width:${z.b * 10}%` + (z.winner === 'b' ? ';background:var(--grad)' : '') }))),
    el('span', { class: 'zv' + (z.winner === 'b' ? ' w' : '') }, num(z.b, 1)))));
  const rk = ranking(state.faces);
  const rankCard = el('div', { class: 'card rank' }, el('div', { class: 'legend-title' }, t('ranking')),
    rk.map((i, pos) => el('button', { class: 'rank-row', onclick: () => selectFace(i) },
      el('span', { class: 'rpos' }, ['🥇', '🥈', '🥉'][pos] || String(pos + 1)),
      (() => { const c = el('canvas'); drawCrop(c, state.faces[i], 26, false); return c; })(),
      el('span', { class: 'rname' }, faceLabel(i)),
      el('span', { class: 'rtier', style: `color:${TIER_COLORS[state.faces[i].result.tier.key]}` }, state.faces[i].result.tier.name.split(' / ')[0]),
      el('b', {}, num(state.faces[i].result.psl, 1)))));
  const anim = !battleSeen.has(`${ia}-${ib}`) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  battleSeen.add(`${ia}-${ib}`);
  $('#face-card').replaceChildren(el('div', { class: 'fc battle' + (anim ? ' anim' : '') },
    el('div', { class: 'card pickers' }, el('div', { class: 'picker-row' }, el('b', {}, 'A'), picker(0)), el('div', { class: 'picker-row' }, el('b', {}, 'B'), picker(1))),
    el('div', { class: 'arena' }, fighter(A, ia, 'a'), el('div', { class: 'vs' }, 'VS', el('i', { class: 'clash' })), fighter(B, ib, 'b')),
    banner, zones, rankCard,
    el('button', { class: 'btn btn-ghost', onclick: () => selectFace(state.sel) }, t('back'))));
  $$('.pick.sel').forEach((b) => b.scrollIntoView({ block: 'nearest', inline: 'center' }));
  if (anim) countUp($$('.f-psl[data-to]'), 1100, 650);
}

const battleSeen = new Set();
/** Anima los contadores de PSL de 0 al valor final. */
function countUp(els, dur, delay) {
  const t0 = performance.now() + delay;
  const step = (now) => {
    const k = Math.max(0, Math.min(1, (now - t0) / dur));
    const e = 1 - Math.pow(1 - k, 3);
    els.forEach((x) => { x.textContent = num(Number(x.dataset.to) * e, 1); });
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderRegion(R, rg, sex) {
  const col = VERDICT_COLORS[R.verdict];
  return el('div', { class: 'card region' },
    el('div', { class: 'region-h' }, el('h3', {}, t('r_' + rg)),
      el('div', { style: 'display:flex;gap:8px;align-items:center' }, el('span', { class: 'vpill v-' + R.verdict }, t('v_' + R.verdict)), el('span', { class: 'rscore', style: `color:${col}` }, num(R.score, 1)))),
    R.items.map((it) => renderMetric(it, sex)));
}

function renderMetric(it, sex) {
  const def = METRICS.find((m) => m.id === it.id);
  const [lo, hi] = it.ideal;
  const min = lo - def.sd * 3, max = hi + def.sd * 3;
  const pct = (v) => Math.max(0, Math.min(100, (v - min) / (max - min) * 100));
  const desc = el('p', { class: 'metric-desc' }, t('d_' + it.id));
  const idealTxt = it.id === 'scleralShow' ? '≤ ' + fmtValue(hi, it.fmt, it.id) : `${fmtValue(lo, it.fmt, it.id)} – ${fmtValue(hi, it.fmt, it.id)}`;
  return el('div', { class: 'metric' },
    el('div', { class: 'metric-top' },
      el('div', { class: 'metric-name' }, t('m_' + it.id)),
      el('span', { class: 'vpill v-' + it.verdict }, t('v_' + it.verdict))),
    el('div', { class: 'metric-vals' },
      el('span', {}, t('value') + ': ', el('b', {}, fmtValue(it.value, it.fmt, it.id)), it.dir !== 'in' ? ` · ${t('dir_' + it.dir)}` : ''),
      el('span', {}, t('ideal') + ': ', el('b', {}, idealTxt))),
    el('div', { class: 'mbar' },
      el('div', { class: 'zone', style: `left:${pct(lo)}%;width:${pct(hi) - pct(lo)}%` }),
      el('div', { class: 'dot', style: `left:${pct(it.value)}%;background:${VERDICT_COLORS[it.verdict]}` })),
    it.reliable ? null : el('div', { class: 'flag' }, '⚠ ' + t('unreliable')),
    desc);
}

// ---------- versión web: elegir captura o foto ----------
function setupWeb() {
  $('#btn-start [data-i18n="start"]')?.setAttribute('data-i18n', 'startWeb');
  $('#screen-home .hint')?.setAttribute('data-i18n', 'hintWeb');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const tip = document.createElement('p');
  tip.className = 'web-tip muted';
  tip.dataset.i18n = ios ? 'installWeb' : 'dropHint';
  if (!(ios && standalone)) $('#screen-home .hero').append(tip);
  applyI18n();
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*';
  input.style.cssText = 'position:fixed;left:-100px;width:1px;height:1px;opacity:0'; // no display:none (iOS)
  document.body.append(input);
  input.onchange = () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) start(URL.createObjectURL(f));
  };
  const pick = () => input.click(); // tiene que ir directo en el toque (iOS)
  $('#btn-start').onclick = pick;
  $$('.btn-again').forEach((b) => { b.onclick = pick; });
  const fromFile = (f) => { if (f && f.type.startsWith('image/')) start(URL.createObjectURL(f)); };
  document.addEventListener('paste', (e) => fromFile([...(e.clipboardData?.files || [])][0]));
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); fromFile(e.dataTransfer?.files?.[0]); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------- arranque ----------
async function init() {
  const saved = await storage.get(['lang', 'sex']);
  state.sex = saved.sex === 'f' ? 'f' : 'm';
  if (params.get('lang')) saved.lang = params.get('lang');
  state.lang = saved.lang || guessLang(navigator.language);
  applyI18n();
  renderLangGrid();

  $('#btn-lang-continue').onclick = async () => { await storage.set({ lang: state.lang }); applyI18n(); renderAd($('#ad-home'), 'home'); show('screen-home'); };
  $$('.btn-lang').forEach((b) => { b.onclick = () => { renderLangGrid(); show('screen-lang'); }; });
  if (WEB) setupWeb();
  else {
    $('#btn-start').onclick = start;
    $$('.btn-again').forEach((b) => { b.onclick = start; });
  }

  adSlots = await loadAds(storage);
  renderAd($('#ad-home'), 'home');
  if (!saved.lang) show('screen-lang');
  else if (TEST_IMAGE && params.has('auto')) start();
  else show('screen-home');
  getLandmarker(BASE).catch(() => {}); // precarga del modelo
}

init();
