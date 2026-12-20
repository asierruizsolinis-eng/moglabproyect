// Dibuja una cara media en 3D (WebGL) como una escultura iluminada que gira despacio.
// pts: Float32Array(478*3) normalizada (x a la derecha de la imagen, y hacia abajo, z negativa hacia la cámara).

const VS = `
attribute vec3 p; attribute vec3 n; attribute vec3 k;
uniform mat3 R; uniform float s; uniform float zoff;
varying vec3 vn; varying vec3 vk;
void main(){ vec3 q = R * p; vn = R * n; vk = k; gl_Position = vec4(q.x*s, q.y*s, -q.z*0.25 + zoff, 1.0); }`;
const FS = `
precision mediump float;
varying vec3 vn; varying vec3 vk;
uniform vec3 base; uniform vec3 rim; uniform vec3 fill; uniform float useFill;
void main(){
  vec3 N = normalize(vn);
  vec3 L1 = normalize(vec3(-0.45, 0.55, 0.75));
  vec3 L2 = normalize(vec3(0.7, -0.1, 0.5));
  float d = max(dot(N, L1), 0.0) * 0.85 + max(dot(N, L2), 0.0) * 0.25 + 0.18;
  vec3 H = normalize(L1 + vec3(0.0, 0.0, 1.0));
  float sp = pow(max(dot(N, H), 0.0), 28.0) * 0.35;
  float r = pow(1.0 - max(N.z, 0.0), 2.5);
  vec3 col = useFill > 0.5 ? fill : base * vk;
  float rr = useFill > 0.5 ? 0.0 : 0.9;
  gl_FragColor = vec4(col * d + sp * (1.0 - useFill) + rim * r * rr, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{tri:number[], feats:object}} mesh
 * @returns {{set:(pts:Float32Array|null, opts?:object)=>void, stop:()=>void}}
 */
export function faceView(canvas, mesh) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  if (!gl) return { set() {}, stop() {}, ok: false };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog); gl.useProgram(prog);
  const loc = (n) => gl.getAttribLocation(prog, n);
  const u = (n) => gl.getUniformLocation(prog, n);
  const bufP = gl.createBuffer(), bufN = gl.createBuffer(), bufK = gl.createBuffer(), bufI = gl.createBuffer();
  const N = 478;
  // tono por vértice (multiplica al color base): labios rosados, cejas más oscuras
  const kind = new Float32Array(N * 3).fill(1);
  const tint = (list, c) => { for (const i of list) kind.set(c, i * 3); };
  tint(mesh.feats.lips, [1.0, 0.66, 0.72]);
  tint(mesh.feats.brows, [0.5, 0.48, 0.56]);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufK); gl.bufferData(gl.ARRAY_BUFFER, kind, gl.STATIC_DRAW);
  const idxAll = new Uint16Array([...mesh.tri, ...mesh.fills.eyes, ...mesh.fills.mouth]);
  const nSkin = mesh.tri.length, nEyes = mesh.fills.eyes.length, nMouth = mesh.fills.mouth.length;
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufI); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxAll, gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  let raf = 0, t0 = performance.now(), has = false;
  let base = [0.78, 0.8, 0.88], rim = [0.45, 0.35, 1.0];

  function upload(src) {
    // a coordenadas de pantalla: x derecha, y arriba, z hacia el observador; centrado
    const P = new Float32Array(N * 3);
    let cy = 0;
    for (let i = 0; i < N; i++) cy += src[i * 3 + 1];
    cy /= N;
    for (let i = 0; i < N; i++) { P[i * 3] = src[i * 3]; P[i * 3 + 1] = -(src[i * 3 + 1] - cy); P[i * 3 + 2] = -src[i * 3 + 2]; }
    const nrm = new Float32Array(N * 3);
    const T = mesh.tri;
    for (let j = 0; j < T.length; j += 3) {
      const a = T[j] * 3, b = T[j + 1] * 3, c = T[j + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      for (const v of [a, b, c]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bufP); gl.bufferData(gl.ARRAY_BUFFER, P, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufN); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.DYNAMIC_DRAW);
    has = true;
  }

  function frame(now) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (has) {
      const a = Math.sin((now - t0) / 2200) * 0.45; // gira de un lado a otro
      const c = Math.cos(a), s = Math.sin(a);
      gl.uniformMatrix3fv(u('R'), false, new Float32Array([c, 0, -s, 0, 1, 0, s, 0, c]));
      gl.uniform1f(u('s'), 0.5);
      gl.uniform3fv(u('base'), base); gl.uniform3fv(u('rim'), rim);
      const asp = w / h;
      gl.uniform1f(u('s'), asp >= 1 ? 0.82 / asp : 0.82);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufP); gl.enableVertexAttribArray(loc('p')); gl.vertexAttribPointer(loc('p'), 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufN); gl.enableVertexAttribArray(loc('n')); gl.vertexAttribPointer(loc('n'), 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufK); gl.enableVertexAttribArray(loc('k')); gl.vertexAttribPointer(loc('k'), 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufI);
      gl.uniform1f(u('useFill'), 0); gl.uniform1f(u('zoff'), 0);
      gl.drawElements(gl.TRIANGLES, nSkin, gl.UNSIGNED_SHORT, 0);
      // ojos y boca un poco por detrás de la piel
      gl.uniform1f(u('useFill'), 1); gl.uniform1f(u('zoff'), 0.01);
      gl.uniform3fv(u('fill'), [0.2, 0.2, 0.28]);
      gl.drawElements(gl.TRIANGLES, nEyes, gl.UNSIGNED_SHORT, nSkin * 2);
      gl.uniform3fv(u('fill'), [0.25, 0.08, 0.12]);
      gl.drawElements(gl.TRIANGLES, nMouth, gl.UNSIGNED_SHORT, (nSkin + nEyes) * 2);
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return {
    ok: true,
    set(pts, opts = {}) { if (opts.base) base = opts.base; if (opts.rim) rim = opts.rim; if (pts) upload(pts); },
    stop() { cancelAnimationFrame(raf); },
  };
}
