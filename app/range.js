// ProjectileTest: web port of Assets/_Project/ProjectileTest (ProjectileTestRange + ProjectileTestBullet).
// A gun fires the selected projectile along +Z; muzzle at the fire point, hit where it meets the dummy or the wall.
// Unity X is mirrored here (same as the effect meshes), so camera offsets have their X negated.
import * as THREE from 'three';
import { Kit } from './vfxkit.js';

const SLOW = [1, 0.5, 0.2, 0.05];
const VIEWS = ['gun', 'follow', 'side', 'range', 'target'];
export const VIEW_LABEL = { gun: 'Súng', follow: 'Bám đạn', side: 'Bên', range: 'Toàn trường', target: 'Mục tiêu' };
const MUZZLE = new THREE.Vector3(0, 2.25, 0.7), DUMMY_Z = 30, WALL_Z = 44.5, MAX_RANGE = 80;

function mat(color, rough = 0.7) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 }); }
function box(parent, pos, size, m) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(...size), m); b.position.set(...pos); b.castShadow = b.receiveShadow = true; parent.add(b); return b;
}
function label(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d'); g.font = 'bold 64px Segoe UI, sans-serif'; g.fillStyle = color; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(text, 248, 48);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.set(-Math.PI / 2, 0, Math.PI); return m; // lying on the floor, readable from the gun
}

/**
 * ctx: { scene, camera, dom, loadFx(id) -> Promise<{meta, mod, assets, params}>, effects() -> list, toast, env, glowColor(meta) }
 */
export function createRange(ctx) {
  const { scene, camera } = ctx;
  const world = new THREE.Group(); world.name = 'ProjectileTest'; world.visible = false; scene.add(world);
  const dark = mat('#2a2d33', 0.6), red = mat('#d94c40', 0.55);

  // gun (Unity: Gun at y 2.2 with body / barrel / grip)
  const gun = new THREE.Group(); gun.position.set(0, 2.2, 0); world.add(gun);
  box(gun, [0, 0, -0.9], [0.3, 0.4, 1.2], dark); box(gun, [0, 0.05, 0], [0.14, 0.14, 1.2], dark); box(gun, [0, -0.4, -1.1], [0.22, 0.6, 0.3], dark);
  // dummy at 30 m: capsule radius 0.7, height 3.2 + head
  const dummy = new THREE.Group(); dummy.position.z = DUMMY_Z; world.add(dummy);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.8, 8, 24), red); body.position.y = 1.6; body.castShadow = true; dummy.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), red); head.position.y = 3.6; head.castShadow = true; dummy.add(head);
  // wall at 45 m, distance lines every 10 m
  const wall = box(world, [0, 5, 45], [24, 10, 1], mat('#3a3e46', 0.8));
  for (let z = 10; z <= 40; z += 10) {
    box(world, [0, 0.011, z], [12, 0.02, 0.08], mat('#5a606b', 0.5)).castShadow = false;
    const l = label(z + 'm', '#7c8390'); l.position.set(7.4, 0.03, z); world.add(l);
  }

  const R = {
    on: false, entries: [], cur: 0, speedMul: 1, fireRate: 1.5, autoFire: true, dummy: true, view: 'gun', slow: 0, paused: false,
    yaw: 0, pitch: 0, zoom: 1, next: 0, clock: 0, bullets: [], shots: [], follow: null, deadFor: 0, focus: MUZZLE.clone(),
    seed: 7, cache: new Map(),
  };

  // ---------- entries: every projectile in the library, with its _Muzzle / _Hit siblings ----------
  function refreshEntries() {
    const all = ctx.effects();
    R.entries = all.filter(e => e.kind === 'projectile').map(e => {
      const base = e.group || e.id.replace(/_Projectile$/, '');
      const find = k => all.find(x => x.id === `${base}_${k}` || (x.group === base && x.kind === k.toLowerCase()));
      return { id: e.id, name: e.name || e.id, group: base, speed: e.motion?.speed, muzzle: find('Muzzle')?.id, hit: find('Hit')?.id };
    });
    R.cur = Math.min(R.cur, Math.max(0, R.entries.length - 1));
    return R.entries;
  }
  const entry = () => R.entries[R.cur];
  const fxd = id => { if (!R.cache.has(id)) R.cache.set(id, ctx.loadFx(id)); return R.cache.get(id); };

  function makeKit(d, { pos, quat, motion }) {
    const kit = new Kit({ scene, camera, seed: R.seed++, base: d.base, loop: !!d.meta.loop });
    kit.assets = d.assets;
    kit.motion = motion || ((t, root) => root.position.copy(pos));
    if (quat) kit.root.quaternion.copy(quat);
    d.mod.build(kit, d.params(), { THREE, meta: d.meta });
    kit.reset();
    return kit;
  }

  async function fire() {
    const e = entry(); if (!e) return;
    R.next = R.clock + 1 / Math.max(0.05, R.fireRate);
    const d = await fxd(e.id);
    const speed = (e.speed || 20) * R.speedMul;
    // the straight shot meets the dummy (capsule front) or the wall
    const hitZ = R.dummy ? DUMMY_Z - 0.7 : WALL_Z;
    const dist = Math.min(MAX_RANGE, hitZ - MUZZLE.z);
    const b = { e, speed, dist, dead: false, deadFor: 0, color: ctx.glowColor(d.meta) };
    b.kit = makeKit(d, { motion: (t, root) => root.position.set(0, MUZZLE.y, MUZZLE.z + Math.min(speed * t, dist)) });
    R.bullets.push(b);
    if (!R.follow || R.follow.dead) R.follow = b;
    if (e.muzzle) oneShot(e.muzzle, MUZZLE.clone(), null);
  }
  async function oneShot(id, pos, normal) {
    const d = await fxd(id);
    const quat = normal ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal) : null;
    const kit = makeKit(d, { pos, quat });
    const lt = Math.max(...kit.layers.map(l => { const v = l.o?.lifetime ?? 0.5; return Array.isArray(v) ? v[1] : v; }), 0.5);
    R.shots.push({ kit, until: Math.min(6, (d.meta.duration || 1) + lt), color: ctx.glowColor(d.meta) });
  }

  function update(dtReal, step) {
    if (!R.on) return;
    const dt = R.paused && !step ? 0 : (step ? 1 / 60 : dtReal * SLOW[R.slow]);
    R.clock += dt;
    if (entry() && R.autoFire && !R.paused && R.clock >= R.next) fire();
    for (const b of R.bullets) {
      b.kit.advance(dt);
      if (!b.dead && b.speed * b.kit.time >= b.dist) {
        b.dead = true; b.kit.stop();
        if (b.e.hit) oneShot(b.e.hit, new THREE.Vector3(0, MUZZLE.y, MUZZLE.z + b.dist - 0.02), new THREE.Vector3(0, 0, -1));
      }
      if (b.dead) b.deadFor += dt;
    }
    R.bullets = R.bullets.filter(b => { const keep = !b.dead || b.deadFor < Math.min(5, b.kit.linger); if (!keep) b.kit.dispose(); return keep; });
    for (const s of R.shots) { s.kit.advance(dt); s.age = (s.age || 0) + dt; }
    R.shots = R.shots.filter(s => { const keep = s.age < s.until; if (!keep) s.kit.dispose(); return keep; });
    for (const k of [...R.bullets, ...R.shots]) k.kit.sync();

    // focus: newest live bullet, keep watching an impact for 0.6 s
    if (R.follow && !R.follow.dead) { R.focus.copy(R.follow.kit.root.position); R.deadFor = 0; }
    else if ((R.deadFor += dtReal) > 0.6) R.follow = [...R.bullets].reverse().find(b => !b.dead) || null;
    placeCamera();
    ctx.env?.glow([...R.bullets.filter(b => !b.dead).slice(-3).map(b => ({ pos: b.kit.root.position, color: b.color, intensity: 8 })),
      ...R.shots.slice(-1).map(s => ({ pos: s.kit.root.position, color: s.color, intensity: 10 * Math.max(0, 1 - s.age / 0.4) }))]);
  }

  function placeCamera() {
    const f = R.focus; let look, off;
    switch (R.view) {
      case 'follow': look = f.clone().add(new THREE.Vector3(0, -0.2, -1.5)); off = new THREE.Vector3(-3.7, 3.5, -4.1); break;
      case 'side': look = f.clone().add(new THREE.Vector3(0, 0, -2)); off = new THREE.Vector3(-9, 1.8, -1); break;
      case 'range': look = new THREE.Vector3(0, MUZZLE.y, (MUZZLE.z + 45) / 2); off = new THREE.Vector3(-34, 9, 0); break;
      case 'target': look = new THREE.Vector3(0, MUZZLE.y, (R.dummy ? DUMMY_Z : 45) - 1); off = new THREE.Vector3(-6, 2.5, -8); break;
      default: look = MUZZLE.clone().add(new THREE.Vector3(0, 0.3, 7)); off = new THREE.Vector3(-2.6, 2.2, -11);
    }
    const d = off.clone().negate().normalize();
    const yaw = Math.atan2(d.x, d.z) + R.yaw, pitch = THREE.MathUtils.clamp(Math.asin(d.y) + R.pitch, -1.48, 1.53);
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const pos = look.clone().addScaledVector(dir, -off.length() * R.zoom); pos.y = Math.max(pos.y, 0.15);
    camera.position.copy(pos); camera.lookAt(look);
  }

  // mouse: drag = orbit around the view's look point, wheel = zoom (Unity: right drag / scroll)
  let drag = null;
  ctx.dom.addEventListener('pointerdown', e => { if (R.on) { drag = { x: e.clientX, y: e.clientY }; ctx.dom.setPointerCapture(e.pointerId); } });
  ctx.dom.addEventListener('pointermove', e => {
    if (!R.on || !drag) return;
    R.yaw -= (e.clientX - drag.x) * 0.005; R.pitch = THREE.MathUtils.clamp(R.pitch - (e.clientY - drag.y) * 0.005, -1.4, 1.4);
    drag = { x: e.clientX, y: e.clientY };
  });
  ctx.dom.addEventListener('pointerup', () => { drag = null; });
  ctx.dom.addEventListener('wheel', e => { if (R.on) { e.preventDefault(); R.zoom = THREE.MathUtils.clamp(R.zoom * (e.deltaY < 0 ? 0.9 : 1.1), 0.15, 5); } }, { passive: false });

  function setView(v) { R.view = v; R.yaw = R.pitch = 0; R.zoom = 1; }
  function select(i) { if (!R.entries.length) return; R.cur = ((i % R.entries.length) + R.entries.length) % R.entries.length; R.next = 0; }
  function clear() { for (const k of [...R.bullets, ...R.shots]) k.kit.dispose(); R.bullets = []; R.shots = []; R.follow = null; }
  function setOn(on) {
    R.on = on; world.visible = on;
    if (on) { refreshEntries(); R.next = 0; R.clock = 0; } else { clear(); ctx.env?.glow([]); }
  }
  function setDummy(v) { R.dummy = v; dummy.visible = v; }
  function reset() { R.speedMul = 1; R.slow = 0; R.paused = false; R.fireRate = 1.5; setView(R.view); }

  /** Unity keys: A/D or ←/→ effect, W/S speed, Q/E fire rate, F auto fire, V dummy, C / 1-5 view, T slow, P pause, N step, R reset, Space fire */
  function key(e) {
    const k = e.key.toLowerCase();
    const map = {
      d: () => select(R.cur + 1), arrowright: () => select(R.cur + 1), a: () => select(R.cur - 1), arrowleft: () => select(R.cur - 1),
      w: () => (R.speedMul = Math.min(R.speedMul * 1.25, 8)), s: () => (R.speedMul = Math.max(R.speedMul / 1.25, 0.1)),
      e: () => (R.fireRate = Math.min(R.fireRate * 1.25, 20)), q: () => (R.fireRate = Math.max(R.fireRate / 1.25, 0.2)),
      f: () => (R.autoFire = !R.autoFire), v: () => setDummy(!R.dummy), c: () => setView(VIEWS[(VIEWS.indexOf(R.view) + 1) % 5]),
      1: () => setView('gun'), 2: () => setView('follow'), 3: () => setView('side'), 4: () => setView('range'), 5: () => setView('target'),
      t: () => (R.slow = (R.slow + 1) % SLOW.length), p: () => (R.paused = !R.paused), n: () => update(0, true), r: reset, ' ': () => fire(),
    };
    if (!map[k]) return false;
    e.preventDefault(); map[k](); return true;
  }

  return {
    R, world, setOn, update, fire, select, setView, setDummy, reset, key, refreshEntries, clear, SLOW, VIEWS,
    invalidate(id) { if (id) R.cache.delete(id); else R.cache.clear(); },
    get particles() { return [...R.bullets, ...R.shots].reduce((s, b) => s + b.kit.particleCount, 0); },
  };
}
