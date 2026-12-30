// 实验区灯光烘焙里最费时间的部分（一格格追光线、反弹、抹平），不依赖 three，所以能放进 Worker 同时算；light-lab.js 负责准备和收尾。
// 结果和在主线程里一次算完一样。

export const VOXEL = 0.18, PROBE = 0.4, SKY_RAYS = 48, SHOP_REACH = 11, BOUNCES = 3, SOLID = 255, LEAF = 1;
const SKY_REACH = 9, LAMP_REACH = 7;
// Bounce light: the ground under the zone is not voxelised, so it gets one assumed colour (linear).
export const GROUND_ALBEDO = [0.3, 0.26, 0.22], BOUNCE = 1.6;

/** The voxel grid with its ray marchers. `job`: { dim, occ, albedo, emitters, lo, size, ground, bounce, sunHours }. */
function makeTracer({ dim, occ, albedo, emitters, lo, size, ground }) {
  const [nx, ny, nz] = dim, [lx, ly, lz] = lo;
  const voxel = (x, y, z) => {
    if (x < lx || y < ly || z < lz) return -1;
    const i = (x - lx) / VOXEL | 0, j = (y - ly) / VOXEL | 0, k = (z - lz) / VOXEL | 0;
    return i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  const cell = (x, y, z) => {
    const at = voxel(x, y, z);
    return at < 0 ? -1 : occ[at];
  };
  /** Share of light surviving from `from` along the unit ray, over `reach` metres. */
  const march = (px, py, pz, dx, dy, dz, reach) => {
    let through = 1;
    for (let t = VOXEL * 1.4; t < reach; t += VOXEL * 0.9) {
      const y = py + dy * t;
      if (y < ground) return 0;
      const v = cell(px + dx * t, y, pz + dz * t);
      if (v < 0) break;
      if (v === SOLID) return 0;
      if (v === LEAF) { through *= 0.9; if (through < 0.05) return 0; }
    }
    return through;
  };

  const probeAt = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / PROBE), j = Math.floor((y - lo[1]) / PROBE), k = Math.floor((z - lo[2]) / PROBE);
    return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : i + size[0] * (j + size[1] * k);
  };
  /** As march(), but also notes what a blocked ray ran into: the probe just in front of the surface and its colour. */
  const gather = (px, py, pz, dx, dy, dz, slot, hitProbe, hitColour) => {
    let through = 1;
    for (let t = VOXEL * 1.4; t < SKY_REACH; t += VOXEL * 0.9) {
      const x = px + dx * t, y = py + dy * t, z = pz + dz * t, back = t - VOXEL * 1.6;
      const low = y < ground;
      const at = low ? -1 : voxel(x, y, z);
      if (!low && at < 0) break;
      const v = low ? SOLID : occ[at];
      if (v === SOLID) {
        hitProbe[slot] = probeAt(px + dx * back, py + dy * back, pz + dz * back);
        for (let c = 0; c < 3; c++) hitColour[slot * 3 + c] = low ? Math.round(GROUND_ALBEDO[c] * 255) : albedo[at * 3 + c];
        return 0;
      }
      if (v === LEAF) { through *= 0.9; if (through < 0.05) return 0; }
    }
    return through;
  };
  const bins = new Map();
  for (const s of emitters) {
    const key = `${Math.floor(s.p[0] / LAMP_REACH)},${Math.floor(s.p[2] / LAMP_REACH)}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(s);
  }
  // The lamps around a square of the plan, kept from one probe to the next.
  const around = new Map();
  const lampsNear = (bx, bz) => {
    const key = bx * 4096 + bz;
    let list = around.get(key);
    if (!list) {
      list = [];
      for (let u = -2; u <= 2; u++) for (let w = -2; w <= 2; w++) list.push(...bins.get(`${bx + u},${bz + w}`) || []);
      around.set(key, list);
    }
    return list;
  };
  return { cell, march, gather, lampsNear };
}

// One tracer per job: fresh closures for every few layers would run unoptimised each time.
let last;
const tracer = (job) => (last?.job === job ? last : (last = { job, ...makeTracer(job) }));

const rays = Array.from({ length: SKY_RAYS }, (_, i) => {
  const y = 1 - (2 * i + 1) / SKY_RAYS, r = Math.sqrt(1 - y * y), phi = i * 2.39996323;
  return [r * Math.cos(phi), y, r * Math.sin(phi)];
});

/** What the probes of layers from..to see of the sky, the lamps and the sun. */
export function traceLayers(job, from, to) {
  const { lo, size, ground, bounce, sunHours } = job, { cell, march, gather, lampsNear } = tracer(job);
  const count = size[0] * size[1] * (to - from);
  const sky = new Float32Array(count * 4), lamp = new Float32Array(count * 3), dir = new Float32Array(count * 3);
  const valid = new Uint8Array(count);
  const hitProbe = new Int32Array(count * SKY_RAYS).fill(-1), hitColour = new Uint8Array(count * SKY_RAYS * 3);
  for (let k = from, at = 0; k < to; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
    const px = lo[0] + (i + 0.5) * PROBE, py = lo[1] + (j + 0.5) * PROBE, pz = lo[2] + (k + 0.5) * PROBE;
    if (cell(px, py, pz) === SOLID || py < ground) continue;
    valid[at] = 1;
    let v0 = 0, vx = 0, vy = 0, vz = 0;
    for (let n = 0; n < SKY_RAYS; n++) {
      const ray = rays[n], dx = ray[0], dy = ray[1], dz = ray[2];
      const v = gather(px, py, pz, dx, dy, dz, at * SKY_RAYS + n, hitProbe, hitColour);
      v0 += v; vx += v * dx; vy += v * dy; vz += v * dz;
    }
    sky.set([vx / SKY_RAYS, vy / SKY_RAYS, vz / SKY_RAYS, v0 / SKY_RAYS], at * 4);
    let r = 0, g = 0, b = 0, ax = 0, ay = 0, az = 0, sum = 0;
    const bx = Math.floor(px / LAMP_REACH), bz = Math.floor(pz / LAMP_REACH);
    for (const s of lampsNear(bx, bz)) {
      const dx = s.p[0] - px, dy = s.p[1] - py, dz = s.p[2] - pz, d2 = dx * dx + dy * dy + dz * dz;
      const reach = s.oneWay ? SHOP_REACH : LAMP_REACH;
      if (d2 > reach * reach) continue;
      const d = Math.sqrt(d2) || 1e-3;
      // Thin boxes and cards emit from both faces; favour the face turned toward the probe.
      const turned = (s.n[0] * dx + s.n[1] * dy + s.n[2] * dz) / d;
      const facing = s.oneWay ? Math.max(0, -turned) : 0.25 + 0.75 * Math.abs(turned);
      const fall = facing * (1 - (d2 / (reach * reach)) ** 2) / (Math.PI * (d2 + 0.35));
      const power = Math.max(s.e[0], s.e[1], s.e[2]) * fall;
      if (power < 0.002) continue;
      const seen = march(px, py, pz, dx / d, dy / d, dz / d, d - VOXEL * 1.6);
      if (!seen) continue;
      r += s.e[0] * fall * seen; g += s.e[1] * fall * seen; b += s.e[2] * fall * seen;
      const l = power * seen;
      ax += l * dx / d; ay += l * dy / d; az += l * dz / d; sum += l;
    }
    lamp.set([r, g, b], at * 3);
    if (sum > 0) dir.set([ax / sum, ay / sum, az / sum], at * 3);
  }

  const sunlit = !bounce ? [] : sunHours.map((hour) => {
    // Same arc as the clock (light-clock.js).
    const elev = Math.max(6, 62 * Math.sin(Math.PI * (hour - 6) / 12)) * Math.PI / 180;
    const az = (90 - (hour - 6) * 15) * Math.PI / 180;
    const dx = Math.sin(az) * Math.cos(elev), dy = Math.sin(elev), dz = Math.cos(az) * Math.cos(elev);
    const out = new Float32Array(count);
    for (let k = from, at = 0; k < to; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
      if (valid[at]) out[at] = march(lo[0] + (i + 0.5) * PROBE, lo[1] + (j + 0.5) * PROBE, lo[2] + (k + 0.5) * PROBE, dx, dy, dz, 30);
    }
    return out;
  });
  return { from, sky, lamp, dir, valid, hitProbe, hitColour, sunlit };
}

/** Puts the layers together, bounces the light and smooths the result. */
export function finishBake(job, layers) {
  const { lo, size, bounce, sunHours } = job, { cell } = tracer(job);
  const count = size[0] * size[1] * size[2], layer = size[0] * size[1];
  const join = (Type, stride, pick) => {
    const out = new Type(count * stride);
    for (const part of layers) out.set(pick(part), part.from * layer * stride);
    return out;
  };
  const sky = join(Float32Array, 4, (p) => p.sky), lamp = join(Float32Array, 3, (p) => p.lamp), dir = join(Float32Array, 3, (p) => p.dir);
  const valid = join(Uint8Array, 1, (p) => p.valid);
  // Bounced light: what each blocked ray hit is lit by what the probe in front of that surface receives.
  const sunBounce = sunHours.map(() => new Float32Array(count * 3));
  if (bounce) {
    const hitProbe = join(Int32Array, SKY_RAYS, (p) => p.hitProbe), hitColour = join(Uint8Array, SKY_RAYS * 3, (p) => p.hitColour);
    const sunlit = sunHours.map((_, h) => join(Float32Array, 1, (p) => p.sunlit[h]));
    // What reaches each probe on the current pass: brightness of the sky light, lamp colour, sun per hour.
    let from = { sky: Float32Array.from({ length: count }, (_, q) => sky[q * 4 + 3]), lamp: lamp.slice(), sun: sunlit };
    const share = BOUNCE / SKY_RAYS;
    for (let pass = 0; pass < BOUNCES; pass++) {
      const next = { sky: new Float32Array(count), lamp: new Float32Array(count * 3), sun: sunHours.map(() => new Float32Array(count * 3)) };
      const wide = pass > 0; // direct sun is one number per probe, bounced sun has a colour
      for (let at = 0; at < count; at++) {
        if (!valid[at]) continue;
        for (let n = 0; n < SKY_RAYS; n++) {
          const slot = at * SKY_RAYS + n, q = hitProbe[slot];
          if (q < 0 || !valid[q]) continue;
          const r = share * hitColour[slot * 3] / 255, g = share * hitColour[slot * 3 + 1] / 255, b = share * hitColour[slot * 3 + 2] / 255;
          next.lamp[at * 3] += r * from.lamp[q * 3];
          next.lamp[at * 3 + 1] += g * from.lamp[q * 3 + 1];
          next.lamp[at * 3 + 2] += b * from.lamp[q * 3 + 2];
          const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) * from.sky[q];
          const ray = rays[n], dx = ray[0], dy = ray[1], dz = ray[2];
          sky[at * 4] += light * dx; sky[at * 4 + 1] += light * dy; sky[at * 4 + 2] += light * dz; sky[at * 4 + 3] += light;
          next.sky[at] += light;
          for (let h = 0; h < sunHours.length; h++) {
            const s = from.sun[h], o = next.sun[h];
            o[at * 3] += r * s[wide ? q * 3 : q]; o[at * 3 + 1] += g * s[wide ? q * 3 + 1 : q]; o[at * 3 + 2] += b * s[wide ? q * 3 + 2 : q];
          }
        }
      }
      for (let i = 0; i < count * 3; i++) {
        lamp[i] += next.lamp[i];
        for (let h = 0; h < sunHours.length; h++) sunBounce[h][i] += next.sun[h][i];
      }
      from = next;
    }
  }

  // Probes buried in geometry borrow from their neighbours, so filtering does not pull black through walls.
  for (let pass = 0; pass < 2; pass++) {
    const was = valid.slice();
    for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
      if (was[at]) continue;
      const near = [];
      if (i > 0) near.push(at - 1);
      if (i < size[0] - 1) near.push(at + 1);
      if (j > 0) near.push(at - size[0]);
      if (j < size[1] - 1) near.push(at + size[0]);
      if (k > 0) near.push(at - size[0] * size[1]);
      if (k < size[2] - 1) near.push(at + size[0] * size[1]);
      const from = near.filter((q) => was[q]);
      if (!from.length) continue;
      for (const [data, stride] of [[sky, 4], [lamp, 3], [dir, 3], ...sunBounce.map((d) => [d, 3])]) for (let s = 0; s < stride; s++) {
        data[at * stride + s] = from.reduce((t, q) => t + data[q * stride + s], 0) / from.length;
      }
      valid[at] = 1;
    }
  }

  // Point emitters against a voxel wall give hard, saw-toothed edges at this probe spacing: soften the lamp light
  // with a tent filter that never mixes probes across a solid voxel.
  const soften = (data, stride) => {
    const from = data.slice(), step = [1, size[0], size[0] * size[1]];
    for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
      const here = [i, j, k], px = lo[0] + (i + 0.5) * PROBE, py = lo[1] + (j + 0.5) * PROBE, pz = lo[2] + (k + 0.5) * PROBE;
      for (let axis = 0; axis < 3; axis++) {
        const near = [];
        for (const side of [-1, 1]) {
          if (here[axis] + side < 0 || here[axis] + side >= size[axis]) continue;
          const mid = [px, py, pz];
          mid[axis] += side * PROBE * 0.5;
          if (cell(...mid) !== SOLID) near.push(at + side * step[axis]);
        }
        for (let s = 0; s < stride; s++) {
          let total = from[at * stride + s] * 2, weight = 2;
          for (const q of near) { total += from[q * stride + s]; weight++; }
          data[at * stride + s] = total / weight;
        }
        from.set(data.subarray(at * stride, at * stride + stride), at * stride);
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    soften(lamp, 3);
    soften(dir, 3);
    for (const data of sunBounce) soften(data, 3);
  }
  return { sky, lamp, dir, valid, sunBounce };
}

if (typeof WorkerGlobalScope !== 'undefined') {
  let job;
  onmessage = ({ data }) => {
    if (data.job) { job = data.job; return; }
    const out = data.layers ? finishBake(job, data.layers) : traceLayers(job, data.from, data.to);
    postMessage(out, Object.values(out).flat().filter((v) => v?.buffer).map((v) => v.buffer));
  };
}

/** Shares the layers out over a few workers; without workers it is all done here, with the same result. */
export async function runBake(job, threads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))) {
  const deep = job.size[2], step = 4, starts = Array.from({ length: Math.ceil(deep / step) }, (_, i) => i * step);
  const crew = [];
  try {
    const ask = (worker, message, transfer = []) => new Promise((done, fail) => {
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = (e) => { e.preventDefault?.(); fail(e); };
      worker.postMessage(message, transfer);
    });
    for (let i = 0; i < threads; i++) {
      const worker = new Worker(new URL(import.meta.url), { type: 'module' });
      crew.push(worker);
      worker.postMessage({ job });
    }
    const layers = [];
    await Promise.all(crew.map(async (worker) => {
      while (starts.length) { const from = starts.shift(); layers.push(await ask(worker, { from, to: Math.min(deep, from + step) })); }
    }));
    const buffers = layers.flatMap((p) => Object.values(p).flat().filter((v) => v?.buffer).map((v) => v.buffer));
    return { ...await ask(crew[0], { layers }, buffers), threads };
  } catch (error) {
    console.info('[world-base] light bake runs on the main thread', error?.message ?? error);
    return { ...finishBake(job, [traceLayers(job, 0, deep)]), threads: 0 };
  } finally {
    for (const worker of crew) worker.terminate();
  }
}
