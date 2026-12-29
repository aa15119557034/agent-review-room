// 帧率稳定器和遮挡判断的自检：node scripts/check-frame-pace.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');

(async () => {
  const load = (file) => import(pathToFileURL(file).href);
  const { createLevelControl, createSmoothStep, BUDGET } = await load(path.join(root, 'src/frame-pace.js'));
  const levels = [1, 0.88, 0.77, 0.67, 0.59];
  // A card whose frame time has a fixed part and one that follows the pixels.
  const run = (frames, load, start = 2) => {
    const control = createLevelControl({ levels, start }), late = [];
    let changes = 0, worst = 0;
    for (let i = 0; i < frames; i++) {
      late.push(load(i) * (0.35 + 0.65 * levels[control.level] ** 2) * (1 + 0.04 * Math.sin(i * 2.1)));
      const ms = late.length > 3 ? late.shift() : late[0]; // the timer answers three frames later
      if (i > 200) worst = Math.max(worst, ms);
      if (control.add(ms)) changes++;
    }
    return { level: control.level, changes, worst };
  };
  const light = run(3000, () => 9);
  assert.equal(light.level, 0, 'a light scene ends at full resolution');
  const heavy = run(6000, () => 21);
  assert.ok(heavy.level >= 2, 'a heavy scene is drawn smaller');
  assert.ok(heavy.changes <= 6, `no pumping: ${heavy.changes} changes in 6000 frames`);
  const step = run(3000, (i) => (i < 1000 ? 14 : 22));
  assert.ok(step.level >= 2 && step.changes <= 6, `a sudden load settles: ${JSON.stringify(step)}`);
  const spikes = run(3000, (i) => (i % 60 === 0 ? 26 : 13), 1);
  assert.ok(spikes.changes <= 3, `single slow frames do not change the level: ${spikes.changes}`);
  assert.ok(BUDGET.room < BUDGET.over && BUDGET.over < 1000 / 60);

  // The smoothed step adds up to real time and never jumps.
  const smooth = createSmoothStep();
  let real = 0, paid = 0, before = 1 / 60, jump = 0;
  for (let i = 0; i < 1200; i++) {
    const dt = i % 90 === 0 ? 1 / 30 : i % 7 === 0 ? 1 / 50 : 1 / 60;
    const out = smooth(dt);
    real += dt; paid += out;
    if (i > 5) jump = Math.max(jump, Math.abs(out - before));
    before = out;
  }
  assert.ok(Math.abs(real - paid) < 0.06, `drift ${real - paid}`);
  assert.ok(jump < 0.009, `largest change of step ${jump}`);

  // Occlusion: a wall 10 m away hides what is behind it and nothing else.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-'));
  try {
    const three = pathToFileURL(path.join(root, 'upstream/petalwake/vendor/three/build/three.module.js')).href;
    const copy = path.join(dir, 'occlude.mjs');
    fs.writeFileSync(copy, fs.readFileSync(path.join(root, 'src/occlude.js'), 'utf8').replace("from 'three'", `from '${three}'`));
    const { isCovered } = await load(copy), THREE = await import(three);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 1000);
    camera.updateMatrixWorld();
    const w = 80, h = 45, far = new Float32Array(w * h).fill(1000);
    for (let y = 10; y < 35; y++) for (let x = 20; x < 60; x++) far[y * w + x] = 10;
    const shot = { far, w, h, px: w * 16, py: h * 16, view: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) };
    const box = (x, y, z, r) => new THREE.Box3(new THREE.Vector3(x - r, y - r, z - r), new THREE.Vector3(x + r, y + r, z + r));
    assert.equal(isCovered(box(0, 0, -20, 1), shot, 0, true), true, 'behind the wall');
    assert.equal(isCovered(box(0, 0, -8, 1), shot, 0, true), false, 'in front of the wall');
    assert.equal(isCovered(box(0, 0, -10.5, 1), shot, 0, true), false, 'half way through the wall');
    assert.equal(isCovered(box(12, 0, -20, 1), shot, 0, true), false, 'beside the wall');
    assert.equal(isCovered(box(0, 0, 1, 2), shot, 0, true), false, 'round the camera');
    assert.equal(isCovered(box(0, 0, -20, 1), shot, 200, true), false, 'a fast walk widens the box past the wall');
    far.fill(10);
    assert.equal(isCovered(box(21, 0, -20, 2), shot, 0, false), false, 'partly out of the picture while turning');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`frame pace: light → level ${light.level}, heavy → level ${heavy.level} in ${heavy.changes} changes, step drift ${(1000 * (real - paid)).toFixed(1)} ms; occlusion ok`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
