import { groundFor } from './island-ground.js';
import { DataTexture, LinearFilter, Vector3, Vector4, MathUtils } from 'three';
import { shingleHeight } from './shore-water.js';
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
// micro-normal, A feeds lit foam. The shore map (field.w = 1) uses GB for
// signed slopes around 128. The footprint includes the largest wave at
// both ends of the walking strip.
function shoreWake({ uWake, uWakeTex }) {
  const size = 512, field = new Vector4(-213.25, -489, 1 / 10, 1);
  const texels = new Uint32Array(size * size);
  const pixels = new Uint8ClampedArray(texels.buffer);
  const map = new DataTexture(new Uint8Array(texels.buffer), size, size);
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
  function stamp(x, z, roughness, foam) {
    for (let iz = Math.floor(z); iz <= z + 1; ++iz) {
      for (let ix = Math.floor(x); ix <= x + 1; ++ix) {
        const k = 4 * (iz * size + ix);
        const weight = (1 - Math.abs(x - ix)) * (1 - Math.abs(z - iz));
        pixels[k] = Math.max(pixels[k], roughness * weight);
        pixels[k + 3] = Math.max(pixels[k + 3], foam * weight);
      }
    }
  }
  function face(t) {
    const weight = Math.max(0, 1 - .25 * t * t);
    return t * weight * weight * weight * weight;
  }
  function advance(dt, x, z, step, landing) {
    if (step) pulses.push({ x, z, age: 0, landing });
    if (!pulses.length) return;
    if (!saved) {
      saved = { field: uWake.value, map: uWakeTex.value };
      uWake.value = field;
      uWakeTex.value = map;
    }
    texels.fill(0x00808000);
    const scale = size * field.z;
    for (const p of pulses) {
      p.age += dt;
      if (p.age >= 1.05) continue;
      const fade = 1 - p.age / 1.05;
      const radius = (0.09 + (p.landing ? 1.43 : 1.15) * p.age) * scale;
      const cx = (p.x - field.x) * scale + size / 2 - 0.5;
      const cz = (p.z - field.y) * scale + size / 2 - 0.5;
      // The two faces of a spreading crest tilt the refracted bed in
      // opposite directions. A weaker trough follows the same ellipse.
      const width = ((p.landing ? .065 : .044) + .044 * p.age) * scale;
      const strength = (p.landing ? 84 : 37) * fade;
      const reach = radius + 2 * width;
      for (let iz = Math.ceil(cz - reach); iz <= cz + reach; ++iz) {
        const dz = (iz - cz) / .91;
        for (let ix = Math.ceil(cx - reach); ix <= cx + reach; ++ix) {
          const dx = ix - cx, dist = Math.sqrt(dx * dx + dz * dz);
          const t = (dist - radius) / width;
          if (t < -4.4 || t > 2 || dist < 1) continue;
          const tail = t + 2.4;
          const tilt = strength * (face(t) - .48 * face(tail)) / dist;
          const k = 4 * (iz * size + ix);
          pixels[k + 1] += dx * tilt;
          pixels[k + 2] += dz * tilt / .91;
        }
      }
      // Narrow broken arcs, followed by isolated flecks just inside the crest.
      const count = Math.ceil(9 * radius);
      for (let i = 0; i < count; i++) {
        const a = 2 * Math.PI * i / count;
        const split = Math.sin(5 * a + p.z) + 0.55 * Math.cos(9 * a + p.x);
        if (split < -0.52) continue;
        const r = radius + 1.77 * split;
        stamp(cx + Math.cos(a) * r, cz + Math.sin(a) * r * .91,
          216 * fade, 216 * fade * Math.max(0, split * .52));
      }
      // Keep the same bubbles as the front widens. Spread them over
      // fractional texels so they drift instead of snapping to the grid.
      const bubbles = p.landing ? 32 : 13;
      for (let i = 0; i < bubbles; ++i) {
        const a = i * 2.4 + p.z;
        const r = radius * (.69 + .18 * Math.sin(4.2 * i + p.x));
        const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r * .91;
        const intensity = (86 + 52 * Math.cos(9 * a)) * fade * fade;
        stamp(px, pz, 0, intensity);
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
  walker.update = (dt, time) => {
    if (!walker.enabled) return walker.worldPosition;
    const { x, y, z } = walker.worldPosition;
    const airborne = !walker.grounded;
    const feet = update(dt);
    const distance = Math.hypot(feet.x - x, feet.z - z);
    const surface = shingleHeight(island.water.material.uniforms, feet.x, feet.z, time);
    const contact = feet.y <= surface && feet.y <= ground(feet.x, feet.z) + 0.001;
    stride = contact ? stride + distance : 0;
    const landed = airborne && walker.grounded && feet.y < y;
    const step = contact && (landed || (distance > 0.001 && (!wet || stride >= 0.64)));
    if (step) stride = 0;
    wet = contact;
    walker.inWater = contact;
    walker.waterStep = step;
    wake.advance(dt, feet.x, feet.z, step, landed);
    return feet;
  };
  walker.dispose = () => { dispose(); wake.dispose(); };
  return walker;
}
