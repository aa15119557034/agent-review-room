// The river: a ribbon that follows the valley carved into the terrain, then leaps off the fjord
// cliff as a waterfall. Water levels are read off the heightfield, so it always sits in its bed.
import * as THREE from 'three';
import { U, shared } from '../core/ctx.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, TERRAIN_LOOKUP, SHADOW } from '../shaders/common.js';
import { SKY_UNIFORMS, CLOUD_LOOKUP } from './sky.js';
import { makeWaveNormalTexture } from './water.js';

const STEP = 1.5;         // metres between ribbon rows
const DEPTH = 0.55;       // water depth over the middle of the channel
const SPR_PUFF = 2;

export class River {
  constructor(terrain, meta, sky) {
    this.terrain = terrain;
    // ---- resample the path
    const path = meta.river;
    const rows = [];
    let s0 = 0, next = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      for (; next <= s0 + len; next += STEP) {
        const t = (next - s0) / len;
        rows.push({ x: a[0] + dx * t, z: a[1] + dz * t, hw: a[2] + (b[2] - a[2]) * t, tx: dx / len, tz: dz / len, s: next });
      }
      s0 += len;
    }
    // ---- water level: bed + depth, never rising downstream; stop at the brink
    let level = Infinity, end = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const bed = terrain.heightAt(rows[i].x, rows[i].z);
      if (level < Infinity && bed < level - DEPTH - 3.0) { end = i; break; }   // the ground falls away: the brink
      level = Math.min(level, bed + DEPTH);
      rows[i].y = level;
      if (bed < 0.3) { end = i; break; }
    }
    this.rows = rows.slice(0, end);
    const R = this.rows, n = R.length;
    // ease the surface so steps in the bed read as glides
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < n - 1; i++) R[i].y = Math.min(R[i].y, (R[i - 1].y + R[i].y * 2 + R[i + 1].y) / 4 + 0.02);
    for (let i = 0; i < n; i++) {
      const a = R[Math.max(i - 2, 0)], b = R[Math.min(i + 2, n - 1)];
      R[i].slope = Math.max(0, (a.y - b.y) / Math.max(b.s - a.s, 1e-3));
    }

    // ---- ribbon
    // The carved valley widens at bends. Trace each bank independently
    // until the water meets land, then tuck the outer edge into the bed.
    const AC = 11;
    const bankWidth = (r, side) => {
      const w = r.hw * 1.12;
      let best = w, clearance = Infinity;
      for (let step = 0; step <= 10; ++step) {
        const width = w * (1 + step * 0.10);
        const depth = r.y - terrain.heightAt(r.x - r.tz * width * side, r.z + r.tx * width * side);
        if (depth < clearance) { clearance = depth; best = width; }
        if (depth < -0.08) break;
      }
      return best;
    };
    const pos = new Float32Array(n * AC * 3), flow = new Float32Array(n * AC * 4), dir = new Float32Array(n * AC * 2);
    for (let i = 0; i < n; i++) {
      const r = R[i], left = bankWidth(r, -1), right = bankWidth(r, 1);
      for (let j = 0; j < AC; j++) {
        const u = (j / (AC - 1)) * 2 - 1, k = i * AC + j;
        const w = u < 0 ? left : right;
        const x = r.x - r.tz * u * w, z = r.z + r.tx * u * w;
        const edge = j === 0 || j === AC - 1;
        pos[k * 3] = x;
        pos[k * 3 + 1] = edge ? Math.min(r.y, terrain.heightAt(x, z) - 0.08) : r.y;
        pos[k * 3 + 2] = z;
        flow[k * 4] = u; flow[k * 4 + 1] = r.s; flow[k * 4 + 2] = r.slope; flow[k * 4 + 3] = w;
        dir[k * 2] = r.tx; dir[k * 2 + 1] = r.tz;
      }
    }
    const idx = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < AC - 1; j++) {
      const a = i * AC + j, b = a + 1, c = a + AC, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 4));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 2));
    g.setIndex(idx);
    const ripple = makeWaveNormalTexture();
    const uniforms = {
      ...shared(...SKY_UNIFORMS, 'uTime', 'uHeightTex', 'uLightTex', 'uWorld', 'uNoiseTex', 'uWakeTex', 'uWake', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
      uRipple: { value: ripple },
      uBrink: { value: R[n - 1].s },
      uRiverExposure: { value: 1 },
      uCloudTex: sky.cloudTex,
      uCloudOn: sky.cloudOn,
    };
    this.material = new THREE.ShaderMaterial({ uniforms, vertexShader: RIVER_VERT, fragmentShader: RIVER_FRAG, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.group = new THREE.Group();
    this.group.add(this.mesh);

    // ---- waterfall: a ballistic sheet from the brink to whatever it lands on
    const last = R[n - 1];
    const V0 = 5.0, G = 9.8;
    const top = new THREE.Vector3(last.x + last.tx * 1.0, last.y - 0.1, last.z + last.tz * 1.0);
    let T = 0;
    for (let t = 0; t < 12; t += 0.02) {
      const x = top.x + last.tx * V0 * t, z = top.z + last.tz * V0 * t, y = top.y - 0.5 * G * t * t;
      T = t;
      if (t > 0.3 && y < Math.max(terrain.heightAt(x, z), 0) + 0.2) break;
    }
    this.fall = {
      top, dir: new THREE.Vector2(last.tx, last.tz), T, hw: last.hw,
      base: new THREE.Vector3(top.x + last.tx * V0 * T, Math.max(top.y - 0.5 * G * T * T, 0), top.z + last.tz * V0 * T),
      height: 0.5 * G * T * T,
    };
    // Keep base as the surveyed bank anchor. The fast channels clear that
    // gravel lip and enter the deeper pool four metres downstream.
    const impact = this.fall.impact = new THREE.Vector3(
      this.fall.base.x + last.tx * 4, 0, this.fall.base.z + last.tz * 4);
    // Channels meet at the exact edge of the river grid. Each has its own
    // launch velocity, lateral spread and bowed section down to the pool.
    // [bank limits, landing centre, half-width, throw relative to impact]
    const jets = [
      [-1, -0.70, -9.1, 1.28, -0.5],
      [-0.70, -0.23, -5.5, 2.87, 0.74],
      [-0.23, 0.40, -0.7, 3.91, -0.59],
      [0.40, 0.82, 4.7, 2.44, 0.87],
      [0.82, 1, 8.1, 0.88, -1.51],
    ];
    // Keep the centre of the fall connected. Only the banks break into
    // independent jets. The forward throw matters from the side of the pool.
    const lobes = [
      [[0, 4, -0.56], [4, 11, 0.32], [11, 14, 0.83]],
      [[0, 2, -0.26], [2, 14, 0]],
      [[0, 14, 0]],
      [[0, 11, 0], [11, 14, 0.68]],
      [[0, 6, 1.35], [6, 11, 0.33], [11, 14, -0.12]],
    ];
    // Shorter intervals near the pool resolve the acceleration of the fall.
    const FR = 152;
    const fpos = [], fa = [], fidx = [], banks = [], filaments = [];
    const flight = Math.sqrt(2 * (last.y + 1.15) / G);
    const reach = Math.hypot(impact.x - last.x, impact.z - last.z);
    for (const [L, [left, right, center, width, offset]] of jets.entries()) {
      for (const [start, end, throwDelta] of lobes[L]) {
        const FA = end - start + 1;
        const id = L * 7.1 + start * 1.37;
        const fine = end - start <= 3 || L === 4;
        const curtain = end - start >= 11;
        const part = (fine ? 0.72 : 0.83) + 0.085 * (0.5 + 0.5 * Math.sin(4.31 * id));
        const half = width * (end - start) / 14;
        const base0 = fpos.length / 3;
        for (let i = 0; i <= FR; i++) {
          const k = i <= 40 ? i / 64 : 0.625 + 0.375 * (i - 40) / (FR - 40);
          const t = k * flight;
          const opening = THREE.MathUtils.smoothstep(k, part, fine ? 0.969 : 0.995);
          // Retain a continuous upstream lip, then separate the flow at the
          // two rock teeth. The thicker central channel spreads again at impact.
          const split = Math.sin(Math.PI * k ** 0.67) * Math.min(1, k / 0.115);
          const pinch = split * [0.12, 0.39, 0.33, 0.31, 0.19][L];
          // Fan out across the cliff, then gather at the surveyed breakers.
          // A shared lateral scale keeps the interior seams coincident.
          const fan = THREE.MathUtils.smoothstep(k, 0.065, 0.57) * (1 - THREE.MathUtils.smoothstep(k, 0.66, 0.965));
          const drift = split * (0.11 + 0.075 * L) * Math.sin(4.9 * k + 2.2 * L);
          for (let j = 0; j < FA; j++) {
            const q = j / (FA - 1) * 2 - 1;
            const across = (start + j) / 14;
            const u = across * 2 - 1;
            const bank = (left + (right - left) * across) * last.hw * 1.12;
            const spread = center + u * width;
            let lane = bank + (spread - bank) * k - pinch * u + drift - opening * half * q * (fine ? 0.29 : 0.07);
            const fold = 0.96 - u * u + 0.15 * Math.sin(8 * u + L);
            const fluting = 0.12 * Math.sin(11 * u + 3 * L + k * 4) + 0.09 * Math.cos(5 * u - L);
            const lobe = throwDelta + Math.min(1.15, half * 0.78) * (0.64 - q*q + 0.38 * q);
            let distance = k * (reach + offset + THREE.MathUtils.lerp(width * (fold * 0.49 + fluting), lobe, opening));
            // A continuous, folded curtain below the rock teeth. Both sides
            // of each central seam use the same bank coordinate and drift.
            const joined = curtain ? THREE.MathUtils.smoothstep(k, 0.54, 0.715) : 0;
            if (curtain) {
              // The bank-side fold turns back under the middle jet. Leave
              // the two outermost lobes free to break away from that fold.
              const depth = 1.24 - 0.057 * bank * bank + 0.48 * Math.sin(bank * 2.87 + 0.8)
                + 0.22 * Math.sin(5.35 * bank + 2.1) - 1.06 * THREE.MathUtils.smoothstep(bank, 2.35, 3.33);
              lane = THREE.MathUtils.lerp(lane, 2.17 * bank - 0.04, joined);
              distance = THREE.MathUtils.lerp(distance, k * (reach + depth), joined);
            }
            // The bank threads curl under the existing outboard breaker.
            // Give the outer span a bowed section even when seen edge-on.
            if (L === 4 && start >= 6) {
              const tuck = opening * THREE.MathUtils.smoothstep(k, 0.86, 0.995);
              lane -= tuck * (start === 11 ? 0.40 : 0.18);
              distance += tuck * (start === 11 ? 0.48 : 0.57) + opening * 0.17 * (1 - q*q);
            }
            // Bow the broad folds towards the pool as the thin outer streams
            // pull clear of the cliff. Preserve the surveyed lip and landings.
            const arch = THREE.MathUtils.smoothstep(k, 0.21, 0.71)
              * (1 - THREE.MathUtils.smoothstep(k, 0.76, 0.995));
            const shoulder = Math.sin(1.73 * bank - k * 4.25) + 0.42 * Math.sin(3.85 * bank + 6.4 * k);
            distance += arch * (0.89 * shoulder - 0.096 * bank * bank + 0.46);
            lane *= 1 + 0.31 * fan + 0.08 * arch;
            fpos.push(last.x + last.tx * distance - last.tz * lane,
              last.y - 0.5 * G * t * t, last.z + last.tz * distance + last.tx * lane);
            fa.push(u, t, k, L);
            banks.push(bank);
            // Signed blend: negative joins the curtain, positive peels a jet.
            filaments.push(q, curtain ? -joined : opening, id, half);
          }
        }
        for (let i = 0; i < FR; i++) for (let j = 0; j < FA - 1; j++) {
          const a = base0 + i * FA + j, b = a + 1, c = a + FA, d = c + 1;
          fidx.push(a, b, c, b, d, c);
        }
        // Fold the free jets into a rounded section. Keep the original rim
        // vertices so both faces share their displacement all the way down.
        if (!curtain) {
          const rowAt = i => Array.from({ length: FA }, (_, j) => base0 + i * FA + j);
          let previous = rowAt(40);
          for (let i = 41; i <= FR; i++) {
            const row = rowAt(i);
            const a = 3 * row[0], b = 3 * row[FA - 1];
            const dx = fpos[b] - fpos[a], dz = fpos[b + 2] - fpos[a + 2];
            const span = Math.hypot(dx, dz);
            const k = fa[4 * row[0] + 2];
            const swell = THREE.MathUtils.smoothstep(k, .625, .745);
            const depth = swell * Math.min(.53, .18 + .46 * half) / Math.max(.01, span);
            for (let j = 1; j < FA - 1; j++) {
              const v = row[j], q = filaments[v * 4];
              const bow = depth * Math.sqrt(1 - q * q);
              row[j] = fpos.length / 3;
              fpos.push(fpos[3*v] - dz * bow, fpos[3*v + 1], fpos[3*v + 2] + dx * bow);
              banks.push(banks[v]);
              for (let c = v * 4; c < v * 4 + 4; c++) {
                fa.push(fa[c]);
                filaments.push(filaments[c]);
              }
            }
            for (let j = 1; j < FA; j++) {
              fidx.push(previous[j - 1], row[j - 1], previous[j], previous[j], row[j - 1], row[j]);
            }
            previous = row;
          }
        }
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fpos), 3));
    fg.setAttribute('aFall', new THREE.BufferAttribute(new Float32Array(fa), 4));
    fg.setAttribute('aBank', new THREE.Float32BufferAttribute(banks, 1));
    fg.setAttribute('aFilament', new THREE.Float32BufferAttribute(filaments, 4));
    fg.setIndex(fidx);
    this.fallMat = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uLightTex', 'uWorld'),
        uFlowDir: { value: this.fall.dir }, uFallExposure: { value: 1 } },
      vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, side: THREE.DoubleSide,
    });
    this.fallMesh = new THREE.Mesh(fg, this.fallMat);
    this.fallMesh.frustumCulled = false;
    this.fallMesh.renderOrder = 13;
    this.group.add(this.fallMesh);

    this._buildGrid();
    this.acc = [0, 0, 0];
  }

  /** Coarse grid of water levels so particles and the flight model can ask "is there river here?". */
  _buildGrid() {
    const R = this.rows, C = (this.gc = 2.5);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of R) { x0 = Math.min(x0, r.x - 12); x1 = Math.max(x1, r.x + 12); z0 = Math.min(z0, r.z - 12); z1 = Math.max(z1, r.z + 12); }
    this.gx0 = x0; this.gz0 = z0;
    const W = (this.gw = Math.ceil((x1 - x0) / C)), H = (this.gh = Math.ceil((z1 - z0) / C));
    const g = (this.grid = new Float32Array(W * H).fill(-Infinity));
    for (const r of R) {
      const rad = r.hw * 1.05, k = Math.ceil(rad / C);
      const cx = Math.floor((r.x - x0) / C), cz = Math.floor((r.z - z0) / C);
      for (let dz = -k; dz <= k; dz++) for (let dx = -k; dx <= k; dx++) {
        const ix = cx + dx, iz = cz + dz;
        if (ix < 0 || iz < 0 || ix >= W || iz >= H) continue;
        const px = x0 + (ix + 0.5) * C - r.x, pz = z0 + (iz + 0.5) * C - r.z;
        if (px * px + pz * pz > rad * rad) continue;
        g[iz * W + ix] = Math.max(g[iz * W + ix], r.y);
      }
    }
  }

  /** Water surface height at xz, or -Infinity away from the river. */
  levelAt(x, z) {
    const ix = Math.floor((x - this.gx0) / this.gc), iz = Math.floor((z - this.gz0) / this.gc);
    if (ix < 0 || iz < 0 || ix >= this.gw || iz >= this.gh) return -Infinity;
    return this.grid[iz * this.gw + ix];
  }

  /** Mist: hanging at the foot of the fall and peeling off the sheet on the way down. */
  update(dt, sprites, camPos, sun) {
    const f = this.fall;
    const d = camPos.distanceTo(f.base);
    this.near = Math.max(0, 1 - d / 420);
    if (d > 900) return;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const spawn = (i, rate) => { this.acc[i] += rate * dt; const n = this.acc[i] | 0; this.acc[i] -= n; return n; };
    for (let i = spawn(0, 22); i > 0; i--) {
      const a = Math.random() * 6.283, r = Math.random() * f.hw * 1.6;
      sprites.spawn(f.impact.x + Math.cos(a) * r, f.impact.y + rnd(0.5, 4), f.impact.z + Math.sin(a) * r,
        Math.cos(a) * rnd(1, 5) + f.dir.x * 2, rnd(1.5, 6), Math.sin(a) * rnd(1, 5) + f.dir.y * 2, {
          type: SPR_PUFF, r: 0.82 * sun[0], g: 0.88 * sun[1], b: 0.94 * sun[2], alpha: rnd(0.07, 0.16), size: rnd(4, 8), grow: rnd(14, 24), life: rnd(4, 8), drag: 0.9, grav: -0.25, add: 0.15,
        });
    }
    for (let i = spawn(1, 16); i > 0; i--) {
      const t = rnd(0.35, 1) * f.T, u = rnd(-1, 1);
      const travel = (f.T * 5 + 4) * t / f.T;
      const x = f.top.x + f.dir.x * travel - f.dir.y * u * f.hw, z = f.top.z + f.dir.y * travel + f.dir.x * u * f.hw, y = f.top.y - 4.9 * t * t;
      sprites.spawn(x, y, z, f.dir.x * 4 + rnd(-1.5, 1.5), -9.8 * t * 0.35, f.dir.y * 4 + rnd(-1.5, 1.5), {
        type: SPR_PUFF, r: 0.85 * sun[0], g: 0.90 * sun[1], b: 0.95 * sun[2], alpha: rnd(0.08, 0.18), size: rnd(1.5, 3.5), grow: rnd(6, 11), life: rnd(2, 4), drag: 1.2, grav: 1.5, add: 0.15,
      });
    }
  }
}

// =========================================================================================
const RIVER_VERT = /* glsl */`
precision highp float;
attribute vec4 aFlow;   // across (-1..1), arc length, slope, half width
attribute vec2 aDir;
varying vec3 vWorld;
varying vec4 vFlow;
varying vec2 vDir;
uniform vec3 uCamPos;
void main(){
  vFlow = aFlow; vDir = aDir;
  // far away the terrain mesh is too coarse to hold a channel: float the ribbon up over it
  vec3 p = position;
  p.y += clamp((distance(p, uCamPos) - 110.0) * 0.006, 0.0, 5.0);
  // ...and draw it in a little, so the floating ribbon does not look wider than its bed
  p.xz -= vec2(-aDir.y, aDir.x) * aFlow.x * aFlow.w * 0.25 * smoothstep(110.0, 400.0, distance(position, uCamPos));
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const RIVER_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec4 vFlow;
varying vec2 vDir;
uniform float uTime;
uniform sampler2D uRipple;
uniform float uBrink;
uniform float uRiverExposure;
uniform sampler2D uWakeTex;
uniform vec4 uWake;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
${CLOUD_LOOKUP}
${TERRAIN_LOOKUP}
${SHADOW}
void main(){
  vec3 P = vWorld;
  float bed = terrainH(P.xz);
  float depth = P.y - bed;
  float camD = distance(P, uCamPos);
  if (depth < -0.02 && camD < 110.0) discard;
  depth = max(depth, 0.0);
  float u = vFlow.x, s = vFlow.y, slope = vFlow.z, w = vFlow.w;
  vec3 V = normalize(uCamPos - P);
  // the current is quicker mid-stream and on the steeps
  // Advect a shared phase. Multiplying elapsed time by the local slope
  // makes ripples shear into subpixel lines after a long session.
  float speed = 2.2;
  vec2 f = vec2(u * w, s - abs(u) * 0.41 + 0.16 * sin(0.64 * s + u * 4.3));
  vec4 r1 = texture(uRipple, f / vec2(6.0, 11.0) + vec2(0.0, -uTime * speed / 11.0));
  vec4 r2 = texture(uRipple, f / vec2(2.6, 4.6) + vec2(0.37, -uTime * speed * 1.3 / 4.6));
  vec2 rip = (r1.xy - 0.5) * 0.7 + (r2.xy - 0.5) * 0.5;
  vec2 across = vec2(-vDir.y, vDir.x);
  vec2 nxz = (across * rip.x + vDir * rip.y) * (0.28 + 1.4 * slope);
  vec3 N = normalize(vec3(nxz.x, 1.0, nxz.y));

  vec4 light = texture(uLightTex, worldUV(P.xz));
  float sun = light.r * cloudShadow(P.xz, uTime) * riderShadow(P);
  // A sunlit gravel bed grades into jade riffles and blue sheltered runs.
  vec4 nz = ntex((P.xz + N.xz * 0.6) * 8.0);
  vec3 bedCol = mix(vec3(0.17, 0.21, 0.18), vec3(0.46, 0.43, 0.29), smoothstep(0.31, 0.66, nz.r));
  vec3 lightIn = uSunColor * (0.06 + 0.27 * sun) + uAmbSky * 0.62;
  // Broad shoals and sheltered channels remain anchored to the riverbed.
  // A much thinner moving layer crosses their boundaries along the current.
  float slowWater = ntex(vec2(f.x * 3.2, (f.y - 0.51 * uTime) * 2.1)).g;
  float run = depth + (nz.b - 0.5) * 0.29 + (slowWater - 0.5) * 0.30 - 0.21 * abs(u);
  vec3 current = mix(vec3(0.071, 0.51, 0.356), vec3(0.03, 0.325, 0.331), smoothstep(0.30, 0.365, run));
  current = mix(current, vec3(0.013, 0.125, 0.276), smoothstep(0.511, 0.585, run));
  float caustic = 1.0 - smoothstep(0.02, 0.14, abs(r1.z - r2.w));
  vec3 body = mix(bedCol, current, 1.0 - exp(-depth * 6.0)) * lightIn;
  vec2 bedUV = P.xz + N.xz * 0.42;
  vec2 pebbles = ntex(bedUV * 54.0).ga;
  float pebble = smoothstep(0.32, 0.68, pebbles.x) * smoothstep(0.28, 0.56, pebbles.y);
  body *= 0.91 + 0.31 * pebble;
  body += current * lightIn * (0.23 * caustic * (1.0 - smoothstep(21.0, 82.0, camD)));
  float F = 0.02 + 0.98 * pow(1.0 - saturate(dot(N, V)), 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(R);
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  // toward the banks the water mirrors the grass leaning over it rather than the sky
  float bankRefl = smoothstep(0.35, 1.0, abs(u)) * (0.45 + 0.4 * (1.0 - saturate(dot(V, vec3(0.0, 1.0, 0.0)))));
  sky = mix(sky * mix(0.72, 1.0, light.g), vec3(0.10, 0.19, 0.045) * (uSunColor * 0.3 * sun + uAmbSky * 0.6), bankRefl);
  vec3 H = normalize(uSunDir + V);
  float spec = smoothstep(0.995, 0.999, dot(N, H)) * (0.44 + 1.65 * smoothstep(0.59, 0.66, r1.a)) * sun;
  // from afar a stream is a thread of dulled sky, not a mirror
  float farK = smoothstep(90.0, 320.0, camD);
  sky = mix(sky, sky * vec3(0.50, 0.60, 0.74), farK);
  vec3 col = mix(body, sky, F * mix(1.0, 0.85, farK)) + uSunColor * spec * 0.35 * (1.0 - farK);

  // white water: riffles on the steeps, a seam along each bank, the churn of our own wake
  float streak = ntex(vec2(f.x * 32.0, (f.y - uTime * speed) * 12.0)).b * 0.62
               + ntex(vec2(f.x * 70.0, (f.y - uTime * 2.9) * 29.0)).a * 0.38;
  float rapids = smoothstep(0.06, 0.34, slope);
  float foam = smoothstep(0.78 - 0.17 * rapids, 0.84 - 0.17 * rapids, streak) * 0.91;
  // Short bright strokes on the downstream edge of each ripple.
  float tips = smoothstep(0.631, 0.703, r2.b) * smoothstep(0.60, 0.68, r1.a);
  foam = max(foam, tips * (0.41 + 0.34 * rapids) * (1.0 - smoothstep(26.0, 66.0, camD)));
  float bank = (1.0 - smoothstep(0.009, 0.114, depth)) * smoothstep(0.51, 0.71, streak + 0.073 * rapids);
  foam = max(foam, bank * 0.56 * (1.0 - smoothstep(74.0, 136.0, camD)));
  float brink = smoothstep(uBrink - 6.4, uBrink, s);
  foam = max(foam, brink * smoothstep(0.43, 0.64, streak));
  vec3 brinkGlass = vec3(0.069, 0.33, 0.39) * (uSunColor * (0.06 + 0.20 * sun) + uAmbSky * 0.80);
  col = mix(col, brinkGlass, 0.92 * brink);
  vec2 wuv = (P.xz - uWake.xy) * uWake.z + 0.5;
  if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0){
    vec4 wk = texture(uWakeTex, wuv);
    // same slow ageing as on the sea: churn, then lace, then flecks
    float ageN = clamp(-log(max(wk.a, 1e-4)) / 3.3, 0.0, 1.0);
    float cut = 0.24 + 0.62 * sqrt(ageN);
    foam = max(foam, smoothstep(cut, cut + 0.16, streak) * (1.0 - smoothstep(0.80, 1.0, ageN)) * step(0.003, wk.a));
  }
  vec3 foamCol = vec3(0.67, 0.81, 0.86) * (uSunColor * 0.18 * (0.25 + 0.75 * sun) + uAmbSky * 0.68);
  col = mix(col, foamCol, saturate(foam));
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, 0.68 + 0.32 * uRiverExposure) * uRiverExposure;
  col = applyAtmosphere(col, P);
  gl_FragColor = vec4(col, 1.0);
}
`;

const FALL_VERT = /* glsl */`
precision highp float;
attribute vec4 aFall;
attribute float aBank;
attribute vec4 aFilament;
varying float vBank;
varying vec3 vFilament;
varying vec4 vFall;
varying vec3 vWorld;
uniform vec2 uFlowDir;
uniform float uTime;
void main(){
  vFall = aFall;
  vBank = aBank;
  float phase = (aFall.y - uTime) * 5.6 + aFall.w * 3.7;
  vec2 swirl = vec2(sin(phase + 2.4 * aFall.x), cos(phase * 1.36 + aFall.x));
  vWorld = position;
  vWorld.xz += (swirl.x * uFlowDir + swirl.y * vec2(-uFlowDir.y, uFlowDir.x)) * (aFall.z * 0.34);
  // The two edges of a jet contract out of phase as it breaks up. Keep
  // the surveyed lip fixed, and taper the displacement under the spray.
  float ripple = sin(phase * 1.7 + 5.3 * aFall.x + 1.9 * aFall.w)
               + 0.55 * cos(phase * 2.75 - 3.9 * aFall.x + 5.0 * aFall.z);
  float broken = smoothstep(0.38, 0.92, aFall.z) * (1.0 - smoothstep(0.98, 1.0, aFall.z));
  vWorld.xz += vec2(-uFlowDir.y, uFlowDir.x) * ripple * broken * (0.07 + 0.22 * abs(aFall.x));
  // Keep both copies of every seam coincident until they separate. Moving
  // bulges and constrictions follow the same time of flight as the foam.
  // Only the narrowest filament curls into the outer breaker.
  float tip = (1.0 - smoothstep(0.18, 0.30, aFilament.w)) * (1.0 - smoothstep(-0.17, 2.15, position.y));
  vFilament = vec3(aFilament.xy, tip);
  float q = aFilament.x, part = abs(aFilament.y), seed = aFilament.z;
  float parcel = (aFall.y - uTime) * 17.6 + seed;
  float bend = sin(parcel) * 0.21 + sin(2.27 * parcel + 0.7 * seed) * 0.104;
  float neck = sin(parcel * 1.43 + 1.4) * 0.28 + cos(2.6 * parcel) * 0.16;
  vec2 across = vec2(-uFlowDir.y, uFlowDir.x);
  if (aFilament.y < 0.0) {
    float slide = (aFall.y - uTime) * 13.0 + aBank * 2.2;
    vec2 fold = uFlowDir * (0.4 * sin(slide) + 0.17 * cos(slide * 1.84 + aBank))
              + across * (0.17 * cos(slide + 1.1) + 0.08 * sin(slide * 2.18));
    vWorld.xz = mix(vWorld.xz, position.xz + fold, part);
  } else {
    // Accelerating frills on the exposed banks. Let the edge neck down
    // before it curls into the breaker. No motion at the split or impact.
    float taper = part * (1.0 - smoothstep(.37, .71, aFilament.w))
      * smoothstep(.8, 3.1, position.y);
    float lash = sin(1.41 * parcel + 1.17) + .44 * sin(2.1 * parcel + .43 * seed);
    vWorld.xz += taper * ((.18 * lash + .21 * q * sin(parcel)) * uFlowDir
                      + (.11 * sin(parcel * 1.4) + .25 * q * aFilament.w * lash) * across);
    vWorld.xz += part * (uFlowDir * (bend + q * min(0.48, 0.73 * aFilament.w) * (0.75 + 1.6 * neck))
                      + across * (q * aFilament.w * neck * 0.79 + 0.10 * sin(1.7 * parcel)));
  }
  vWorld.xz += tip * (uFlowDir * (0.31 - 0.10 * q) - across * (0.19 + q * 0.05));
  // The far river grid rises and narrows with terrain LOD. Match its lip.
  float d = distance(position, cameraPosition);
  float join = 1.0 - smoothstep(0.0, 0.35, aFall.z);
  vWorld.y += clamp((d - 110.0) * 0.006, 0.0, 5.0) * join;
  vWorld.xz -= vec2(-uFlowDir.y, uFlowDir.x) * aBank * 0.25 * smoothstep(110.0, 400.0, d) * join;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const FALL_FRAG = /* glsl */`
precision highp float;
varying float vBank;
varying vec3 vFilament;
varying vec4 vFall;
varying vec3 vWorld;
uniform float uTime;
uniform sampler2D uLightTex;
uniform float uFallExposure;
uniform vec4 uWorld;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  float u = vFall.x, t = vFall.y, k = clamp(vFall.z, 0.0, 1.0), seed = vFall.w;
  // Time of flight keeps streaks attached to accelerating parcels of water.
  float travel = t - uTime;
  vec2 uv = vec2(u * 38.0 + seed * 88.0, travel * 128.0);
  float mass = ntex(uv).g;
  float thread = ntex(uv * vec2(3.4, 1.9) + mass * 5.0).a;
  vec2 ribbons = ntex(uv * vec2(7.2, 2.1) + vec2(thread * 4.0, mass * 2.0)).br;
  vec2 strands = ntex(uv * vec2(13.6, 0.73) + vec2(6.0 * ribbons.x, 0.0)).ga;
  float flow = mass * 0.47 + thread * 0.29 + ribbons.x * 0.14 + strands.x * 0.10;
  float torn = smoothstep(0.04, 0.65, k);
  float edge = abs(u) + torn * (0.055 + 0.68 * (0.48 - flow) + 0.23 * (ribbons.y - 0.5));
  // Long streaks stretch to several metres at the foot of the drop.
  // Cross them with short, travelling pockets of entrained air. Use
  // separate flight-time scales instead of scaling time by height.
  float detail = 1.0 - smoothstep(38.0, 132.0, distance(cameraPosition, vWorld));
  float breakup = smoothstep(0.45, 0.94, k) * detail;
  vec2 folds = ntex(vec2(uv.x * 3.85 + thread * 29.0, travel * 654.0 + mass * 48.0 + u * 14.0)).rg;
  vec2 bubbles = ntex(vec2(uv.x * 9.7, travel * 1176.0) + folds.yx * vec2(23.0, 37.0)).ba;
  float pockets = 0.48 * folds.x + 0.36 * bubbles.x + 0.16 * ribbons.y;
  float fray = folds.y * 0.61 + bubbles.y * 0.39;
  edge += breakup * (1.12 * (fray - 0.5) + 0.06 * sin(17.0 * u + 10.0 * travel + seed));
  flow += breakup * (0.52 * (pockets - 0.5) + 0.24 * (bubbles.y - 0.5));
  float q = vFilament.x, opening = max(vFilament.y, 0.0);
  float curtain = max(-vFilament.y, 0.0);
  // The interior folds reflect light, but are not free edges.
  float freeEdge = step(0.5, (seed - 2.0) * q);
  edge *= 1.0 - curtain * (1.0 - freeEdge);
  float splitEdge = abs(q) + 0.94 * (fray - 0.46) + 0.33 * (bubbles.x - 0.48);
  // Shed small beads along the exposed margin. Keep the root intact.
  splitEdge += smoothstep(.48, .96, opening) * smoothstep(.65, 2.9, vWorld.y)
             * (.16 + .44 * (folds.r - 0.5) + .67 * (ribbons.r - 0.5));
  edge = max(edge, splitEdge * opening + smoothstep(0.87, 1.0, abs(u)) * opening * (bubbles.g - 0.42));
  // Across the shared fold, aeration follows the exposed bank lip.
  float toe = smoothstep(2.3, 2.8, seed) * smoothstep(0.48, 0.96, q)
            * (1.0 - smoothstep(0.02, 1.42, vWorld.y));
  float roll = max(vFilament.z, toe);
  edge += roll * (0.14 + 0.81 * (fray - 0.49));
  // The post pass treats alpha as outline coverage. Cut torn edges here,
  // keeping a bright thread along the torn margin instead of a black stroke.
  if (mix(abs(u), edge, smoothstep(0.015, 0.18, k)) > 1.0) discard;
  float sun = texture(uLightTex, vWorld.xz * uWorld.y + 0.5).r;
  vec3 light = uSunColor * (0.08 + 0.19 * sun) + uAmbSky * 0.67;
  float crest = smoothstep(0.485, 0.528, flow + abs(u) * 0.047 + torn * 0.021);
  float glint = smoothstep(0.67, 0.78, ribbons.y + thread * 0.15);
  // A deeper, translucent apron under the bright falling threads leaves the
  // white rim to the actual upward spray where it intersects the surface.
  float apron = smoothstep(0.948, 0.996, k + 0.012 * (mass - 0.5));
  vec3 core = mix(vec3(0.021, 0.133, 0.25), vec3(0.043, 0.286, 0.354), smoothstep(0.37, 0.435, flow));
  vec3 veil = mix(core, vec3(0.165, 0.492, 0.67), crest);
  float margin = smoothstep(0.90, 0.99, edge);
  float streak = smoothstep(0.66, 0.75, strands.x * 0.74 + strands.y * 0.26);
  float white = smoothstep(0.60, 0.674, flow + 0.069 * glint + 0.062 * margin - 0.061 * apron);
  white = max(white, streak * (0.74 + 0.18 * thread));
  white = max(white, margin * torn * (0.48 + glint * 0.51));
  float aerated = smoothstep(0.56, 0.675, pockets + 0.08 * apron + 0.045 * margin);
  float shortStreak = smoothstep(0.34, 0.69, 0.62 * folds.x + 0.38 * bubbles.y);
  white = mix(white, max(white * (0.17 + 0.80 * shortStreak), aerated * 0.78), breakup);
  white = mix(white, white * 0.64 + 0.28 * smoothstep(0.46, 0.68, pockets), opening);
  veil = mix(veil, mix(vec3(0.019, 0.118, 0.198), vec3(0.10, 0.51, 0.52), smoothstep(0.26, 0.66, pockets)), breakup * 0.36);
  float shelf = smoothstep(0.932, 0.941, k + (folds.g - 0.5) * 0.064 + (mass - 0.5) * 0.068);
  veil = mix(veil, vec3(0.014, 0.128, 0.264), shelf * (0.45 + 0.30 * apron));
  white *= 1.0 - 0.53 * shelf * (1.0 - streak);
  // Break long reflections into overlapping patches of light above the
  // darker curtain. Keep the pale rim of each pocket moving with the fall.
  float sheet = smoothstep(0.455, 0.517, 0.62 * mass + 0.38 * folds.y);
  float fleck = smoothstep(0.615, 0.654, pockets + 0.038 * margin);
  vec3 scatter = mix(vec3(0.04, 0.265, 0.41), vec3(0.235, 0.576, 0.76), sheet);
  scatter = mix(scatter, vec3(0.022, 0.158, 0.274), shelf * 0.66);
  // Broad, lit folds give way to a cooler face just above the pool.
  // Modulate the boundary with the same travelling pockets as the spray.
  float height = vWorld.y + 6.4 * (mass - 0.5) + 4.3 * (folds.x - 0.5) + 0.68 * sin(seed * 2.1 + u);
  float turning = smoothstep(6.1, 7.2, height) * (1.0 - smoothstep(10.8, 16.0, height));
  vec3 foldLight = mix(vec3(0.103, 0.43, 0.62), vec3(0.31, 0.68, 0.79), sheet);
  scatter = mix(scatter, foldLight, turning * 0.88);
  scatter = mix(scatter, vec3(0.012, 0.16, 0.31), (1.0 - smoothstep(4.7, 7.1, height)) * (0.73 - 0.27 * sheet));
  // Keep broad blue folds readable beyond the range of the individual bubbles.
  // Their boundaries travel with the water, including across joined seams.
  float layer = smoothstep(0.15, 0.64, k) * (1.0 - detail);
  vec2 wash = ntex(vec2(vBank * 11.0 + 4.5 * mass, travel * 97.0)).rg;
  float plane = smoothstep(0.42, 0.54, wash.r * 0.77 + 0.23 * mass);
  vec3 blue = mix(vec3(0.028, 0.195, 0.37), vec3(0.125, 0.465, 0.685), plane);
  blue = mix(blue, scatter, 0.29 + 0.66 * (1.0 - smoothstep(8.0, 19.0, height)));
  veil = mix(veil, blue, layer * 0.89);
  white *= 1.0 - layer * (0.24 + 0.65 * (1.0 - smoothstep(0.38, 0.58, wash.g))) * (1.0 - margin);
  veil = mix(veil, scatter, breakup * (0.63 + 0.26 * curtain));
  white *= 1.0 - 0.42 * breakup * (1.0 - margin) * (1.0 - smoothstep(6.1, 11.0, height));
  white = max(white, fleck * breakup * (1.0 - 0.28 * apron));
  // Thin banks catch light through the broken margins.
  white = max(white, opening * smoothstep(0.475, 0.61, pockets) * (0.36 + 0.45 * margin));
  // Alternating light and shade along the cross-section. Vary the broken
  // edge of each pale patch in flight time so it turns with the water.
  float caul = sin(vBank * 1.73 - 4.25 * k + 0.53 + 1.4 * (mass - 0.5));
  float cap = 0.62 * wash.g + 0.25 * folds.x + 0.13 * ribbons.y;
  float bandLight = smoothstep(0.43, 0.50, cap + 0.059 * caul + 0.024 * plane);
  float cloud = 1.0 - smoothstep(0.020, 0.060, abs(cap - 0.541 + 0.036 * caul));
  float tail = smoothstep(0.33, 0.66, k) * (1.0 - smoothstep(0.96, 0.998, k));
  float body = smoothstep(4.5, 9.7, height + 2.6 * (cap - 0.50));
  vec3 lee = mix(vec3(0.012, 0.105, 0.232), vec3(0.027, 0.212, 0.349), body);
  vec3 face = mix(vec3(0.037, 0.265, 0.391), vec3(0.17, 0.565, 0.714), body);
  vec3 fold = mix(lee, face, bandLight) + cloud * vec3(0.043, 0.084, 0.091);
  veil = mix(veil, fold, tail * (0.55 + 0.16 * turning));
  white = max(white, tail * body * smoothstep(0.608, 0.66, cap + 0.040 * caul)
      * (0.50 + 0.40 * bandLight) * smoothstep(0.31, 0.66, thread));
  // Stagger the pale patches at contact along the advected air pockets.
  veil = mix(veil, vec3(0.135, 0.51, 0.65), roll);
  white = max(white, smoothstep(0.16, 0.65, roll + 1.65 * (pockets - 0.46)) * smoothstep(0.06, 0.78, roll));
  vec3 col = mix(veil * (1.0 - 0.20 * apron), vec3(0.67, 0.83, 0.88), white) * light;
  float lip = 1.0 - smoothstep(0.0, 0.11, k);
  col = mix(col, vec3(0.069, 0.33, 0.39) * light, lip * (1.0 - 0.55 * white));
  col += uAmbSky * vec3(0.009, 0.048, 0.061) * (1.0 - white);
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 0.78 + 0.22 * min(uFallExposure, 1.0));
  col = applyAtmosphere(col * uFallExposure, vWorld);
  gl_FragColor = vec4(col, 0.0);
}
`;
