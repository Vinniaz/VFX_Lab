// Showcase environment in the style of an Unreal Engine 5 default level: dark checker floor with grid lines,
// gradient sky, exponential height-ish fog, soft sun with shadows, vignette. Shared by both showcase modes.
import * as THREE from 'three';

export const UE5 = {
  fog: '#1b2029', zenith: '#07090d', horizon: '#232a35',
  tileA: '#2e3239', tileB: '#272a30', line: '#3c414a', major: '#4b515b',
};

function floorTexture() {
  // 10 x 10 tiles of 1 m, checker + thin lines, a brighter line every 10 m (UE5 world grid feel)
  const N = 10, px = 64, c = document.createElement('canvas'); c.width = c.height = N * px;
  const g = c.getContext('2d');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    g.fillStyle = (x + y) % 2 ? UE5.tileA : UE5.tileB; g.fillRect(x * px, y * px, px, px);
  }
  g.strokeStyle = UE5.line; g.lineWidth = 2;
  for (let i = 0; i <= N; i++) { g.beginPath(); g.moveTo(i * px, 0); g.lineTo(i * px, N * px); g.moveTo(0, i * px); g.lineTo(N * px, i * px); g.stroke(); }
  g.strokeStyle = UE5.major; g.lineWidth = 4; g.strokeRect(0, 0, N * px, N * px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.repeat.set(40, 40); // plane 400 m -> 10 m per texture repeat
  return t;
}

export function createEnv(scene, renderer) {
  const group = new THREE.Group(); group.name = 'UE5Env';
  // Shadows only matter in ProjectileTest (gun, dummy); cheap PCF 1024, switched with shadows(on).
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400),
    new THREE.MeshLambertMaterial({ map: floorTexture() })); // Lambert: far cheaper per pixel than PBR on a floor that fills the screen
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uZen: { value: new THREE.Color(UE5.zenith) }, uHor: { value: new THREE.Color(UE5.horizon) }, uFog: { value: new THREE.Color(UE5.fog) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uZen, uHor, uFog; varying vec3 vD;
      void main(){ float y = vD.y; vec3 c = mix(uHor, uZen, smoothstep(0.0, 0.55, y)); c = mix(c, uFog, smoothstep(0.08, -0.05, y)); gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.renderOrder = -1000; group.add(sky);

  const hemi = new THREE.HemisphereLight(0x9fb2cc, 0x2a2622, 0.7); group.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1de, 2.2);
  sun.position.set(-18, 30, -12); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
  group.add(sun, sun.target);

  // Glow lights: VFX light the floor like emissive particles in UE5. Fixed pool (changing the light count recompiles shaders).
  const lights = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffffff, 0, 9, 2); group.add(l); return l; });

  const fog = new THREE.FogExp2(UE5.fog, 0.016);
  scene.add(group);

  return {
    group, floor, sun, lights,
    shadows(on) { sun.castShadow = on; floor.receiveShadow = on; floor.material.needsUpdate = true; },
    set(on) {
      group.visible = on;
      scene.fog = on ? fog : null;
      if (on) scene.background = null;
    },
    /** keep the floor/sky/shadow around the camera's area so the world looks endless */
    update(camera, focus) {
      sky.position.copy(camera.position);
      floor.position.x = Math.round(camera.position.x / 10) * 10; floor.position.z = Math.round(camera.position.z / 10) * 10;
      const f = focus || camera.position;
      sun.target.position.set(f.x, 0, f.z); sun.position.set(f.x - 18, 30, f.z - 12);
    },
    /** lights: [{pos: Vector3, color: '#hex', intensity}] (up to 2) */
    glow(list) {
      lights.forEach((l, i) => {
        const g = list[i];
        if (!g) { l.intensity = 0; return; }
        l.position.copy(g.pos); l.color.set(g.color); l.intensity = g.intensity ?? 6;
      });
    },
  };
}

/** Vignette (UE5 default post process has a light one). */
export const VignetteShader = {
  uniforms: { tDiffuse: { value: null }, uAmount: { value: 0.45 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAmount; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = 1.0 - uAmount * smoothstep(0.25, 0.85, dot(d, d) * 2.2); gl_FragColor = vec4(c.rgb * v, c.a); }`,
};
