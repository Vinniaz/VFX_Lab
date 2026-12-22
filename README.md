# VfxLab — xem trước và lưu trữ VFX bằng HTML (Three.js)

Tool showcase VFX của OnlyVFX. Mọi VFX được dựng ở đây trước, người dùng duyệt (đặt tên, ghi chỗ sai), rồi mới
làm trong Unity. VFX xong vẫn nằm trong thư viện này. Không dựng scene cinematic: chỉ nền, lưới sàn và hiệu ứng.

## Chạy
- Claude: `preview_start` với cấu hình `vfxlab` (`.claude/launch.json`).
- Người dùng: bấm đúp `VfxLab/start.cmd`, mở http://127.0.0.1:5178. Link thẳng tới một effect: `#<Id>`.
- Cần mạng lần đầu (Three.js 0.170 lấy từ jsDelivr qua import map).

## Hai chế độ showcase (nút góc trên trái)
- **VfxRefShowcase**: một effect ở giữa, camera xoay quanh, thanh thời gian, so ref, Tinh chỉnh/Duyệt như cũ.
- **ProjectileTest**: bản web của `Assets/_Project/ProjectileTest` trong Unity. Súng ở (0, 2.2, 0) bắn theo +Z, hình nộm
  ở 30 m, tường ở 45 m, vạch mỗi 10 m. Bắn mọi effect `kind: "projectile"`; effect `<Group>_Muzzle` / `<Group>_Hit`
  (hoặc `kind` muzzle/hit cùng `group`) tự được dùng làm chớp nòng / hit. Đạn chết: lớp local + mesh tắt ngay, lớp world tan dần.
  Phím như Unity: A/D đổi đạn · Space bắn · F tự bắn · Q/E nhịp · W/S tốc độ · T quay chậm · P dừng · N tới 1 frame ·
  V hình nộm · C hoặc 1-5 góc (Súng, Bám đạn, Bên, Toàn trường, Mục tiêu) · R đặt lại · kéo chuột xoay, lăn zoom.

## Môi trường UE5 (mặc định, dùng chung cho cả hai chế độ)
Sàn caro tối có lưới 1 m (vạch đậm mỗi 10 m), trời gradient, sương xa, nắng có bóng đổ, vignette, và đèn điểm theo màu
VFX hắt lên sàn (`palette[1]`). Tab Look: Môi trường UE5 / Phẳng, Vignette, Đèn từ VFX lên sàn, Chất lượng (Tự động hạ độ phân giải
khi dưới ~45 fps; Cao; Thấp). Vignette là lớp CSS (không tốn GPU); bóng đổ chỉ bật ở ProjectileTest. Lưu trong `look.env`,
`look.vignette`, `look.glowLight`.

## Thư mục
```
VfxLab/
  index.html  server.mjs  start.cmd
  app/  app.js (giao diện)  env.js (môi trường UE5)  range.js (ProjectileTest)  vfxkit.js (particle kit)  textures.js (texture vẽ bằng code)  style.css
  effects/<Id>/
    meta.json     thông tin, trạng thái, ref, camera, look   (bắt buộc)
    effect.js     export params + build(kit, p)               (bắt buộc)
    ref.mp4|png   bản copy ref (tuỳ chọn)
    review.json   góp ý / chốt của người dùng (server ghi)
    thumb.png     ảnh thư viện (tự chụp lần đầu mở)
    captures/     contact sheet, ảnh chụp, ảnh Unity cuối
```
`<Id>` trùng tên thư mục ref trong Unity (`Assets/_Project/Refs/.../<Name>`). Đạn 3 phần: `<Name>_Muzzle`,
`<Name>_Projectile`, `<Name>_Hit`, cùng `"group": "<Name>"`.

## meta.json
```json
{
  "id": "BowWave_Projectile", "name": "Bow Wave", "group": "BowWave",
  "kind": "aura|projectile|muzzle|hit|buff|kill|ui|environment|other",
  "status": "draft|review|changes|approved|unity|done",
  "loop": true, "duration": 0.85, "prewarm": 0.85,
  "origin": [0, 1, 0],
  "motion": { "speed": 20, "dir": [0, 0, 1] },
  "ref": { "file": "ref.mp4", "start": 5.9, "end": 6.75, "crop": "x,y,w,h", "rate": 1 },
  "sheetTimes": [0, 0.1, 0.2, 0.3],
  "description": "…", "palette": ["#ffffff", "#6ccbf0"], "tags": [],
  "timeline": [{ "t": 0, "label": "Bung" }],
  "layers": [{ "name": "BowStreaks", "desc": "…" }],
  "camera": { "pos": [3, 2, 4], "target": [0, 1, 0], "fov": 40 },
  "look": { "bg": "#1e2228", "bloom": 0.5, "threshold": 0.85, "radius": 0.2, "exposure": 1, "tonemap": "none|aces|agx|neutral", "grid": true, "mannequin": false },
  "refFolder": "Assets/_Project/Refs/Bullet/BowWave",
  "unity": { "prefab": "Assets/.../Fx_BowWave.prefab", "version": 12, "notes": "" },
  "created": "2026-12-21", "updated": "2026-12-21"
}
```
`crop` chuẩn hoá, y tính từ trên (giống pipeline Unity). `motion` chỉ cho đạn: nút **➤ Bay** cho effect bay theo
`dir`, camera bám theo. Ref video chạy đồng bộ với thời gian effect: `ref.start + t × rate`.

Trạng thái: `draft` đang làm → `review` chờ duyệt → `changes` người dùng yêu cầu sửa / `approved` đã chốt →
`unity` đang làm Unity → `done` Unity xong.

## effect.js
```js
export const params = {               // hiện ở tab Tinh chỉnh; giá trị đã chỉnh được gửi kèm khi duyệt
  color: { type: 'color', value: '#6cd0ff', label: 'Màu chính', section: 'Màu' },
  count: { min: 0, max: 80, step: 1, value: 28, label: 'Số tia' },
  smoke: { type: 'bool', value: true, label: 'Có khói' },
};
export function build(kit, p, { THREE, meta }) {
  kit.emitter({ name: 'Sparks', texture: 'spark', blend: 'add', render: 'stretch', bursts: [{ time: 0, count: p.count }], … });
}
```
Mỗi `kit.emitter` = một ParticleSystem con trong prefab Unity, **cùng tên** với dòng trong `layers.md`.
Thời gian chạy theo bước cố định 1/60 s nên tua/scrub cho đúng khung như khi chạy. `kit.custom({name, object,
update({t, camera})})` cho mesh/shader riêng (phải chỉ phụ thuộc `t`). `kit.pulse({...})` = một mesh nở/mờ theo
đời (shockwave, chớp, vòm). Texture: `glow circle dot ring spark streak star smoke shard flare`
(`textureOptions` đổi độ mềm/độ dày), `kit.canvasTex(w, h, draw)`, `kit.texFile('tex.png')` (file trong thư mục effect).

### Asset, mesh, shader riêng
- `export const preload = ['meshes/X.json', 'tex/y.png']` → trong build dùng `kit.asset('meshes/X.json')` (BufferGeometry) / `kit.asset('tex/y.png')` (Texture).
- Mesh Unity → JSON: `node VfxLab/tools/unity-mesh-to-json.mjs <Mesh.asset> <out.json>` (đã lật trục X; orbital quanh Z đổi dấu).
- Shader riêng: `THREE.ShaderMaterial` dùng `kit.uniforms.uTime` (thời gian theo kit, tua được). Mẫu chuyển HLSL → GLSL: `effects/BulletBowWave/effect.js`.
- `shape: { type: 'mesh', mesh, scale }` phát từ bề mặt mesh theo pháp tuyến; `trails: { lifetime, widthOverTrail, alphaOverTrail, minVertexDistance }` = Trails module (`render: 'none'` để chỉ còn trail);
  `render: 'mesh', mesh, material, size3D` = Mesh particle (shader đọc `attribute vec4 iCol`); `orbitalAxis: 'x'|'y'|'z'`.

## Xoá
Nút 🗑 trên thẻ trong thư viện (hiện khi rê chuột) chuyển thư mục effect vào `VfxLab/_trash/<Id>_<thời gian>/`; khôi phục bằng
cách chuyển lại vào `effects/<Id>/`. Không đụng tới prefab Unity.

## Bảng chuyển sang Unity
| vfxkit | Unity ParticleSystem |
|---|---|
| `duration`, `loop`, `startDelay`, `lifetime`, `speed`, `size`, `rotation`, `color`, `alpha`, `maxParticles` | Main: Duration, Looping, Start Delay, Start Lifetime/Speed/Size/Rotation/Color, Max Particles |
| `[a, b]` | Random Between Two Constants |
| `gravity` | Main: Gravity Modifier (số = theo -Y) |
| `space: 'world'` | Main: Simulation Space = World |
| `rate`, `bursts`, `rateOverDistance` | Emission |
| `shape {type, radius, radiusThickness, angle, arc, scale, rotation, position, randomizeDirection}` | Shape (vfxkit: cone mở theo +Y, circle nằm mặt XZ; Unity: cone mở theo +Z, circle nằm mặt XY → shape Rotation X = -90) |
| `velocity [x,y,z]`, `orbital` (độ/s quanh Y), `radial` | Velocity over Lifetime (Linear, Orbital Y, Radial) — 3 trục cùng mode |
| `inheritVelocity` | Inherit Velocity |
| `drag` | Limit Velocity over Lifetime: Drag |
| `noise {strength, frequency, scrollSpeed}` | Noise |
| `sizeOverLife`, `alphaOverLife`, `colorOverLife` | Size / Color over Lifetime (alpha nằm trong gradient) |
| `angularVelocity` | Rotation over Lifetime |
| `flipbook {cols, rows, fps, randomStart}` | Texture Sheet Animation |
| `render: billboard / stretch (lengthScale, speedScale) / horizontal / axis / velocity` | Renderer: Billboard / Stretched Billboard / Horizontal Billboard / Mesh-aligned (Render Alignment Local) |
| `blend: add / alpha / cutout`, `intensity` | Material additive / alpha blended / alpha clip; HDR colour × intensity |
| `shape.type 'mesh'`, `trails`, `render 'mesh'` | Shape Mesh, Trails module, Renderer Mesh |
| `kit.pulse`, `kit.custom` | Particle 1 burst + Size/Color over Lifetime, hoặc mesh + shader riêng |
| Look: `bloom`, `threshold` | URP Volume Bloom: Threshold giống nhau; bloom Three.js mạnh hơn, lấy `bloom` ≈ Unity Intensity × 0.35, `radius` 0.1 (Unity 0.5 → 0.18) |

## Điều khiển cho Claude (javascript trong trang)
- `vfxLab.open('<Id>')`, `vfxLab.seekTo(t)`, `vfxLab.play()`, `vfxLab.pause()`
- `await vfxLab.captureSheet({ times, cell: 256, cols: 4, withRef: true, name: 'compare_html_v1.png' })` → đường dẫn
  PNG trong `captures/` (hàng REF trên, hàng HTML dưới, cùng mốc thời gian; `withRef:false` = chỉ HTML)
- `await vfxLab.captureFrame('close_v1.png')`, `await vfxLab.captureThumb(t)`
- `vfxLab.setRefMode('off'|'pip'|'split')`, `vfxLab.preset('Trước'|'Bên'|'Trên'|'Chéo'|'Sau-chéo')`

Phím tắt: Space chạy/dừng · ←/→ từng frame · R chạy lại · L hoặc / thư viện · T bay · F toàn màn hình · Esc đóng.

## Bản online (GitHub Pages)
https://vinniaz.github.io/VFX_Lab/ — cùng code, không có server nên **chỉ xem**: thư viện, phát, tua, so ref, Tinh chỉnh, Look,
Camera vẫn chạy; Duyệt, Xoá, Chụp, Lưu bị ẩn. Danh sách lấy từ `effects/index.json` (server tự ghi lại mỗi khi có thay đổi,
hoặc `node server.mjs --index`). Cập nhật bản online: commit + push lên `main`, Pages tự build lại sau ~1 phút.
