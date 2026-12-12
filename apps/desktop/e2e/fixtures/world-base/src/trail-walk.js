import { groundFor } from './island-ground.js';
import { DataTexture, LinearFilter, Vector3, Vector4, MathUtils } from 'three';
import { waveHeight } from '../upstream/petalwake/src/world/water.js';
import { Physics } from '../upstream/sakuragaoka/src/core/physics.js';
import { createStationWalker } from './station-view.js';

const trailStart = { x: -354, z: -510, yaw: -90, pitch: -5 };
const shoreStart = { x: -216, z: -487, yaw: 0, pitch: -43 };

const copy = (v, out = new Vector3()) => out.copy(v);

export function createTrailWalker(island, camera, dom, obstacles) {
  const ground = groundFor(island.heightAt, island.terrain.cell);
  const physics = new Physics(ground);
  const crowns = [];
  for (const { x, z, r, h, fans } of obstacles) {
    const y = island.heightAt(x, z);
    // These rocks have no walkable top. Keep the step threshold from
    // switching their collision off on the uphill side.
    physics.addCylinder(x, z, r, y - r, y + Math.max(h, .75));
    if (fans) crowns.push(...fans);
    else if (h > 2) crowns.push({ x, y: y + h, z, r: 2.1 });
  }
  const sweep = physics.sweepSphere.bind(physics);
  const dir = new Vector3(), offset = new Vector3();
  physics.sweepSphere = (from, to, radius) => {
    const limit = sweep(from, to, radius);
    const length = dir.subVectors(to, from).length();
    if (!length) return limit;
    dir.divideScalar(length);
    let boom = limit * length;
    for (const fan of crowns) {
      offset.subVectors(fan, from);
      const d2 = offset.lengthSq(), r = fan.r + radius;
      if (d2 > (boom + r) ** 2) continue;
      // Solve the front sphere contact. Near a tangent, continue the
      // contact curve at bounded slope instead of popping to full length.
      const axial = offset.dot(dir);
      const lateral2 = Math.max(0, d2 - axial * axial);
      const tangent = Math.sqrt(lateral2 / 8);
      const contact = axial < tangent ? 3 * (Math.sqrt(d2) - r)
        : tangent > r / 3 ? axial + 8 * tangent - 3 * r
        : axial - Math.sqrt(r * r - lateral2);
      boom = Math.min(boom, contact);
      if (boom <= 0) return 0;
    }
    return boom / length;
  };
  return createWalker(physics, camera, dom, trailStart, {
    clampWalkable(position, radius) {
      // The west rim runs diagonally north of the lookout. Keep the capsule
      // on the plateau without putting invisible walls in the camera sweep.
      const z = MathUtils.clamp(position.z, -518.5 + radius, -503 - radius);
      const rim = Math.min(-314.8 - radius, z + 195.2 - radius * Math.SQRT2);
      const x = MathUtils.clamp(position.x, -360 + radius, rim);
      if (x === position.x && z === position.z) return;
      // A boundary must not push the body back into a trunk.
      const p = physics.resolve({ x, z }, radius, position.y, 1.7);
      if (Math.hypot(p.x - x, p.z - z) > 1e-6) position.copy(this.ctx.player.position);
      else position.set(x, position.y, z);
    },
  });
}

function createWalker(physics, camera, dom, { x, z, yaw, pitch }, area) {
  const spawn = new Vector3(x, physics.heightAt(x, z), z);
  const player = { position: spawn.clone() };
  const walker = createStationWalker({
    physics, spawn, ctx: { player }, camera, toLocal: copy, toWorld: copy,
    cameraToWorld(position, quaternion) {
      camera.position.copy(position);
      camera.quaternion.copy(quaternion);
      camera.updateMatrixWorld();
    },
    ...area,
  }, dom);
  walker.setView('first');
  walker.setPose(spawn, yaw, pitch);
  return walker;
}

// Both water materials sample the same world-space wake. R roughens the
// micro-normal, A feeds the existing lit foam, including the cascade wash.
function shoreWake({ uWake, uWakeTex }) {
  const size = 512, field = new Vector4(-213.5, -489, 1 / 10, 0);
  const pixels = new Uint8Array(size * size * 4);
  const map = new DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  const pulses = [];
  let saved;
  function reset() {
    pulses.length = 0;
    if (!saved) return;
    uWake.value = saved.field;
    uWakeTex.value = saved.map;
    saved = null;
  }
  function advance(dt, x, z, step) {
    if (step) pulses.push({ x, z, age: 0 });
    if (!pulses.length) return;
    if (!saved) {
      saved = { field: uWake.value, map: uWakeTex.value };
      uWake.value = field;
      uWakeTex.value = map;
    }
    pixels.fill(0);
    const scale = size * field.z;
    for (const p of pulses) {
      p.age += dt;
      const fade = Math.max(0, 1 - p.age / 1.05);
      const radius = (0.09 + 1.15 * p.age) * scale;
      const cx = (p.x - field.x) * scale + size / 2 - 0.5;
      const cz = (p.z - field.y) * scale + size / 2 - 0.5;
      // Narrow broken arcs, followed by isolated flecks just inside the crest.
      const count = Math.ceil(9 * radius);
      for (let i = 0; i < count; i++) {
        const a = 2 * Math.PI * i / count;
        const split = Math.sin(5 * a + p.z) + 0.55 * Math.cos(9 * a + p.x);
        if (split < -0.52) continue;
        const r = radius + 1.77 * split;
        const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r * .91;
        for (let iz = Math.floor(pz); iz <= pz + 1; ++iz) {
          for (let ix = Math.floor(px); ix <= px + 1; ++ix) {
            const k = 4 * (iz * size + ix);
            const strength = 216 * fade * (1 - Math.abs(px - ix)) * (1 - Math.abs(pz - iz));
            pixels[k] = Math.max(pixels[k], strength);
            pixels[k + 3] = Math.max(pixels[k + 3], strength * Math.max(0, split * .52));
          }
        }
        if (i % Math.ceil(count / 13) === 0) {
          const j = Math.round(cx + Math.cos(a) * r * 0.71);
          const l = Math.round(cz + Math.sin(a) * r * 0.65);
          pixels[4 * (l * size + j) + 3] = 176 * fade;
        }
      }
    }
    while (pulses.length && pulses[0].age >= 1.05) pulses.shift();
    if (pulses.length) map.needsUpdate = true;
    else reset();
  }
  return { reset, advance, dispose() { reset(); map.dispose(); } };
}

export function createShoreWalker(island, camera, dom) {
  const ground = groundFor(island.heightAt, island.terrain.cell);
  const walker = createWalker(new Physics(ground), camera, dom, shoreStart, {
    bounds: { x0: -216.5, x1: -210, z0: -491, z1: -486.7 },
  });
  const wake = shoreWake(island.U);
  const { setEnabled, setPose, update, dispose } = walker;
  let stride = 0, wet = false;
  function clear() {
    stride = 0;
    wet = false;
    wake.reset();
  }
  walker.setEnabled = value => { if (!value) clear(); setEnabled(value); };
  walker.setPose = (...args) => { clear(); setPose(...args); };
  walker.update = dt => {
    if (!walker.enabled) return walker.worldPosition;
    const { x, z } = walker.worldPosition;
    const feet = update(dt);
    const distance = Math.hypot(feet.x - x, feet.z - z);
    // This sheltered beach is within a few metres of shore (water.js).
    const surface = waveHeight(feet.x, feet.z, island.U.uTime.value + dt, 0.30);
    const contact = feet.y <= surface && feet.y <= ground(feet.x, feet.z) + 0.001;
    stride = contact ? stride + distance : 0;
    const step = contact && distance > 0.001 && (!wet || stride >= 0.64);
    if (step) stride = 0;
    wet = contact;
    wake.advance(dt, feet.x, feet.z, step);
    return feet;
  };
  walker.dispose = () => { dispose(); wake.dispose(); };
  return walker;
}
