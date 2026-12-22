// Demo projectile — bật "➤ Bay" để xem đạn bay (+Z). Trail/Hoops sinh theo quãng đường như Unity rateOverDistance.
export const params = {
  color: { type: 'color', value: '#7fe3ff', label: 'Màu chính' },
  deep: { type: 'color', value: '#2a7bff', label: 'Màu đuôi' },
  trail: { min: 2, max: 40, step: 1, value: 14, label: 'Mật độ đuôi' },
  hoops: { min: 0, max: 3, step: 0.1, value: 0.8, label: 'Vòng / mét' },
};

export function build(kit, p) {
  kit.emitter({
    name: 'Core', texture: 'glow', textureOptions: { power: 4 }, blend: 'add', intensity: 0.8, rate: 20, lifetime: 0.1, speed: 0, size: [0.4, 0.45],
    alphaOverLife: [[0, 1], [1, 0]], color: '#e8fbff',
  });
  kit.emitter({
    name: 'Trail', space: 'world', texture: 'glow', textureOptions: { power: 3 }, blend: 'add', intensity: 0.45, rateOverDistance: p.trail,
    lifetime: 0.35, speed: 0, size: [0.35, 0.45], sizeOverLife: [[0, 1], [1, 0]],
    colorOverLife: [[0, p.color], [1, p.deep]], alphaOverLife: [[0, 1], [1, 0]],
  });
  kit.emitter({
    name: 'Sparks', space: 'world', texture: 'spark', blend: 'add', intensity: 2, render: 'stretch', speedScale: 0.06,
    rate: 50, lifetime: [0.15, 0.35], speed: [0.5, 2.5], size: [0.04, 0.08], shape: { type: 'sphere', radius: 0.15 },
    inheritVelocity: -0.15, drag: 2, color: ['#ffffff', p.color], sizeOverLife: [[0, 1], [1, 0]],
  });
  kit.emitter({
    name: 'Hoops', space: 'world', texture: 'ring', textureOptions: { width: 0.12 }, blend: 'add', intensity: 1.6,
    render: 'axis', axis: [0, 0, 1], rateOverDistance: p.hoops, lifetime: 0.3, speed: 0, size: 0.8,
    sizeOverLife: [[0, 0.5], [1, 1.6]], alphaOverLife: [[0, 0.9], [1, 0]], color: p.color,
  });
}
