// World Mog Battle (antes Mog Wars): interfaz.
import { LANGS, langInfo, guessLang, t as mlT } from '../src/i18n.js';
import { tierFor } from '../src/scoring.js';
import { W } from './i18n-wars.js';
import { byDanger, byDefense, defenseOf, dangerOf, targetsFor, damageOf, alive, REGIONS6, avgFace, CONFIG, provisionalZones, hitValue, nextFall } from './game.js';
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
  $('#q').placeholder = tr('search');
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
    n.classList.toggle('sel', c.code === S.sel);
    // un país conquistado pasa a ser territorio del conquistador: se pinta de su color
    const conq = !c.alive && owner?.alive;
    n.classList.toggle('conq', conq);
    n.classList.toggle('conq-mine', conq && owner.code === S.me);
    n.classList.toggle('mine', c.code === S.me && c.alive);
    if (c.alive) n.style.fill = heat(rank.get(c.code));
    else n.style.fill = conq ? heat(rank.get(owner.code)) : '';
    n.style.opacity = '';
    // anexionado: mismo color y borde del color del conquistador, encima, para que la frontera entre los dos desaparezca
    n.style.stroke = conq ? n.style.fill : '';
    if (conq && n.dataset.ann !== c.owner) { n.dataset.ann = c.owner; gLand.append(n); }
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
const buzz = (p) => {
  // en la app de iPhone vibra con el motor del teléfono (Safari no tiene navigator.vibrate)
  if (NATIVE) { NATIVE.haptics.impact({ style: p.length > 2 && p[0] >= 100 ? 'HEAVY' : 'MEDIUM' }).catch(() => {}); return; }
  try { navigator.vibrate?.(p); } catch { /* */ }
};

// ---------- app de iPhone (Capacitor) ----------
// La app abre esta misma web; aquí se activan los extras del teléfono. En el navegador, NATIVE es null.
const NATIVE = (() => {
  const C = window.Capacitor;
  if (!C?.isNativePlatform?.() || !C.registerPlugin) return null;
  return { notes: C.registerPlugin('LocalNotifications'), haptics: C.registerPlugin('Haptics') };
})();
/** Avisos locales 1 h antes de las próximas caídas (los programa el propio teléfono, sin servidor). */
async function scheduleFallAlerts(ask = false) {
  if (!NATIVE || S.be.demo) return;
  try {
    let perm = (await NATIVE.notes.checkPermissions()).display;
    if (perm !== 'granted' && ask && perm !== 'denied') perm = (await NATIVE.notes.requestPermissions()).display;
    if (perm !== 'granted') return;
    const ids = Array.from({ length: 14 }, (_, i) => ({ id: 100 + i }));
    await NATIVE.notes.cancel({ notifications: ids }).catch(() => {});
    if (S.be.state.champion) return;
    const out = [];
    let t = S.be.nextFallAt();
    for (let i = 0; t && i < 14; i++, t = nextFall(t)) {
      const at = t - 3600e3;
      if (at > Date.now() + 60e3) out.push({ id: 100 + i, title: '⚔️ World Mog Battle', body: tr('notif_fall', { c: `${flag(S.me)} ${cname(S.me)}` }), schedule: { at: new Date(at), allowWhileIdle: true } });
    }
    if (out.length) await NATIVE.notes.schedule({ notifications: out });
  } catch { /* sin permiso o sin plugin: el juego sigue igual */ }
}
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
  buzz([30, 40, 70]);
  paintMap(); renderLists();
  await sleep(1600);
  path.remove(); boom.remove(); txt.remove();
}
async function animateFall(ev) {
  const k = W_BY[ev.code];
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (k) await animateView({ x: k.x - 70, y: k.y - 45, w: 140, h: 90 }, 700);
  $$(`[data-c="${ev.code}"]`, gLand).forEach((n) => { n.classList.remove('falling'); void n.getBBox(); n.classList.add('falling'); });
  buzz([120, 60, 120]);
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
  const pct = Math.max(4, Math.min(100, ((d.psl - 1) / 7) * 100));
  const risk = c.alive && pos <= Math.max(5, Math.round(order.length * 0.1));
  const kids = [
    el('span', { class: 'ghost-fl' }, flag(S.me)),
    el('div', { class: 'who' }, el('span', { class: 'big-fl' }, flag(S.me)),
      el('div', {}, el('span', { class: 'you' }, tr('you')), el('div', { class: 'nm' }, cname(S.me)),
        el('small', {}, c.alive ? `👥 ${tr('players', { n: c.n })}${d.prov ? ' · ' + tr('prov') : ''}` : tr('conq_by', { c: cname(st.countries[c.owner].code) })))),
    el('div', { class: 'gauge', style: `--p:${pct.toFixed(0)}` }, el('div', {}, el('b', {}, nf(d.psl, 2)), el('small', {}, 'PSL'))),
  ];
  if (c.alive) kids.push(el('div', { class: 'state ' + (risk ? 'risk' : 'safe') }, risk ? '⚠️ ' + tr('in_danger', { n: pos }) : '🛡️ ' + tr('safe_now')));
  const acts = el('div', { class: 'acts' });
  // Un solo botón para atacar (MOG NOW, abajo); aquí solo compartir.
  if (voted) acts.append(el('button', { class: 'btn primary', onclick: (e) => { e.stopPropagation(); shareCard(voted); } }, '↗ ' + tr('share_analysis')));
  if (acts.childNodes.length) kids.push(acts);
  $('#mine').replaceChildren(...kids);
  $('#mine').onclick = () => openCountry(S.me);
}
/** Teletipo: ataques en curso y últimas caídas. */
function renderTicker() {
  const st = S.be.state;
  const items = [];
  for (const f of st.falls.slice(-3).reverse()) items.push(el('span', { class: 'fall' }, `☠ ${flag(f.code)} ${cname(f.code)} → ${flag(f.to)}`));
  const hits = [];
  for (const c of alive(st)) for (const [by, h] of Object.entries(c.dmgBy)) hits.push([by, c.code, hitValue(h)]);
  hits.sort((a, b) => b[2] - a[2]);
  for (const [by, to, v] of hits.slice(0, 14)) items.push(el('span', {}, `${flag(by)} ⚔ ${flag(to)} ${cname(to)} `, el('b', {}, '−' + nf(v, 1))));
  if (!items.length) items.push(el('span', {}, tr('at_war', { n: alive(st).length })));
  const tk = $('#ticker');
  tk.replaceChildren(...items, ...items.map((n) => n.cloneNode(true)));
  tk.style.animationDuration = `${Math.max(20, items.length * 4)}s`;
  $('#at-war').replaceChildren('⚔️ ', el('b', {}, String(alive(st).length)), ' ', tr('at_war', { n: '' }).replace(/^\s*/, '').trim());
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
  const voted = !S.be.canVote() && S.be.me?.voted;
  if (voted) {
    btn.disabled = true; btn.querySelector('b').textContent = '✓ ' + tr('voted');
    sub.textContent = tr('voted_sub', { d: nf(damageOf(voted.psl), 2), c: `${flag(voted.target)} ${cname(voted.target)}` });
  } else { btn.disabled = false; btn.querySelector('b').textContent = tr('mog_now'); sub.textContent = ''; }
  renderAgain();
}
/** Aviso de que cada 12 h se puede volver a atacar (con cuenta atrás si ya has atacado). */
function renderAgain() {
  const box = $('#cta-again');
  const waiting = S.be.me?.voted && !S.be.canVote() && (S.be.demo || S.be.started);
  const at = S.be.nextFallAt?.();
  box.classList.toggle('wait', !!waiting);
  if (waiting && at) {
    const ms = Math.max(0, at - Date.now());
    const h = Math.floor(ms / 3600e3), m = Math.floor(ms / 60e3) % 60;
    box.textContent = '⏱ ' + tr('again_in', { t: `${h} ${tr('t_h')} ${String(m).padStart(2, '0')} ${tr('t_m')}` });
  } else box.textContent = '🔁 ' + tr('again_short');
}
function renderClock() {
  const st = S.be.state;
  const at = S.be.nextFallAt();
  const left = alive(st).length;
  $('#left').textContent = tr('left', { n: left });
  $('#day').textContent = tr('day', { s: st.season, n: st.falls.length + 1 });
  const msg = (text, label) => { $('#clock').hidden = true; $('#clock-msg').hidden = false; $('#clock-msg').textContent = text; $('#clock-label').textContent = label; $('#clock-bar').style.width = '100%'; $('#clock-box').classList.remove('urgent'); };
  if (st.champion) return msg(tr('champion', { c: `${flag(st.champion)} ${cname(st.champion)}`, s: st.season }), '🏆');
  if (!at) return msg(tr('coming'), tr('next_fall'));
  if (!S.be.demo && S.wasStarted !== S.be.started) { S.wasStarted = S.be.started; renderCta(); }
  $('#clock').hidden = false; $('#clock-msg').hidden = true;
  const ms = Math.max(0, at - (S.be.now ? S.be.now() : Date.now()));
  const pre = !S.be.demo && !S.be.started;
  const urgent = ms < 3600e3 && !pre;
  $('#clock-box').classList.toggle('urgent', urgent);
  $('#clock-label').textContent = pre ? '🚀 ' + tr('starts_in') : urgent ? '🔥 ' + tr('last_hour') : tr('next_fall');
  const h = Math.floor(ms / 3600e3), m = Math.floor(ms / 60e3) % 60, sec = Math.floor(ms / 1e3) % 60;
  $('#ch').textContent = String(h).padStart(2, '0'); $('#cm').textContent = String(m).padStart(2, '0'); $('#cs').textContent = String(sec).padStart(2, '0');
  const span = 12 * 3600e3;
  $('#clock-bar').style.width = `${Math.min(100, Math.max(0, (1 - ms / span) * 100)).toFixed(2)}%`;
  if (sec === 0 || !$('#cta-again').textContent) renderAgain();
}
function renderAll() { paintMap(); renderLists(); renderMine(); renderFeed(); renderCta(); renderClock(); renderTicker(); }

// ---------- ficha de país ----------
function stopFaces() { S.faceViews.forEach((v) => v.stop()); S.faceViews = []; }
function closeSheet(id) { const s = $(id); s.hidden = true; stopFaces(); if (id === '#sheet') { S.sel = null; paintMap(); } }
// Pantalla de anuncio al abrir países: en el 3.º y luego cada 6. Dentro del juego (sin pestañas nuevas);
// el botón de cerrar se activa a los 3 s. Si el anuncio no carga, se cierra sola.
let countryViews = 0;
function openCountry(code) {
  countryViews++;
  const due = countryViews === 3 || (countryViews > 3 && (countryViews - 3) % 6 === 0);
  if (!adsEnabled() || !due) return showCountry(code);
  const slot = adSlot('native');
  const x = el('button', { class: 'chip inter-x', disabled: true, 'aria-label': 'Close' }, '3');
  const box = el('div', { class: 'inter' }, el('div', { class: 'inter-card' }, el('div', { class: 'inter-top' }, el('small', {}, tr('ad_label')), x), slot));
  document.body.append(box);
  const done = () => { clearInterval(iv); box.remove(); showCountry(code); };
  let n = 3;
  const iv = setInterval(() => {
    if (--n > 0) { x.textContent = String(n); return; }
    clearInterval(iv);
    if (slot.classList.contains('empty')) return done(); // sin anuncio: no se hace esperar a nadie
    x.disabled = false; x.textContent = '✕';
  }, 1000);
  x.onclick = done;
}
function showCountry(code) {
  const st = S.be.state;
  const c = st.countries[code];
  S.sel = code; paintMap();
  const d = defenseOf(c);
  const order = byDanger(st);
  const pos = order.findIndex((x) => x.code === code) + 1;
  const status = c.alive ? el('span', { class: 'status ok' }, '● ' + tr('alive')) : el('span', { class: 'status dead' }, '☠ ' + tr('conq_by', { c: `${flag(c.fellTo)} ${cname(c.fellTo)}` }));
  const nConq = Object.values(st.countries).filter((x) => x.owner === code && x.code !== code).length;
  const kpi = (label, val, extra) => el('div', { class: 'kpi' }, el('small', {}, label), el('b', {}, val), extra || null);
  const kids = [
    el('div', { class: 'ct-head' }, el('span', { class: 'fl' }, flag(code)), el('div', {}, el('h2', {}, cname(code)), status, nConq ? el('span', { class: 'conq-n' }, '🏴 ' + tr('conquests', { n: nConq })) : null)),
    el('div', { class: 'kpis' },
      kpi(tr('defense'), nf(d.psl, 2), d.prov ? el('span', { class: 'tag' }, tr('prov')) : null),
      kpi('👥 ' + tr('players', { n: '' }).trim().replace(/^./, (x) => x.toUpperCase()), String(c.n)),
      kpi(tr('danger'), c.alive ? `#${pos}` : '—', c.alive ? el('small', {}, `${tr('damage')}: ${nf(c.dmg, 1)}`) : null)),
  ];
  if (!d.real) kids.push(el('p', { class: 'note' }, '🎲 ' + tr('init_note')));
  // 6 notas por zona: la media real desde el primer jugador; antes, aleatorias (y se dice)
  const realZ = c.n >= CONFIG.REAL_FROM;
  const avg = realZ ? c.feat.map((v) => v / c.n) : provisionalZones(st, code);
  const hi = avg.indexOf(Math.max(...avg)), lo = avg.indexOf(Math.min(...avg));
  kids.push(el('h3', {}, tr('zones')));
  if (!realZ) kids.push(el('p', { class: 'prov-note' }, '🎲 ' + tr('zones_prov')));
  kids.push(el('div', { class: 'zones' + (realZ ? '' : ' prov') }, REGIONS6.map((r, i) => el('div', { class: 'zone' + (i === hi ? ' best' : i === lo ? ' worst' : '') },
    el('span', {}, ml('r_' + r)), el('b', {}, nf(avg[i], 1)), el('div', { class: 'zb' }, el('i', { style: `width:${avg[i] * 10}%` }))))));
  kids.push(adSlot('native')); // anuncio en la ficha del país, justo después de sus datos
  kids.push(faceBox(c));
  const tg = S.be.canVote?.() && c.alive && code !== S.me && targetsFor(st, S.world, S.me).some((x) => x.code === code);
  if (tg) kids.push(el('button', { class: 'btn hot block', onclick: () => { closeSheet('#sheet'); startFlow(code); } }, '⚔️ ' + tr('mog_now')));
  kids.push(el('button', { class: 'btn ghost block', style: 'margin-top:8px', onclick: () => rally(code) }, '↗ ' + tr('share') + ' · ' + flag(code) + ' ' + cname(code)));
  kids.push(el('button', { class: 'btn ghost block', style: 'margin-top:8px', onclick: () => closeSheet('#sheet') }, tr('close')));
  stopFaces();
  $('#sheet-card').replaceChildren(...kids);
  $('#sheet').hidden = false;
  mountFaces();
}
function faceBox(c) {
  // solo caras por sexo (los grupos antiguos por origen ya no se muestran)
  const groups = Object.entries(c.faces).filter(([k, g]) => !k.includes(':') && g.n >= CONFIG.FACE_FROM);
  const keys = ['m', 'f'];
  let cur = groups.sort((a, b) => b[1].n - a[1].n)[0]?.[0]?.split(':')[0] || 'm';
  const box = el('div', { class: 'face-box' });
  const canvas = el('canvas');
  const qm = el('div', { class: 'qm' }, '?');
  const stage = el('div', { class: 'stage' }, canvas, el('div', { class: 'corners' }), qm);
  const foot = el('div');
  const label = (k) => (k === 'm' ? '♂' : '♀');
  const seg = el('div', { class: 'seg' }, keys.map((k) => el('button', { class: k === cur ? 'on' : '', onclick: (e) => { cur = k; $$('button', seg).forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); show(); } }, label(k))));
  box.append(el('div', { class: 'fh' }, el('b', {}, '◉ ' + tr('avg_face')), seg), stage, foot);
  // colores del holograma: hombres en azul/cian, mujeres en violeta/rosa
  const pal = (k) => (k.startsWith('f') ? { c1: [0.62, 0.3, 0.85], c2: [1.0, 0.5, 0.85] } : { c1: [0.42, 0.36, 0.95], c2: [0.35, 0.85, 1.0] });
  let view = null;
  const show = () => {
    const g = c.faces[cur];
    const real = g && g.n >= CONFIG.FACE_FROM;
    if (real && !g.sum) { S.be.loadFaces?.(c).then(() => { if (g.sum) show(); }).catch(() => {}); }
    const ready = real && !!g.sum;
    qm.hidden = real;
    if (ready) view?.set(avgFace(c, cur), { ...pal(cur), mystery: false });
    else if (real) view?.set(Float32Array.from(S.mesh.neutral), { ...pal(cur), mystery: true });
    else view?.set(Float32Array.from(S.mesh.neutral), { c1: [0.3, 0.27, 0.42], c2: [0.62, 0.52, 0.95], mystery: true });
    if (real) { foot.replaceChildren(el('p', {}, `${tr('face_note')} · ${tr('players', { n: g.n })}`)); return; }
    const kids = [el('p', { class: 'myst-t' }, tr('face_mystery', { c: cname(c.code) })), el('p', {}, tr('face_mystery_sub'))];
    if (c.code === S.me && S.be.canVote?.()) kids.push(el('button', { class: 'btn hot block', onclick: () => { closeSheet('#sheet'); startFlow(); } }, '⚔️ ' + tr('mog_now')));
    else if (c.alive) kids.push(el('button', { class: 'btn ghost block', onclick: () => invite(c.code) }, '📨 ' + tr('invite', { c: cname(c.code) })));
    foot.replaceChildren(...kids);
  };
  if (!groups.length) seg.hidden = true;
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
  const kids = [el('div', { class: 'priv-banner' }, '🔒 ' + tr('priv_short')), el('div', { class: 'cam' }, video, oval, el('i', { class: 'scanline' })), checks, el('p', { class: 'hint' }, tr('cam_hint')), shoot];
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
  flowView(tr('confirm_q'), el('div', { class: 'priv-banner' }, '🔒 ' + tr('priv_short')), el('div', { class: 'cam' }, img), el('p', { class: 'hint' }, tr('confirm_q')),
    el('div', { class: 'two' },
      el('button', { class: 'btn ghost', onclick: () => startFlow(preTarget) }, '↺ ' + tr('retake')),
      el('button', { class: 'btn primary', onclick: () => analyze(canvas, preTarget) }, '✦ ' + tr('analyze'))));
}
async function analyze(canvas, preTarget) {
  const status = el('p', { class: 'hint' }, tr('analyzing'));
  flowView(tr('analyzing'), el('div', { class: 'loader' }), status, adSlot('banner'));
  let res;
  // Tope de tiempo: si el móvil se queda sin memoria o el modelo no carga, mejor avisar que dejar el cargador girando.
  const slow = new Promise((r) => setTimeout(() => r({ error: 'fail' }), 60000));
  try { res = await Promise.race([analyzeSelfie(canvas, (i, n) => { status.textContent = `${tr('analyzing')} ${i}/${n}`; }), slow]); } catch (e) { console.error(e); res = { error: 'fail' }; }
  if (res.error) {
    flowView(tr('cam_title'), el('div', { class: 'err' }, tr('err_' + res.error)), el('button', { class: 'btn primary block', onclick: () => startFlow(preTarget) }, '↺ ' + tr('retake')));
    return;
  }
  // la foto se borra: se vacía el lienzo y no queda ninguna referencia a la imagen
  try { canvas.width = canvas.height = 1; } catch { /* */ }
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
    sex = s; r = face.score(s); $$('button', sexSeg).forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); drawRes(); renderTargets();
  } }, tr('sex_' + s), s === face.sex ? el('span', { class: 'auto' }, 'AUTO') : null)));
  drawRes();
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
    const v = { country: S.me, psl: r.psl, sex, regions: regionScores(r), face: face.shape, target };
    try { await S.be.vote(v); } catch (e) {
      go.disabled = false;
      toast('⚠️ ' + (e.code === 'already' ? tr('voted') : e.code === 'limit' ? tr('err_limit') : tr('err_net')));
      if (e.code === 'already') { closeFlow(); renderAll(); }
      return;
    }
    closeFlow();
    renderCta(); renderMine();
    toast('⚔️ ' + tr('sent'));
    NATIVE?.haptics.notification({ type: 'SUCCESS' }).catch(() => {});
    setTimeout(() => scheduleFallAlerts(true), 2500); // tras el primer ataque se piden los avisos
    await animateAttack(S.me, target, damageOf(r.psl));
    renderAll();
  };
  const shareBtn = el('button', { class: 'btn ghost block', onclick: () => shareCard({ psl: r.psl, sex, regions: regionScores(r), target }) }, '↗ ' + tr('share_analysis'));
  flowView(tr('your_psl'), el('div', { class: 'priv-banner' }, '🗑️ ' + tr('priv_deleted')), head, el('div', { style: 'text-align:center' }, sexSeg), el('div', { class: 'panel' }, el('h3', {}, tr('zones')), zones),
    el('h3', { style: 'margin:4px 0 0' }, '🎯 ' + tr('target')), list, el('div', { class: 'res-actions' }, go, shareBtn), adSlot('native'), el('p', { class: 'again-note' }, '🔁 ' + tr('again_12h')), adSlot('banner'));
}

const pageUrl = () => location.href.split('#')[0].split('?')[0];
/** Enlace para compartir: con el servidor real, el del país (/c/ES), que se ve como tarjeta en WhatsApp, X… */
const shareUrl = (code) => (!S.be.demo && W_BY[code] ? `${location.origin}/c/${code}?l=${S.lang}` : pageUrl());
async function shareText(text, code) {
  const url = shareUrl(code);
  try { if (navigator.share) await navigator.share({ title: 'World Mog Battle', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast('✓'); } } catch { /* cancelado */ }
}
const invite = (code) => shareText(tr('invite_text', { c: cname(code) }), code);
const rally = (code) => shareText(tr('rally_text', { c: cname(code) }), code);
/** Tarjeta para redes (1080×1350) con tu nota, tu país y tu ataque. No lleva la foto. */
async function makeCard(v) {
  await document.fonts?.ready;
  const W0 = 1080, H0 = 1350;
  const c = el('canvas', { width: W0, height: H0 });
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W0, H0);
  bg.addColorStop(0, '#1b0b3a'); bg.addColorStop(0.55, '#070818'); bg.addColorStop(1, '#3a0716');
  g.fillStyle = bg; g.fillRect(0, 0, W0, H0);
  const glow = (x, y, r, col) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, col); rg.addColorStop(1, 'transparent'); g.fillStyle = rg; g.fillRect(0, 0, W0, H0); };
  glow(180, 160, 600, 'rgba(139,92,246,.45)'); glow(980, 1250, 600, 'rgba(244,63,94,.35)');
  g.strokeStyle = 'rgba(139,92,246,.12)'; g.lineWidth = 2;
  for (let x = 0; x < W0; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H0); g.stroke(); }
  for (let y = 0; y < H0; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(W0, y); g.stroke(); }
  const grad = g.createLinearGradient(240, 0, 840, 0); grad.addColorStop(0, '#a855f7'); grad.addColorStop(0.5, '#6366f1'); grad.addColorStop(1, '#22d3ee');
  g.textAlign = 'center';
  g.font = '700 26px "Orbitron", sans-serif'; g.fillStyle = '#a5b4fc'; g.fillText('W O R L D', W0 / 2, 92);
  g.font = 'italic 84px "Russo One", sans-serif';
  const wM = g.measureText('MOG ').width, wB = g.measureText('BATTLE').width, x0 = (W0 - wM - wB) / 2;
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText('MOG ', x0, 180); g.fillStyle = grad; g.fillText('BATTLE', x0 + wM, 180);
  g.textAlign = 'center';
  g.font = '120px sans-serif'; g.fillStyle = '#fff'; g.fillText(flag(S.me), W0 / 2, 340);
  g.font = '54px "Russo One", sans-serif'; g.fillText(cname(S.me), W0 / 2, 420);
  g.font = '24px "Orbitron", sans-serif'; g.fillStyle = '#a5b4fc'; g.fillText(tr('your_psl').toUpperCase(), W0 / 2, 490);
  g.font = '900 200px "Orbitron", sans-serif'; g.fillStyle = grad; g.shadowColor = 'rgba(99,102,241,.8)'; g.shadowBlur = 50; g.fillText(nf(v.psl, 1), W0 / 2, 680); g.shadowBlur = 0;
  const tier = tierFor(v.psl, v.sex);
  const col = TIER_COLORS[tier.key] || '#fff';
  g.font = '44px "Russo One", sans-serif';
  const tw = g.measureText(tier.name).width + 70;
  g.fillStyle = col + '33'; g.beginPath(); if (g.roundRect) g.roundRect(W0 / 2 - tw / 2, 712, tw, 72, 36); else g.rect(W0 / 2 - tw / 2, 712, tw, 72); g.fill(); g.fillStyle = col; g.fillText(tier.name, W0 / 2, 763);
  // las 6 notas por zona
  if (v.regions) {
    const hi = v.regions.indexOf(Math.max(...v.regions)), lo = v.regions.indexOf(Math.min(...v.regions));
    REGIONS6.forEach((rg, i) => {
      const cx = i % 2 ? 580 : 90, cy = 850 + Math.floor(i / 2) * 92;
      g.textAlign = 'left'; g.fillStyle = '#e6e8ff';
      const lab = ml('r_' + rg) + (i === hi ? ' ▲' : i === lo ? ' ▼' : '');
      let fs = 30; g.font = `${fs}px sans-serif`;
      while (g.measureText(lab).width > 320 && fs > 18) { fs -= 1; g.font = `${fs}px sans-serif`; }
      g.fillText(lab, cx, cy);
      g.textAlign = 'right'; g.font = '32px "Russo One", sans-serif'; g.fillStyle = '#fff'; g.fillText(nf(v.regions[i], 1), cx + 410, cy);
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(cx, cy + 16, 410, 12);
      const bg2 = g.createLinearGradient(cx, 0, cx + 410, 0); bg2.addColorStop(0, '#a855f7'); bg2.addColorStop(1, '#22d3ee');
      g.fillStyle = bg2; g.fillRect(cx, cy + 16, 410 * Math.min(1, v.regions[i] / 10), 12);
    });
    g.textAlign = 'center';
  }
  g.font = '38px sans-serif'; g.fillStyle = '#ffd1db';
  if (v.target) g.fillText(`⚔️ ${nf(damageOf(v.psl), 2)} → ${flag(v.target)} ${cname(v.target)}`, W0 / 2, 1170);
  g.font = '28px sans-serif'; g.fillStyle = '#8ff0c8'; g.fillText('🔒 ' + tr('priv_short'), W0 / 2, 1240);
  g.font = '24px "Orbitron", sans-serif'; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText(pageUrl().replace(/^https?:\/\//, ''), W0 / 2, 1300);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
async function shareCard(v) {
  const text = tr('share_text', { c: cname(v.target), t: tierFor(v.psl, v.sex).name, p: nf(v.psl, 1) });
  try {
    const blob = await makeCard(v);
    const file = new File([blob], 'world-mog-battle.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${shareUrl(S.me)}` }); return; }
    const a = el('a', { href: URL.createObjectURL(blob), download: 'world-mog-battle.png' }); document.body.append(a); a.click(); a.remove();
    toast('✓');
  } catch (e) { if (e?.name !== 'AbortError') shareText(text, S.me); }
}
window.__card = makeCard; // para pruebas

let toastTimer = 0;
function toast(msg) { const tb = $('#toast'); tb.textContent = msg; tb.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { tb.hidden = true; }, 3600); }

// ---------- idiomas ----------
/** Selector de idioma. La primera vez sale solo, como pantalla de bienvenida. */
function openLangs(first = false) {
  $('#lang-head').hidden = !first;
  $('#langs').classList.toggle('first', first);
  // se recuerda ya el idioma propuesto: si la cierra sin elegir, no vuelve a salir
  if (first) { try { localStorage.setItem('mogwars-lang', S.lang); } catch { /* */ } }
  $('#lang-grid').replaceChildren(...LANGS.map((l) => el('button', { class: l.code === S.lang ? 'on' : '', dir: l.dir, onclick: () => {
    S.lang = l.code; try { localStorage.setItem('mogwars-lang', l.code); } catch { /* */ }
    applyLang(); renderAll(); fillDemoCountries(); closeSheet('#langs');
  } }, el('span', {}, l.name), el('small', {}, l.code))));
  $('#langs').hidden = false;
  fillAd($('#ad-langs'));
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

// ---------- buscador ----------
const fold = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function setupSearch() {
  const q = $('#q'), list = $('#q-list');
  let hits = [], idx = 0;
  const go = (code) => { q.value = ''; list.hidden = true; q.blur(); const k = W_BY[code]; if (k) animateView({ x: k.x - 60, y: k.y - 40, w: 120, h: 80 }, 600); openCountry(code); };
  const draw = () => { list.replaceChildren(...hits.map((c, i) => el('li', { class: i === idx ? 'on' : '', onpointerdown: (e) => { e.preventDefault(); go(c); } }, el('span', { class: 'fl' }, flag(c)), cname(c)))); list.hidden = !hits.length; };
  q.addEventListener('input', () => {
    const v = fold(q.value.trim());
    hits = v ? S.world.countries.map((k) => k.c).filter((c) => fold(cname(c)).includes(v) || c.toLowerCase() === v)
      .sort((a, b) => fold(cname(a)).indexOf(v) - fold(cname(b)).indexOf(v)).slice(0, 6) : [];
    idx = 0; draw();
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { idx = Math.min(hits.length - 1, idx + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter' && hits[idx]) go(hits[idx]);
    else if (e.key === 'Escape') { list.hidden = true; q.blur(); }
  });
  q.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  q.addEventListener('pointerdown', (e) => e.stopPropagation());
}

// ---------- anuncios (Adsterra), solo en la web real ----------
// Cada anuncio va en un iframe servido desde otro subdominio: el navegador le impide leer el juego,
// la cámara o la foto. Solo banners quietos: nada que abra pestañas o tape la pantalla.
const AD_ORIGIN = 'https://ads.worldmogbattle.pages.dev';
const AD_MAX = 300; // altura máxima de un anuncio nativo
const adsEnabled = () => !S.be?.demo || /[?&]ads\b/.test(location.search);
function fillAd(box) {
  const kind = box.dataset.ad;
  if (!adsEnabled()) { box.hidden = true; return; }
  box.hidden = false;
  box.classList.toggle('empty', kind !== 'banner');
  const fr = el('iframe', { src: `${AD_ORIGIN}/mogwars/ads/frame.html?u=${kind}`, title: tr('ad_label'), sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox', scrolling: 'no' });
  fr.style.height = kind === 'banner' ? '250px' : '0px';
  box.replaceChildren(el('small', { class: 'ad-label' }, tr('ad_label')), fr);
}
const adSlot = (kind) => { const b = el('div', { class: 'ad-slot', 'data-ad': kind }); fillAd(b); return b; };
window.addEventListener('message', (e) => {
  if (e.origin !== AD_ORIGIN || !e.data || e.data.wmbAd !== true) return;
  for (const f of document.querySelectorAll('.ad-slot iframe')) {
    if (f.contentWindow !== e.source) continue;
    const h = Math.max(0, Math.min(AD_MAX, Number(e.data.h) || 0));
    f.style.height = h + 'px';
    f.closest('.ad-slot').classList.toggle('empty', h < 20);
  }
});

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
  try { await S.be.load(); } catch { setTimeout(() => toast('⚠️ ' + tr('err_net')), 800); }
  S.me = (!S.be.demo && S.be.country) || guessCountry();
  buildMap();
  fillAd($('#ad-home')); fillAd($('#ad-foot'));
  if (S.be.demo) setupDemo();
  setupSearch();
  renderAll();
  $('#btn-lang').onclick = () => openLangs();
  // llegada desde un enlace de país (/c/ES → ?c=ES): se abre ese país
  const fromLink = (new URLSearchParams(location.search).get('c') || '').toUpperCase();
  if (W_BY[fromLink] && S.be.state.countries[fromLink]) {
    const k = W_BY[fromLink];
    setTimeout(() => { animateView({ x: k.x - 60, y: k.y - 40, w: 120, h: 80 }, 600); openCountry(fromLink); }, saved ? 300 : 0);
    history.replaceState(null, '', pageUrl());
  }
  if (!saved) setTimeout(() => openLangs(true), 400);
  if (NATIVE) { document.documentElement.classList.add('in-app'); scheduleFallAlerts(false); }
  $('#mog-now').onclick = () => startFlow();
  $('#flow-close').onclick = closeFlow;
  $$('[data-close]').forEach((n) => { n.onclick = () => closeSheet('#' + n.closest('.sheet').id); });
  let busy = false, lastSync = Date.now();
  // servidor real: se refresca cada 90 s (si la pestaña está visible) y justo después de cada caída
  const sync = async () => {
    if (busy) return;
    busy = true; lastSync = Date.now();
    try {
      const evs = await S.be.refresh();
      for (const ev of evs.slice(-1)) await animateFall(ev);
      renderAll();
    } catch { /* sin conexión: se reintenta en la siguiente vuelta */ }
    busy = false;
  };
  if (!S.be.demo) document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastSync > 20e3) sync(); });
  setInterval(async () => {
    renderClock();
    if (!S.be.demo) {
      const at = S.be.nextFallAt();
      if (!document.hidden && (Date.now() - lastSync > 90e3 || (at && S.be.now() > at + 4e3 && Date.now() - lastSync > 8e3))) sync();
      return;
    }
    if (busy) return;
    if (S.be.nextFallAt() <= Date.now()) {
      busy = true;
      const evs = S.be.catchUp();
      for (const ev of evs.slice(-1)) await animateFall(ev);
      renderAll(); busy = false;
    }
  }, 1000);
  setTimeout(() => { warmCamera(); preload().catch(() => {}); }, 1500);
  window.__mw = S; // para pruebas
  S.open = openCountry;
}
init();
