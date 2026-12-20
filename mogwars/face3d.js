// Dibuja una cara media en 3D (WebGL) como un escáner holográfico: superficie translúcida con
// relieve (oclusión ambiental), malla, nube de puntos, ojos con iris luminoso y un barrido de luz.
// pts: Float32Array(478*3) normalizada (x a la derecha de la imagen, y hacia abajo, z negativa hacia la cámara).
// Modo «misterio» (país sin jugadores): la misma cara neutra, oscura y con interferencias.

const VS = `
attribute vec3 p; attribute vec3 n; attribute vec3 k; attribute vec2 a; attribute vec2 e;
uniform mat3 R; uniform float s; uniform float zoff; uniform float time; uniform float myst; uniform float ps;
varying vec3 vn; varying vec3 vk; varying vec2 va; varying vec2 ve; varying vec3 vq;
void main(){
  vec3 q = R * p;
  float g = step(0.93, fract(time * 0.37)) * myst;                 // interferencia ocasional
  q.x += g * sin(q.y * 60.0 + time * 40.0) * 0.03;
  vn = R * n; vk = k; va = a; ve = e; vq = p;
  gl_Position = vec4(q.x*s, q.y*s, -q.z*0.25 + zoff, 1.0);
  gl_PointSize = ps;
}`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vn; varying vec3 vk; varying vec2 va; varying vec2 ve; varying vec3 vq;
uniform vec3 c1; uniform vec3 c2; uniform float mode; uniform float irisR; uniform float time; uniform float myst;
void main(){
  float band = fract(time * 0.18) * 3.2 - 1.6;                     // barrido vertical
  float scan = smoothstep(0.09, 0.0, abs(vq.y + band)) * (1.0 - myst * 0.7);
  float lines = 0.75 + 0.25 * sin(gl_FragCoord.y * 1.7);           // líneas de pantalla
  float dim = 1.0 - myst * 0.45;
  if (mode > 3.5) {                                                  // puntos
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    gl_FragColor = vec4(mix(c2, vec3(1.0), 0.4) * dim, (1.0 - r * 2.0) * (0.85 + scan));
    return;
  }
  if (mode > 2.5) { gl_FragColor = vec4(c2 * dim, (0.3 + scan * 0.9) * lines); return; }   // malla
  if (mode > 1.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0); return; }                       // boca
  if (mode > 0.5) {                                                  // ojo
    float d = length(ve) / irisR;
    float ring = smoothstep(0.7, 0.95, d) * smoothstep(1.08, 0.95, d) * 0.8;
    float ang = atan(ve.y, ve.x);
    float iris = smoothstep(1.0, 0.45, d) * (0.6 + 0.4 * sin(ang * 24.0));
    vec3 col = c2 * (ring * 1.6 + iris * 0.5) + vec3(1.0) * smoothstep(0.16, 0.05, length(ve / irisR - vec2(-0.3, 0.32)));
    col *= 1.0 - smoothstep(0.42, 0.34, d) * 0.9;                    // pupila
    gl_FragColor = vec4(col * dim, (0.25 + ring + iris * 0.6) * dim); return;
  }
  vec3 N = normalize(vn);
  float ao = va.x * va.x;
  float dif = max(dot(N, normalize(vec3(-0.4, 0.5, 0.8))), 0.0);
  float fr = pow(1.0 - max(N.z, 0.0), 2.2);
  vec3 col = c1 * (0.35 + dif * 1.25) * mix(0.3, 1.0, ao) + c2 * fr * 1.5 + c2 * scan * 1.1;
  col *= vk;
  float fade = 1.0 - smoothstep(0.05, 0.95, va.y);
  gl_FragColor = vec4(col * lines * dim, (0.7 + fr * 0.3 + scan * 0.3) * fade);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

// --- geometría ---
export function normalsOf(P, T, nv) {
  const nrm = new Float32Array(nv * 3);
  for (let j = 0; j < T.length; j += 3) {
    const a = T[j] * 3, b = T[j + 1] * 3, c = T[j + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  for (let i = 0; i < nv; i++) {
    const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
    nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l;
  }
  return nrm;
}

/**
 * Una subdivisión 1→4 con teselado de Phong: los puntos medios se curvan según las normales,
 * salvo en los bordes (contorno de ojos, boca y cara) para que encajen los rellenos.
 * attrs: lista de [array, tamaño] que se interpolan en los puntos medios.
 */
export function subdivide(P, T, attrs) {
  const nv0 = P.length / 3;
  const nrm = normalsOf(P, T, nv0);
  const count = new Map();
  const key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  for (let j = 0; j < T.length; j += 3) for (const [a, b] of [[T[j], T[j + 1]], [T[j + 1], T[j + 2]], [T[j + 2], T[j]]]) count.set(key(a, b), (count.get(key(a, b)) || 0) + 1);
  const mid = new Map();
  const outP = Array.from(P);
  const outA = attrs.map(([arr]) => Array.from(arr));
  let nv = nv0;
  const alpha = 0.7;
  const midOf = (a, b) => {
    const kk = key(a, b);
    if (mid.has(kk)) return mid.get(kk);
    const m = [0, 1, 2].map((i) => (P[a * 3 + i] + P[b * 3 + i]) / 2);
    let q = m;
    if (count.get(kk) > 1) {
      const proj = (v) => {
        const d = (m[0] - P[v * 3]) * nrm[v * 3] + (m[1] - P[v * 3 + 1]) * nrm[v * 3 + 1] + (m[2] - P[v * 3 + 2]) * nrm[v * 3 + 2];
        return [0, 1, 2].map((i) => m[i] - d * nrm[v * 3 + i]);
      };
      const pa = proj(a), pb = proj(b);
      q = [0, 1, 2].map((i) => (1 - alpha) * m[i] + alpha * (pa[i] + pb[i]) / 2);
    }
    outP.push(...q);
    attrs.forEach(([arr, sz], t) => { for (let i = 0; i < sz; i++) outA[t].push((arr[a * sz + i] + arr[b * sz + i]) / 2); });
    mid.set(kk, nv);
    return nv++;
  };
  const outT = [];
  for (let j = 0; j < T.length; j += 3) {
    const a = T[j], b = T[j + 1], c = T[j + 2];
    const ab = midOf(a, b), bc = midOf(b, c), ca = midOf(c, a);
    outT.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { P: Float32Array.from(outP), T: outT, A: outA.map((x) => Float32Array.from(x)) };
}

// Direcciones fijas para la oclusión (hemisferio, espiral ponderada por coseno).
const RAYS = (() => {
  const out = [], n = 20;
  for (let i = 0; i < n; i++) {
    const z = Math.sqrt(1 - (i + 0.5) / n);
    const r = Math.sqrt(1 - z * z), t = i * 2.39996;
    out.push([r * Math.cos(t), r * Math.sin(t), z]);
  }
  return out;
})();

/** Oclusión ambiental por vértice (1 = al aire, 0 = tapado) lanzando rayos contra la malla. */
export function ambientOcclusion(P, T, nrm, nv) {
  const ao = new Float32Array(nv);
  const tris = [];
  for (let j = 0; j < T.length; j += 3) tris.push([T[j] * 3, T[j + 1] * 3, T[j + 2] * 3]);
  const hit = (ox, oy, oz, dx, dy, dz) => {
    for (const [a, b, c] of tris) {
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
      const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-9 && det < 1e-9) continue;
      const inv = 1 / det;
      const tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2];
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-4 && t < 0.9) return true;
    }
    return false;
  };
  for (let i = 0; i < nv; i++) {
    const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    // base ortonormal alrededor de la normal
    let tx = Math.abs(nx) < 0.9 ? 1 : 0, ty = tx ? 0 : 1, tz = 0;
    let bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
    tx = by * nz - bz * ny; ty = bz * nx - bx * nz; tz = bx * ny - by * nx;
    const ox = P[i * 3] + nx * 0.01, oy = P[i * 3 + 1] + ny * 0.01, oz = P[i * 3 + 2] + nz * 0.01;
    let free = 0;
    for (const [rx, ry, rz] of RAYS) {
      const dx = tx * rx + bx * ry + nx * rz, dy = ty * rx + by * ry + ny * rz, dz = tz * rx + bz * ry + nz * rz;
      if (!hit(ox, oy, oz, dx, dy, dz)) free++;
    }
    ao[i] = free / RAYS.length;
  }
  return ao;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{tri:number[], feats:object, fills:object}} mesh
 * @returns {{set:(pts:Float32Array|null, opts?:object)=>void, stop:()=>void}}
 */
export function faceView(canvas, mesh) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  if (!gl) return { set() {}, stop() {}, ok: false };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return { set() {}, stop() {}, ok: false }; }
  gl.useProgram(prog);
  const loc = (n) => gl.getAttribLocation(prog, n);
  const u = (n) => gl.getUniformLocation(prog, n);
  const buf = { p: gl.createBuffer(), n: gl.createBuffer(), k: gl.createBuffer(), a: gl.createBuffer(), e: gl.createBuffer() };
  const bufI = gl.createBuffer(), bufL = gl.createBuffer();
  const N = 478;
  // tono por vértice: labios y cejas algo más marcados
  const kind = new Float32Array(N * 3).fill(1);
  const tint = (list, c) => { for (const i of list) kind.set(c, i * 3); };
  tint(mesh.feats.lips, [1.25, 0.85, 1.15]);
  tint(mesh.feats.brows, [1.35, 1.35, 1.45]);
  // centro del iris de cada vértice del contorno de los ojos (según los abanicos de relleno)
  const eyeC = new Int16Array(N).fill(-1);
  const E = mesh.fills.eyes;
  for (let j = 0; j < E.length; j += 3) { eyeC[E[j]] = E[j]; eyeC[E[j + 1]] = E[j]; eyeC[E[j + 2]] = E[j]; }
  // vértices del contorno exterior de la cara (se difuminan)
  const edge = new Float32Array(N);
  for (const i of mesh.feats.oval) edge[i] = 1;
  // aristas de la malla base (para dibujar el alambre)
  const es = new Set(), lines = [];
  const T0 = mesh.tri;
  for (let j = 0; j < T0.length; j += 3) for (const [x, y] of [[T0[j], T0[j + 1]], [T0[j + 1], T0[j + 2]], [T0[j + 2], T0[j]]]) {
    const kk = x < y ? x * 1000 + y : y * 1000 + x;
    if (!es.has(kk)) { es.add(kk); lines.push(x, y); }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufL); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(lines), gl.STATIC_DRAW);
  gl.enable(gl.BLEND);
  let raf = 0, has = false, nSkin = 0, nEyes = 0, irisR = 0.1, myst = 0;
  const t0 = performance.now();
  let c1 = [0.42, 0.36, 0.95], c2 = [0.35, 0.85, 1.0];

  function upload(src) {
    // a coordenadas de pantalla: x derecha, y arriba, z hacia el observador; centrado
    const P = new Float32Array(N * 3);
    let cy = 0;
    for (let i = 0; i < N; i++) cy += src[i * 3 + 1];
    cy /= N;
    for (let i = 0; i < N; i++) { P[i * 3] = src[i * 3]; P[i * 3 + 1] = -(src[i * 3 + 1] - cy); P[i * 3 + 2] = -src[i * 3 + 2]; }
    const ao = ambientOcclusion(P, mesh.tri, normalsOf(P, mesh.tri, N), N);
    const ao0 = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { ao0[i * 2] = ao[i]; ao0[i * 2 + 1] = edge[i]; }
    const e0 = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) if (eyeC[i] >= 0) { e0[i * 2] = P[i * 3] - P[eyeC[i] * 3]; e0[i * 2 + 1] = P[i * 3 + 1] - P[eyeC[i] * 3 + 1]; }
    const ir = (c, ring) => ring.reduce((s, j) => s + Math.hypot(P[j * 3] - P[c * 3], P[j * 3 + 1] - P[c * 3 + 1]), 0) / ring.length;
    irisR = (ir(468, [469, 470, 471, 472]) + ir(473, [474, 475, 476, 477])) / 2 || 0.1;
    let g = { P, T: mesh.tri, A: [kind, ao0, e0] };
    for (let l = 0; l < 2; l++) g = subdivide(g.P, g.T, [[g.A[0], 3], [g.A[1], 2], [g.A[2], 2]]);
    const nv = g.P.length / 3;
    const nrm = normalsOf(g.P, g.T, nv);
    const put = (b, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); };
    put(buf.p, g.P); put(buf.n, nrm); put(buf.k, g.A[0]); put(buf.a, g.A[1]); put(buf.e, g.A[2]);
    const idx = new Uint16Array([...g.T, ...mesh.fills.eyes]);
    nSkin = g.T.length; nEyes = mesh.fills.eyes.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
    has = true;
  }

  const attr = (name, b, sz) => { const l = loc(name); if (l < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 0, 0); };
  function frame(now) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (has) {
      const t = (now - t0) / 1000;
      const a = Math.sin(t / 2.6) * 0.5; // gira de un lado a otro
      const c = Math.cos(a), s = Math.sin(a);
      gl.uniformMatrix3fv(u('R'), false, new Float32Array([c, 0, -s, 0, 1, 0, s, 0, c]));
      gl.uniform3fv(u('c1'), c1); gl.uniform3fv(u('c2'), c2);
      gl.uniform1f(u('irisR'), irisR); gl.uniform1f(u('time'), t); gl.uniform1f(u('myst'), myst);
      const asp = w / h;
      gl.uniform1f(u('s'), asp >= 1 ? 0.82 / asp : 0.82);
      gl.uniform1f(u('ps'), 2.2 * dpr);
      attr('p', buf.p, 3); attr('n', buf.n, 3); attr('k', buf.k, 3); attr('a', buf.a, 2); attr('e', buf.e, 2);
      // superficie: primero escribe profundidad sin color, luego se pinta solo la capa delantera
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufI);
      gl.uniform1f(u('zoff'), 0);
      gl.colorMask(false, false, false, false);
      gl.uniform1f(u('mode'), 0); gl.drawElements(gl.TRIANGLES, nSkin, gl.UNSIGNED_SHORT, 0);
      gl.colorMask(true, true, true, true);
      gl.drawElements(gl.TRIANGLES, nSkin, gl.UNSIGNED_SHORT, 0);
      // capas de luz (aditivas): ojos, malla y puntos
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.uniform1f(u('zoff'), 0.004);
      gl.uniform1f(u('mode'), 1); gl.drawElements(gl.TRIANGLES, nEyes, gl.UNSIGNED_SHORT, nSkin * 2);
      gl.uniform1f(u('zoff'), -0.003);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufL);
      gl.uniform1f(u('mode'), 3); gl.drawElements(gl.LINES, lines.length, gl.UNSIGNED_SHORT, 0);
      gl.uniform1f(u('mode'), 4); gl.drawArrays(gl.POINTS, 0, 468);
      gl.depthMask(true);
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return {
    ok: true,
    /** opts: {c1, c2} colores; {mystery:true} cara sin datos */
    set(pts, opts = {}) {
      if (opts.c1) c1 = opts.c1; if (opts.c2) c2 = opts.c2;
      if ('mystery' in opts) myst = opts.mystery ? 1 : 0;
      if (pts) upload(pts);
    },
    stop() { cancelAnimationFrame(raf); },
  };
}
