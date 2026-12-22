// Demo hit — kiểm tra tool. Mỗi kit.emitter() = một ParticleSystem con trong prefab Unity.
export const params = {
  color: { type: 'color', value: '#6cd0ff', label: 'Màu chính' },
  sparks: { min: 0, max: 80, step: 1, value: 28, label: 'Số tia lửa' },
  size: { min: 0.3, max: 3, step: 0.05, value: 1, label: 'Kích thước' },
  smoke: { type: 'bool', value: true, label: 'Có khói' },
};

export function build(kit, p) {
  const s = p.size;
  kit.emitter({
    name: 'Flash', texture: 'glow', blend: 'add', intensity: 3, bursts: [{ time: 0, count: 1 }],
    lifetime: 0.18, speed: 0, size: 2.2 * s, sizeOverLife: [[0, 0.4], [0.25, 1], [1, 1.2]], alphaOverLife: [[0, 1], [1, 0]],
  });
  kit.emitter({
    name: 'Ring', texture: 'ring', blend: 'add', intensity: 2, bursts: [{ time: 0.02, count: 1 }],
    lifetime: 0.35, speed: 0, size: 3 * s, sizeOverLife: [[0, 0.2], [1, 1]], alphaOverLife: [[0, 1], [1, 0]], color: p.color,
  });
  kit.emitter({
    name: 'Sparks', texture: 'spark', blend: 'add', intensity: 2.5, render: 'stretch', lengthScale: 1, speedScale: 0.05,
    bursts: [{ time: 0, count: p.sparks }], lifetime: [0.25, 0.5], speed: [5 * s, 11 * s], size: [0.06 * s, 0.12 * s],
    shape: { type: 'sphere', radius: 0.1 }, drag: 4, gravity: 6, sizeOverLife: [[0, 1], [1, 0]], color: ['#ffffff', p.color],
  });
  kit.emitter({
    name: 'Stars', texture: 'star', blend: 'add', intensity: 2, bursts: [{ time: 0.05, count: 6 }],
    lifetime: [0.3, 0.55], speed: [1.5 * s, 3.5 * s], size: [0.25 * s, 0.45 * s], shape: { type: 'sphere', radius: 0.3 * s },
    drag: 3, angularVelocity: [-180, 180], sizeOverLife: [[0, 0], [0.2, 1], [1, 0]], color: p.color,
  });
  if (p.smoke) kit.emitter({
    name: 'Smoke', texture: 'smoke', blend: 'alpha', bursts: [{ time: 0.04, count: 8 }],
    lifetime: [0.5, 0.8], speed: [0.6 * s, 1.6 * s], size: [0.8 * s, 1.3 * s], rotation: [0, 360], angularVelocity: [-40, 40],
    shape: { type: 'sphere', radius: 0.3 * s }, drag: 2, sizeOverLife: [[0, 0.5], [1, 1.4]], alphaOverLife: [[0, 0], [0.15, 0.6], [1, 0]],
    color: '#9fb4c8',
  });
}
