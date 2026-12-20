// Parte de guerra de World Mog Battle: imagen (1200x675 @2x, en inglés) y texto para X de la última caída.
//
//   node tools/fall-report/fall-report.mjs --out <carpeta> [--all-recent] [--index N]
//
// Lee la partida real (https://worldmogbattle.pages.dev/api/state). Sin --index usa la última caída.
// Con --all-recent genera una por cada caída de las últimas 13 horas (por si hubo más de una).
// Escribe fall-<n>-<país>.png y fall-<n>-<país>.txt, e imprime un resumen en JSON.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { byDanger } from '../../mogwars/game.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SITE = 'https://worldmogbattle.pages.dev';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const OUT = path.resolve(opt('--out') || '.');
fs.mkdirSync(OUT, { recursive: true });

const FIX = { CD: 'DR Congo', CG: 'Congo', MM: 'Myanmar', KP: 'North Korea', KR: 'South Korea', US: 'USA', GB: 'United Kingdom', AE: 'UAE', CF: 'Central African Rep.', BA: 'Bosnia & Herzegovina' };
const dn = new Intl.DisplayNames(['en'], { type: 'region' });
const name = (c) => FIX[c] || dn.of(c) || c;
const flagEmoji = (c) => String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));
const b64 = (p, t) => `data:${t};base64,` + fs.readFileSync(p).toString('base64');
const flagUrl = (c) => b64(path.join(HERE, 'flags', `${c.toLowerCase()}.svg`), 'image/svg+xml');
const font = (n) => b64(path.join(ROOT, 'mogwars/fonts', n), 'font/woff2');

const res = await fetch(`${SITE}/api/state?nocache=${Date.now()}`);
if (!res.ok) throw new Error(`state ${res.status}`);
const { st, cfg } = await res.json();
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'mogwars/data/world.json')));
const W = Object.fromEntries(world.countries.map((k) => [k.c, k]));

// --fake XX:YY sólo para probar el dibujo con otra pareja
if (opt('--fake')) { const [a, b] = opt('--fake').split(':'); st.falls.push({ code: a, to: b, t: Date.now() }); }
let picks;
if (opt('--index')) picks = [Number(opt('--index'))];
else if (args.includes('--all-recent')) picks = st.falls.map((f, i) => [f, i]).filter(([f]) => Date.now() - f.t < 13 * 3600e3).map(([, i]) => i);
else picks = st.falls.length ? [st.falls.length - 1] : [];
if (!picks.length) { console.log(JSON.stringify({ falls: [], note: 'no recent falls' })); process.exit(0); }

const players = Object.values(st.countries).reduce((a, c) => a + c.n, 0);
const alive = Object.values(st.countries).filter((c) => c.alive).length;
const next = byDanger(st)[0]?.code;

const page = (F, T, n) => `<!doctype html><html><head><style>
@font-face{font-family:Orb;src:url(${font('orbitron.woff2')})}@font-face{font-family:Russo;src:url(${font('russo.woff2')})}
*{margin:0;box-sizing:border-box}body{width:1200px;height:675px;overflow:hidden;background:#05060d;color:#fff;font-family:Russo,sans-serif;position:relative}
#map{position:absolute;inset:0;width:1200px;height:675px}
.bg{fill:#161a33}.c{fill:#222850;stroke:#05060d;stroke-width:.6;vector-effect:non-scaling-stroke}
.win{fill:url(#g);stroke:#fff;stroke-width:2;vector-effect:non-scaling-stroke;filter:drop-shadow(0 0 12px #f59e0b)}
.dead{fill:#5b1020;stroke:#ff3b5c;stroke-width:2.5;stroke-dasharray:6 4;vector-effect:non-scaling-stroke}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,#05060d 0%,rgba(5,6,13,.93) 40%,rgba(5,6,13,.2) 70%,rgba(5,6,13,0))}
.txt{position:absolute;left:60px;top:44px;bottom:44px;width:680px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:14px}.brand img{width:56px;height:56px}.brand b{font-family:Orb;font-weight:900;font-size:22px;letter-spacing:3px}.brand b span{color:#22d3ee}
.kick{margin-top:40px;font-family:Orb;font-weight:700;font-size:20px;letter-spacing:3px;color:#ff3b5c}
.l1{font-size:92px;line-height:1;margin-top:12px;display:flex;align-items:center;gap:22px;white-space:nowrap}
.fw{position:relative;flex:none;width:96px;height:72px}
.fw img{width:96px;height:72px;border-radius:8px;filter:grayscale(1) brightness(.75);box-shadow:0 0 0 2px rgba(255,255,255,.6)}
.stamp{position:absolute;left:-14px;top:20px;transform:rotate(-14deg);font-family:Orb;font-weight:900;font-size:17px;letter-spacing:2px;color:#ff3b5c;border:3px solid #ff3b5c;padding:2px 6px;border-radius:6px;background:rgba(5,6,13,.75)}
.l2{font-size:52px;color:#ff3b5c;margin-top:8px;text-shadow:0 0 24px rgba(255,59,92,.45)}
.by{margin-top:auto;display:flex;align-items:center;gap:16px;font-size:30px;color:#cbd5ff;white-space:nowrap}
.by img{width:64px;height:48px;border-radius:6px;box-shadow:0 0 0 2px #fff,0 0 22px #f59e0b}
.by b{font-size:44px;color:#fff;text-shadow:0 0 18px rgba(245,158,11,.7)}
.foot{margin-top:22px;font-family:Orb;font-size:18px;color:#9aa3d6;line-height:1.5}.foot b{color:#22d3ee}
.lbl{position:absolute;font-family:Orb;font-weight:900;font-size:18px;letter-spacing:2px;color:#ff3b5c;text-shadow:0 2px 8px #000}
</style></head><body>
<svg id="map"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#dc2626"/></linearGradient></defs><path class="bg" d="${world.bg}"/><g id="land"></g></svg>
<div class="shade"></div>
<div class="txt"><div class="brand"><img src="${b64(path.join(ROOT, 'mogwars/icons/logo.svg'), 'image/svg+xml')}"><b>WORLD MOG <span>BATTLE</span></b></div>
<div class="kick">☠ FALL #${n} · SEASON ${cfg.season}</div>
<div class="l1"><span class="fw"><img src="${flagUrl(F)}"><span class="stamp">MOGGED</span></span><span id="nm">${name(F).toUpperCase()}</span></div>
<div class="l2">HAS BEEN MOGGED</div>
<div class="by">Conquered by <img src="${flagUrl(T)}"> <b id="wn">${name(T).toUpperCase()}</b></div>
<div class="foot">Every 12 h the weakest country falls. Who’s next?<br><b>worldmogbattle.pages.dev</b></div></div>
</body></html>`;

const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 2 });
const out = [];
for (const i of picks) {
  const f = st.falls[i];
  if (!f) continue;
  const F = f.code, T = f.to, n = i + 1;
  await p.setContent(page(F, T, n));
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(({ world, F, T, tinyF }) => {
    const NS = 'http://www.w3.org/2000/svg', g = document.getElementById('land'), svg = document.getElementById('map');
    for (const k of world.countries) if (k.d) {
      const e = document.createElementNS(NS, 'path'); e.setAttribute('d', k.d); e.dataset.c = k.c;
      e.setAttribute('class', 'c' + (k.c === T ? ' win' : k.c === F ? ' dead' : '')); g.append(e);
    }
    [...g.querySelectorAll(`[data-c="${T}"]`), ...g.querySelectorAll(`[data-c="${F}"]`)].forEach((e) => g.append(e));
    const kF = world.countries.find((k) => k.c === F);
    // parte principal de un país (sin islas lejanas)
    const main = (code) => {
      const parts = [];
      for (const e of g.querySelectorAll(`[data-c="${code}"]`)) for (const sub of e.getAttribute('d').split(/(?=M)/)) {
        const t = document.createElementNS(NS, 'path'); t.setAttribute('d', sub); g.append(t); parts.push(t.getBBox()); t.remove();
      }
      return parts.length ? parts.reduce((a, r) => (r.width * r.height > a.width * a.height ? r : a)) : null;
    };
    const bF = main(F) || { x: kF.x - 1, y: kF.y - 1, width: 2, height: 2 };
    let bT = main(T) || bF;
    // si el conquistador es enorme o está lejos, se encuadra el país caído con margen
    const far = Math.hypot(bT.x + bT.width / 2 - (bF.x + bF.width / 2), bT.y + bT.height / 2 - (bF.y + bF.height / 2));
    if (bT.width > 120 || far > 90) bT = { x: bF.x - 20, y: bF.y - 14, width: bF.width + 40, height: bF.height + 28 };
    const x0 = Math.min(bF.x, bT.x), y0 = Math.min(bF.y, bT.y), x1 = Math.max(bF.x + bF.width, bT.x + bT.width), y1 = Math.max(bF.y + bF.height, bT.y + bT.height);
    const w = x1 - x0, h = y1 - y0;
    const vw = Math.max(w / 0.36, h / 0.6 * 1200 / 675, 40), vh = vw * 675 / 1200;
    svg.setAttribute('viewBox', `${x0 + w / 2 - vw * 0.72} ${y0 + h / 2 - vh / 2} ${vw} ${vh}`);
    const mark = (r, cls) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', kF.x); c.setAttribute('cy', kF.y); c.setAttribute('r', r); c.setAttribute('class', cls); g.append(c); return c; };
    if (tinyF) { mark(vw / 160, 'dead'); mark(vw / 70, 'dead').setAttribute('fill', 'none'); }
    const pt = svg.createSVGPoint(); pt.x = kF.x; pt.y = kF.y; const s = pt.matrixTransform(g.getScreenCTM());
    const l = document.createElement('div'); l.className = 'lbl'; l.style.left = Math.min(1100, s.x + 26) + 'px'; l.style.top = Math.max(10, s.y - 44) + 'px'; l.textContent = '☠ ' + F; document.body.append(l);
    // nombres largos: se reduce la letra hasta que quepan
    for (const [id, max] of [['nm', 560], ['wn', 420]]) { const e = document.getElementById(id); let fs = parseFloat(getComputedStyle(e).fontSize); while (e.scrollWidth > max && fs > 28) { fs -= 2; e.style.fontSize = fs + 'px'; } }
  }, { world, F, T, tinyF: !!W[F]?.tiny || !W[F]?.d });
  const base = `fall-${n}-${F}`;
  const png = path.join(OUT, `${base}.png`);
  await p.screenshot({ path: png });
  const lines = [
    `☠️ Fall #${n} in World Mog Battle: ${name(F)} ${flagEmoji(F)} got mogged by ${name(T)} ${flagEmoji(T)}`,
    '',
    `Every 12 h the weakest country falls. ${alive} countries left.`,
    next ? `⚠️ Next in danger: ${name(next)} ${flagEmoji(next)}` : null,
    '',
    `Defend yours with a selfie 👇`,
    `${SITE}/c/${T}`,
  ].filter((x) => x !== null);
  const text = lines.join('\n');
  fs.writeFileSync(path.join(OUT, `${base}.txt`), text + '\n');
  out.push({ n, fallen: F, by: T, at: new Date(f.t).toISOString(), png, text });
}
await browser.close();
console.log(JSON.stringify({ players, alive, falls: out }, null, 2));
