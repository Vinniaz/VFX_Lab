// VfxLab app: library, player, ref compare, tuning, review. Driven by window.vfxLab for automation.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Kit, meshFromJSON } from './vfxkit.js';
import { createEnv } from './env.js';
import { createRange, VIEW_LABEL } from './range.js';

const $ = s => document.querySelector(s);
/** URL of a file inside effects/ (works at / locally and under /<repo>/ on GitHub Pages). */
const fx = p => new URL('effects/' + p, document.baseURI).href;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const STATUS = {
  draft: ['Đang làm', '#9aa0a8'], review: ['Chờ duyệt', '#e8b04b'], changes: ['Cần sửa', '#ef7a72'],
  approved: ['Đã chốt HTML', '#56d364'], unity: ['Đang làm Unity', '#79b8ff'], done: ['Xong Unity', '#c297ff'], demo: ['Demo', '#6e7681'],
};
export const KINDS = { aura: 'Aura', projectile: 'Đạn', muzzle: 'Chớp nòng', hit: 'Hit', buff: 'Buff', kill: 'Kill FX', ui: 'UI', environment: 'Môi trường', other: 'Khác' };
const DEF_LOOK = { bg: '#1e2228', bloom: 0.2, threshold: 0.9, radius: 0.1, grid: true, mannequin: false, env: 'ue5', vignette: 0.45 };
const DEF_CAM = { pos: [3.2, 2.0, 4.2], target: [0, 0.8, 0], fov: 40 };

// ---------- renderer ----------
const glWrap = $('#gl');
// antialias would only apply to the final copy (the scene renders into the composer's targets), so it is off.
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const BASE_DPR = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(BASE_DPR);
renderer.toneMapping = THREE.NoToneMapping;
glWrap.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.7, 0.35, 0.75);
composer.addPass(bloom);
// Vignette is a CSS overlay (#vignette): one full-screen GPU pass less.
const vignette = { uniforms: { uAmount: { value: 0 } }, set amount(v) { document.getElementById('vignette').style.opacity = v; } };
composer.addPass(new OutputPass());

const grid = new THREE.GridHelper(40, 80, 0x4a515e, 0x2a2f38);
grid.material.transparent = true; grid.material.opacity = 0.45; grid.material.depthWrite = false;
// 'flat' environment (old): plain background + grid helper + its own lights
const flat = new THREE.Group(); scene.add(flat);
flat.add(grid);
flat.add(new THREE.HemisphereLight(0xdfe8ff, 0x30302a, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(3, 6, 4); flat.add(sun);
// 'ue5' environment (default): see env.js
const env = createEnv(scene, renderer);
const glowColor = m => m?.palette?.[1] || m?.palette?.[0] || '#ffffff';
const mannequin = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.0, 6, 16), new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.8 }));
mannequin.position.y = 0.78; mannequin.visible = false; mannequin.castShadow = true; scene.add(mannequin);

// Render scale: 'auto' lowers the resolution while the frame rate is under ~45 fps (weak / integrated GPUs).
const Q = { mode: localStorage.getItem('vfxlab_quality') || 'auto', scale: 1, acc: 0, n: 0, lastChange: 0 };
function applyScale() { const pr = BASE_DPR * Q.scale; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(); }
function autoQuality(dt, now) {
  if (Q.mode !== 'auto') return;
  Q.acc += dt; Q.n++;
  if (Q.acc < 1 || now - Q.lastChange < 1500) return;
  const fpsNow = Q.n / Q.acc; Q.acc = 0; Q.n = 0;
  const s = fpsNow < 45 ? Math.max(0.5, Q.scale - 0.15) : fpsNow > 57 ? Math.min(1, Q.scale + 0.1) : Q.scale;
  if (Math.abs(s - Q.scale) > 0.01) { Q.scale = +s.toFixed(2); Q.lastChange = now; applyScale(); }
}
function setQuality(m) {
  Q.mode = m; localStorage.setItem('vfxlab_quality', m);
  Q.scale = m === 'low' ? 0.6 : 1; Q.acc = Q.n = 0; applyScale();
}
function resize() {
  const w = glWrap.clientWidth, h = glWrap.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const rc = $('#refCanvas'); rc.width = rc.clientWidth * devicePixelRatio; rc.height = rc.clientHeight * devicePixelRatio;
}
new ResizeObserver(resize).observe(glWrap);
new ResizeObserver(resize).observe($('#refPane'));

// ---------- state ----------
const S = {
  effects: [], id: null, meta: null, mod: null, kit: null, params: {}, defaults: {},
  t: 0, playing: true, repeat: true, speed: 1, travel: false, follow: true, offset: 0,
  refMode: 'off', ref: null, look: { ...DEF_LOOK }, hidden: new Set(), solo: null, tab: null,
  mtime: 0, metaJson: '', filters: { status: null, kind: null, q: '' },
};

function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms); }
const api = (p, opt) => fetch(p, opt).then(r => r.json());
const dur = () => S.meta?.duration || 1;
const shownT = () => (S.meta?.loop ? S.t % dur() : Math.min(S.t, dur()));

// ---------- effects ----------
// Local server -> api/effects (full tool). GitHub Pages (static) -> effects/index.json, view only.
async function refreshList() {
  if (!S.static) {
    try { const r = await fetch('api/effects'); if (!r.ok) throw 0; S.effects = await r.json(); }
    catch { S.static = true; document.body.classList.add('static'); }
  }
  if (S.static) S.effects = await fetch(fx('index.json'), { cache: 'no-cache' }).then(r => r.json()).catch(() => []);
  renderLibrary(); return S.effects;
}

async function openEffect(id, { keepView = false } = {}) {
  await refreshList();
  const meta = S.effects.find(e => e.id === id);
  if (!meta) { toast(`Không thấy effect ${id}`); return; }
  const switching = S.id !== id;
  S.id = id; S.meta = meta; S.mtime = meta.mtime; S.metaJson = JSON.stringify(meta.look || {}) + JSON.stringify(meta.camera || {});
  try { S.mod = await import(fx(`${id}/effect.js?v=${meta.mtime}`)); }
  catch (e) { console.error(e); toast('Lỗi effect.js: ' + e.message, 6000); return; }
  try { S.assets = await loadAssets(id, S.mod.preload || []); }
  catch (e) { console.error(e); toast('Lỗi tải asset: ' + e.message, 6000); return; }
  const defs = {}; for (const [k, p] of Object.entries(S.mod.params || {})) defs[k] = p.value;
  S.defaults = defs;
  if (switching) { S.params = { ...defs }; S.hidden.clear(); S.solo = null; S.t = 0; S.travel = !!meta.motion; }
  else S.params = { ...defs, ...Object.fromEntries(Object.entries(S.params).filter(([k]) => k in defs)) };
  const fresh = switching || !keepView;
  if (fresh) { applyLook(meta.look); applyCamera(meta.camera); }
  build({ fresh });
  setupRef();
  renderHeader(); renderMarks();
  if (S.tab) renderPanel(S.tab);
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  if (!meta.hasThumb && !S.static) setTimeout(() => captureThumb(meta.thumbTime ?? +(dur() * 0.35).toFixed(3)), 600);
}

const assetCache = new Map();
async function loadAssets(id, list) {
  const out = new Map();
  await Promise.all(list.map(async f => {
    const key = id + '/' + f;
    if (!assetCache.has(key)) {
      const url = fx(`${id}/${f}`);
      const job = /\.json$/i.test(f) ? fetch(url).then(r => { if (!r.ok) throw new Error(f); return r.json(); }).then(meshFromJSON)
        : new THREE.TextureLoader().loadAsync(url).then(t => { t.colorSpace = THREE.SRGBColorSpace; return t; });
      assetCache.set(key, job);
    }
    out.set(f, await assetCache.get(key));
  }));
  return out;
}
/** Everything needed to spawn an effect elsewhere (ProjectileTest). The open effect uses the live Tune values. */
async function loadFx(id) {
  const meta = S.effects.find(e => e.id === id);
  if (!meta) throw new Error('no effect ' + id);
  const mod = await import(fx(`${id}/effect.js?v=${meta.mtime}`));
  const assets = await loadAssets(id, mod.preload || []);
  const defs = {}; for (const [k, p] of Object.entries(mod.params || {})) defs[k] = p.value;
  return { meta, mod, assets, base: fx(`${id}/`), params: () => (id === S.id ? S.params : defs) };
}
function build({ fresh = false } = {}) {
  const t = S.t;
  S.kit?.dispose();
  const m = S.meta;
  const kit = new Kit({ scene, camera, seed: 1, base: fx(`${S.id}/`), loop: !!m.loop });
  kit.assets = S.assets || new Map();
  const origin = new THREE.Vector3().fromArray(m.origin || [0, 0, 0]);
  const dir = new THREE.Vector3().fromArray(m.motion?.dir || [0, 0, 1]).normalize();
  kit.motion = (time, root) => {
    root.position.copy(origin);
    if (m.motion && S.travel) root.position.addScaledVector(dir, (m.motion.speed ?? 10) * time);
  };
  try { S.mod.build(kit, S.params, { THREE, meta: m }); }
  catch (e) { console.error(e); toast('Lỗi build(): ' + e.message, 6000); }
  S.kit = kit;
  if (S.mode === 'range') { kit.root.visible = kit.world.visible = false; }
  S.offset = m.loop ? (m.prewarm ?? dur()) : 0;
  applyVisibility();
  if (fresh) lastRoot.copy(origin);
  seekTo(t);
}
/** Saved camera is relative to the effect origin; re-apply it at the current travel position. */
function resetView() {
  applyCamera(S.meta.camera);
  lastRoot.fromArray(S.meta.origin || [0, 0, 0]);
  followCamera();
}

function seekTo(x) {
  if (!S.kit) return;
  S.t = Math.max(0, x);
  S.kit.seek(S.t + S.offset);
  followCamera();
}
function applyVisibility() {
  for (const l of S.kit?.layers || []) l.setVisible(S.solo ? l.name === S.solo : !S.hidden.has(l.name));
}

// camera follow while travelling
const lastRoot = new THREE.Vector3();
function followCamera() {
  if (!S.kit) return;
  const p = S.kit.root.position, d = p.clone().sub(lastRoot);
  if (S.follow && d.lengthSq() > 0) { camera.position.add(d); controls.target.add(d); }
  lastRoot.copy(p);
}

// ---------- look / camera ----------
function applyLook(look) {
  S.look = { ...DEF_LOOK, ...(look || {}) };
  const ue5 = S.look.env !== 'flat';
  env.set(ue5); flat.visible = !ue5;
  env.floor.visible = !!S.look.grid;
  vignette.amount = ue5 ? (S.look.vignette ?? 0.45) / 0.45 : 0;
  bloom.enabled = S.look.bloom > 0.001; // a pass at strength 0 still costs a full blur chain
  scene.background = ue5 ? null : new THREE.Color(S.look.bg);
  bloom.strength = S.look.bloom; bloom.threshold = S.look.threshold; bloom.radius = S.look.radius;
  grid.visible = !!S.look.grid; mannequin.visible = !!S.look.mannequin && S.mode !== 'range';
  renderer.toneMapping = TONEMAPS[S.look.tonemap] ?? THREE.NoToneMapping;
  renderer.toneMappingExposure = S.look.exposure ?? 1;
}
const TONEMAPS = { none: THREE.NoToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };
function applyCamera(cam) {
  const c = { ...DEF_CAM, ...(cam || {}) };
  camera.position.fromArray(c.pos); controls.target.fromArray(c.target);
  camera.fov = c.fov; camera.updateProjectionMatrix(); controls.update();
}
const PRESETS = {
  'Trước': [0, 0.3, 1], 'Bên': [1, 0.3, 0], 'Trên': [0.001, 1, 0], 'Chéo': [1, 0.7, 1], 'Sau-chéo': [0.8, 0.6, -1],
};
function preset(name) {
  const d = new THREE.Vector3().fromArray(PRESETS[name]).normalize();
  const dist = camera.position.distanceTo(controls.target);
  camera.position.copy(controls.target).addScaledVector(d, dist); controls.update();
}

// ---------- ref ----------
function parseCrop(c) { if (!c || c === 'full') return [0, 0, 1, 1]; const a = String(c).split(',').map(Number); return a.length === 4 ? a : [0, 0, 1, 1]; }
function setupRef() {
  const r = S.meta.ref;
  S.ref?.video?.pause();
  S.ref = null;
  $('#refMode').style.display = r?.file ? '' : 'none';
  if (!r?.file) { setRefMode('off'); return; }
  const url = fx(`${S.id}/${r.file}`);
  const isVid = /\.(mp4|webm|mov)$/i.test(r.file);
  const el = isVid ? Object.assign(document.createElement('video'), { src: url, muted: true, playsInline: true, preload: 'auto' }) : Object.assign(new Image(), { src: url });
  S.ref = { ...r, video: isVid ? el : null, img: isVid ? null : el, crop: parseCrop(r.crop) };
  if (S.refMode === 'off') setRefMode(r.defaultMode || 'split');
}
function setRefMode(m) {
  S.refMode = m; $('#view').className = 'ref-' + m;
  document.querySelectorAll('#refMode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  setTimeout(resize, 0);
}
function refTarget() {
  const r = S.ref; const end = r.end ?? r.video?.duration ?? 0;
  const x = r.start ?? 0, len = Math.max(0.01, end - x);
  let t = shownT() * (r.rate ?? 1);
  if (S.meta.loop) t %= len; else t = Math.min(t, len);
  return x + t;
}
function syncRef() {
  const r = S.ref; if (!r || S.refMode === 'off') return;
  const v = r.video;
  if (v && v.readyState >= 1) {
    const target = refTarget();
    const inside = S.playing && shownT() * (r.rate ?? 1) < ((r.end ?? v.duration) - (r.start ?? 0));
    if (inside) {
      v.playbackRate = Math.max(0.0625, S.speed * (r.rate ?? 1));
      if (v.paused) v.play().catch(() => {});
      if (Math.abs(v.currentTime - target) > 0.15) v.currentTime = target;
    } else {
      if (!v.paused) v.pause();
      if (!v.seeking && Math.abs(v.currentTime - target) > 0.02) v.currentTime = target;
    }
  }
  drawRef($('#refCanvas'));
}
function drawRef(cv, square = false) {
  const r = S.ref, src = r?.video || r?.img; const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0d0f12'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!src) return;
  const sw = src.videoWidth || src.naturalWidth, sh = src.videoHeight || src.naturalHeight;
  if (!sw) return;
  const [cx, cy, cw, ch] = r.crop;
  const w = cw * sw, h = ch * sh;
  const k = Math.min(cv.width / w, cv.height / h);
  ctx.drawImage(src, cx * sw, cy * sh, w, h, (cv.width - w * k) / 2, (cv.height - h * k) / 2, w * k, h * k);
}

// ---------- capture ----------
async function post(path, body) {
  if (S.static) { toast('Bản online chỉ để xem: mở VfxLab trên máy (start.cmd) để lưu.', 3500); throw new Error('static'); } return api(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }); }
function renderNow() { if (S.mode !== 'range') S.kit?.sync(); composer.render(); }
function grabCell(cell, ctx, dx, dy) {
  const c = renderer.domElement, s = Math.min(c.width, c.height);
  ctx.drawImage(c, (c.width - s) / 2, (c.height - s) / 2, s, s, dx, dy, cell, cell);
}
const seekVideo = (v, t) => new Promise(res => {
  if (Math.abs(v.currentTime - t) < 0.005 && !v.seeking) return res();
  const done = () => res(); v.addEventListener('seeked', done, { once: true }); v.currentTime = t; setTimeout(done, 2000);
});
/** Contact sheet. withRef: REF row above each HTML row (same times). Saves to effects/<id>/captures/<name>. */
async function captureSheet({ times, cell = 256, cols = 4, withRef = true, name } = {}) {
  times = times || S.meta.sheetTimes || Array.from({ length: 8 }, (_, i) => +(dur() * i / 7).toFixed(3));
  const wasPlaying = S.playing, keepT = S.t; S.playing = false;
  const ref = withRef && S.ref;
  if (ref?.video) ref.video.pause();
  const rowsPer = ref ? 2 : 1, chunks = Math.ceil(times.length / cols), labelH = 18;
  const out = document.createElement('canvas');
  out.width = Math.min(cols, times.length) * cell; out.height = chunks * rowsPer * (cell + labelH);
  const ctx = out.getContext('2d'); ctx.fillStyle = '#111'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.font = '12px Segoe UI, sans-serif';
  const refCv = document.createElement('canvas'); refCv.width = refCv.height = cell;
  for (let i = 0; i < times.length; i++) {
    const t = times[i], col = i % cols, ch = Math.floor(i / cols);
    const x = col * cell; let y = ch * rowsPer * (cell + labelH);
    if (ref) {
      if (ref.video) await seekVideo(ref.video, Math.min((ref.start ?? 0) + t * (ref.rate ?? 1), ref.end ?? ref.video.duration));
      drawRef(refCv); ctx.drawImage(refCv, x, y + labelH);
      ctx.fillStyle = '#e8b04b'; ctx.fillText(`REF ${ref.video ? t.toFixed(2) + 's' : ''}`, x + 4, y + 13);
      y += cell + labelH;
    }
    seekTo(t); renderNow(); grabCell(cell, ctx, x, y + labelH);
    ctx.fillStyle = '#9fd0ff'; ctx.fillText(`HTML ${t.toFixed(2)}s`, x + 4, y + 13);
  }
  seekTo(keepT); S.playing = wasPlaying;
  const file = name || `sheet_${Date.now()}.png`;
  const res = await post(`/api/effects/${S.id}/capture?name=${encodeURIComponent(file)}`, out.toDataURL('image/png'));
  toast('Đã lưu ' + file);
  return res.path;
}
async function captureFrame(name) {
  renderNow();
  const file = name || `shot_${shownT().toFixed(2)}s_${Date.now()}.png`;
  const res = await post(`/api/effects/${S.id}/capture?name=${encodeURIComponent(file)}`, renderer.domElement.toDataURL('image/png'));
  toast('Đã lưu ' + file); return res.path;
}
async function captureThumb(t) {
  if (!S.kit) return;
  const keep = S.t, was = S.playing; S.playing = false;
  if (t != null) seekTo(t);
  renderNow();
  const c = document.createElement('canvas'); c.width = 480; c.height = 280;
  const src = renderer.domElement, k = Math.max(c.width / src.width, c.height / src.height);
  c.getContext('2d').drawImage(src, (c.width - src.width * k) / 2, (c.height - src.height * k) / 2, src.width * k, src.height * k);
  if (t != null) seekTo(keep);
  S.playing = was;
  await post(`/api/effects/${S.id}/capture?name=thumb.png`, c.toDataURL('image/png'));
  await refreshList();
}

// ---------- UI: header / timeline ----------
function badge(el, status) { const [tx, col] = STATUS[status] || STATUS.draft; el.textContent = tx; el.style.background = col; }
function renderHeader() {
  const m = S.meta;
  $('#curName').textContent = m.name || m.id;
  $('#curSub').textContent = `${m.id} · ${KINDS[m.kind] || m.kind || ''} · ${m.loop ? 'Loop' : 'One-shot'} ${dur()}s`;
  badge($('#curStatus'), m.status);
  $('#tDur').textContent = dur().toFixed(2);
  $('#btnTravel').style.display = m.motion ? '' : 'none';
  $('#btnTravel').classList.toggle('on', S.travel);
  document.title = `${m.name || m.id} · VfxLab`;
}
function renderMarks() {
  $('#tMarks').innerHTML = (S.meta.timeline || []).map(p => `<i style="left:${(p.t / dur()) * 100}%" title="${esc(p.label)}"></i>`).join('');
}
function phaseAt(t) { let cur = ''; for (const p of S.meta?.timeline || []) if (t >= p.t) cur = p.label; return cur; }
function updateTimeline() {
  const t = shownT();
  $('#tNow').textContent = t.toFixed(2);
  if (document.activeElement !== $('#tScrub')) $('#tScrub').value = t / dur();
  $('#tPlay').textContent = S.playing ? '❚❚' : '▶';
  $('#tRepeat').classList.toggle('on', S.repeat);
  $('#tPhase').textContent = phaseAt(t);
}

// ---------- panels ----------
const TITLES = { info: 'Thông tin', tune: 'Tinh chỉnh', layers: 'Layers', look: 'Look', camera: 'Camera', review: 'Duyệt / góp ý' };
function openTab(tab) {
  if (S.tab === tab) { closePanel(); return; }
  S.tab = tab; $('#panel').classList.remove('hidden'); renderPanel(tab);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
}
function closePanel() { S.tab = null; $('#panel').classList.add('hidden'); document.querySelectorAll('#tabs button').forEach(b => b.classList.remove('on')); }
function renderPanel(tab) {
  $('#panelTitle').textContent = TITLES[tab];
  const body = $('#panelBody');
  if (!S.meta) { body.innerHTML = '<div class="muted">Chưa mở effect nào.</div>'; return; }
  ({ info: panelInfo, tune: panelTune, layers: panelLayers, look: panelLook, camera: panelCamera, review: panelReview })[tab](body);
}
function sliderRow(label, key, val, min, max, step, onInput, changed = false) {
  return `<div class="row ${changed ? 'changed' : ''}"><label title="${esc(key)}">${esc(label)}</label>
    <input type="range" data-k="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${val}">
    <input type="number" data-k="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
}
function wireSliders(body, onChange) {
  body.querySelectorAll('input[type=range],input[type=number]').forEach(inp => inp.addEventListener('input', () => {
    const v = parseFloat(inp.value); body.querySelectorAll(`input[data-k="${inp.dataset.k}"]`).forEach(o => { if (o !== inp) o.value = v; });
    onChange(inp.dataset.k, v);
  }));
}

function panelInfo(body) {
  const m = S.meta;
  const sw = (m.palette || []).map(c => `<i style="background:${esc(c)}"></i>`).join('');
  body.innerHTML = `
    <div class="desc">${esc(m.description || '')}</div>
    <div class="kv">
      <div>ID</div><div>${esc(m.id)}</div>
      <div>Loại</div><div>${esc(KINDS[m.kind] || m.kind)}</div>
      <div>Thời lượng</div><div>${dur()} s · ${m.loop ? 'Loop' : 'One-shot'}</div>
      <div>Trạng thái</div><div>${esc((STATUS[m.status] || STATUS.draft)[0])}</div>
      <div>Bảng màu</div><div class="swatches">${sw}</div>
      ${m.tags?.length ? `<div>Tag</div><div>${esc(m.tags.join(', '))}</div>` : ''}
      ${m.group ? `<div>Nhóm</div><div>${esc(m.group)}</div>` : ''}
      ${m.refFolder ? `<div>Thư mục ref</div><div>${esc(m.refFolder)}</div>` : ''}
      ${m.unity?.prefab ? `<div>Prefab Unity</div><div>${esc(m.unity.prefab)}</div>` : ''}
      <div>Tạo</div><div>${esc(m.created || '')}${m.updated ? ' · sửa ' + esc(m.updated) : ''}</div>
    </div>
    ${(m.timeline || []).length ? `<div class="sec">Timeline</div>${m.timeline.map(p => `<div class="muted">${p.t.toFixed(2)}s — ${esc(p.label)}</div>`).join('')}` : ''}
    <div class="sec">Chụp</div>
    <button class="pbtn" id="iSheet">Contact sheet (kèm ref)</button>
    <button class="pbtn" id="iThumb">Đặt khung này làm thumbnail</button>`;
  $('#iSheet').onclick = () => captureSheet();
  $('#iThumb').onclick = () => captureThumb(null);
}

function panelTune(body) {
  const ps = S.mod?.params || {};
  if (!Object.keys(ps).length) { body.innerHTML = '<div class="muted">Effect này chưa khai báo tham số.</div>'; return; }
  let html = '';
  for (const [k, p] of Object.entries(ps)) {
    if (p.section) html += `<div class="sec">${esc(p.section)}</div>`;
    const v = S.params[k], ch = JSON.stringify(v) !== JSON.stringify(p.value);
    if (p.type === 'color') html += `<div class="row ${ch ? 'changed' : ''}"><label>${esc(p.label || k)}</label><input type="color" data-c="${k}" value="${esc(v)}"><span class="muted">${esc(v)}</span></div>`;
    else if (p.type === 'bool') html += `<div class="row ${ch ? 'changed' : ''}"><label>${esc(p.label || k)}</label><input type="checkbox" data-b="${k}" ${v ? 'checked' : ''}><span></span></div>`;
    else html += sliderRow(p.label || k, k, v, p.min ?? 0, p.max ?? 1, p.step ?? 0.01, null, ch);
  }
  html += `<div class="sec">Thao tác</div><button class="pbtn" id="tuReset">Về mặc định</button><button class="pbtn" id="tuCopy">Copy các giá trị đã chỉnh</button>
    <div class="muted" style="margin-top:6px">Giá trị đã chỉnh (màu vàng) được gửi kèm khi bạn bấm Duyệt.</div>`;
  body.innerHTML = html;
  const rebuild = () => { build(); };
  wireSliders(body, (k, v) => { S.params[k] = v; rebuild(); body.querySelector(`input[data-k="${k}"]`).closest('.row').classList.toggle('changed', v !== ps[k].value); });
  body.querySelectorAll('input[data-c]').forEach(i => i.addEventListener('input', () => { S.params[i.dataset.c] = i.value; i.nextElementSibling.textContent = i.value; rebuild(); }));
  body.querySelectorAll('input[data-b]').forEach(i => i.addEventListener('change', () => { S.params[i.dataset.b] = i.checked; rebuild(); }));
  $('#tuReset').onclick = () => { S.params = { ...S.defaults }; build(); panelTune(body); };
  $('#tuCopy').onclick = () => { navigator.clipboard?.writeText(JSON.stringify(tuneDiff(), null, 1)); toast('Đã copy'); };
}
function tuneDiff() { const d = {}; for (const [k, v] of Object.entries(S.params)) if (JSON.stringify(v) !== JSON.stringify(S.defaults[k])) d[k] = v; return d; }

function panelLayers(body) {
  const desc = Object.fromEntries((S.meta.layers || []).map(l => [l.name, l.desc]));
  body.innerHTML = (S.kit?.layers || []).map(l => `
    <div class="layer" data-n="${esc(l.name)}">
      <input type="checkbox" ${S.hidden.has(l.name) ? '' : 'checked'}>
      <span class="nm">${esc(l.name)}</span><span class="ct" data-ct="${esc(l.name)}"></span>
      <button class="${S.solo === l.name ? 'on' : ''}">Solo</button>
      ${desc[l.name] ? `<span class="ds">${esc(desc[l.name])}</span>` : ''}
    </div>`).join('') || '<div class="muted">Không có layer.</div>';
  body.querySelectorAll('.layer').forEach(row => {
    const n = row.dataset.n;
    row.querySelector('input').onchange = e => { e.target.checked ? S.hidden.delete(n) : S.hidden.add(n); applyVisibility(); };
    row.querySelector('button').onclick = () => { S.solo = S.solo === n ? null : n; applyVisibility(); panelLayers(body); };
  });
}

function panelLook(body) {
  const L = S.look;
  body.innerHTML = `
    <div class="row"><label>Môi trường</label><select id="lkEnv" class="field"><option value="ue5" ${L.env !== 'flat' ? 'selected' : ''}>UE5 (sàn caro, sương, trời)</option><option value="flat" ${L.env === 'flat' ? 'selected' : ''}>Phẳng (màu nền)</option></select><span></span></div>
    <div class="row"><label>Nền (chế độ Phẳng)</label><input type="color" id="lkBg" value="${L.bg}"><span class="muted">${L.bg}</span></div>
    ${sliderRow('Vignette', 'vignette', L.vignette ?? 0.45, 0, 1, 0.01)}
    <div class="row"><label>Chất lượng</label><select id="lkQ" class="field">${[['auto', 'Tự động (giữ fps)'], ['high', 'Cao (độ phân giải đủ)'], ['low', 'Thấp (60% độ phân giải)']].map(([v, t]) => `<option value="${v}" ${Q.mode === v ? 'selected' : ''}>${t}</option>`).join('')}</select><span></span></div>
    <div class="row"><label>Đèn từ VFX lên sàn</label><input type="checkbox" id="lkGlow" ${L.glowLight !== false ? 'checked' : ''}><span></span></div>
    ${sliderRow('Bloom', 'bloom', L.bloom, 0, 3, 0.05)}
    ${sliderRow('Ngưỡng bloom', 'threshold', L.threshold, 0, 2, 0.01)}
    ${sliderRow('Bán kính bloom', 'radius', L.radius, 0, 1, 0.01)}
    ${sliderRow('Độ sáng (exposure)', 'exposure', L.exposure ?? 1, 0.2, 2, 0.01)}
    <div class="row"><label>Tone mapping</label><select id="lkTm" class="field">${Object.keys(TONEMAPS).map(k => `<option value="${k}" ${(L.tonemap || 'none') === k ? 'selected' : ''}>${{ none: 'Không (giống Unity mặc định)', aces: 'ACES (nén chỗ chói)', agx: 'AgX (nén mềm)', neutral: 'Neutral' }[k]}</option>`).join('')}</select><span></span></div>
    <div class="row"><label>Lưới sàn</label><input type="checkbox" id="lkGrid" ${L.grid ? 'checked' : ''}><span></span></div>
    <div class="row"><label>Người mẫu (tỉ lệ)</label><input type="checkbox" id="lkMan" ${L.mannequin ? 'checked' : ''}><span></span></div>
    <div class="sec">Lưu</div><button class="pbtn" id="lkSave">Lưu look làm mặc định của effect</button><button class="pbtn" id="lkReset">Về look đã lưu</button>`;
  wireSliders(body, (k, v) => { S.look[k] = v; applyLook(S.look); });
  $('#lkBg').oninput = e => { S.look.bg = e.target.value; e.target.nextElementSibling.textContent = e.target.value; applyLook(S.look); };
  $('#lkTm').onchange = e => { S.look.tonemap = e.target.value; applyLook(S.look); };
  $('#lkQ').onchange = e => setQuality(e.target.value);
  $('#lkEnv').onchange = e => { S.look.env = e.target.value; applyLook(S.look); };
  $('#lkGlow').onchange = e => { S.look.glowLight = e.target.checked; };
  $('#lkGrid').onchange = e => { S.look.grid = e.target.checked; applyLook(S.look); };
  $('#lkMan').onchange = e => { S.look.mannequin = e.target.checked; applyLook(S.look); };
  $('#lkSave').onclick = async () => { await post(`/api/effects/${S.id}/meta`, { look: S.look }); S.meta.look = { ...S.look }; toast('Đã lưu look'); };
  $('#lkReset').onclick = () => { applyLook(S.meta.look); panelLook(body); };
}

function panelCamera(body) {
  body.innerHTML = `
    <div class="sec">Góc nhìn</div>${Object.keys(PRESETS).map(p => `<button class="pbtn" data-p="${p}">${p}</button>`).join('')}
    ${sliderRow('FOV', 'fov', camera.fov, 10, 90, 1)}
    <div class="row"><label>Tự xoay</label><input type="checkbox" id="caRot" ${controls.autoRotate ? 'checked' : ''}><span></span></div>
    <div class="row"><label>Bám theo đạn</label><input type="checkbox" id="caFol" ${S.follow ? 'checked' : ''}><span></span></div>
    <div class="sec">Lưu</div><button class="pbtn" id="caSave">Lưu góc này làm mặc định</button><button class="pbtn" id="caReset">Về góc đã lưu</button>
    <div class="muted" style="margin-top:8px">Kéo chuột trái: xoay · chuột phải: dời · lăn: zoom.</div>`;
  body.querySelectorAll('[data-p]').forEach(b => b.onclick = () => preset(b.dataset.p));
  wireSliders(body, (k, v) => { camera.fov = v; camera.updateProjectionMatrix(); });
  $('#caRot').onchange = e => { controls.autoRotate = e.target.checked; };
  $('#caFol').onchange = e => { S.follow = e.target.checked; };
  $('#caSave').onclick = async () => {
    const base = S.kit.root.position.clone().sub(new THREE.Vector3().fromArray(S.meta.origin || [0, 0, 0]));
    const cam = { pos: camera.position.clone().sub(base).toArray().map(v => +v.toFixed(3)), target: controls.target.clone().sub(base).toArray().map(v => +v.toFixed(3)), fov: camera.fov };
    await post(`/api/effects/${S.id}/meta`, { camera: cam }); S.meta.camera = cam; toast('Đã lưu góc camera');
  };
  $('#caReset').onclick = resetView;
}

function panelReview(body) {
  const m = S.meta, entries = (m.review?.entries || []).slice().reverse();
  const diff = tuneDiff();
  body.innerHTML = `
    <div class="muted">Xem effect, so với ref, rồi đặt tên và ghi chỗ chưa đúng. Bấm <b>Gửi yêu cầu sửa</b> hoặc <b>Chốt</b>, sau đó báo Claude trong chat.</div>
    <div class="sec">Tên VFX</div><input class="field" id="rvName" value="${esc(m.name || '')}">
    <div class="sec">Góp ý / chỗ chưa đúng</div>
    <textarea id="rvNotes" placeholder="VD: [0.30s] vòng sóng to quá, nhỏ lại 1/2; tia lửa nên màu cam; bỏ khói…"></textarea>
    <button class="pbtn" id="rvAt">+ Ghi chú tại thời điểm hiện tại</button>
    <button class="pbtn" id="rvShot">📷 Chụp khung này kèm góp ý</button>
    ${Object.keys(diff).length ? `<div class="sec">Tham số đã chỉnh (gửi kèm)</div><div class="muted">${esc(JSON.stringify(diff))}</div>` : ''}
    <div class="sec">Gửi</div>
    <button class="pbtn red" id="rvChanges">Gửi yêu cầu sửa</button>
    <button class="pbtn gold" id="rvApprove">✓ Chốt bản này</button>
    <div class="hist">${entries.map(e => `<div class="h"><b>${e.action === 'approve' ? '✓ Chốt' : '✎ Yêu cầu sửa'}</b> · ${esc(e.at)}${e.name ? ' · ' + esc(e.name) : ''}${e.notes ? '\n' + esc(e.notes) : ''}${e.tune && Object.keys(e.tune).length ? '\nTune: ' + esc(JSON.stringify(e.tune)) : ''}</div>`).join('') || '<div class="muted">Chưa có góp ý nào.</div>'}</div>`;
  const ta = $('#rvNotes');
  ta.value = sessionStorage.getItem('rv_' + S.id) || '';
  ta.oninput = () => sessionStorage.setItem('rv_' + S.id, ta.value);
  $('#rvAt').onclick = () => { const s = `[${shownT().toFixed(2)}s] `; ta.setRangeText((ta.selectionStart > 0 && ta.value[ta.selectionStart - 1] !== '\n' ? '\n' : '') + s, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); ta.oninput(); };
  $('#rvShot').onclick = async () => { const f = `note_${shownT().toFixed(2)}s_${Date.now()}.png`; await captureFrame(f); ta.setRangeText(`\n[${shownT().toFixed(2)}s] (ảnh captures/${f}) `, ta.value.length, ta.value.length, 'end'); ta.oninput(); };
  const send = async action => {
    if (action === 'changes' && !ta.value.trim() && !Object.keys(diff).length) { toast('Ghi góp ý trước khi gửi'); return; }
    await post(`/api/effects/${S.id}/review`, { action, name: $('#rvName').value.trim(), notes: ta.value.trim(), tune: diff, time: +shownT().toFixed(3) });
    sessionStorage.removeItem('rv_' + S.id);
    await openEffect(S.id, { keepView: true });
    toast(action === 'approve' ? 'Đã chốt — báo Claude trong chat để làm trên Unity' : 'Đã gửi góp ý — báo Claude trong chat', 4000);
  };
  $('#rvChanges').onclick = () => send('changes');
  $('#rvApprove').onclick = () => send('approve');
}

// ---------- library ----------
function renderLibrary() {
  const f = S.filters, q = f.q.toLowerCase();
  const list = S.effects.filter(e => (!f.status || e.status === f.status) && (!f.kind || e.kind === f.kind) &&
    (!q || [e.id, e.name, e.description, ...(e.tags || []), e.group].join(' ').toLowerCase().includes(q)));
  $('#libCount').textContent = `${list.length} / ${S.effects.length}`;
  const cnt = k => S.effects.filter(e => e.status === k).length, cntK = k => S.effects.filter(e => e.kind === k).length;
  $('#fStatus').innerHTML = `<button data-s="" class="${!f.status ? 'on' : ''}">Tất cả</button>` + Object.entries(STATUS).filter(([k]) => cnt(k)).map(([k, [tx]]) => `<button data-s="${k}" class="${f.status === k ? 'on' : ''}">${tx} ${cnt(k)}</button>`).join('');
  $('#fKind').innerHTML = `<button data-k="" class="${!f.kind ? 'on' : ''}">Mọi loại</button>` + Object.entries(KINDS).filter(([k]) => cntK(k)).map(([k, tx]) => `<button data-k="${k}" class="${f.kind === k ? 'on' : ''}">${tx} ${cntK(k)}</button>`).join('');
  $('#fStatus').querySelectorAll('button').forEach(b => b.onclick = () => { f.status = b.dataset.s || null; renderLibrary(); });
  $('#fKind').querySelectorAll('button').forEach(b => b.onclick = () => { f.kind = b.dataset.k || null; renderLibrary(); });
  $('#libGrid').innerHTML = list.map(e => {
    const [stx, scol] = STATUS[e.status] || STATUS.draft;
    const pal = (e.palette || ['#334', '#223']);
    const bg = e.hasThumb ? `background-image:url('${fx(`${e.id}/thumb.png?v=${e.mtime}`)}')` : `background:linear-gradient(135deg,${pal[0]},${pal[pal.length - 1]})`;
    return `<div class="card ${e.id === S.id ? 'cur' : ''}" data-id="${esc(e.id)}">
      <div class="th" style="${bg}"><span class="badge" style="background:${scol}">${stx}</span><button class="del" title="Xoá VFX này (chuyển vào thùng rác)">🗑</button></div>
      <div class="bd"><div class="nm">${esc(e.name || e.id)}</div>
      <div class="sub">${esc(e.id)} · ${esc(KINDS[e.kind] || e.kind || '')}${e.group ? ' · ' + esc(e.group) : ''}</div>
      <div class="ds">${esc(e.description || '')}</div>
      <div class="ft"><span>${e.loop ? '↻ Loop' : '▶ One-shot'} · ${e.duration || '?'}s</span><span class="swatches">${pal.slice(0, 5).map(c => `<i style="background:${esc(c)}"></i>`).join('')}</span></div></div></div>`;
  }).join('') || '<div class="empty">Chưa có VFX nào khớp bộ lọc.</div>';
  $('#libGrid').querySelectorAll('.card').forEach(c => c.onclick = () => { showLib(false); openEffect(c.dataset.id); });
  $('#libGrid').querySelectorAll('.card .del').forEach(b => b.onclick = e => { e.stopPropagation(); deleteEffect(b.closest('.card').dataset.id); });
}
async function deleteEffect(id) {
  const e = S.effects.find(x => x.id === id);
  if (!confirm(`Xoá "${e?.name || id}" (${id}) khỏi thư viện?\n\nThư mục được chuyển vào VfxLab/_trash/, khôi phục được bằng cách chuyển lại vào effects/. Prefab Unity không bị đụng tới.`)) return;
  const r = await post(`/api/effects/${id}/delete`, {});
  if (!r.ok) { toast('Không xoá được: ' + (r.error || '')); return; }
  toast('Đã chuyển vào thùng rác');
  await refreshList();
  if (S.id === id) {
    S.kit?.dispose(); S.kit = null; S.id = null; S.meta = null;
    const next = S.effects[0];
    if (next) await openEffect(next.id); else { $('#curName').textContent = '—'; $('#curSub').textContent = ''; }
  }
}
function showLib(v = true) { $('#lib').classList.toggle('hidden', !v); if (v) { renderLibrary(); $('#libSearch').focus(); } }

// ---------- wiring ----------
$('#btnLib').onclick = () => showLib(true);
$('#libClose').onclick = () => showLib(false);
$('#lib').onclick = e => { if (e.target.id === 'lib') showLib(false); };
$('#libSearch').oninput = e => { S.filters.q = e.target.value; renderLibrary(); };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => openTab(b.dataset.tab));
$('#panelClose').onclick = closePanel;
document.querySelectorAll('#refMode button').forEach(b => b.onclick = () => setRefMode(b.dataset.m));
$('#btnTravel').onclick = () => { S.travel = !S.travel; build(); renderHeader(); };
$('#btnShot').onclick = () => captureFrame();
$('#btnReload').onclick = () => openEffect(S.id, { keepView: true });
$('#btnFull').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
$('#tPlay').onclick = () => { if (!S.playing && !S.meta?.loop && S.t >= dur()) seekTo(0); S.playing = !S.playing; };
$('#tRestart').onclick = () => { seekTo(0); S.playing = true; };
$('#tPrev').onclick = () => { S.playing = false; seekTo(S.t - 1 / 60); };
$('#tNext').onclick = () => { S.playing = false; seekTo(S.t + 1 / 60); };
$('#tRepeat').onclick = () => { S.repeat = !S.repeat; };
$('#tSpeed').onchange = e => { S.speed = +e.target.value; };
$('#tScrub').oninput = e => { S.playing = false; seekTo(+e.target.value * dur()); };
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  if (S.mode === 'range' && !e.ctrlKey && !e.metaKey && e.key !== 'l' && e.key !== 'L' && e.key !== 'Escape' && range.key(e)) { updateRangeBar(); return; }
  if (e.key === ' ') { e.preventDefault(); $('#tPlay').click(); }
  else if (e.key === 'ArrowLeft') $('#tPrev').click();
  else if (e.key === 'ArrowRight') $('#tNext').click();
  else if (e.key === 'r' || e.key === 'R') $('#tRestart').click();
  else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); showLib($('#lib').classList.contains('hidden')); }
  else if (e.key === '/') { e.preventDefault(); showLib(true); }
  else if (e.key === 't' || e.key === 'T') { if (S.meta?.motion) $('#btnTravel').click(); }
  else if (e.key === 'f' || e.key === 'F') $('#btnFull').click();
  else if (e.key === 'Escape') { showLib(false); closePanel(); }
});

// ---------- main loop ----------
let last = performance.now(), fpsAcc = 0, fpsN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  autoQuality(dt, now);
  if (S.mode === 'range') range.update(dt);
  else if (S.kit && S.playing) {
    const d = dt * S.speed;
    if (!S.meta.loop && S.t + d > dur()) {
      if (S.repeat && S.t + d > dur() + 0.5) seekTo(0);
      else { S.t += d; if (S.t <= dur()) S.kit.advance(d); if (!S.repeat && S.t >= dur()) { S.t = dur(); S.playing = false; } }
    } else { S.t += d; S.kit.advance(d); }
    followCamera();
  }
  if (S.mode !== 'range') {
    controls.update();
    env.glow(S.kit && S.look.glowLight !== false ? [{ pos: S.kit.root.position, color: glowColor(S.meta), intensity: 4 }] : []);
  }
  env.update(camera, S.mode === 'range' ? range.R.focus : controls.target);
  renderNow();
  syncRef();
  if (S.meta) updateTimeline();
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) {
    $('#stats').textContent = `${Math.round(fpsN / fpsAcc)} fps · ${S.mode === 'range' ? range.particles : (S.kit?.particleCount ?? 0)} hạt${Q.scale < 1 ? ` · ${Math.round(Q.scale * 100)}% res` : ''}`;
    if (S.mode === 'range') updateRangeBar();
    fpsAcc = 0; fpsN = 0;
    if (S.tab === 'layers') document.querySelectorAll('[data-ct]').forEach(el => { const l = S.kit.layers.find(x => x.name === el.dataset.ct); el.textContent = l ? l.count : ''; });
  }
  requestAnimationFrame(frame);
}

// hot reload: effect.js / meta.json changed on disk -> reload, keep time/params/view
setInterval(async () => {
  if (!S.id || document.hidden || S.static) return;
  try {
    const { mtime } = await api(`/api/effects/${S.id}/mtime`);
    if (mtime && mtime !== S.mtime) {
      const before = S.metaJson;
      range.invalidate(S.id);
      await openEffect(S.id, { keepView: true });
      if (S.metaJson !== before) { applyLook(S.meta.look); if (S.mode !== 'range') resetView(); }
      toast('Đã tải lại effect');
    }
  } catch { }
}, 1500);

addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== S.id) openEffect(id); });

// ---------- showcase modes: VfxRefShowcase (one effect, orbit camera) / ProjectileTest (shooting range) ----------
const range = createRange({ scene, camera, dom: renderer.domElement, loadFx, effects: () => S.effects, toast, env, glowColor });
function setMode(m) {
  if (m === 'range' && !S.effects.some(e => e.kind === 'projectile')) { toast('Thư viện chưa có đạn (kind: projectile)'); m = 'showcase'; }
  S.mode = m;
  document.body.classList.toggle('mode-range', m === 'range');
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  const showKit = m !== 'range';
  if (S.kit) { S.kit.root.visible = showKit; S.kit.world.visible = showKit; }
  controls.enabled = showKit;
  env.shadows(m === 'range');
  if (m === 'range') {
    setRefMode('off'); mannequin.visible = false;
    range.setOn(true);
    const i = range.R.entries.findIndex(e => e.id === S.id); if (i >= 0) range.select(i);
    renderRangeBar();
  } else {
    range.setOn(false);
    if (S.meta) { applyLook(S.look); resetView(); if (S.ref) setRefMode(S.ref.defaultMode || 'pip'); }
  }
  localStorage.setItem('vfxlab_mode', m);
}
function renderRangeBar() {
  $('#rEntry').innerHTML = range.R.entries.map((e, i) => `<option value="${i}">${esc(e.name)}${e.muzzle || e.hit ? ' (' + [e.muzzle && 'muzzle', e.hit && 'hit'].filter(Boolean).join('+') + ')' : ''}</option>`).join('');
  $('#rViews').innerHTML = range.VIEWS.map((v, i) => `<button data-v="${v}" title="${i + 1}">${VIEW_LABEL[v]}</button>`).join('');
  $('#rViews').querySelectorAll('button').forEach(b => b.onclick = () => { range.setView(b.dataset.v); updateRangeBar(); });
  updateRangeBar();
}
function updateRangeBar() {
  const R = range.R;
  $('#rEntry').value = R.cur;
  $('#rAuto').classList.toggle('on', R.autoFire);
  $('#rRate').textContent = R.fireRate.toFixed(1) + '/s';
  $('#rSpd').textContent = '×' + R.speedMul.toFixed(2);
  $('#rSlow').textContent = range.SLOW[R.slow] + '×';
  $('#rPause').textContent = R.paused ? '▶' : '❚❚';
  $('#rDummy').classList.toggle('on', R.dummy);
  $('#rViews').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === R.view));
}
document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('#rEntry').onchange = e => { range.select(+e.target.value); e.target.blur(); updateRangeBar(); };
const rk = k => () => { range.key({ key: k, preventDefault() {} }); updateRangeBar(); };
Object.entries({ rPrev: 'a', rNext: 'd', rFire: ' ', rAuto: 'f', rRateDn: 'q', rRateUp: 'e', rSpdDn: 's', rSpdUp: 'w', rSlow: 't', rPause: 'p', rDummy: 'v' })
  .forEach(([id, k]) => { $('#' + id).onclick = rk(k); });

window.vfxLab = {
  S, open: openEffect, seekTo, play: () => (S.playing = true), pause: () => (S.playing = false),
  captureSheet, captureFrame, captureThumb, setRefMode, preset, refreshList, applyLook, renderNow, THREE, scene, camera, controls,
  setMode, range, env, composer, bloom, vignette, renderer, Q, setQuality,
};

(async () => {
  resize();
  await refreshList();
  const want = location.hash.slice(1);
  const first = S.effects.find(e => e.id === want) || S.effects[0];
  if (first) await openEffect(first.id); else showLib(true);
  setMode(localStorage.getItem('vfxlab_mode') === 'range' ? 'range' : 'showcase');
  setQuality(Q.mode);
  requestAnimationFrame(frame);
})();
