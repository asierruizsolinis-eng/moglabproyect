// Mog Wars: interfaz.
import { LANGS, langInfo, guessLang, t as mlT } from '../src/i18n.js';
import { tierFor } from '../src/scoring.js';
import { W } from './i18n-wars.js';
import { byDanger, byDefense, defenseOf, dangerOf, targetsFor, damageOf, alive, ETH_COUNTRIES, ETHS, REGIONS6, avgFace, CONFIG } from './game.js';
import { MODE, DemoBackend, LiveBackend } from './backend.js';
import { analyzeSelfie, regionScores, preload } from './analyze.js';
import { openCamera, warmCamera } from './camera.js';
import { faceView } from './face3d.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SVGNS = 'http://www.w3.org/2000/svg';
const TIER_COLORS = { t1: '#f43f5e', t2: '#fb923c', t3: '#facc15', t4: '#a3e635', t5: '#34d399', t6: '#22d3ee', t7: '#a78bfa' };

const S = { lang: 'es', world: null, mesh: null, be: null, me: 'ES', view: null, sel: null, faceViews: [] };

// ---------- textos ----------
const tr = (k, v = {}) => (W[S.lang]?.[k] ?? W.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
const ml = (k, v) => mlT(S.lang, k, v);
let dn = null;
const cname = (c) => { try { return dn.of(c) || c; } catch { return c; } };
const flag = (c) => String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
const nf = (v, d = 1) => new Intl.NumberFormat(S.lang === 'ar' || S.lang === 'ur' ? S.lang + '-u-nu-latn' : S.lang, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};
function applyLang() {
  const info = langInfo(S.lang);
  document.documentElement.lang = info.code;
  document.documentElement.dir = info.dir;
  dn = new Intl.DisplayNames([S.lang], { type: 'region' });
  $$('[data-t]').forEach((n) => { n.textContent = tr(n.dataset.t); });
  $('#lang-code').textContent = info.code;
}

// ---------- colores ----------
function lerpColor(a, b, k) {
  const pa = a.match(/\w\w/g).map((h) => parseInt(h, 16)), pb = b.match(/\w\w/g).map((h) => parseInt(h, 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
const heat = (k) => (k < 0.5 ? lerpColor('22d3ee', 'fbbf24', k * 2) : lerpColor('fbbf24', 'f43f5e', (k - 0.5) * 2));

// ---------- mapa ----------
let svg, gLand, gFx;
function buildMap() {
  svg = $('#map');
  const vb = S.world.vb;
  S.view = { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
  svg.innerHTML = `<defs><linearGradient id="beam" x1="0" x2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>`;
  const bg = document.createElementNS(SVGNS, 'path');
  bg.setAttribute('d', S.world.bg); bg.setAttribute('class', 'bgland');
  gLand = document.createElementNS(SVGNS, 'g');
  for (const k of S.world.countries) {
    if (k.d) {
      const p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', k.d); p.setAttribute('class', 'cty'); p.dataset.c = k.c;
      gLand.append(p);
    }
    if (k.tiny) {
      const c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', k.x); c.setAttribute('cy', k.y); c.setAttribute('r', 2.2); c.setAttribute('class', 'dot'); c.dataset.c = k.c;
      gLand.append(c);
    }
  }
  gFx = document.createElementNS(SVGNS, 'g');
  svg.append(bg, gLand, gFx);
  homeView();
  bindPanZoom();
}
/** Vista inicial: el mapa ocupa todo el alto, centrado en tu país. */
function homeView(animate = false) {
  const vb = S.world.vb, me = W_BY[S.me] || { x: vb[0] + vb[2] / 2 };
  const v = { x: me.x - 1, y: vb[1] + vb[3] * 0.04, w: 2, h: vb[3] * 0.92 };
  return animate ? animateView(v) : setView(v);
}
function fitAspect(v) {
  const r = svg.clientWidth / Math.max(1, svg.clientHeight);
  const vb = S.world.vb;
  let { x, y, w, h } = v;
  if (w / h > r) { const nh = w / r; y -= (nh - h) / 2; h = nh; } else { const nw = h * r; x -= (nw - w) / 2; w = nw; }
  const maxW = vb[2] * 1.15;
  if (w > maxW) { const k = maxW / w; x += (w - maxW) / 2; y += (h - h * k) / 2; w = maxW; h *= k; }
  const cx = Math.min(Math.max(x + w / 2, vb[0]), vb[0] + vb[2]), cy = Math.min(Math.max(y + h / 2, vb[1]), vb[1] + vb[3]);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
function setView(v = S.view) {
  S.view = fitAspect(v);
  svg.setAttribute('viewBox', `${S.view.x} ${S.view.y} ${S.view.w} ${S.view.h}`);
  const r = Math.max(0.7, Math.min(2.4, 2.2 * Math.sqrt(S.view.w / S.world.vb[2])));
  $$('.dot', svg).forEach((c) => c.setAttribute('r', r));
  scalePins();
}
/** El marcador del país en peligro mantiene su tamaño en pantalla al hacer zoom. */
function scalePins() {
  const k = S.view.w / S.world.vb[2] * 1.6;
  $$('.pin', svg).forEach((g) => {
    const t = g.querySelector('text'), c = g.querySelector('circle');
    t.style.fontSize = `${Math.max(2.4, 9 * k)}px`;
    t.setAttribute('y', +c.getAttribute('cy') - Math.max(2.6, 9 * k));
    c.setAttribute('r', Math.max(1.4, 5 * k));
  });
}
function zoomAt(k, px, py) {
  const v = S.view;
  const w = Math.max(40, Math.min(S.world.vb[2] * 1.15, v.w * k)), h = v.h * (w / v.w);
  const fx = px ?? 0.5, fy = py ?? 0.5;
  setView({ x: v.x + (v.w - w) * fx, y: v.y + (v.h - h) * fy, w, h });
}
function animateView(target, ms = 700) {
  const a = { ...S.view }, b = fitAspect(target), t0 = performance.now();
  return new Promise((res) => {
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      setView({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e });
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}
function bindPanZoom() {
  const pts = new Map();
  let start = null, moved = 0, pinch0 = null;
  const local = (e) => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0; start = { x: e.clientX, y: e.clientY, view: { ...S.view }, target: e.target };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), view: { ...S.view } }; }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = svg.getBoundingClientRect();
    if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const c = { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
      const l = local(c);
      S.view = { ...pinch0.view };
      zoomAt(pinch0.d / Math.max(10, d), l.x, l.y);
      moved = 99;
    } else if (pts.size === 1 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (moved > 5) setView({ ...start.view, x: start.view.x - dx * start.view.w / r.width, y: start.view.y - dy * start.view.h / r.height });
    }
  });
  const end = (e) => {
    if (pts.size === 1 && moved < 6 && start?.target?.dataset?.c) openCountry(start.target.dataset.c);
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch0 = null;
    if (pts.size === 1) { const p = [...pts.values()][0]; start = { x: p.x, y: p.y, view: { ...S.view } }; moved = 99; }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const l = local(e); zoomAt(e.deltaY > 0 ? 1.18 : 1 / 1.18, l.x, l.y); }, { passive: false });
  $('#zin').onclick = () => zoomAt(1 / 1.5);
  $('#zout').onclick = () => zoomAt(1.5);
  $('#zfit').onclick = () => homeView(true);
  window.addEventListener('resize', () => setView());
}
const W_BY = {};
function paintMap() {
  const st = S.be.state;
  const order = byDanger(st);
  const rank = new Map(order.map((c, i) => [c.code, order.length > 1 ? 1 - i / (order.length - 1) : 0]));
  for (const n of $$('[data-c]', gLand)) {
    const c = st.countries[n.dataset.c];
    const owner = st.countries[c.owner];
    n.classList.toggle('dead', !c.alive);
    n.classList.toggle('mine', c.code === S.me && c.alive);
    n.classList.toggle('sel', c.code === S.sel);
    if (c.alive) n.style.fill = heat(rank.get(c.code));
    else n.style.fill = '';
    n.style.opacity = c.alive ? 1 : 0.9;
    if (!c.alive && owner?.alive) n.style.stroke = heat(rank.get(owner.code)) + '66'; else n.style.stroke = '';
  }
  // marcador en el país en mayor peligro
  $$('.pin', gFx).forEach((p) => p.remove());
  const top = order[0];
  if (top && !st.champion) {
    const k = W_BY[top.code];
    const g = document.createElementNS(SVGNS, 'g'); g.setAttribute('class', 'pin');
    g.innerHTML = `<circle cx="${k.x}" cy="${k.y}" r="5"/><text x="${k.x}" y="${k.y - 9}">${flag(top.code)}</text>`;
    gFx.append(g);
    scalePins();
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function animateAttack(from, to, dmg) {
  const a = W_BY[from], b = W_BY[to];
  if (!a || !b) return;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await sleep(350);
  const pad = 40;
  const x0 = Math.min(a.x, b.x) - pad, y0 = Math.min(a.y, b.y) - pad, x1 = Math.max(a.x, b.x) + pad, y1 = Math.max(a.y, b.y) + pad;
  await animateView({ x: x0, y: y0, w: Math.max(90, x1 - x0), h: Math.max(60, y1 - y0) }, 800);
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.max(12, Math.hypot(b.x - a.x, b.y - a.y) * 0.35);
  const path = document.createElementNS(SVGNS, 'path');
  path.setAttribute('d', `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`);
  path.setAttribute('class', 'shot');
  gFx.append(path);
  const L = path.getTotalLength();
  path.style.strokeDasharray = `${L} ${L}`;
  const t0 = performance.now();
  await new Promise((res) => {
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 900);
      path.style.strokeDashoffset = String(L * (1 - k));
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  const boom = document.createElementNS(SVGNS, 'circle');
  boom.setAttribute('cx', b.x); boom.setAttribute('cy', b.y); boom.setAttribute('r', 4); boom.setAttribute('class', 'boom');
  const txt = document.createElementNS(SVGNS, 'text');
  txt.setAttribute('x', b.x); txt.setAttribute('y', b.y - 6); txt.setAttribute('class', 'dmg');
  txt.textContent = '−' + nf(dmg, 2);
  gFx.append(boom, txt);
  paintMap(); renderLists();
  await sleep(1600);
  path.remove(); boom.remove(); txt.remove();
}
async function animateFall(ev) {
  const k = W_BY[ev.code];
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (k) await animateView({ x: k.x - 70, y: k.y - 45, w: 140, h: 90 }, 700);
  $$(`[data-c="${ev.code}"]`, gLand).forEach((n) => { n.classList.remove('falling'); void n.getBBox(); n.classList.add('falling'); });
  toast(`☠ ${tr('fell_toast', { a: `${flag(ev.code)} ${cname(ev.code)}`, b: `${flag(ev.to)} ${cname(ev.to)}` })}`);
  await sleep(2400);
  paintMap(); renderAll();
}

// ---------- paneles ----------
function renderLists() {
  const st = S.be.state;
  const order = byDanger(st);
  const maxD = Math.max(...order.map(dangerOf), 1);
  const row = (c, val, pct) => el('li', { onclick: () => openCountry(c.code) },
    el('span', { class: 'fl' }, flag(c.code)),
    el('span', { class: 'nm' }, cname(c.code), defenseOf(c).prov ? el('span', { class: 'pdot', title: tr('prov') }) : null),
    el('span', { class: 'val' }, val),
    el('span', { class: 'bar' }, el('i', { style: `width:${Math.max(6, pct)}%` })));
  $('#losing').replaceChildren(...order.slice(0, 3).map((c) => row(c, '⚠ ' + nf(dangerOf(c), 1), (dangerOf(c) / maxD) * 100)));
  const top = byDefense(st).slice(0, 3);
  $('#moggers').replaceChildren(...top.map((c) => row(c, nf(defenseOf(c).psl, 2), ((defenseOf(c).psl - 1) / 7) * 100)));
}
function renderMine() {
  const st = S.be.state;
  const c = st.countries[S.me];
  const order = byDanger(st);
  const pos = order.findIndex((x) => x.code === S.me) + 1;
  const d = defenseOf(c);
  const voted = S.be.me?.voted;
  $('#mine').replaceChildren(
    el('span', { class: 'big-fl' }, flag(S.me)),
    el('div', {}, el('small', {}, tr('you')), el('b', {}, cname(S.me)), el('small', {},
      c.alive ? `${tr('players', { n: c.n })} · ${tr('danger')} #${pos}/${order.length}` : tr('conq_by', { c: cname(st.countries[c.owner].code) }))),
    el('div', { class: 'stat' }, el('small', {}, tr('defense')), el('b', {}, nf(d.psl, 2)), d.prov ? el('span', { class: 'tag' }, tr('prov')) : null),
  );
  $('#mine').onclick = () => openCountry(S.me);
  if (voted) {
    $('#mine').append(el('div', { style: 'grid-column:1/-1' }, el('button', { class: 'btn ghost block', onclick: (e) => { e.stopPropagation(); share(voted); } }, '↗ ' + tr('share'))));
  }
}
function renderFeed() {
  const st = S.be.state;
  const fmt = new Intl.DateTimeFormat(S.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const list = st.falls.slice(-6).reverse();
  $('#feed').replaceChildren(...(list.length ? list.map((f) => el('li', {},
    el('span', {}, `${flag(f.code)} ${cname(f.code)}`), el('span', {}, '→'), el('span', {}, `${flag(f.to)}`),
    el('time', {}, fmt.format(new Date(f.t))))) : [el('li', { class: 'empty' }, tr('no_falls'))]));
}
function renderCta() {
  const btn = $('#mog-now'), sub = $('#cta-sub');
  const live = !S.be.demo;
  if (live && !S.be.started) { btn.disabled = true; btn.querySelector('b').textContent = tr('coming'); sub.textContent = tr('coming_sub', { s: 1 }); return; }
  const voted = S.be.me?.voted;
  if (voted) {
    btn.disabled = true; btn.querySelector('b').textContent = '✓ ' + tr('voted');
    sub.textContent = tr('voted_sub', { d: nf(damageOf(voted.psl), 2), c: `${flag(voted.target)} ${cname(voted.target)}` });
  } else { btn.disabled = false; btn.querySelector('b').textContent = tr('mog_now'); sub.textContent = ''; }
}
function renderClock() {
  const st = S.be.state;
  const at = S.be.nextFallAt();
  const left = alive(st).length;
  $('#left').textContent = tr('left', { n: left });
  $('#day').textContent = tr('day', { s: st.season, n: st.falls.length + 1 });
  if (st.champion) {
    $('#clock-label').textContent = '🏆';
    $('#clock').textContent = tr('champion', { c: cname(st.champion), s: st.season });
    $('#clock').classList.add('soon');
    return;
  }
  if (!at) { $('#clock').textContent = tr('coming'); $('#clock').classList.add('soon'); return; }
  $('#clock').classList.remove('soon');
  $('#clock-label').textContent = tr('next_fall');
  const ms = Math.max(0, at - Date.now());
  const h = Math.floor(ms / 3600e3), m = Math.floor(ms / 60e3) % 60, s = Math.floor(ms / 1e3) % 60;
  $('#clock').textContent = [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}
function renderAll() { paintMap(); renderLists(); renderMine(); renderFeed(); renderCta(); renderClock(); }

// ---------- ficha de país ----------
function stopFaces() { S.faceViews.forEach((v) => v.stop()); S.faceViews = []; }
function closeSheet(id) { const s = $(id); s.hidden = true; stopFaces(); if (id === '#sheet') { S.sel = null; paintMap(); } }
function openCountry(code) {
  const st = S.be.state;
  const c = st.countries[code];
  S.sel = code; paintMap();
  const d = defenseOf(c);
  const order = byDanger(st);
  const pos = order.findIndex((x) => x.code === code) + 1;
  const status = c.alive ? el('span', { class: 'status ok' }, '● ' + tr('alive')) : el('span', { class: 'status dead' }, '☠ ' + tr('conq_by', { c: `${flag(c.fellTo)} ${cname(c.fellTo)}` }));
  const kpi = (label, val, extra) => el('div', { class: 'kpi' }, el('small', {}, label), el('b', {}, val), extra || null);
  const kids = [
    el('div', { class: 'ct-head' }, el('span', { class: 'fl' }, flag(code)), el('div', {}, el('h2', {}, cname(code)), status)),
    el('div', { class: 'kpis' },
      kpi(tr('defense'), nf(d.psl, 2), d.prov ? el('span', { class: 'tag' }, tr('prov')) : null),
      kpi('👥 ' + tr('players', { n: '' }).trim().replace(/^./, (x) => x.toUpperCase()), String(c.n)),
      kpi(tr('danger'), c.alive ? `#${pos}` : '—', c.alive ? el('small', {}, `${tr('damage')}: ${nf(c.dmg, 1)}`) : null)),
  ];
  if (!d.real) kids.push(el('p', { class: 'note' }, '🎲 ' + tr('init_note')));
  if (c.n >= CONFIG.REAL_FROM) {
    const avg = c.feat.map((v) => v / c.n);
    const hi = avg.indexOf(Math.max(...avg)), lo = avg.indexOf(Math.min(...avg));
    kids.push(el('h3', {}, tr('zones')), el('div', { class: 'zones' }, REGIONS6.map((r, i) => el('div', { class: 'zone' + (i === hi ? ' best' : i === lo ? ' worst' : '') },
      el('span', {}, ml('r_' + r)), el('b', {}, nf(avg[i], 1)), el('div', { class: 'zb' }, el('i', { style: `width:${avg[i] * 10}%` }))))));
  }
  kids.push(faceBox(c));
  const tg = S.be.canVote?.() && c.alive && code !== S.me && targetsFor(st, S.world, S.me).some((x) => x.code === code);
  if (tg) kids.push(el('button', { class: 'btn hot block', onclick: () => { closeSheet('#sheet'); startFlow(code); } }, '⚔️ ' + tr('mog_now')));
  kids.push(el('button', { class: 'btn ghost block', style: 'margin-top:8px', onclick: () => closeSheet('#sheet') }, tr('close')));
  stopFaces();
  $('#sheet-card').replaceChildren(...kids);
  $('#sheet').hidden = false;
  mountFaces();
}
function faceBox(c) {
  const groups = Object.entries(c.faces).filter(([, g]) => g.n >= 1);
  const keys = ['m', 'f', ...groups.map(([k]) => k).filter((k) => k.includes(':'))];
  let cur = groups.sort((a, b) => b[1].n - a[1].n)[0]?.[0]?.split(':')[0] || 'm';
  const box = el('div', { class: 'face-box' });
  const canvas = el('canvas');
  const note = el('p');
  const label = (k) => { const [s, e] = k.split(':'); return (s === 'm' ? '♂' : '♀') + (e ? ' ' + tr('eth_' + e) : ''); };
  const seg = el('div', { class: 'seg' }, keys.map((k) => el('button', { class: k === cur ? 'on' : '', onclick: (e) => { cur = k; $$('button', seg).forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); show(); } }, label(k))));
  box.append(el('div', { class: 'fh' }, el('b', {}, tr('avg_face')), seg), canvas, note);
  // mismo material neutro (piedra clara) para todos; solo cambia la luz de contorno
  const tint = (k) => ({ base: [0.82, 0.8, 0.78], rim: k.startsWith('f') ? [0.9, 0.3, 0.7] : [0.42, 0.33, 1] });
  let view = null;
  const show = () => {
    const g = c.faces[cur];
    const real = g && g.n >= CONFIG.REAL_FROM;
    view?.set(real ? avgFace(c, cur) : Float32Array.from(S.mesh.neutral), tint(cur));
    note.textContent = real ? `${tr('face_note')} · ${tr('players', { n: g.n })}` : tr('face_none');
  };
  box.mount = () => { view = faceView(canvas, S.mesh); S.faceViews.push(view); show(); };
  return box;
}
function mountFaces() { $$('.face-box', $('#sheet-card')).forEach((b) => b.mount?.()); }

// ---------- flujo del selfie ----------
let cam = null;
function closeFlow() { cam?.stop(); cam = null; $('#flow').hidden = true; document.body.style.overflow = ''; }
function flowView(title, ...kids) { $("#flow-title").textContent = title; $("#flow-body").replaceChildren(...kids.filter(Boolean)); }

async function startFlow(preTarget = null) {
  if (!S.be.canVote()) return;
  $('#flow').hidden = false; document.body.style.overflow = 'hidden';
  preload().catch(() => {});
  const video = el('video', { playsinline: true, muted: true, autoplay: true });
  const oval = el('div', { class: 'oval' });
  const checks = el('div', { class: 'checks' }, ['chk_one', 'chk_front', 'chk_close', 'chk_blink'].map((k) => el('span', { 'data-k': k }, tr(k))));
  const shoot = el('button', { class: 'btn primary block', disabled: true }, '📸 ' + tr('shoot'));
  const kids = [el('div', { class: 'cam' }, video, oval), checks, el('p', { class: 'hint' }, tr('cam_hint')), shoot];
  if (S.be.demo) kids.push(uploadDemo(preTarget));
  flowView(tr('cam_title'), ...kids);
  try {
    cam = await openCamera(video, (s) => {
      const ok = { chk_one: s.faces === 1, chk_front: s.front, chk_close: s.big, chk_blink: s.blink };
      $$('span', checks).forEach((n) => n.classList.toggle('ok', !!ok[n.dataset.k]));
      oval.classList.toggle('ok', s.ready);
      shoot.disabled = !s.ready;
    });
  } catch (e) {
    console.warn(e);
    flowView(tr('cam_title'), el('div', { class: 'err' }, tr('cam_error')), S.be.demo ? uploadDemo(preTarget) : null);
    return;
  }
  shoot.onclick = () => { const snap = cam.snap(); cam.stop(); cam = null; preview(snap, preTarget, true); };
}
function uploadDemo(preTarget) {
  const input = el('input', { type: 'file', accept: 'image/*', style: 'position:fixed;left:-100px;width:1px;height:1px;opacity:0' });
  input.onchange = async () => {
    const f = input.files?.[0]; if (!f) return;
    const img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    cam?.stop(); cam = null;
    preview(c, preTarget, false);
  };
  return el('div', {}, input, el('button', { class: 'btn ghost block', onclick: () => input.click() }, '🧪 ' + tr('upload_demo')));
}
function preview(canvas, preTarget, mirrored) {
  const img = el('img', { src: canvas.toDataURL('image/jpeg', 0.85), class: mirrored ? 'mirror' : '', alt: '' });
  flowView(tr('confirm_q'), el('div', { class: 'cam' }, img), el('p', { class: 'hint' }, tr('confirm_q')),
    el('div', { class: 'two' },
      el('button', { class: 'btn ghost', onclick: () => startFlow(preTarget) }, '↺ ' + tr('retake')),
      el('button', { class: 'btn primary', onclick: () => analyze(canvas, preTarget) }, '✦ ' + tr('analyze'))));
}
async function analyze(canvas, preTarget) {
  const status = el('p', { class: 'hint' }, tr('analyzing'));
  flowView(tr('analyzing'), el('div', { class: 'loader' }), status);
  let res;
  // Tope de tiempo: si el móvil se queda sin memoria o el modelo no carga, mejor avisar que dejar el cargador girando.
  const slow = new Promise((r) => setTimeout(() => r({ error: 'fail' }), 60000));
  try { res = await Promise.race([analyzeSelfie(canvas, (i, n) => { status.textContent = `${tr('analyzing')} ${i}/${n}`; }), slow]); } catch (e) { console.error(e); res = { error: 'fail' }; }
  if (res.error) {
    flowView(tr('cam_title'), el('div', { class: 'err' }, tr('err_' + res.error)), el('button', { class: 'btn primary block', onclick: () => startFlow(preTarget) }, '↺ ' + tr('retake')));
    return;
  }
  result(res.face, preTarget);
}
function result(face, preTarget) {
  const st = S.be.state;
  let sex = face.sex, r = face.result;
  const targets = targetsFor(st, S.world, S.me);
  let target = (preTarget && targets.find((x) => x.code === preTarget)?.code) || targets[0]?.code;
  const head = el('div', { class: 'res-head' });
  const zones = el('div', { class: 'zones' });
  const drawRes = () => {
    const col = TIER_COLORS[r.tier.key];
    head.replaceChildren(el('small', {}, tr('your_psl')), el('div', { class: 'res-psl' }, nf(r.psl, 1)),
      el('div', { class: 'tier-pill', style: `background:${col}22;color:${col}` }, r.tier.name), el('div', { class: 'note', style: 'margin:8px 0 0' }, '⚔️ ' + tr('dmg', { d: nf(damageOf(r.psl), 2) })));
    const sc = regionScores(r);
    const hi = sc.indexOf(Math.max(...sc)), lo = sc.indexOf(Math.min(...sc));
    zones.replaceChildren(...REGIONS6.map((rg, i) => el('div', { class: 'zone' + (i === hi ? ' best' : i === lo ? ' worst' : '') },
      el('span', {}, ml('r_' + rg)), el('b', {}, nf(sc[i], 1)), el('div', { class: 'zb' }, el('i', { style: `width:${sc[i] * 10}%` })))));
  };
  const sexSeg = el('div', { class: 'seg' }, ['m', 'f'].map((s) => el('button', { class: s === sex ? 'on' : '', onclick: (e) => {
    sex = s; r = face.score(s); $$('button', sexSeg).forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); drawRes(); renderTargets();
  } }, tr('sex_' + s))));
  drawRes();
  // origen opcional
  let eth = null, consent = false;
  const ethBox = ETH_COUNTRIES.includes(S.me) ? el('div', { class: 'panel eth' },
    el('b', {}, tr('eth_q')), el('small', { style: 'color:var(--muted)' }, tr('eth_note')),
    el('select', { onchange: (e) => { eth = e.target.value || null; } }, el('option', { value: '' }, tr('eth_none')), ETHS.map((x) => el('option', { value: x }, tr('eth_' + x)))),
    el('label', { class: 'chk' }, el('input', { type: 'checkbox', onchange: (e) => { consent = e.target.checked; } }), el('span', {}, tr('eth_consent')))) : null;
  const list = el('div', { class: 'targets' });
  const renderTargets = () => {
    list.replaceChildren(...targets.slice(0, 8).map((c) => el('button', { class: 'target' + (c.code === target ? ' on' : ''), onclick: () => { target = c.code; renderTargets(); } },
      el('span', { class: 'fl' }, flag(c.code)),
      el('span', {}, el('b', {}, cname(c.code)), el('small', {}, `${tr('defense')}: ${nf(defenseOf(c).psl, 2)}${defenseOf(c).prov ? ' · ' + tr('prov') : ''}`)),
      el('span', { class: 'dg' }, '⚠ ' + nf(dangerOf(c), 1)))));
  };
  renderTargets();
  const go = el('button', { class: 'btn hot block', style: 'min-height:58px;font-size:20px;font-style:italic' }, '⚔️ ' + tr('attack'));
  go.onclick = async () => {
    go.disabled = true;
    const v = { country: S.me, psl: r.psl, sex, regions: regionScores(r), face: face.shape, eth: eth && consent ? eth : null, target };
    await S.be.vote(v);
    closeFlow();
    renderCta(); renderMine();
    toast('⚔️ ' + tr('sent'));
    await animateAttack(S.me, target, damageOf(r.psl));
    renderAll();
  };
  flowView(tr('your_psl'), head, el('div', { style: 'text-align:center' }, sexSeg), el('div', { class: 'panel' }, el('h3', {}, tr('zones')), zones), ethBox,
    el('h3', { style: 'margin:4px 0 0' }, '🎯 ' + tr('target')), list, go);
}

async function share(v) {
  const tier = tierFor(v.psl, v.sex).name;
  const text = tr('share_text', { c: cname(v.target), t: tier, p: nf(v.psl, 1) });
  const url = location.href.split('#')[0];
  try { if (navigator.share) await navigator.share({ title: 'Mog Wars', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast('✓'); } } catch { /* cancelado */ }
}

let toastTimer = 0;
function toast(msg) { const tb = $('#toast'); tb.textContent = msg; tb.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { tb.hidden = true; }, 3600); }

// ---------- idiomas ----------
function openLangs() {
  $('#lang-grid').replaceChildren(...LANGS.map((l) => el('button', { class: l.code === S.lang ? 'on' : '', dir: l.dir, onclick: () => {
    S.lang = l.code; try { localStorage.setItem('mogwars-lang', l.code); } catch { /* */ }
    applyLang(); renderAll(); fillDemoCountries(); closeSheet('#langs');
  } }, el('span', {}, l.name), el('small', {}, l.code))));
  $('#langs').hidden = false;
}

// ---------- modo prueba ----------
function fillDemoCountries() {
  const sel = $('#demo-country');
  const list = S.world.countries.map((k) => k.c).sort((a, b) => cname(a).localeCompare(cname(b), S.lang));
  sel.replaceChildren(...list.map((c) => el('option', { value: c, selected: c === S.me }, `${flag(c)} ${cname(c)}`)));
}
function setupDemo() {
  $('#demo-bar').hidden = false;
  $('#demo-tools').hidden = false;
  fillDemoCountries();
  $('#demo-country').onchange = (e) => { S.me = e.target.value; try { localStorage.setItem('mogwars-country', S.me); } catch { /* */ } renderAll(); homeView(true); };
  $('#demo-fall').onclick = async () => { const ev = S.be.forceFall(); if (ev) await animateFall(ev); renderAll(); };
  $('#demo-revote').onclick = () => { S.be.clearVote(); renderAll(); };
  $('#demo-reset').onclick = () => { S.be.reset(); renderAll(); homeView(true); };
}
function guessCountry() {
  try { const c = localStorage.getItem('mogwars-country'); if (c && W_BY[c]) return c; } catch { /* */ }
  for (const l of navigator.languages || [navigator.language]) { const m = /-([A-Z]{2})$/i.exec(l || ''); if (m && W_BY[m[1].toUpperCase()]) return m[1].toUpperCase(); }
  return 'ES';
}

// ---------- arranque ----------
async function init() {
  let saved = null;
  try { saved = localStorage.getItem('mogwars-lang'); } catch { /* */ }
  S.lang = saved || guessLang(navigator.language);
  applyLang();
  const [world, mesh] = await Promise.all([fetch('data/world.json').then((r) => r.json()), fetch('data/face.json').then((r) => r.json())]);
  S.world = world; S.mesh = mesh;
  for (const k of world.countries) W_BY[k.c] = k;
  S.be = MODE === 'demo' ? new DemoBackend(world) : new LiveBackend(world);
  S.be.load();
  S.me = guessCountry();
  buildMap();
  if (S.be.demo) setupDemo();
  renderAll();
  $('#btn-lang').onclick = openLangs;
  $('#mog-now').onclick = () => startFlow();
  $('#flow-close').onclick = closeFlow;
  $$('[data-close]').forEach((n) => { n.onclick = () => closeSheet('#' + n.closest('.sheet').id); });
  let busy = false;
  setInterval(async () => {
    renderClock();
    if (busy || !S.be.demo) return;
    if (S.be.nextFallAt() <= Date.now()) {
      busy = true;
      const evs = S.be.catchUp();
      for (const ev of evs.slice(-1)) await animateFall(ev);
      renderAll(); busy = false;
    }
  }, 1000);
  setTimeout(() => { warmCamera(); preload().catch(() => {}); }, 1500);
  window.__mw = S; // para pruebas
}
init();
