// Run in a fresh Node process. Use the prepared terrain and wave uniforms without a renderer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const three = pathToFileURL(path.resolve(__dirname, '../upstream/petalwake/vendor/three/build/three.module.js')).href;
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  const { createShoreWalker } = await import('../src/trail-walk.js');
  const { groundFor } = await import('../src/island-ground.js');
  const { Water } = await import('../upstream/petalwake/src/world/water.js');
  const { U } = await import('../upstream/petalwake/src/core/ctx.js');
  const { PerspectiveCamera, Vector3 } = await import(three);
  hook.deregister();

  const { commit } = require('../sources.json').petalwake;
  const terrain = path.resolve(__dirname, '../.local/petalwake-' + commit, 'assets/terrain');
  const { hMin, hMax, n, cell } = require(path.join(terrain, 'meta.json'));
  const bytes = fs.readFileSync(path.join(terrain, 'height.u16'));
  // groundFor samples texel centres. The gravel shelf lies outside the walking strip.
  function heightAt(x, z) {
    const i = x / cell + n / 2 - .5 + n * (z / cell + n / 2 - .5);
    assert.ok(Number.isInteger(i));
    return Math.fround(hMin + bytes.readUInt16LE(2 * i) * ((hMax - hMin) / 65535));
  }
  const ground = groundFor(heightAt, cell);
  global.window = new EventTarget();
  global.document = { pointerLockElement: null };
  const island = { heightAt, terrain: { cell }, U, water: new Water({}) };
  const field = U.uWake.value, map = U.uWakeTex.value;
  const walker = createShoreWalker(island, new PerspectiveCamera(), new EventTarget());
  walker.setEnabled(true);
  const key = (type, code) => window.dispatchEvent(Object.assign(new Event(type), { code }));
  const stand = (x, z) => walker.setPose(new Vector3(x, ground(x, z), z), 0);
  function checkRestored() {
    assert.equal(U.uWake.value, field);
    assert.equal(U.uWakeTex.value, map);
  }

  function jump(x, z, hz, wet) {
    stand(x, z);
    walker.update(1 / hz, 0);
    assert.equal(walker.waterStep, false);
    assert.equal(walker.inWater, wet);
    key('keydown', 'Space');
    key('keyup', 'Space');
    let landings = 0;
    for (let i = 1; i <= hz * 3; i++) {
      const airborne = !walker.grounded;
      walker.update(1 / hz, i / hz);
      assert.equal(walker.position.x, x);
      assert.equal(walker.position.z, z);
      const landed = airborne && walker.grounded;
      if (landed) {
        landings++;
        assert.equal(walker.inWater, wet);
      }
      assert.equal(walker.waterStep, landed && wet, 'only a wet landing triggers a cue at ' + hz + ' Hz');
      if (walker.waterStep) {
        const pixels = U.uWakeTex.value.image.data;
        assert.equal(U.uWake.value.w, 1);
        let low = 128, high = 128, foam = 0;
        for (let k = 0; k < pixels.length; k += 4) {
          low = Math.min(low, pixels[k + 1]);
          high = Math.max(high, pixels[k + 1]);
          foam = Math.max(foam, pixels[k + 3]);
        }
        assert.ok(low < 128 && high > 128 && foam > 0, 'opposing slopes and a lit foam rim');
      }
      if (!wet || !landings) checkRestored();
    }
    assert.equal(landings, 1);
    checkRestored();
  }
  for (const hz of [30, 60, 144]) {
    jump(-212, -487, hz, false);
    jump(-216, -490, hz, true);
  }

  stand(-216, -489);
  const contacts = new Set();
  for (let i = 0; i < 1200; i++) {
    walker.update(1 / 60, i / 60);
    contacts.add(walker.inWater);
    assert.equal(walker.waterStep, false, 'waves alone must not trigger steps');
    checkRestored();
  }
  assert.equal(contacts.size, 2, 'waves must cover and uncover the feet');

  stand(-216, -487);
  key('keydown', 'KeyW');
  let steps = 0;
  for (let i = 0; i < 72; i++) {
    walker.update(1 / 60, i / 60);
    if (!walker.waterStep) continue;
    assert.ok(walker.grounded && walker.inWater);
    steps++;
  }
  key('keyup', 'KeyW');
  assert.ok(steps > 1, 'walking into the water must trigger repeated steps');
  const texture = U.uWakeTex.value;
  assert.notEqual(texture, map);
  let released = false;
  texture.addEventListener('dispose', () => { released = true; });
  walker.dispose();
  assert.ok(released, 'leaving the shore must release the active wake texture');
  checkRestored();
  console.log('PASS shore: wet and dry landing, waves at rest, walking and wake disposal');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
