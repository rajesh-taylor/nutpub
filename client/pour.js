// The pour (wn14b's look f, pour A; wn14a builds it): the door phone's welcome. A liquid rises in a third of a second with
// a moving surface, bubbles in streams and a creamy head of soft cells that settles. It starts neutral grey the moment
// a code is read and takes the answer's colour when the server answers, so the wait reads as the pour. Kept dim for a
// dark room (never brighter than about 0.3 of the colour, as beepos's background); still when the phone asks for less
// motion; a plain CSS fill where WebGL isn't there. One small WebGL program, one full-screen triangle.
const FRAG = `precision mediump float;
uniform vec2 r; uniform float t, lvl, foam, mixc, wob; uniform vec3 c0, c1, bg;
float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec2 h2(vec2 q) { return fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))) * 43758.5453); }
float cells(vec2 q) {
  vec2 i = floor(q), f = fract(q); float d = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = h2(i + g); o = 0.5 + 0.35 * sin(t * 0.6 + 6.2831 * o);
    d = min(d, length(g + o - f));
  }
  return d;
}
void main() {
  vec2 px = gl_FragCoord.xy, p = px / r;
  vec3 tint = mix(c0, c1, mixc);
  float wv = wob * (0.009 * sin(p.x * 7.0 + t * 6.5) + 0.004 * sin(p.x * 19.0 - t * 10.0));
  float surf = lvl + wv;
  float top = surf + foam + 0.6 * wv + 0.002 * sin(p.x * 31.0 + t * 3.0);
  vec3 col = bg;
  if (p.y < surf) {
    float k = 0.20 + 0.12 * smoothstep(0.0, surf, p.y);
    k *= 1.0 - 0.35 * pow(abs(p.x - 0.5) * 2.0, 3.0);
    vec3 liq = mix(bg, tint, k);
    float b = 0.0;
    for (int i = 0; i < 36; i++) {
      float fi = float(i);
      float lane = floor(h(fi) * 7.0) / 7.0 + 0.07 + 0.02 * h(fi + 2.0);
      float sp = 0.05 + 0.10 * h(fi + 7.0);
      float y = fract(h(fi + 3.0) + t * sp) * surf;
      float x = lane + 0.006 * sin(t * 3.0 + fi * 1.7);
      float rad = (1.2 + 2.2 * h(fi + 11.0)) / r.y;
      float d = length(vec2((p.x - x) * r.x / r.y, p.y - y));
      b += smoothstep(rad + 1.2 / r.y, rad, d) * (0.5 + 0.5 * smoothstep(rad * 0.2, rad, d));
    }
    col = liq + vec3(0.95, 0.9, 0.8) * min(b, 1.0) * 0.16;
  }
  float inFoam = smoothstep(surf - 0.004, surf + 0.003, p.y) * (1.0 - smoothstep(top - 0.003, top, p.y));
  if (inFoam > 0.0) {
    float c = cells(px / (7.0 * r.y / 915.0)) * 0.6 + cells(px / (3.5 * r.y / 915.0)) * 0.4;
    float shade = 0.84 + 0.16 * smoothstep(0.15, 0.75, c);
    float depth = clamp((top - p.y) / max(foam, 0.001), 0.0, 1.0);
    vec3 cream = vec3(0.93, 0.88, 0.77) * shade * (1.0 - 0.25 * depth);
    col = mix(col, cream, inFoam * (0.7 - 0.25 * depth));
  }
  gl_FragColor = vec4(col, 1.0);
}`;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const NEUTRAL = '#8a8578';
const FULL = 0.34; // seconds to the top
const TINT_FROM = 0.18; // the colour comes no sooner than this, over 0.12 s

// The canvas and its program, made once and kept for the night: compiling them took the first 0.13 s of every pour on an
// iPhone, so the liquid was already at the top when it showed (the dark-room test, wn14c). warmPour() does it on Ready,
// with one hidden draw, so the first scan rises too. null: no WebGL here (the CSS fill instead).
let kit;
function makeKit() {
  const cv = Object.assign(document.createElement('canvas'), { className: 'pour' });
  cv.setAttribute('aria-hidden', 'true');
  const gl = cv.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const at = {};
  const u = (n) => (at[n] ??= gl.getUniformLocation(pr, n));
  const size = () => { const dpr = Math.min(2, devicePixelRatio || 1); const w = Math.round(innerWidth * dpr); const h = Math.round(innerHeight * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } gl.viewport(0, 0, w, h); };
  return { cv, gl, u, size };
}
const theKit = () => { if (kit === undefined || kit?.gl.isContextLost()) kit = makeKit(); return kit; };
export function warmPour() {
  const k = theKit();
  if (!k) return;
  k.size();
  k.gl.uniform2f(k.u('r'), k.cv.width, k.cv.height);
  k.gl.drawArrays(k.gl.TRIANGLES, 0, 3);
  k.gl.finish();
}

// Starts the pour behind everything in `root`, neutral grey. .colour(hex) when the answer comes; .stop() to take it away.
export function startPour(root, { bg = '#050914' } = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const k = theKit();
  if (!k) {
    const el = Object.assign(document.createElement('canvas'), { className: 'pour css' });
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--tint', NEUTRAL);
    root.prepend(el);
    return { colour: (c) => el.style.setProperty('--tint', c), stop: () => el.remove(), css: true };
  }
  const { cv, gl, u, size } = k;
  let raf = 0;
  let tintAt = null;
  size();
  gl.uniform3fv(u('c0'), rgb(NEUTRAL)); gl.uniform3fv(u('c1'), rgb(NEUTRAL)); gl.uniform3fv(u('bg'), rgb(bg));
  const ease = (x) => 1 - (1 - x) ** 3;
  const draw = (s) => {
    const fill = reduce ? 1 : ease(Math.min(1, s / FULL));
    const settle = reduce ? 1 : Math.min(1, Math.max(0, (s - FULL) / 1.2));
    gl.uniform2f(u('r'), cv.width, cv.height);
    gl.uniform1f(u('t'), reduce ? 2 : s);
    gl.uniform1f(u('foam'), 0.03 - 0.016 * settle);
    gl.uniform1f(u('lvl'), fill * (0.93 - (0.03 - 0.016 * settle)) - (1 - fill) * 0.05);
    gl.uniform1f(u('mixc'), tintAt == null ? 0 : reduce ? 1 : Math.min(1, Math.max(0, (s - tintAt) / 0.12)));
    gl.uniform1f(u('wob'), reduce ? 0 : s < FULL ? 1 : Math.exp(-(s - FULL) * 2.5));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  draw(0); // never the last pour's picture
  root.prepend(cv);
  let t0 = null; // the rise starts with the first frame on screen, not with the read
  const secs = () => (t0 == null ? 0 : (performance.now() - t0) / 1000);
  const frame = () => { t0 ??= performance.now(); draw(secs()); if (!reduce && secs() < Math.max(4, (tintAt ?? 0) + 1)) raf = requestAnimationFrame(frame); }; // still once settled: no battery spent
  addEventListener('resize', size);
  raf = requestAnimationFrame(frame);
  return {
    colour(hex) {
      gl.uniform3fv(u('c1'), rgb(hex));
      tintAt = Math.max(TINT_FROM, secs());
      if (reduce) draw(9);
      else { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }
    },
    stop() { cancelAnimationFrame(raf); removeEventListener('resize', size); cv.remove(); },
  };
}
