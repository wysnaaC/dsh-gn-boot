import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HEAD, EYES, BUST, COLORS, shoulderPlate } from './head.js';

const qs = new URLSearchParams(location.search);
const FREEZE = qs.has('freeze');
const DEMO = qs.has('demo');
const TOK = qs.get('tok');
const NOKEY = qs.has('nokey');
if (TOK) document.title = 'GN-0000 ' + TOK;

const DRIVE_X = 2.2;
const HEAD_Y = 2.5;
const HEAD_S = 1.55;

const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const easeOut = (x) => { x = Math.min(1, Math.max(0, x)); return 1 - Math.pow(1 - x, 3); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;

const $ = (id) => document.getElementById(id);
const dbg = $('dbg');
window.addEventListener('error', (e) => {
  dbg.textContent += `\n${e.message} @${e.filename}:${e.lineno}`;
  post('pageerror', { msg: `${e.message} @${e.filename}:${e.lineno}` });
});
window.addEventListener('unhandledrejection', (e) => {
  dbg.textContent += `\n${e.reason}`;
  post('pageerror', { msg: String(e.reason) });
});

// ---------- renderer ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02050a);
const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight), 1.0, 0.62, 0.1
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------- helpers ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function samplePolyline(pts, closed, spacing, out) {
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.round(len / spacing));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
    }
  }
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const headToWorld = (p) => [p[0] * HEAD_S, p[1] * HEAD_S + HEAD_Y];

// ---------- cloud: head + bust + stars ----------
const cloudUniforms = {
  uProg: { value: 0 },
  uConv: { value: 0 },
  uStar: { value: 0 },
  uTime: { value: 0 },
  uTrans: { value: 0 },
  uSize: { value: 3 },
  uPR: { value: renderer.getPixelRatio() }
};

const CLOUD_VS = `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec3 aRect;
attribute float aDelay;
attribute float aSize;
attribute float aKind;
attribute vec3 aColor;
uniform float uProg, uConv, uStar, uTime, uTrans, uSize, uPR;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float p = clamp((uProg - aDelay) / max(0.001, 1.0 - aDelay), 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);
  float kind = aKind;
  float pp = mix(1.0, p, kind);
  vec3 pos = mix(aFrom, aTo, pp);
  float sw = (1.0 - pp) * pp * 4.0;
  pos += vec3(sin(aDelay * 41.0 + uTime * 3.1), cos(aDelay * 29.0 + uTime * 2.7), sin(aDelay * 17.0))
         * sw * 0.42;
  float c = clamp((uConv - aDelay * 0.55) / 0.45, 0.0, 1.0);
  c = c * c * (3.0 - 2.0 * c);
  pos = mix(pos, aRect, c);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float fly = sin(c * 3.14159);
  float px = uSize * aSize * (1.0 + 0.3 * fly) * uPR * (12.0 / max(0.5, -mv.z));
  gl_PointSize = clamp(px, 1.0, 64.0);
  vec3 red = vec3(1.0, 0.07, 0.12);
  vColor = mix(aColor, red, uTrans * 0.9);
  vColor = mix(vColor, vec3(0.42, 1.0, 0.74), c * 0.8);
  vAlpha = mix(uStar, pp, kind) * mix(1.0, 0.75 + 0.25 * sin(uTime * 2.0 + aDelay * 30.0), kind);
  vAlpha *= 1.0 + 0.5 * fly;
}`;

const CLOUD_FS = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.05, length(d));
  gl_FragColor = vec4(vColor * a * a * vAlpha, 1.0);
}`;

function buildCloud() {
  const rand = rng(20260000);
  const from = [], to = [], rect = [], delay = [], size = [], kind = [], color = [];

  const push = (p, col, d, s, k) => {
    const r = 2.6 + rand() * 4.4, a = rand() * Math.PI * 2, b = (rand() - 0.5) * 1.2;
    from.push(Math.cos(a) * r * 1.3, Math.sin(a) * r + 1.2, b - 1.0);
    to.push(p[0], p[1], p[2] || 0);
    rect.push(0, 0, 0);
    delay.push(d);
    size.push(s);
    kind.push(k);
    color.push(col[0], col[1], col[2]);
  };

  // head outlines
  for (const shape of HEAD) {
    const pts = [];
    samplePolyline(shape.p, shape.closed, 0.012, pts);
    const col = COLORS[shape.c];
    for (const p of pts) {
      const w = headToWorld(p);
      const dist = Math.hypot(p[0], p[1] - 0.5) / 1.9;
      push(w, col, clamp01(dist * 0.32 + rand() * 0.08), 0.9 + rand() * 0.5, 1);
    }
  }

  // solid fills for the small coloured parts (V fin, chin, forehead sensor)
  for (const shape of HEAD) {
    if (!shape.closed || shape.c === 'armor') continue;
    const col = COLORS[shape.c];
    const xs = shape.p.map((q) => q[0]), ys = shape.p.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const area = (x1 - x0) * (y1 - y0);
    const want = Math.round(area * 2600);
    let got = 0, guard = 0;
    while (got < want && guard++ < want * 12) {
      const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
      if (!pointInPoly(x, y, shape.p)) continue;
      const w = headToWorld([x, y]);
      push(w, [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6], 0.05 + rand() * 0.25, 0.8 + rand() * 0.4, 1);
      got++;
    }
  }

  // head interior fill
  const solids = HEAD.filter((s) => s.closed && (s.c === 'armor' || s.c === 'chin')).map((s) => s.p);
  let filled = 0;
  while (filled < 1800) {
    const x = (rand() - 0.5) * 1.8, y = -1.0 + rand() * 2.0;
    if (!solids.some((poly) => pointInPoly(x, y, poly))) continue;
    const w = headToWorld([x, y]);
    push(w, [0.14, 0.36, 0.56], 0.12 + rand() * 0.32, 0.5 + rand() * 0.4, 1);
    filled++;
  }

  // bust + shoulder plates
  const bustShapes = BUST.map((s) => ({ ...s, p: s.p.map((q) => [q[0], q[1]]) }));
  for (const side of [-1, 1]) {
    bustShapes.push({ c: 'armor', closed: true, w: 0.9, p: shoulderPlate(side * DRIVE_X, 0, 1.86) });
  }
  for (const shape of bustShapes) {
    const pts = [];
    samplePolyline(shape.p, shape.closed, 0.02, pts);
    const col = COLORS[shape.c];
    for (const p of pts) push([p[0], p[1], 0], col, 0.28 + rand() * 0.3, 0.85 + rand() * 0.4, 1);
  }

  // stars
  for (let i = 0; i < 1700; i++) {
    const x = (rand() - 0.5) * 70, y = (rand() - 0.5) * 40, z = -6 - rand() * 44;
    const b = 0.25 + rand() * 0.75;
    from.push(x, y, z);
    to.push(x, y, z);
    rect.push(0, 0, 0);
    delay.push(rand());
    size.push(0.35 + rand() * 0.75);
    kind.push(0);
    const tint = rand();
    color.push(0.35 * b + (tint > 0.8 ? 0.25 : 0), 0.62 * b, 0.85 * b);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(to.length), 3));
  g.setAttribute('aFrom', new THREE.Float32BufferAttribute(from, 3));
  g.setAttribute('aTo', new THREE.Float32BufferAttribute(to, 3));
  g.setAttribute('aRect', new THREE.Float32BufferAttribute(rect, 3));
  g.setAttribute('aDelay', new THREE.Float32BufferAttribute(delay, 1));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(color, 3));

  const m = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: CLOUD_VS,
    fragmentShader: CLOUD_FS,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  return points;
}

// ---------- GN drive ----------
const RING_SPEC = [
  { r: 0.46, t: 0.022, arc: 300, at: 0, sp: 1.9, c: 'g', o: 0.95 },
  { r: 0.62, t: 0.012, arc: 170, at: 40, sp: -2.6, c: 'c', o: 0.75 },
  { r: 0.80, t: 0.028, arc: 115, at: 200, sp: 3.4, c: 'g', o: 0.9 },
  { r: 0.98, t: 0.010, arc: 240, at: 90, sp: -1.5, c: 'c', o: 0.6 },
  { r: 1.20, t: 0.020, arc: 85, at: 10, sp: 4.2, c: 'g', o: 0.85 },
  { r: 1.42, t: 0.008, arc: 320, at: 60, sp: -0.9, c: 'c', o: 0.45 }
];
const RING_COL = { g: new THREE.Color(0x6cffb0), c: new THREE.Color(0x46c8ff) };

const CORE_FS = `
uniform vec3 uColor;
uniform float uPower;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.6);
  gl_FragColor = vec4(uColor * a * uPower, 1.0);
}`;

function makeDrive(side) {
  const group = new THREE.Group();
  group.position.set(side * DRIVE_X, 0, 0);
  const rings = [];
  const add = (mesh, spec) => { mesh.material.opacity = 0; group.add(mesh); rings.push({ mesh, spec }); };

  for (const s of RING_SPEC) {
    const geo = new THREE.RingGeometry(s.r, s.r + s.t, 96, 1, (s.at * Math.PI) / 180, (s.arc * Math.PI) / 180);
    const mat = new THREE.MeshBasicMaterial({
      color: RING_COL[s.c].clone(), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    add(new THREE.Mesh(geo, mat), s);
  }

  // dial ticks
  const tickPos = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r0 = 1.62, r1 = i % 6 === 0 ? 1.78 : 1.69;
    const w = 0.006;
    const c = Math.cos(a), s = Math.sin(a);
    const px = -s * w, py = c * w;
    tickPos.push(
      c * r0 + px, s * r0 + py, 0, c * r0 - px, s * r0 - py, 0, c * r1 - px, s * r1 - py, 0,
      c * r0 + px, s * r0 + py, 0, c * r1 - px, s * r1 - py, 0, c * r1 + px, s * r1 + py, 0
    );
  }
  const tickGeo = new THREE.BufferGeometry();
  tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPos, 3));
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0x46c8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide
  });
  const ticks = new THREE.Mesh(tickGeo, tickMat);
  group.add(ticks);

  // inner lens ring
  const lens = new THREE.Mesh(
    new THREE.RingGeometry(0.27, 0.33, 64),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xd8fff0), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })
  );
  group.add(lens);

  // containment ring (appears on sync)
  const cage = new THREE.Mesh(
    new THREE.RingGeometry(1.9, 1.915, 128),
    new THREE.MeshBasicMaterial({
      color: 0x6cffb0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    })
  );
  group.add(cage);

  // core glow
  const coreU = { uColor: { value: new THREE.Color(0x8cffc8) }, uPower: { value: 0 } };
  const core = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.ShaderMaterial({
      uniforms: coreU,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: CORE_FS,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
    })
  );
  group.add(core);

  // ejected particles
  const N = 520;
  const seed = new Float32Array(N * 4), rect = new Float32Array(N * 3), dly = new Float32Array(N);
  const rand = rng(side > 0 ? 77 : 99);
  for (let i = 0; i < N; i++) {
    seed[i * 4] = rand() * Math.PI * 2;
    seed[i * 4 + 1] = 0.3 + rand() * 1.2;
    seed[i * 4 + 2] = (rand() - 0.5) * 2.4;
    seed[i * 4 + 3] = rand();
    dly[i] = rand();
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
  pg.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  pg.setAttribute('aRect', new THREE.Float32BufferAttribute(rect, 3));
  pg.setAttribute('aDelay', new THREE.Float32BufferAttribute(dly, 1));
  const pu = {
    uTime: { value: 0 }, uPower: { value: 0 }, uConv: { value: 0 }, uTrans: { value: 0 },
    uSize: { value: 3 }, uPR: { value: renderer.getPixelRatio() }
  };
  const pmat = new THREE.ShaderMaterial({
    uniforms: pu,
    vertexShader: `
attribute vec4 aSeed; attribute vec3 aRect; attribute float aDelay;
uniform float uTime, uPower, uConv, uTrans, uSize, uPR;
varying vec3 vColor; varying float vAlpha;
void main() {
  float life = fract(uTime * (0.22 + aSeed.w * 0.3) + aSeed.w * 9.0);
  float ang = aSeed.x + aSeed.z * uTime + life * 1.4;
  float r = aSeed.y + life * (0.7 + 1.6 * aSeed.w);
  vec3 p = vec3(cos(ang) * r, sin(ang) * r, (aSeed.w - 0.5) * 0.8 * life);
  float c = clamp((uConv - aDelay * 0.5) / 0.5, 0.0, 1.0);
  c = c * c * (3.0 - 2.0 * c);
  p = mix(p, aRect, c);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * (0.6 + aSeed.w) * uPR * (12.0 / max(0.5, -mv.z)), 1.0, 48.0);
  vec3 base = mix(vec3(0.42, 1.0, 0.72), vec3(0.3, 0.8, 1.0), step(0.6, aSeed.w));
  vColor = mix(base, vec3(1.0, 0.07, 0.12), uTrans * 0.9);
  vAlpha = uPower * (1.0 - life) * (0.3 + 0.7 * smoothstep(0.0, 0.25, life));
}`,
    fragmentShader: CLOUD_FS,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
  });
  const parts = new THREE.Points(pg, pmat);
  parts.frustumCulled = false;
  group.add(parts);

  scene.add(group);
  return { group, rings, ticks, lens, cage, core, coreU, parts, pu, rectAttr: pg.getAttribute('aRect'), side };
}

// ---------- twin drive beam ----------
function makeBeam() {
  const N = 380;
  const seed = new Float32Array(N * 4), rect = new Float32Array(N * 3), dly = new Float32Array(N);
  const rand = rng(4242);
  for (let i = 0; i < N; i++) {
    seed[i * 4] = rand();
    seed[i * 4 + 1] = rand() * Math.PI * 2;
    seed[i * 4 + 2] = rand();
    seed[i * 4 + 3] = rand();
    dly[i] = rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  g.setAttribute('aRect', new THREE.Float32BufferAttribute(rect, 3));
  g.setAttribute('aDelay', new THREE.Float32BufferAttribute(dly, 1));
  const u = {
    uTime: { value: 0 }, uSync: { value: 0 }, uPower: { value: 0 }, uConv: { value: 0 },
    uTrans: { value: 0 }, uSize: { value: 3 }, uPR: { value: renderer.getPixelRatio() },
    uHalf: { value: DRIVE_X - 0.5 }
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `
attribute vec4 aSeed; attribute vec3 aRect; attribute float aDelay;
uniform float uTime, uSync, uPower, uConv, uTrans, uSize, uPR, uHalf;
varying vec3 vColor; varying float vAlpha;
void main() {
  float flow = fract(aSeed.x + uTime * (0.15 + 0.75 * uSync));
  float x = mix(-uHalf, uHalf, flow);
  float jit = (1.0 - uSync);
  float y = sin(flow * 21.0 + uTime * 11.0 + aSeed.y) * (0.05 + 0.34 * jit) * (0.4 + aSeed.z);
  float z = cos(flow * 17.0 - uTime * 8.0 + aSeed.y) * (0.04 + 0.28 * jit) * (0.4 + aSeed.w);
  vec3 p = vec3(x, y, z);
  float c = clamp((uConv - aDelay * 0.5) / 0.5, 0.0, 1.0);
  c = c * c * (3.0 - 2.0 * c);
  p = mix(p, aRect, c);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * (0.5 + aSeed.w * 0.9) * uPR * (12.0 / max(0.5, -mv.z)), 1.0, 40.0);
  vColor = mix(vec3(0.5, 1.0, 0.8), vec3(1.0, 0.07, 0.12), uTrans * 0.9);
  float edge = smoothstep(0.0, 0.08, flow) * smoothstep(1.0, 0.92, flow);
  vAlpha = uPower * edge * (0.22 + 0.78 * uSync) * (0.55 + 0.45 * sin(flow * 40.0 - uTime * 16.0));
}`,
    fragmentShader: CLOUD_FS,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;

  const rail = new THREE.Mesh(
    new THREE.PlaneGeometry((DRIVE_X - 0.5) * 2, 0.008),
    new THREE.MeshBasicMaterial({
      color: 0x8cffc8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    })
  );
  scene.add(pts);
  scene.add(rail);
  return { pts, u, rail, rectAttr: g.getAttribute('aRect') };
}

// ---------- eyes ----------
function makeEyes() {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.16, 1.0, 0.45).multiplyScalar(1.25),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  for (const poly of EYES) {
    const pos = [];
    for (let i = 1; i < poly.length - 1; i++) {
      const a = headToWorld(poly[0]), b = headToWorld(poly[i]), c = headToWorld(poly[i + 1]);
      pos.push(a[0], a[1], 0.02, b[0], b[1], 0.02, c[0], c[1], 0.02);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    group.add(new THREE.Mesh(g, mat));
  }
  const streak = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.018),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.45, 1.0, 0.75).multiplyScalar(1.3),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })
  );
  streak.position.set(0, HEAD_Y + 0.14 * HEAD_S, 0.03);
  group.add(streak);
  scene.add(group);
  return { group, mat, streak };
}

// ---------- build scene ----------
const cloud = buildCloud();
scene.add(cloud);
const driveL = makeDrive(-1);
const driveR = makeDrive(1);
const beam = makeBeam();
const eyes = makeEyes();

// ---------- camera poses ----------
const POSES = [
  { pos: [0, 0.5, 10.5], tgt: [0, 0.4, 0] },
  { pos: [-2.25, 0.12, 4.3], tgt: [-2.2, 0.0, 0] },
  { pos: [0, 0.15, 7.4], tgt: [0, 0.0, 0] },
  { pos: [0, 1.55, 13.4], tgt: [0, 1.35, 0] },
  { pos: [0, 1.55, 16.5], tgt: [0, 1.15, 0] }
];
const BLEND = [0.5, 0.55, 0.6, 0.42];

function poseAt(stage, st, t, mx, my, conv) {
  const sg = Math.max(0, Math.min(4, stage));
  const cur = POSES[sg];
  const prev = POSES[Math.max(0, sg - 1)];
  const k = easeOut(st / (BLEND[sg] || 0.5));
  const calm = 1 - conv;
  const pos = [
    lerp(prev.pos[0], cur.pos[0], k) + (Math.sin(t * 0.5) * 0.12 + mx * 0.85) * calm,
    lerp(prev.pos[1], cur.pos[1], k) + (Math.cos(t * 0.37) * 0.08 + my * 0.45) * calm,
    lerp(prev.pos[2], cur.pos[2], k)
  ];
  const tgt = [lerp(prev.tgt[0], cur.tgt[0], k), lerp(prev.tgt[1], cur.tgt[1], k), 0];
  return { pos, tgt };
}

// ---------- rect -> world targets ----------
const camFinal = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
function setRectTargets(rectCss) {
  const w = window.innerWidth, h = window.innerHeight;
  camFinal.aspect = w / h;
  camFinal.position.set(...POSES[4].pos);
  camFinal.lookAt(...POSES[4].tgt);
  camFinal.updateProjectionMatrix();
  camFinal.updateMatrixWorld(true);
  const dist = 15;
  const toWorld = (sx, sy) => {
    const v = new THREE.Vector3((sx / w) * 2 - 1, -((sy / h) * 2 - 1), 0.5).unproject(camFinal);
    const dir = v.sub(camFinal.position).normalize();
    const p = camFinal.position.clone().add(dir.multiplyScalar(dist));
    return [p.x, p.y, p.z];
  };
  const rand = rng(9001);
  const fill = (attr, count, delayAttr) => {
    const arr = attr.array;
    for (let i = 0; i < count; i++) {
      let sx, sy;
      if (rand() < 0.58) {
        const per = 2 * (rectCss.w + rectCss.h);
        let d = rand() * per;
        if (d < rectCss.w) { sx = rectCss.x + d; sy = rectCss.y; }
        else if ((d -= rectCss.w) < rectCss.h) { sx = rectCss.x + rectCss.w; sy = rectCss.y + d; }
        else if ((d -= rectCss.h) < rectCss.w) { sx = rectCss.x + rectCss.w - d; sy = rectCss.y + rectCss.h; }
        else { d -= rectCss.w; sx = rectCss.x; sy = rectCss.y + rectCss.h - d; }
      } else {
        sx = rectCss.x + rand() * rectCss.w;
        sy = rectCss.y + rand() * rectCss.h;
      }
      const p = toWorld(sx, sy);
      arr[i * 3] = p[0]; arr[i * 3 + 1] = p[1]; arr[i * 3 + 2] = p[2];
    }
    attr.needsUpdate = true;
  };
  fill(cloud.geometry.getAttribute('aRect'), cloud.geometry.getAttribute('aTo').count);
  fill(driveL.rectAttr, driveL.rectAttr.count);
  fill(driveR.rectAttr, driveR.rectAttr.count);
  fill(beam.rectAttr, beam.rectAttr.count);
}

// ---------- state ----------
const state = {
  t: 0, stage: 0, st: 0,
  sig: { proc: false, win: false, vis: false, ready: false },
  sync: 0, rect: null, transam: 0, transamT: -9,
  mx: 0, my: 0, tmx: 0, tmy: 0, sent: {}
};

function applySignals(m) {
  if (m.proc !== undefined) state.sig.proc = !!m.proc;
  if (m.win !== undefined) state.sig.win = !!m.win;
  if (m.vis !== undefined) state.sig.vis = !!m.vis;
  if (m.ready !== undefined) state.sig.ready = !!m.ready;
  post('sigack', { proc: state.sig.proc, win: state.sig.win, vis: state.sig.vis, ready: state.sig.ready, rect: !!state.rect });
  if (m.rect) {
    const dpr = window.devicePixelRatio || 1;
    if (m.origin) {
      state.rect = {
        x: (m.rect.x - m.origin.x) / dpr, y: (m.rect.y - m.origin.y) / dpr,
        w: m.rect.w / dpr, h: m.rect.h / dpr
      };
    } else {
      const scale = m.sw ? window.innerWidth / m.sw : 1 / (m.dpr || dpr);
      state.rect = { x: m.rect.x * scale, y: m.rect.y * scale, w: m.rect.w * scale, h: m.rect.h * scale };
    }
    setRectTargets(state.rect);
    const f = $('frame'), fl = $('flash');
    for (const el of [f, fl]) {
      el.style.left = state.rect.x + 'px'; el.style.top = state.rect.y + 'px';
      el.style.width = state.rect.w + 'px'; el.style.height = state.rect.h + 'px';
    }
  }
}

function setStage(n) {
  if (n === 4 && !state.rect) {
    applySignals({ rect: { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, dpr: 1 });
  }
  state.stage = n; state.st = 0;
  post('stage', { stage: n, t: Number(state.t.toFixed(3)) });
}

const STATUS = ['STANDBY', 'GN DRIVE 01 · IGNITION', 'TWIN DRIVE · SYNCHRONIZING', 'GN-0000 · ONLINE', 'HANDOFF'];

function render(dt) {
  const s = state;
  const stage = s.stage, st = s.st, t = s.t;
  const p1 = stage >= 1 ? ease(st / 0.7) : 0;
  const p2 = stage >= 2 ? ease(st / 0.7) : 0;
  const asm = stage > 3 ? 1 : stage === 3 ? ease(st / 0.6) : 0;
  const eye = stage > 3 ? 1 : stage === 3 ? ease((st - 0.38) / 0.2) : 0;
  const conv = stage >= 4 ? ease(st / 0.42) : 0;
  const flash = stage >= 4 ? clamp01((st - 0.4) / 0.12) : 0;
  const pwr1 = stage > 1 ? 1 : p1;
  const pwr2 = stage > 2 ? 1 : p2;
  const dim = stage >= 3 ? 0.72 : 1;

  const pose = poseAt(stage, st, t, s.mx, s.my, conv);
  camera.position.set(...pose.pos);
  camera.lookAt(...pose.tgt);

  const sizePx = 2.5 * (window.innerHeight / 1080);
  const live = clamp01(1 - conv * 1.8);

  cloudUniforms.uProg.value = asm;
  cloudUniforms.uConv.value = conv;
  cloudUniforms.uTime.value = t;
  cloudUniforms.uStar.value = stage === 0 ? 0.3 * ease(st / 0.25) : 1;
  cloudUniforms.uTrans.value = s.transam;
  cloudUniforms.uSize.value = sizePx;

  for (const [d, p] of [[driveL, pwr1], [driveR, pwr2]]) {
    const k = p * live * dim;
    d.rings.forEach((r, i) => {
      r.mesh.material.opacity = r.spec.o * k * (0.82 + 0.18 * Math.sin(t * 7 + i));
      r.mesh.rotation.z = r.spec.sp * (t + 1.2 * p * p) + i;
      r.mesh.material.color.copy(RING_COL[r.spec.c]).lerp(RED, s.transam * 0.9);
    });
    d.ticks.material.opacity = 0.5 * k;
    d.ticks.rotation.z = -0.35 * t;
    d.lens.material.opacity = 0.85 * k;
    d.cage.material.opacity = 0.55 * s.sync * k;
    d.cage.rotation.z = 0.2 * t;
    d.coreU.uPower.value = k * (0.7 + 0.2 * Math.sin(t * 3.1)) * (1 + 0.6 * s.transam);
    d.coreU.uColor.value.setRGB(0.55, 1.0, 0.78).lerp(RED, s.transam * 0.85);
    d.pu.uTime.value = t;
    d.pu.uPower.value = k;
    d.pu.uConv.value = conv;
    d.pu.uTrans.value = s.transam;
    d.pu.uSize.value = sizePx;
  }

  beam.u.uTime.value = t;
  beam.u.uSync.value = s.sync;
  beam.u.uPower.value = Math.min(pwr1, pwr2) * live * dim;
  beam.u.uConv.value = conv;
  beam.u.uTrans.value = s.transam;
  beam.u.uSize.value = sizePx;
  beam.rail.material.opacity = 0.3 * s.sync * s.sync * Math.min(pwr1, pwr2) * live;

  eyes.mat.opacity = eye * clamp01(1 - conv * 3);
  eyes.streak.material.opacity = stage === 3 ? eye * live * (0.3 + 0.7 * clamp01(1 - (st - 0.38) / 0.3)) : 0;
  eyes.mat.color.setRGB(0.16, 1.0, 0.45).multiplyScalar(1.25).lerp(RED.clone().multiplyScalar(1.8), s.transam);

  const eyeBump = stage === 3 ? Math.max(0, 1 - Math.abs(st - 0.45) / 0.16) : 0;
  bloom.strength = 1.0 + 0.9 * eyeBump + 0.45 * s.transam;

  $('frame').style.opacity = clamp01((conv - 0.25) / 0.4).toFixed(3);
  $('flash').style.opacity = (flash * 0.5).toFixed(3);
  $('veil').style.opacity = stage === 5 ? 1 : 0;

  const st2 = $('status');
  if (stage === -1) { st2.textContent = 'GN DRIVE · NO RESPONSE'; st2.classList.add('err'); }
  else {
    st2.classList.remove('err');
    st2.textContent = stage === 2
      ? `TWIN DRIVE · SYNCHRONIZING  Δφ ${String(Math.round(180 * (1 - s.sync))).padStart(3, '0')}°`
      : STATUS[stage];
  }
  const sigs = [s.sig.proc, s.sig.win, s.sig.vis, s.sig.ready];
  for (let i = 0; i < 4; i++) {
    const el = $('t' + i);
    el.style.setProperty('--p', sigs[i] ? 1 : 0);
    el.classList.toggle('on', !!sigs[i]);
  }
}

const RED = new THREE.Color(1.0, 0.07, 0.12);

// ---------- bridge ----------
function post(type, extra) {
  const body = JSON.stringify({ type, ...(extra || {}) });
  fetch('/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
}

let hostAlive = false;
function startDemo() {
  if (state.demo) return;
  state.demo = true;
  const w = window.innerWidth, h = window.innerHeight;
  const rect = { x: (w - 1280) / 2, y: (h - 800) / 2, w: 1280, h: 800 };
  applySignals({ rect, dpr: 1 });
  const at = [[0.3, { proc: true }], [1.25, { win: true }], [2.1, { vis: true }], [2.9, { ready: true }]];
  for (const [time, sig] of at) setTimeout(() => applySignals(sig), time * 1000);
}

function connect() {
  let es;
  try { es = new EventSource('/events'); } catch (e) { startDemo(); return; }
  es.onmessage = (ev) => {
    hostAlive = true;
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.type === 'signal') applySignals(m);
    else if (m.type === 'error') { state.stage = -1; $('err').style.display = 'flex'; }
    else if (m.type === 'close') { $('veil').style.opacity = 1; }
  };
  es.onerror = () => { if (!hostAlive) startDemo(); };
  setTimeout(() => { if (!hostAlive) startDemo(); }, 1500);
}

window.addEventListener('keydown', (e) => {
  if (NOKEY) return;
  if (e.code === 'Space' || e.code === 'Escape') {
    e.preventDefault();
    post('skip');
    $('veil').style.opacity = 1;
  } else if (e.code === 'KeyT') {
    state.transamT = state.t;
    post('transam');
  }
});
window.addEventListener('mousemove', (e) => {
  state.tmx = (e.clientX / window.innerWidth) * 2 - 1;
  state.tmy = -((e.clientY / window.innerHeight) * 2 - 1);
});
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (state.rect) setRectTargets(state.rect);
});

// ---------- loop ----------
let last = performance.now();
let loopErr = 0;
function frame(now) {
  try {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const s = state;
    s.t += dt; s.st += dt;
    s.mx += (s.tmx - s.mx) * Math.min(1, dt * 5);
    s.my += (s.tmy - s.my) * Math.min(1, dt * 5);
    s.sync += ((s.sig.win ? 1 : 0) - s.sync) * Math.min(1, dt * 4.2);
    s.transam = clamp01(1 - (s.t - s.transamT) / 1.1);

    if (s.stage === 0 && s.st >= 0.25) setStage(1);
    else if (s.stage === 1 && s.sig.proc && s.st >= 0.7) setStage(2);
    else if (s.stage === 2 && s.sig.win && s.st >= 0.9) setStage(3);
    else if (s.stage === 3 && s.sig.vis && s.st >= 0.75) setStage(4);
    else if (s.stage === 4 && s.st >= 0.62 && !s.sent.ready) { s.sent.ready = true; post('ready'); }
    if (s.stage < 3 && s.t > 6 && s.sig.win) setStage(3);
    if (s.stage >= 0 && s.t > 12 && !s.sig.win && !s.sent.err) {
      s.sent.err = true; s.stage = -1; $('err').style.display = 'flex';
    }

    render(dt);
    composer.render();
  } catch (e) {
    if (loopErr++ < 3) post('pageerror', { msg: 'loop: ' + (e && e.message) + ' ' + (e && e.stack || '') });
  }
  requestAnimationFrame(frame);
}

// ---------- boot ----------
if (FREEZE) {
  state.stage = Number(qs.get('stage') || 0);
  state.st = Number(qs.get('st') || 0);
  state.t = Number(qs.get('t') || state.st);
  state.sync = Number(qs.get('sync') || 0);
  state.transam = Number(qs.get('transam') || 0);
  const rx = qs.get('rect');
  if (rx) {
    const [x, y, w, h] = rx.split(',').map(Number);
    applySignals({ rect: { x, y, w, h }, dpr: 1 });
  }
  render(0);
  composer.render();
  window.__ready = true;
} else {
  post('loaded', { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 });
  if (DEMO) startDemo(); else connect();
  requestAnimationFrame(frame);
}
