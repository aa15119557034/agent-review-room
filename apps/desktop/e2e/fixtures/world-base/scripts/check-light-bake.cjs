// 灯光烘焙分段算（Worker 用的方式）和一次算完必须完全一样。
const assert = require('node:assert');
(async () => {
  const { traceLayers, finishBake, VOXEL, PROBE, SOLID } = await import('../src/light-bake.js');
  const span = [5, 3, 6], dim = span.map((v) => Math.ceil(v / VOXEL)), size = span.map((v) => Math.ceil(v / PROBE));
  const occ = new Uint8Array(dim[0] * dim[1] * dim[2]), albedo = new Uint8Array(occ.length * 3).fill(150);
  // One wall across the room, half its height.
  for (let j = 0; j < dim[1] / 2; j++) for (let i = 0; i < dim[0]; i++) occ[i + dim[0] * (j + dim[1] * 16)] = SOLID;
  const emitters = [{ p: [2.5, 1, 1], n: [0, 0, 1], e: [1, 0.8, 0.5] }];
  const job = { dim, occ, albedo, emitters, lo: [0, 0, 0], size, ground: 0, bounce: true, sunHours: [8, 12, 17.3] };
  const whole = finishBake(job, [traceLayers(job, 0, size[2])]);
  const split = finishBake(job, [traceLayers(job, 7, size[2]), traceLayers(job, 0, 3), traceLayers(job, 3, 7)]);
  for (const key of ['sky', 'lamp', 'dir', 'valid']) assert.deepStrictEqual(split[key], whole[key], key);
  assert.deepStrictEqual(split.sunBounce, whole.sunBounce);
  const lamp = (x, y, z) => whole.lamp[(Math.floor(x / PROBE) + size[0] * (Math.floor(y / PROBE) + size[1] * Math.floor(z / PROBE))) * 3];
  assert(lamp(2.5, 0.6, 2) > 5 * lamp(2.5, 0.6, 4), 'the wall shades the lamp');
  assert(whole.lamp.every(Number.isFinite) && whole.sky.every(Number.isFinite));
  console.log('light bake: split equals whole, wall shades lamp');
})().catch((error) => { console.error(error); process.exit(1); });
