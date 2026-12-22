// vfxkit: a small, deterministic particle kit whose field names follow Unity's ParticleSystem modules,
// so an approved HTML effect translates to Unity layer by layer (see VfxLab/README.md for the mapping).
// Time runs in fixed 1/60 s steps, so playing and scrubbing (seek = reset + resimulate) give the same frames.
import * as THREE from 'three';
import { getTexture, canvasTexture } from './textures.js';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const lerp = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;
const pick = (r, u) => (Array.isArray(r) ? lerp(r[0], r[1], u) : (r ?? 0));
const vec3 = (v, d = [0, 0, 0]) => new THREE.Vector3().fromArray(Array.isArray(v) ? v : d);

/** number | [[t,v],...] | fn  ->  f(x) */
export function curve(c, def = 1) {
  if (c == null) return () => def;
  if (typeof c === 'number') return () => c;
  if (typeof c === 'function') return c;
  const pts = c.slice().sort((a, b) => a[0] - b[0]);
  return x => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
      const [t0, v0] = pts[i - 1], [t1, v1] = pts[i];
      return lerp(v0, v1, (x - t0) / ((t1 - t0) || 1));
    }
    return pts[pts.length - 1][1];
  };
}
/** '#hex' | [[t,'#hex'],...]  ->  f(x, outColor) (linear colour) */
export function gradient(g) {
  if (!g) return null;
  if (typeof g === 'string') { const c = new THREE.Color(g); return (x, o) => o.copy(c); }
  const pts = g.map(([t, h]) => [t, new THREE.Color(h)]);
  return (x, o) => {
    if (x <= pts[0][0]) return o.copy(pts[0][1]);
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
      const k = (x - pts[i - 1][0]) / ((pts[i][0] - pts[i - 1][0]) || 1);
      return o.copy(pts[i - 1][1]).lerp(pts[i][1], k);
    }
    return o.copy(pts[pts.length - 1][1]);
  };
}

function noiseVec(x, y, z, t, out) {
  return out.set(
    Math.sin(y * 1.7 + t * 1.3) + Math.sin(z * 2.3 - t * 0.7),
    Math.sin(z * 1.9 + t * 1.1) + Math.sin(x * 2.1 + t * 0.9),
    Math.sin(x * 1.5 - t * 1.2) + Math.sin(y * 2.7 + t * 0.8)).multiplyScalar(0.5);
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion();
function randomDir(r, out) {
  const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
  return out.set(s * Math.cos(a), z, s * Math.sin(a));
}
/** Unity Shape module. type: point | sphere | hemisphere | cone | circle | box | edge. Cone/circle open along +Y. */
function sampleShape(sh = {}, r, P, D) {
  const R = sh.radius ?? 0, thick = sh.radiusThickness ?? 1;
  switch (sh.type || 'point') {
    case 'sphere': case 'hemisphere': {
      randomDir(r, D); if (sh.type === 'hemisphere') D.y = Math.abs(D.y);
      P.copy(D).multiplyScalar(R * lerp(1, Math.cbrt(r()), thick)); break;
    }
    case 'cone': {
      const th = r() * (sh.arc ?? 360) * DEG, u = Math.sqrt(r()), rr = R * lerp(1, u, thick);
      const a = (sh.angle ?? 25) * DEG * (R > 0 ? rr / R : Math.sqrt(r()));
      P.set(Math.cos(th) * rr, 0, Math.sin(th) * rr);
      D.set(Math.sin(a) * Math.cos(th), Math.cos(a), Math.sin(a) * Math.sin(th)); break;
    }
    case 'circle': {
      const th = r() * (sh.arc ?? 360) * DEG, rr = R * lerp(1, Math.sqrt(r()), thick);
      P.set(Math.cos(th) * rr, 0, Math.sin(th) * rr); D.set(Math.cos(th), 0, Math.sin(th)); break;
    }
    case 'box': {
      const s = sh.scale ?? [1, 1, 1];
      P.set((r() - 0.5) * s[0], (r() - 0.5) * s[1], (r() - 0.5) * s[2]); D.set(0, 1, 0); break;
    }
    case 'edge': P.set((r() - 0.5) * (R * 2), 0, 0); D.set(0, 1, 0); break;
    case 'mesh': { // random point on the mesh surface (area weighted), direction = surface normal (Unity Shape: Mesh)
      const m = sh._m, x = r() * m.total; let lo = 0, hi = m.cdf.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (m.cdf[mid] < x) lo = mid + 1; else hi = mid; }
      let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v;
      const a = m.idx[lo * 3] * 3, b = m.idx[lo * 3 + 1] * 3, c = m.idx[lo * 3 + 2] * 3, ps = m.pos, ns = m.nor;
      P.set(ps[a] * w + ps[b] * u + ps[c] * v, ps[a + 1] * w + ps[b + 1] * u + ps[c + 1] * v, ps[a + 2] * w + ps[b + 2] * u + ps[c + 2] * v);
      if (ns) D.set(ns[a] * w + ns[b] * u + ns[c] * v, ns[a + 1] * w + ns[b + 1] * u + ns[c + 1] * v, ns[a + 2] * w + ns[b + 2] * u + ns[c + 2] * v).normalize();
      else D.set(0, 0, 1);
      const sc = sh.scale || [1, 1, 1]; P.x *= sc[0]; P.y *= sc[1]; P.z *= sc[2]; break;
    }
    default: P.set(0, 0, 0); randomDir(r, D);
  }
  if (sh.randomizeDirection) D.lerp(randomDir(r, new THREE.Vector3()), sh.randomizeDirection).normalize();
  if (sh.rotation) { _q.setFromEuler(_e.set(sh.rotation[0] * DEG, sh.rotation[1] * DEG, sh.rotation[2] * DEG)); P.applyQuaternion(_q); D.applyQuaternion(_q); }
  if (sh.position) P.add(_tmp.fromArray(sh.position));
}
const _tmp = new THREE.Vector3();
function prepMesh(geo) {
  const pos = geo.attributes.position.array, nor = geo.attributes.normal?.array;
  const idx = geo.index ? geo.index.array : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  const cdf = new Float32Array(idx.length / 3); let acc = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < cdf.length; t++) {
    a.fromArray(pos, idx[t * 3] * 3); b.fromArray(pos, idx[t * 3 + 1] * 3).sub(a); c.fromArray(pos, idx[t * 3 + 2] * 3).sub(a);
    acc += b.cross(c).length() / 2; cdf[t] = acc;
  }
  return { pos, nor, idx, cdf, total: acc };
}
const TRAIL_VERT = /* glsl */`
attribute vec4 tCol; varying vec2 vUv; varying vec4 vCol;
void main(){ vUv = uv; vCol = tCol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const VERT = /* glsl */`
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec3 iMisc;
uniform float uMode; uniform float uLen; uniform float uSpeedLen; uniform vec3 uAxis; uniform vec2 uGrid;
varying vec2 vUv; varying vec4 vCol;
void main(){
  vCol = iCol;
  float s = iMisc.x, r = iMisc.y, fr = iMisc.z;
  vec2 c = position.xy;
  float cell = floor(mod(fr, uGrid.x * uGrid.y));
  vUv = (vec2(mod(cell, uGrid.x), uGrid.y - 1.0 - floor(cell / uGrid.x)) + uv) / uGrid;
  vec4 mv;
  float cs = cos(r), sn = sin(r);
  vec2 p = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * s;
  if (uMode < 0.5) {
    mv = modelViewMatrix * vec4(iPos, 1.0); mv.xy += p;
  } else if (uMode < 1.5) {
    // Stretched billboard like Unity: the length lies along the 3D velocity (foreshortens when it points at the
    // camera), the width faces the camera around that axis.
    mv = modelViewMatrix * vec4(iPos, 1.0);
    vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz; float l = length(vv);
    vec3 dir = l > 1e-6 ? vv / l : vec3(1.0, 0.0, 0.0);
    vec3 n = cross(dir, normalize(-mv.xyz)); float nl = length(n);
    n = nl > 1e-4 ? n / nl : vec3(-dir.y, dir.x, 0.0);
    float L = s * uLen + l * uSpeedLen;
    mv.xyz += dir * ((c.x - 0.5) * L) + n * (c.y * s);
  } else {
    vec3 ax = uMode < 2.5 ? uAxis : iVel;
    ax = length(ax) > 1e-6 ? normalize(ax) : vec3(0.0, 1.0, 0.0);
    vec3 t1 = normalize(abs(ax.y) < 0.99 ? cross(ax, vec3(0.0, 1.0, 0.0)) : cross(ax, vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(ax, t1);
    mv = modelViewMatrix * vec4(iPos + t1 * p.x + t2 * p.y, 1.0);
  }
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */`
uniform sampler2D uMap; uniform float uIntensity; uniform float uClip;
varying vec2 vUv; varying vec4 vCol;
void main(){
  vec4 t = texture2D(uMap, vUv);
  vec4 c = vec4(t.rgb * vCol.rgb * uIntensity, t.a * vCol.a);
  if (c.a < uClip) discard;
  gl_FragColor = c;
}`;
const MODES = { billboard: 0, stretch: 1, axis: 2, horizontal: 2, velocity: 3 };

class Layer {
  constructor(kit, name) { this.kit = kit; this.name = name; this.group = new THREE.Group(); this.group.name = name; }
  setVisible(v) { this.group.visible = v; }
  get count() { return 0; }
  reset() {} step() {} sync() {}
  dispose() { this.group.removeFromParent(); this.group.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
}

/**
 * Particle emitter. Options (Unity module in brackets):
 * name, texture ('glow'|... or THREE.Texture), textureOptions, blend: 'add'|'alpha'|'cutout', intensity (HDR, colour x),
 * duration, loop, startDelay [Main]; lifetime, speed, size, rotation (deg), color ('#hex' or ['#a','#b'] random between),
 * alpha (start alpha) [Main start*]; maxParticles; space: 'local'|'world' [Simulation Space]; gravity (number = -Y, or [x,y,z]);
 * rate (per s, number or curve over the emitter's normalized duration), bursts:[{time,count,cycles,interval}],
 * rateOverDistance [Emission]; shape {type,radius,radiusThickness,angle,arc,scale,rotation,position,randomizeDirection} [Shape];
 * velocity [x,y,z] / orbital (deg/s around Y) / radial [Velocity over Lifetime]; inheritVelocity [Inherit Velocity];
 * drag [Limit Velocity drag]; noise {strength, frequency, scrollSpeed} [Noise]; sizeOverLife, alphaOverLife (curves),
 * colorOverLife (gradient, multiplies start colour) [*_over_Lifetime]; angularVelocity (deg/s) [Rotation over Lifetime];
 * render: 'billboard'|'stretch'|'axis'|'horizontal'|'velocity', lengthScale, speedScale, axis [x,y,z] [Renderer];
 * flipbook {cols, rows, fps|null (=over life), randomStart} [Texture Sheet Animation]; order (sorting) ; parent (Object3D).
 */
class Emitter extends Layer {
  constructor(kit, o) {
    super(kit, o.name || 'Emitter');
    this.o = o; this.kind = 'emitter';
    const max = this.max = o.maxParticles ?? 600;
    this.P = new Float32Array(max * 3); this.V = new Float32Array(max * 3);
    this.age = new Float32Array(max); this.life = new Float32Array(max); this.sz = new Float32Array(max);
    this.rot = new Float32Array(max); this.rotV = new Float32Array(max); this.seed = new Float32Array(max);
    this.C = new Float32Array(max * 4); this.n = 0;
    this.dur = o.duration ?? 1; this.loop = o.loop ?? kit.loop; this.delay = o.startDelay ?? 0;
    this.rate = o.rate == null ? null : curve(o.rate, 0);
    this.sizeC = curve(o.sizeOverLife, 1); this.alphaC = curve(o.alphaOverLife, 1); this.colG = gradient(o.colorOverLife);
    this.cols = (Array.isArray(o.color) ? o.color : [o.color || '#ffffff']).map(h => new THREE.Color(h));
    const g = o.gravity ?? 0; this.grav = Array.isArray(g) ? vec3(g) : new THREE.Vector3(0, -g, 0);
    this.vol = o.velocity ? vec3(o.velocity) : null;
    this.world = o.space === 'world';
    this.parent = o.parent || kit.root;
    this.fb = o.flipbook ? { cols: o.flipbook.cols || 1, rows: o.flipbook.rows || 1, fps: o.flipbook.fps ?? null, randomStart: !!o.flipbook.randomStart } : null;

    const base = new THREE.PlaneGeometry(1, 1);
    const geo = this.geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
    const attr = (k, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, a); return a; };
    this.aPos = attr('iPos', 3); this.aVel = attr('iVel', 3); this.aCol = attr('iCol', 4); this.aMisc = attr('iMisc', 3);
    geo.instanceCount = 0;
    const tex = typeof o.texture === 'string' || !o.texture ? kit.tex(o.texture || 'glow', o.textureOptions) : o.texture;
    const blend = o.blend || 'add';
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: blend !== 'cutout', depthWrite: blend === 'cutout',
      blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: tex }, uIntensity: { value: o.intensity ?? 1 }, uClip: { value: blend === 'cutout' ? 0.5 : 0.002 },
        uMode: { value: MODES[o.render || 'billboard'] ?? 0 }, uLen: { value: o.lengthScale ?? 1 }, uSpeedLen: { value: o.speedScale ?? 0 },
        uAxis: { value: vec3(o.axis, o.render === 'horizontal' ? [0, 1, 0] : [0, 0, 1]) },
        uGrid: { value: new THREE.Vector2(this.fb?.cols || 1, this.fb?.rows || 1) },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = o.order ?? 0;
    this.group.add(this.mesh);
    if (o.shape?.type === 'mesh' && !o.shape._m) o.shape._m = prepMesh(o.shape.mesh);
    if (o.render === 'none' || o.render === 'mesh') this.mesh.visible = false;
    if (o.render === 'mesh') this.initMeshRender(tex, blend);
    if (o.trails) this.initTrails(tex, blend);
    (this.world ? kit.world : this.parent).add(this.group);
    this.reset();
  }
  get count() { return this.n; }
  /** Renderer: Mesh. o.mesh = BufferGeometry, o.material = optional material (reads attribute vec4 iCol = particle colour). */
  initMeshRender(tex, blend) {
    const o = this.o, geo = o.mesh.clone();
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4); this.iCol.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iCol', this.iCol);
    const mat = o.material || new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.imesh = new THREE.InstancedMesh(geo, mat, this.max); this.imesh.count = 0; this.imesh.frustumCulled = false; this.imesh.renderOrder = o.order ?? 0;
    this.size3D = vec3(o.size3D, [1, 1, 1]);
    this.group.add(this.imesh);
  }
  /** Trails module (ribbons). o.trails = {lifetime (fraction of particle life), widthOverTrail, alphaOverTrail, minVertexDistance, points, texture}. uv.x = 0 at the particle, 1 at the end. */
  initTrails(tex, blend) {
    const t = this.o.trails, K = this.K = t.points ?? 20, max = this.max, V = K + 1, verts = max * V * 2;
    this.TH = new Float32Array(max * K * 4); this.Tn = new Uint8Array(max);
    this.twc = curve(t.widthOverTrail, 1); this.tac = curve(t.alphaOverTrail, 1); this.tlife = t.lifetime ?? 1; this.tmin = t.minVertexDistance ?? 0.02;
    const geo = this.tgeo = new THREE.BufferGeometry();
    const da = (n, k) => { const a = new THREE.BufferAttribute(new Float32Array(n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    geo.setAttribute('position', this.tPos = da(verts, 3)); geo.setAttribute('uv', this.tUv = da(verts, 2)); geo.setAttribute('tCol', this.tCol = da(verts, 4));
    const idx = new Uint32Array(max * K * 6); let q = 0;
    for (let s = 0; s < max; s++) for (let j = 0; j < K; j++) { const a = (s * V + j) * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; }
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.setDrawRange(0, 0);
    const ttex = t.texture ? (typeof t.texture === 'string' ? this.kit.tex(t.texture) : t.texture) : tex;
    this.tmat = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT, fragmentShader: FRAG.replace('varying vec2 vUv; varying vec4 vCol;', 'varying vec2 vUv; varying vec4 vCol;'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uMap: { value: ttex }, uIntensity: { value: this.o.intensity ?? 1 }, uClip: { value: 0.002 } },
    });
    this.tmesh = new THREE.Mesh(geo, this.tmat); this.tmesh.frustumCulled = false; this.tmesh.renderOrder = this.o.order ?? 0;
    this.group.add(this.tmesh);
  }
  /** current size, colour (_vc) and alpha (returned in _va.x) of particle i */
  visual(i) {
    const x = this.age[i] / this.life[i];
    _vc.setRGB(this.C[i * 4], this.C[i * 4 + 1], this.C[i * 4 + 2]);
    if (this.colG) _vc.multiply(this.colG(x, _c2));
    _va.x = this.C[i * 4 + 3] * this.alphaC(x);
    return this.sz[i] * this.sizeC(x);
  }
  recordTrails() {
    const K = this.K, TH = this.TH;
    for (let i = 0; i < this.n; i++) {
      const base = i * K * 4, age = this.age[i], maxAge = this.life[i] * this.tlife;
      let c = this.Tn[i], drop = 0;
      while (drop < c && age - TH[base + drop * 4 + 3] > maxAge) drop++;
      if (drop) { TH.copyWithin(base, base + drop * 4, base + c * 4); c -= drop; }
      const x = this.P[i * 3], y = this.P[i * 3 + 1], z = this.P[i * 3 + 2];
      const l = base + (c - 1) * 4;
      if (c === 0 || Math.hypot(x - TH[l], y - TH[l + 1], z - TH[l + 2]) >= this.tmin) {
        if (c === K) { TH.copyWithin(base, base + 4, base + K * 4); c--; }
        TH[base + c * 4] = x; TH[base + c * 4 + 1] = y; TH[base + c * 4 + 2] = z; TH[base + c * 4 + 3] = age; c++;
      }
      this.Tn[i] = c;
    }
  }
  syncTrails(camera) {
    camera.getWorldPosition(_cam);
    if (!this.world) _cam.applyMatrix4(_inv.copy(this.parent.matrixWorld).invert());
    const K = this.K, V = K + 1, TH = this.TH, pos = this.tPos.array, uv = this.tUv.array, col = this.tCol.array;
    const pt = (i, q, m, out) => (q >= m - 1 ? out.fromArray(this.P, i * 3) : out.set(TH[(i * K + q) * 4], TH[(i * K + q) * 4 + 1], TH[(i * K + q) * 4 + 2]));
    for (let i = 0; i < this.n; i++) {
      const size = this.visual(i), a0 = _va.x, m = this.Tn[i] + 1;
      for (let j = 0; j < V; j++) {
        const q = Math.max(0, m - 1 - j), u = m > 1 ? Math.min(j, m - 1) / (m - 1) : 0;
        pt(i, q, m, _p0); pt(i, Math.min(m - 1, q + 1), m, _p1); pt(i, Math.max(0, q - 1), m, _p2);
        _t.subVectors(_p1, _p2); if (_t.lengthSq() < 1e-12) _t.set(0, 0, 1);
        _sd.crossVectors(_t, _tmp.subVectors(_cam, _p0)).normalize().multiplyScalar(size * this.twc(u) * 0.5);
        const v = (i * V + j) * 2;
        pos[v * 3] = _p0.x + _sd.x; pos[v * 3 + 1] = _p0.y + _sd.y; pos[v * 3 + 2] = _p0.z + _sd.z;
        pos[v * 3 + 3] = _p0.x - _sd.x; pos[v * 3 + 4] = _p0.y - _sd.y; pos[v * 3 + 5] = _p0.z - _sd.z;
        uv[v * 2] = u; uv[v * 2 + 1] = 0; uv[v * 2 + 2] = u; uv[v * 2 + 3] = 1;
        const al = a0 * this.tac(u);
        col.set([_vc.r, _vc.g, _vc.b, al, _vc.r, _vc.g, _vc.b, al], v * 4);
      }
    }
    this.tgeo.setDrawRange(0, this.n * K * 6);
    this.tPos.needsUpdate = this.tUv.needsUpdate = this.tCol.needsUpdate = true;
  }
  syncMesh() {
    const o = this.o;
    for (let i = 0; i < this.n; i++) {
      const s = this.visual(i);
      _q.setFromAxisAngle(_ax.fromArray(o.meshAxis || [0, 0, 1]), this.rot[i]);
      _m4.compose(_p0.fromArray(this.P, i * 3), _q, _sc.copy(this.size3D).multiplyScalar(s));
      this.imesh.setMatrixAt(i, _m4);
      this.iCol.setXYZW(i, _vc.r, _vc.g, _vc.b, _va.x);
    }
    this.imesh.count = this.n; this.imesh.instanceMatrix.needsUpdate = true; this.iCol.needsUpdate = true;
  }
  reset() {
    this.n = 0; this.r = rng(hashStr(this.name) ^ this.kit.seed); this.acc = 0; this.dacc = 0; this.prev = null;
  }
  origin(out) { return this.parent.getWorldPosition(out); }
  spawn(k, f, pv) {
    if (this.n >= this.max) return;
    const i = this.n++, o = this.o, r = this.r, P = _P, D = _D;
    if (this.Tn) this.Tn[i] = 0;
    sampleShape(o.shape, r, P, D);
    const sp = pick(o.speed ?? 0, r());
    D.multiplyScalar(sp);
    if (this.world) {
      this.parent.updateWorldMatrix(true, false);
      P.applyMatrix4(this.parent.matrixWorld); D.transformDirection(this.parent.matrixWorld).multiplyScalar(sp);
      if (pv) { P.addScaledVector(_dv.copy(pv).multiplyScalar(this.kit.step), -(1 - f)); D.addScaledVector(pv, o.inheritVelocity ?? 0); }
    }
    this.P.set([P.x, P.y, P.z], i * 3); this.V.set([D.x, D.y, D.z], i * 3);
    this.age[i] = (1 - f) * this.kit.step; this.life[i] = Math.max(1e-3, pick(o.lifetime ?? 1, r()));
    this.sz[i] = pick(o.size ?? 0.5, r()); this.rot[i] = pick(o.rotation ?? 0, r()) * DEG;
    this.rotV[i] = pick(o.angularVelocity ?? 0, r()) * DEG; this.seed[i] = r();
    const c = this.cols.length > 1 ? _c.copy(this.cols[0]).lerp(this.cols[1], r()) : _c.copy(this.cols[0]);
    this.C.set([c.r, c.g, c.b, pick(o.alpha ?? 1, r())], i * 4);
  }
  kill(i) {
    const j = --this.n; if (i === j) return;
    for (const [A, s] of [[this.P, 3], [this.V, 3], [this.C, 4]]) A.copyWithin(i * s, j * s, j * s + s);
    for (const A of [this.age, this.life, this.sz, this.rot, this.rotV, this.seed]) A[i] = A[j];
    if (this.TH) { const K = this.K; this.TH.copyWithin(i * K * 4, j * K * 4, j * K * 4 + K * 4); this.Tn[i] = this.Tn[j]; }
  }
  step(t0, t1, dt) {
    const o = this.o, P = this.P, V = this.V;
    // integrate
    for (let i = this.n - 1; i >= 0; i--) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); continue; }
      const k = i * 3;
      V[k] += this.grav.x * dt; V[k + 1] += this.grav.y * dt; V[k + 2] += this.grav.z * dt;
      if (o.drag) { const d = Math.max(0, 1 - o.drag * dt); V[k] *= d; V[k + 1] *= d; V[k + 2] *= d; }
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      if (this.vol) { P[k] += this.vol.x * dt; P[k + 1] += this.vol.y * dt; P[k + 2] += this.vol.z * dt; }
      if (o.noise) {
        const fq = o.noise.frequency ?? 1;
        noiseVec(P[k] * fq + this.seed[i] * 9, P[k + 1] * fq, P[k + 2] * fq, t1 * (o.noise.scrollSpeed ?? 1), _n);
        const s = (o.noise.strength ?? 1) * dt; P[k] += _n.x * s; P[k + 1] += _n.y * s; P[k + 2] += _n.z * s;
      }
      if (o.orbital || o.radial) {
        const [ia, ib] = { x: [1, 2], y: [0, 2], z: [0, 1] }[o.orbitalAxis || 'y'];
        let ca = 0, cb = 0; if (this.world) { this.origin(_o); ca = _o.getComponent(ia); cb = _o.getComponent(ib); }
        const x = P[k + ia] - ca, z = P[k + ib] - cb;
        if (o.orbital) { const a = o.orbital * DEG * dt, c = Math.cos(a), s = Math.sin(a); P[k + ia] = ca + x * c - z * s; P[k + ib] = cb + x * s + z * c; }
        if (o.radial) { const l = Math.hypot(x, z) || 1; P[k + ia] += x / l * o.radial * dt; P[k + ib] += z / l * o.radial * dt; }
      }
      this.rot[i] += this.rotV[i] * dt;
    }
    if (this.TH) this.recordTrails();
    if (this.kit.stopped) { if (!this.world) this.n = 0; return; } // Unity Stop: local clears, world lingers
    // emit
    const te0 = t0 - this.delay, te1 = t1 - this.delay, dur = this.dur;
    let pv = null;
    if (this.world) {
      const cur = this.origin(new THREE.Vector3());
      if (this.prev && cur.distanceTo(this.prev) < (o.teleport ?? 3)) pv = cur.clone().sub(this.prev).divideScalar(dt);
      if (o.rateOverDistance && pv) {
        this.dacc += cur.distanceTo(this.prev) * o.rateOverDistance;
        const m = Math.floor(this.dacc); this.dacc -= m;
        for (let s = 0; s < m; s++) this.spawn(1, (s + 1) / m, pv);
      }
      this.prev = cur;
    }
    if (te1 <= 0) return;
    const active = this.loop || te0 < dur;
    if (this.rate && active) {
      const a = Math.max(0, te0), b = this.loop ? te1 : Math.min(te1, dur);
      if (b > a) {
        this.acc += this.rate(((a / dur) % 1)) * (b - a);
        const m = Math.floor(this.acc); this.acc -= m;
        for (let s = 0; s < m; s++) this.spawn(1, (s + 1) / m, pv);
      }
    }
    for (const bu of o.bursts || []) {
      const reps = bu.cycles ?? 1, iv = bu.interval ?? 0.1;
      for (let c = 0; c < reps; c++) {
        const bt = (bu.time ?? 0) + c * iv;
        let fire = 0;
        if (this.loop) { for (let n = Math.floor((te1 - bt) / dur); n >= 0 && bt + n * dur > te0; n--) fire++; }
        else if (bt > te0 && bt <= te1) fire = 1;
        const cnt = Math.round(pick(bu.count ?? 10, this.r()));
        for (let f = 0; f < fire; f++) for (let s = 0; s < cnt; s++) this.spawn(1, 1, pv);
      }
    }
  }
  sync(camera) {
    if (this.tmesh) this.syncTrails(camera);
    if (this.imesh) this.syncMesh();
    if (!this.mesh.visible) return;
    const n = this.n, o = this.o, fb = this.fb;
    let order = null;
    if ((o.blend || 'add') === 'alpha' && n > 1) {
      camera.getWorldPosition(_o); const inv = this.world ? null : this.parent.matrixWorld;
      const d = new Float32Array(n);
      for (let i = 0; i < n; i++) { _P.fromArray(this.P, i * 3); if (inv) _P.applyMatrix4(inv); d[i] = _P.distanceToSquared(_o); }
      order = Array.from({ length: n }, (_, i) => i).sort((a, b) => d[b] - d[a]);
    }
    const ap = this.aPos.array, av = this.aVel.array, ac = this.aCol.array, am = this.aMisc.array;
    for (let w = 0; w < n; w++) {
      const i = order ? order[w] : w, x = this.age[i] / this.life[i];
      ap[w * 3] = this.P[i * 3]; ap[w * 3 + 1] = this.P[i * 3 + 1]; ap[w * 3 + 2] = this.P[i * 3 + 2];
      av[w * 3] = this.V[i * 3] + (this.vol?.x || 0); av[w * 3 + 1] = this.V[i * 3 + 1] + (this.vol?.y || 0); av[w * 3 + 2] = this.V[i * 3 + 2] + (this.vol?.z || 0);
      _c.setRGB(this.C[i * 4], this.C[i * 4 + 1], this.C[i * 4 + 2]);
      if (this.colG) _c.multiply(this.colG(x, _c2));
      ac[w * 4] = _c.r; ac[w * 4 + 1] = _c.g; ac[w * 4 + 2] = _c.b; ac[w * 4 + 3] = this.C[i * 4 + 3] * this.alphaC(x);
      am[w * 3] = this.sz[i] * this.sizeC(x); am[w * 3 + 1] = this.rot[i];
      let fr = 0;
      if (fb) {
        const total = fb.cols * fb.rows, st = fb.randomStart ? Math.floor(this.seed[i] * total) : 0;
        fr = st + (fb.fps ? Math.floor(this.age[i] * fb.fps) : Math.min(total - 1, Math.floor(x * total)));
      }
      am[w * 3 + 2] = fr;
    }
    this.geo.instanceCount = n;
    for (const a of [this.aPos, this.aVel, this.aCol, this.aMisc]) { a.needsUpdate = true; a.addUpdateRange?.(0, n * a.itemSize); }
  }
}
const _P = new THREE.Vector3(), _D = new THREE.Vector3(), _n = new THREE.Vector3(), _o = new THREE.Vector3(), _dv = new THREE.Vector3();
const _c = new THREE.Color(), _c2 = new THREE.Color(), _vc = new THREE.Color(), _va = new THREE.Vector2();
const _cam = new THREE.Vector3(), _inv = new THREE.Matrix4(), _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();
const _t = new THREE.Vector3(), _sd = new THREE.Vector3(), _ax = new THREE.Vector3(), _sc = new THREE.Vector3(), _m4 = new THREE.Matrix4();

/** Custom layer: any Object3D animated from time. update({t, dt, kit, object, camera}) must depend on t only (seekable). */
class Custom extends Layer {
  constructor(kit, o) {
    super(kit, o.name || 'Custom'); this.o = o; this.kind = 'custom'; this.object = o.object;
    if (o.object) this.group.add(o.object);
    (o.space === 'world' ? kit.world : (o.parent || kit.root)).add(this.group);
  }
  get count() { return this.o.object?.visible === false ? 0 : 1; }
  reset() { this.o.reset?.(); this.t = 0; }
  step(t0, t1, dt) { this.t = t1; }
  sync(camera) { this.o.update?.({ t: this.t, kit: this.kit, object: this.object, camera }); }
}

export class Kit {
  constructor({ scene, camera, seed = 1, base = './', loop = false }) {
    this.scene = scene; this.camera = camera; this.seed = seed >>> 0; this.base = base; this.loop = loop;
    this.root = new THREE.Group(); this.root.name = 'FxRoot';
    this.world = new THREE.Group(); this.world.name = 'FxWorld';
    scene.add(this.root, this.world);
    this.layers = []; this.time = 0; this.acc = 0; this.step = 1 / 60; this.motion = null;
    this.THREE = THREE; this._tex = new Map();
    this.uniforms = { uTime: { value: 0 } };  // share in custom ShaderMaterials: kit time (seekable)
    this.assets = new Map();                   // filled from the effect's `preload` list
  }
  /** A preloaded file: meshes/*.json -> BufferGeometry, *.png -> Texture. */
  asset(file) { if (!this.assets.has(file)) throw new Error(`asset "${file}" missing: add it to export const preload`); return this.assets.get(file); }
  emitter(o) { const e = new Emitter(this, o); this.layers.push(e); return e; }
  custom(o) { const c = new Custom(this, o); this.layers.push(c); return c; }
  /** One mesh that scales/fades over its life: shockwaves, flashes, rings, domes. Same as a 1-particle burst in Unity. */
  pulse(o) {
    const tex = o.texture === null ? null : typeof o.texture === 'string' || !o.texture ? this.tex(o.texture || 'ring', o.textureOptions) : o.texture;
    const mat = o.material || new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: o.blend === 'alpha' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const geo = o.geometry || new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = o.order ?? 0;
    if (o.position) mesh.position.fromArray(o.position);
    const sc = curve(o.scaleOverLife ?? [[0, 0.2], [1, 1]]), al = curve(o.alphaOverLife ?? [[0, 1], [1, 0]]);
    const cg = gradient(o.colorOverLife || o.color || '#ffffff'), size = o.size ?? 1, inten = o.intensity ?? 1;
    const start = o.start ?? 0, life = o.life ?? 0.5, period = o.period ?? (o.loop ? life : 0);
    const axis = o.axis ? vec3(o.axis).normalize() : null;
    return this.custom({
      name: o.name || 'Pulse', object: mesh, parent: o.parent, space: o.space,
      update: ({ t, camera }) => {
        let lt = t - start; if (period && lt > 0) lt %= period;
        const x = lt / life; mesh.visible = x >= 0 && x <= 1;
        if (!mesh.visible) return;
        mesh.scale.setScalar(Math.max(1e-4, sc(x) * size));
        if (mat.color) { cg(x, mat.color); mat.color.multiplyScalar(inten); }
        mat.opacity = al(x);
        if (axis) mesh.quaternion.setFromUnitVectors(_z, axis);
        else if (o.billboard !== false) { camera.getWorldQuaternion(mesh.quaternion); }
        if (o.spin) mesh.rotateZ(o.spin * DEG * lt);
      },
    });
  }
  tex(name = 'glow', opts) { return getTexture(name, opts); }
  canvasTex(w, h, draw) { return canvasTexture(w, h, draw); }
  texFile(file) {
    if (this._tex.has(file)) return this._tex.get(file);
    const t = new THREE.TextureLoader().load(this.base + file); t.colorSpace = THREE.SRGBColorSpace;
    this._tex.set(file, t); return t;
  }
  get particleCount() { return this.layers.reduce((s, l) => s + l.count, 0); }
  /** Bullet died: stop emitting, clear local-space particles, hide meshes; world-space particles fade out. */
  stop() { this.stopped = true; for (const l of this.layers) if (l.kind === 'custom') l.setVisible(false); }
  /** Seconds the world-space particles may still live after stop(). */
  get linger() {
    let m = 0.1;
    for (const l of this.layers) if (l.kind === 'emitter' && l.world) { const lt = l.o.lifetime ?? 1; m = Math.max(m, Array.isArray(lt) ? lt[1] : lt); }
    return m;
  }
  get alive() { return this.particleCount > 0; }
  applyMotion(t) { this.motion?.(t, this.root); this.root.updateMatrixWorld(true); }
  reset() { this.time = 0; this.acc = 0; this.stopped = false; this.applyMotion(0); for (const l of this.layers) l.reset(); }
  stepOnce() {
    const t0 = this.time === 0 ? -1e-6 : this.time, t1 = this.time + this.step;
    this.applyMotion(t1);
    for (const l of this.layers) l.step(t0, t1, this.step);
    this.time = t1;
  }
  advance(dt) { this.acc += dt; while (this.acc >= this.step - 1e-9) { this.acc -= this.step; this.stepOnce(); } }
  seek(t) { this.reset(); const n = Math.round(Math.max(0, t) / this.step); for (let i = 0; i < n; i++) this.stepOnce(); }
  sync() { this.uniforms.uTime.value = this.time; for (const l of this.layers) l.sync(this.camera); }
  dispose() { for (const l of this.layers) l.dispose(); this.root.removeFromParent(); this.world.removeFromParent(); }
}
const _z = new THREE.Vector3(0, 0, 1);

/** JSON from tools/unity-mesh-to-json.mjs -> BufferGeometry */
export function meshFromJSON(j) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(j.position, 3));
  if (j.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(j.normal, 3));
  if (j.tangent) g.setAttribute('tangent', new THREE.Float32BufferAttribute(j.tangent, 4));
  if (j.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(j.uv, 2));
  if (j.color) g.setAttribute('color', new THREE.Float32BufferAttribute(j.color, 4));
  g.setIndex(j.index); g.computeBoundingSphere();
  return g;
}
