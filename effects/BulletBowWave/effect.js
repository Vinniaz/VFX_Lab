// BulletBowWave v37 — port of Assets/_Project/Refs/Bullet/BulletBowWave/Fx_BulletBowWave.prefab.
// Meshes: tools/unity-mesh-to-json.mjs (X mirrored). Shaders: GLSL ports of Shaders/Bow*.shader with the .mat values.
// Unity orbital Z -4 rad/s becomes +229 deg/s here because X is mirrored.
export const preload = [
  'meshes/BowBladeShell.json', 'meshes/BowDomeShell.json', 'meshes/BowDomeEmit.json',
  'meshes/BowSlug.json', 'meshes/BowTailTube.json', 'meshes/BowHoop.json',
  'tex/bow_stroke.png', 'tex/bow_ink.png', 'tex/bow_veil.png',
];

export const params = {
  white: { type: 'color', value: '#ffffff', label: 'Trắng (nét, dải)', section: 'Màu' },
  blue: { type: 'color', value: '#5ad1ff', label: 'Xanh dải viền' },
  deep: { type: 'color', value: '#0d8cff', label: 'Xanh đậm (quầng)' },
  navy: { type: 'color', value: '#0e2a4a', label: 'Navy (mực)' },
  black: { type: 'color', value: '#010103', label: 'Viền đen' },
  strokes: { min: 0, max: 400, step: 5, value: 200, label: 'Nét trắng / s', section: 'Mật độ' },
  ink: { min: 0, max: 120, step: 1, value: 30, label: 'Nét mực / s' },
  hoops: { min: 0, max: 2, step: 0.05, value: 0.6, label: 'Vòng xoáy / m' },
  wind: { min: 0, max: 200, step: 5, value: 80, label: 'Vệt gió / s' },
  tail: { min: 0, max: 1.6, step: 0.05, value: 1, label: 'Độ dài đuôi', section: 'Hình' },
  spin: { min: -3, max: 3, step: 0.05, value: 0.8, label: 'Móng xoay (vòng/s)' },
};

const COMMON = /* glsl */`
varying vec3 vN; varying vec3 vW; varying vec3 vAx; varying vec2 vUv; varying vec4 vC;
float h(vec2 q){ return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float rnd(float x){ return floor(x + 0.5); }
float ring(float x, float n, float s){
  x *= n; float a = floor(x), f = x - a; f = f * f * (3.0 - 2.0 * f);
  float x0 = rnd(a - n * floor((a + 0.5) / n)), x1 = x0 + 1.0 > n - 0.5 ? 0.0 : x0 + 1.0;
  return mix(h(vec2(x0, s)), h(vec2(x1, s)), f);
}
float claw(float x, float n, float s){
  x *= n; float c = floor(x), f = abs(x - c - 0.5) * 2.0;
  float l = h(vec2(rnd(c - n * floor((c + 0.5) / n)), s));
  return (0.35 + 0.65 * l) * pow(1.0 - f, 1.5);
}
float vnw(vec2 q, float nx, float wy){
  vec2 a = floor(q), f = q - a; f = f * f * (3.0 - 2.0 * f);
  float x0 = rnd(a.x - nx * floor((a.x + 0.5) / nx)), x1 = x0 + 1.0 > nx - 0.5 ? 0.0 : x0 + 1.0;
  float y0 = a.y, y1 = a.y + 1.0;
  if (wy > 0.0) { y0 = rnd(a.y - wy * floor((a.y + 0.5) / wy)); y1 = y0 + 1.0 > wy - 0.5 ? 0.0 : y0 + 1.0; }
  return mix(mix(h(vec2(x0, y0)), h(vec2(x1, y0)), f.x), mix(h(vec2(x0, y1)), h(vec2(x1, y1)), f.x), f.y);
}`;
const VERT = /* glsl */`
attribute vec4 tangent;
#ifdef USE_INSTANCING
attribute vec4 iCol;
#endif
${COMMON}
uniform vec4 uCol;
void main(){
  mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = m * instanceMatrix; vC = iCol;
#else
  vC = uCol;
#endif
  vec4 w = m * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(m) * normal); vAx = normalize(mat3(m) * tangent.xyz); vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG_SHELL = /* glsl */`${COMMON}
uniform vec4 uColor; uniform float uWidth, uSoft, uClaws, uTailStart, uSpin, uSweep, uAxisReach, uTime;
void main(){
  vec3 V = normalize(cameraPosition - vW);
  float nv = abs(dot(normalize(vN), V)), n = rnd(uClaws), s = 7.0;
  float x = vUv.x + uSweep * vUv.y * vUv.y + 1.0 + fract(uTime * uSpin);
  float len = uTailStart + (1.0 - uTailStart) * max(claw(x, n, s), 0.8 * claw(x + 0.5 / n, n, s + 9.0));
  float along = smoothstep(0.80, 0.97, abs(dot(vAx, V)));
  len *= mix(1.0, uAxisReach, along);
  float e = len - vUv.y, tail = smoothstep(0.0, max(uSoft * 0.25, fwidth(e) * 1.5), e);
  float w = uWidth * mix(1.0, 0.8, smoothstep(0.4, 1.0, vUv.y));
  float a = (1.0 - smoothstep(w - uSoft, w, nv)) * tail * smoothstep(0.0, max(0.02, fwidth(nv) * 1.5), nv);
  gl_FragColor = vec4(uColor.rgb * vC.rgb, a * uColor.a * vC.a);
}`;

const FRAG_RIM = /* glsl */`${COMMON}
uniform vec3 uBase, uEdge, uInk, uFillDeep, uFillMid, uSwirl;
uniform float uInkW, uBandW, uSpikes, uTailStart, uStreak, uFps, uTime;
void main(){
  vec3 V = normalize(cameraPosition - vW);
  float nv = abs(dot(normalize(vN), V));
  float n = rnd(uSpikes), seed = mod(floor(uTime * uFps), 61.0);
  float sx = vUv.x + 0.16 * vUv.y * vUv.y;
  float spike = ring(sx, n, seed), fine = ring(sx, n * 3.0, seed + 7.0);
  float len = uTailStart + (1.0 - uTailStart) * (0.65 * spike + 0.35 * fine);
  float tail = 1.0 - smoothstep(len - 0.16, len, vUv.y);
  float streak = mix(1.0, smoothstep(0.2, 0.75, fine), uStreak * smoothstep(0.1, 0.6, vUv.y));
  float iw = uInkW * (0.35 + 0.65 * ring(vUv.x, 9.0, floor(seed * 0.5))) * (1.0 - 0.75 * smoothstep(0.35, 0.95, vUv.y));
  float ink = 1.0 - smoothstep(iw - 0.05, iw, nv);
  float x = clamp((nv - iw) / (uBandW - iw), 0.0, 1.0);
  float band = (1.0 - smoothstep(0.25, 1.0, x)) * streak;
  vec3 col = mix(uBase, uEdge, smoothstep(0.3, 0.9, x));
  col = mix(col, uInk, ink);
  float inkTail = 1.0 - smoothstep(len, len + 0.2, vUv.y);
  float a = max(band * tail, ink * inkTail);
  float axv = abs(dot(vAx, V));
  float along = smoothstep(0.74, 0.94, axv);
  float sw = vUv.x + 0.42 * vUv.y, big = ring(sw, 7.0, floor(seed * 0.5) + 3.0), thin = ring(sw, 44.0, seed + 11.0), hair = ring(sw, 110.0, seed + 5.0);
  float inner = 0.26 + 0.05 * thin, pr = clamp((vUv.y - 0.34) / (0.22 + 0.34 * big), 0.0, 1.0);
  float sr = smoothstep(inner, inner + 0.12, vUv.y) * smoothstep(pr - 0.12, pr + 0.12, 0.10 + 0.6 * thin + 0.3 * hair) * (1.0 - pr * pr);
  vec3 sc = mix(uBase, uSwirl, smoothstep(0.35, 0.9, pr));
  col = mix(col, sc, along * sr); a = mix(a, max(a * 0.5, sr), along);
  a *= mix(smoothstep(0.0, max(0.02, fwidth(nv) * 1.5), nv), 1.0, along);
  float into = smoothstep(0.60, 0.84, axv);
  float y = vUv.y, sf = vUv.x + 0.55 * y, f1 = ring(sf, 11.0, floor(seed * 0.5) + 21.0), f2 = ring(sf, 37.0, seed + 23.0);
  float fill = into * (1.0 - smoothstep(0.42, 0.50, y));
  float lit = 0.55 * f1 + 0.45 * f2 + 0.55 * smoothstep(0.16, 0.42, y) - 0.15;
  vec3 fc = mix(uFillDeep, uFillMid, smoothstep(0.25, 0.50, lit));
  fc = mix(fc, uBase, smoothstep(0.62, 0.80, lit));
  a = clamp(a, 0.0, 1.0); col = mix(fc, col, mix(1.0, a, fill)); a = max(a, fill);
  gl_FragColor = vec4(col * vC.rgb, a * vC.a);
}`;

const FRAG_SLUG = /* glsl */`${COMMON}
uniform vec3 uFill, uShade, uRim; uniform float uScroll, uTime;
void main(){
  vec3 n = normalize(vN), V = normalize(cameraPosition - vW);
  float nv = clamp(dot(n, V), 0.0, 1.0);
  vec3 col = mix(uShade, uFill, smoothstep(-0.35, -0.15, n.y));
  float q = vUv.x * 14.0, c = floor(q), l = fract(vUv.y * 0.8 - uTime * uScroll * 0.4 + h(vec2(c, 3.0)));
  float st = step(0.45, h(vec2(c, 7.0))) * smoothstep(0.5, 0.1, abs(q - c - 0.5) + abs(l - 0.5) * 0.9);
  col = mix(col, uRim, max(0.8 * st, 1.0 - smoothstep(0.2, 0.55, nv)));
  gl_FragColor = vec4(col * vC.rgb, vC.a);
}`;

const FRAG_TAIL = /* glsl */`${COMMON}
uniform vec3 uHotC, uHeadC, uInkC; uniform vec4 uTailC;
uniform float uInkW, uInkSide, uInkStreaks, uStreaks, uHot, uOpen, uTearStart, uScroll, uRagged, uTime;
float vn(vec2 q, float nx){ return vnw(q, nx, 64.0); }
void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  float nv = clamp(dot(n, v), 0.0, 1.0), t = vUv.y, s = mod(uTime * uScroll, 64.0);
  float c1 = max(4.0, rnd(uStreaks)), c2 = c1 * 2.0;
  float s1 = vn(vec2(vUv.x * c1, t * 2.5 - s), c1), s2 = vn(vec2(vUv.x * c2 + 3.7, t * 4.0 - s * 2.0), c2);
  float st = 0.6 * s1 + 0.4 * s2;
  float len = mix(uTearStart, 1.0, clamp(0.65 * vn(vec2(vUv.x * c1, 20.5 - s * 0.5), c1) + 0.45 * s2, 0.0, 1.0));
  float tear = 1.0 - smoothstep(len - 0.07, len, t);
  float gap = mix(-0.2, uOpen, smoothstep(0.05, 0.9, t));
  float body = smoothstep(gap - 0.06, gap + 0.06, st);
  float bite = smoothstep(0.0, 0.05, s1 + 0.25 - uRagged * smoothstep(0.08, 0.6, t) * clamp(1.0 - nv * 1.5, 0.0, 1.0));
  float hot = smoothstep(0.0, 0.10, st - mix(1.0 - uHot, 0.80, t * 0.7));
  float mid = smoothstep(0.0, 0.12, st - 0.34);
  vec3 col = mix(uTailC.rgb, uHeadC, mid);
  col = mix(col, uHotC, hot);
  float a = mix(uTailC.a, 1.0, max(mid, hot)) * body;
  float side = mix(smoothstep(0.0, 0.45, n.y), 1.0, uInkSide);
  float iw = uInkW * side * (0.45 + 0.75 * s1) * (1.0 - 0.5 * t) * smoothstep(0.03, 0.20, t);
  float ink = (1.0 - smoothstep(iw - 0.08, iw + 1e-3, nv)) * smoothstep(0.04, 0.10, iw);
  ink = max(ink, step(0.15, t) * uInkStreaks * smoothstep(0.04, 0.0, s2 - 0.2) * (1.0 - hot));
  col = mix(col, uInkC, ink);
  a = max(a, ink) * bite * tear * smoothstep(0.0, 0.03, t);
  gl_FragColor = vec4(col * vC.rgb, clamp(a, 0.0, 1.0) * vC.a);
}`;

const FRAG_HOOP = /* glsl */`${COMMON}
uniform vec3 uHotC, uMid, uInkC; uniform float uTwist, uFine;
float vn(vec2 q, float nx){ return vnw(q, nx, 0.0); }
void main(){
  float y = vUv.y + 0.06 * sin(vUv.x * 12.566);
  float n = 0.75 * vn(vec2(vUv.x * 5.0 + y * uTwist, y * 11.0 * uFine), 5.0) + 0.25 * vn(vec2(vUv.x * 10.0 - y * uTwist, y * 22.0 * uFine + 5.0), 10.0);
  float edge = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
  n *= mix(0.55, 1.0, edge);
  float cut = mix(0.82, 0.44, vC.a);
  float aa = max(0.02, fwidth(n)), a = smoothstep(cut, cut + aa, n);
  vec3 col = mix(uInkC, uMid, smoothstep(cut + 0.03, cut + 0.03 + aa, n));
  col = mix(col, uHotC, smoothstep(cut + 0.08, cut + 0.09 + aa, n));
  gl_FragColor = vec4(col * vC.rgb, a);
}`;

export function build(kit, p, { THREE }) {
  // Unity material colours are sRGB values (linear project): convert like Unity does. Components > 1 stay HDR.
  const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const hex = h => new THREE.Color(h);
  const u = v => ({ value: v });
  const mat = (frag, uniforms, { cull = THREE.DoubleSide, blend = THREE.NormalBlending } = {}) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, side: cull, blending: blend,
    uniforms: { uTime: kit.uniforms.uTime, uCol: u(new THREE.Vector4(1, 1, 1, 1)), ...uniforms },
  });
  const meshLayer = (name, file, material, pos, scale = [1, 1, 1], order = 0, update) => {
    const m = new THREE.Mesh(kit.asset(file), material);
    m.position.fromArray(pos); m.scale.fromArray(scale); m.renderOrder = order; m.frustumCulled = false;
    return kit.custom({ name, object: m, update: update && (c => update(m, c)) });
  };
  const white = hex(p.white), blue = hex(p.blue), deep = hex(p.deep), navy = hex(p.navy), black = hex(p.black);

  // --- head shells (Unity sortingOrder kept as renderOrder) ---
  const shell = (color, alpha, o) => mat(FRAG_SHELL, {
    uColor: u(new THREE.Vector4(color.r, color.g, color.b, alpha)), uWidth: u(o.width), uSoft: u(o.soft), uClaws: u(9),
    uTailStart: u(o.tail), uSpin: u(p.spin), uSweep: u(0.2), uAxisReach: u(o.reach),
  });
  meshLayer('BowBlade', 'meshes/BowBladeShell.json', shell(black, 1, { width: 1, soft: 0.05, tail: 0.5, reach: 0.9 }), [0, 0, 0], [1, 1, 1], -4);
  meshLayer('BowGlow', 'meshes/BowDomeShell.json', shell(deep, 0.95, { width: 0.95, soft: 0.85, tail: 0.45, reach: 0.8 }), [0, 0, 0.04], [1.03, 1.03, 1.03], -3);
  meshLayer('BowRim', 'meshes/BowDomeShell.json', mat(FRAG_RIM, {
    uBase: u(white.clone().multiplyScalar(1.25)), uEdge: u(blue), uInk: u(lin(0.1, 0.6, 1)),
    uFillDeep: u(lin(0.05, 0.30, 0.72)), uFillMid: u(lin(0.30, 0.78, 1)), uSwirl: u(lin(0.45, 0.86, 1)),
    uInkW: u(0.12), uBandW: u(1), uSpikes: u(46), uTailStart: u(0.42), uStreak: u(0.35), uFps: u(14),
  }), [0, 0, 0.03], [1, 1, 1], 2);

  // --- particle strokes on the dome (trails, local space, spinning around the flight axis) ---
  const dome = kit.asset('meshes/BowDomeEmit.json');
  const strokeTex = kit.asset('tex/bow_stroke.png'), inkTex = kit.asset('tex/bow_ink.png'), veilTex = kit.asset('tex/bow_veil.png');
  const at = z => { const g = new THREE.Group(); g.position.z = z; kit.root.add(g); return g; };
  kit.emitter({
    name: 'BowStrokes', parent: at(-0.07), texture: strokeTex, blend: 'alpha', render: 'none', maxParticles: 90, order: 2,
    rate: p.strokes, lifetime: [0.16, 0.27], speed: [3.2, 3.9], size: [0.1, 0.36], color: p.white,
    shape: { type: 'mesh', mesh: dome, scale: [0.9, 0.9, 1] }, orbital: 229, orbitalAxis: 'z',
    sizeOverLife: [[0, 0.15], [0.4, 1], [1, 0.85]], alphaOverLife: [[0, 0], [0.15, 0], [0.4, 1], [0.8, 1], [1, 0]],
    trails: { lifetime: 0.85, minVertexDistance: 0.03 },
  });
  kit.emitter({
    name: 'InkArcs', parent: at(0.05), texture: inkTex, blend: 'alpha', render: 'none', maxParticles: 60, order: -2,
    rate: p.ink, lifetime: [0.24, 0.34], speed: [3.4, 3.9], size: [0.14, 0.3], color: ['#020410', p.navy],
    shape: { type: 'mesh', mesh: dome, scale: [1.02, 1.02, 1] }, orbital: 229, orbitalAxis: 'z',
    sizeOverLife: [[0, 0.1], [0.4, 1], [1, 0.85]], alphaOverLife: [[0, 0], [0.2, 0], [0.45, 1], [0.85, 1], [1, 0]],
    trails: { lifetime: 0.9, minVertexDistance: 0.03 },
  });
  kit.emitter({
    name: 'BowVeil', parent: at(-0.12), texture: veilTex, blend: 'alpha', render: 'none', maxParticles: 40, order: 0,
    rate: 30, lifetime: [0.24, 0.32], speed: [3, 3.6], size: [0.3, 0.5], color: p.white, alpha: [0.56, 1],
    shape: { type: 'mesh', mesh: dome }, orbital: 229, orbitalAxis: 'z',
    sizeOverLife: [[0, 0.1], [0.4, 0.6], [0.8, 1], [1, 1]], alphaOverLife: [[0, 0], [0.25, 0], [0.5, 1], [0.75, 1], [1, 0]],
    trails: { lifetime: 0.85, minVertexDistance: 0.04 },
  });
  kit.emitter({
    name: 'Shards', parent: at(-0.45), texture: inkTex, blend: 'alpha', render: 'stretch', lengthScale: 1.6, speedScale: 0.03,
    maxParticles: 30, order: 3, rate: 70, lifetime: [0.14, 0.26], speed: [3, 6], size: [0.08, 0.2], color: [p.white, '#1f4f7a'],
    shape: { type: 'mesh', mesh: dome }, sizeOverLife: [[0, 1], [0.6, 0.9], [1, 0]],
  });

  // --- core ---
  meshLayer('Slug', 'meshes/BowSlug.json', mat(FRAG_SLUG, {
    uFill: u(lin(0.25, 0.8, 0.98)), uShade: u(lin(0.06, 0.42, 0.8)), uRim: u(lin(1.2, 1.3, 1.35)), uScroll: u(6),
  }, { cull: THREE.FrontSide }), [0, 0, -0.85], [0.56, 0.56, 1.05], 2);
  kit.emitter({
    name: 'CoreGlow', parent: at(-1.15), texture: 'glow', blend: 'alpha', maxParticles: 6, rate: 18, lifetime: [0.12, 0.18],
    speed: 0, size: [1.3, 1.6], color: ['#9fe8ff', '#cff4ff'], alphaOverLife: [[0, 0], [0.4, 0.85], [1, 0]],
  });

  // --- tail: grows in 0.4 s like the Unity size curve ---
  const tail = (o) => mat(FRAG_TAIL, {
    uHotC: u(o.hot), uHeadC: u(o.head), uTailC: u(o.tailC), uInkC: u(navy),
    uInkW: u(o.inkW), uInkSide: u(o.inkSide), uInkStreaks: u(o.inkStreaks), uStreaks: u(o.streaks), uHot: u(o.hotAmt),
    uOpen: u(o.open), uTearStart: u(o.tear), uScroll: u(o.scroll), uRagged: u(1),
  }, { cull: THREE.FrontSide });
  const grow = (base) => (m, { t }) => m.scale.set(base[0], base[1], base[2] * p.tail).multiplyScalar(Math.min(1, t / 0.4) || 1e-4);
  const tc = lin(0.12, 0.5, 0.85), tcc = lin(0.45, 0.85, 1);
  meshLayer('Tail', 'meshes/BowTailTube.json', tail({
    hot: white, head: lin(0.62, 0.9, 1), tailC: new THREE.Vector4(tc.r, tc.g, tc.b, 0.8), inkW: 0.9, inkSide: 0.45, inkStreaks: 0.9,
    streaks: 18, hotAmt: 0.42, open: 0.6, tear: 0.25, scroll: 9,
  }), [0, 0, -1.05], [1.2, 1.2, 1.15], -1, grow([1.2, 1.2, 1.15]));
  meshLayer('TailCore', 'meshes/BowTailTube.json', tail({
    hot: lin(1.3, 1.35, 1.4), head: lin(0.85, 0.97, 1), tailC: new THREE.Vector4(tcc.r, tcc.g, tcc.b, 0.9), inkW: 0, inkSide: 0, inkStreaks: 0,
    streaks: 8, hotAmt: 0.7, open: 0.35, tear: 0.4, scroll: 13,
  }), [0, 0, -1], [0.52, 0.52, 1], 0, grow([0.52, 0.52, 1]));

  // --- hoops: mesh particles left in the world by distance ---
  kit.emitter({
    name: 'Hoops', parent: at(-1.8), space: 'world', render: 'mesh', mesh: kit.asset('meshes/BowHoop.json'),
    material: mat(FRAG_HOOP, { uHotC: u(lin(1.15, 1.2, 1.25)), uMid: u(lin(0.5, 0.86, 1)), uInkC: u(lin(0.03, 0.09, 0.19)), uTwist: u(2), uFine: u(1) }),
    maxParticles: 12, rateOverDistance: p.hoops, lifetime: [0.2, 0.28], speed: 0, size: [2, 2.7],
    rotation: [0, 360], angularVelocity: [400, 700], sizeOverLife: [[0, 0.55], [0.35, 1], [1, 1.25]], alphaOverLife: [[0, 1], [0.3, 0.85], [1, 0]],
  });

  // --- wind cuts: cone at z -2.8 facing backwards ---
  const wind = (name, color, order) => kit.emitter({
    name, parent: at(-2.8), texture: inkTex, blend: 'alpha', render: 'stretch', lengthScale: 1, speedScale: 0.045, order,
    maxParticles: 24, rate: p.wind, lifetime: [0.07, 0.13], speed: [40, 60], size: [0.07, 0.18], color,
    shape: { type: 'cone', radius: 0.9, angle: 0, rotation: [-90, 0, 0] }, alphaOverLife: [[0, 0], [0.15, 1], [0.6, 1], [1, 0]],
  });
  wind('WindCuts', p.white, 0);
  wind('WindCutsInk', ['#050d1a', p.navy], -1);
}
