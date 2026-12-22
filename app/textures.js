// Procedural particle textures (white RGB + alpha shape, so colour comes from the emitter).
// getTexture(name, opts): glow, circle, dot, ring, spark, streak, star, smoke, shard, flare.
import * as THREE from 'three';

const cache = new Map();
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function hash(x, y, s) { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, s) => { let f = 0, a = 0.5; for (let i = 0; i < 4; i++) { f += a * vnoise(x, y, s + i); x *= 2; y *= 2; a *= 0.5; } return f; };

// Each generator returns alpha 0..1 for uv in [0,1]^2 (x right, y down) — or rgba via o.rgba.
const GEN = {
  glow: (x, y, o) => { const r = Math.hypot(x - 0.5, y - 0.5) * 2; return Math.pow(Math.max(0, 1 - r), o.power ?? 2); },
  circle: (x, y, o) => { const r = Math.hypot(x - 0.5, y - 0.5) * 2; return smooth(1, 1 - (o.soft ?? 0.35), r); },
  dot: (x, y) => { const r = Math.hypot(x - 0.5, y - 0.5) * 2; return smooth(1, 0.94, r); },
  ring: (x, y, o) => {
    const r = Math.hypot(x - 0.5, y - 0.5) * 2, R = o.radius ?? 0.8, w = o.width ?? 0.08;
    return Math.exp(-Math.pow((r - R) / w, 2)) * (r < 1 ? 1 : 0);
  },
  // Long axis = u (x). Head (bright, thick) at u = 1, tail at u = 0 — matches stretch render.
  spark: (x, y, o) => {
    const v = (y - 0.5) * 2, w = (o.width ?? 0.35) * Math.pow(x, 0.6) * smooth(1, 0.82, x);
    return w <= 0 ? 0 : Math.exp(-Math.pow(v / w, 2)) * (0.35 + 0.65 * x) * smooth(0, 0.15, x);
  },
  streak: (x, y, o) => { const v = (y - 0.5) * 2; return Math.exp(-Math.pow(v / (o.width ?? 0.18), 2)) * Math.sin(Math.PI * x); },
  star: (x, y, o) => {
    const X = (x - 0.5) * 2, Y = (y - 0.5) * 2, r = Math.hypot(X, Y), k = o.sharp ?? 0.025;
    const s = k / (Math.abs(X * Y) + k);
    return Math.min(1, s * Math.max(0, 1 - r) + Math.pow(Math.max(0, 1 - r * 2.5), 2));
  },
  smoke: (x, y, o) => {
    const r = Math.hypot(x - 0.5, y - 0.5) * 2, n = fbm(x * 4, y * 4, o.seed ?? 3);
    return smooth(1, 0.25, r + (n - 0.5) * 0.6) * (0.55 + 0.45 * n);
  },
  shard: (x, y) => { // triangle pointing right
    const v = Math.abs(y - 0.5) * 2, edge = 1 - x;
    return smooth(edge, edge - 0.06, v) * smooth(0, 0.05, x);
  },
  flare: (x, y, o) => {
    const X = (x - 0.5) * 2, Y = (y - 0.5) * 2, r = Math.hypot(X, Y);
    const h = Math.exp(-Math.pow(Y / 0.03, 2)) * Math.max(0, 1 - Math.abs(X));
    return Math.min(1, h + Math.pow(Math.max(0, 1 - r), o.power ?? 3));
  },
};

export const TEXTURE_NAMES = Object.keys(GEN);

export function getTexture(name, o = {}) {
  const key = name + JSON.stringify(o);
  if (cache.has(key)) return cache.get(key);
  const gen = GEN[name];
  if (!gen) throw new Error(`Unknown texture "${name}". Have: ${TEXTURE_NAMES.join(', ')}`);
  const w = o.width2 ?? o.size ?? 128, h = o.size ?? 128;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); const img = ctx.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = Math.max(0, Math.min(1, gen((i + 0.5) / w, (j + 0.5) / h, o)));
    const k = (j * w + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

// Draw your own texture: canvasTexture(256, 256, (ctx, w, h) => { ... })
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
