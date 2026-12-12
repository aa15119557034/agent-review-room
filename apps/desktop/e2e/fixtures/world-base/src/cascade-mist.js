import * as THREE from 'three';
import { ATMOSPHERE, NOISE, NOISE_TEX } from '../upstream/petalwake/src/shaders/common.js';
import { SKY_UNIFORMS } from '../upstream/petalwake/src/world/sky.js';

// Across the fall, downstream, height, half-width, half-height, and phase.
const PLUMES = [
  [-4.8, 2.7, 1.6, 4.5, 2.3, 1.1],
  [3.7, 3.1, 1.0, 4.8, 2.5, 2.5],
  [-1.4, 3.6, 2.5, 5.1, 3.2, 3.9],
  [0.8, 5.8, 1.2, 4.8, 2.4, 5.7],
  [-3.1, 1.5, 4.0, 3.2, 3.5, 7.1],
  [2.4, 1.4, 4.5, 3.0, 3.8, 8.4],
];

// Fans rise from each impact, curl over and re-enter the plunge pool.
// Airborne drops share the shader, but use one quad each, not the bent fan grid.
function impactFoam(island) {
  const { impact, dir } = island.river.fall;
  const fans = [], drops = [];
  let seed = 6741;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 539; ++i) {
    const x = (random() - 0.5) * 20;
    const edge = 1 - 0.45 * Math.abs(x / 10);
    if (i < 107) {
      // Each curling fan has a cluster of shorter folds where it hits the pool.
      // Wider tongues at the two main jets, shallow curls between them.
      const pressure = Math.exp(-(((x + 4.7) / 2.1) ** 2)) + Math.exp(-(((x - 2.5) / 3.0) ** 2));
      const radius = i < 50 ? 0.55 + random() * 1.20 * edge + 0.44 * pressure : 0.41 + random() * 0.62;
      const ahead = i < 50 ? (random() - 0.42) * 3.3 : random() * 3.1 + 0.61;
      // Spray loses volume as it spreads downstream. A thinner fan edge
      // leaves open patches of blue between adjacent folds.
      const spread = Math.max(0, ahead - 0.6) / 3.2;
      fans.push(x, ahead, radius * (0.61 + 0.29 * pressure - 0.21 * spread), random() + (i < 50 ? 0 : 1));
    } else {
      drops.push(x, (random() - 0.30) * 3.4, 0.026 + random() ** 2.2 * 0.064, random());
    }
  }
  // The last grids span consecutive sections of a single breaker at close range.
  const firstRoll = fans.length / 4;
  for (const [across, ahead, radius] of [
    [-8.7, 0.5, 0.63], [-6.45, 1.1, 1.24], [-4.7, 1.45, 2.24], [-3.0, 1.73, 1.03],
    [-0.4, 2.95, 0.92], [1.53, 1.92, 1.74], [3.89, 1.25, 2.14], [5.92, 1.12, 0.83],
    [7.86, -0.25, 1.29], [8.28, -1.15, 0.62],
  ]) fans.push(across, ahead, radius, 2 + random());
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uTime', 'uNoiseTex'].map(name => [name, island.U[name]]));
  uniforms.uFlow = { value: dir };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: `
attribute vec4 aJet;
uniform vec2 uFlow;
uniform float uTime;
varying vec3 vWorld;
varying vec2 vSheet;
varying float vSeed;
varying float vRoll;
void main(){
  vec2 lane = aJet.xy;
  float r = aJet.z, seed = fract(aJet.w);
  float phase = 6.283 * seed;
  float h;
  float u = position.x, v = uv.y;
  // Both ends of a joint use the same distance from the fall.
  vRoll = 1.0 - smoothstep(6.5, 14.0, distance(cameraPosition, modelMatrix[3].xyz));
  vSeed = aJet.w;
  vSheet = vec2(u, v);
  if (r > 0.2) {
    float pulse = sin(phase + uTime * (3.4 + seed));
    float fan = (1.0 - u*u) * (0.79 + 0.23 * sin(u * 6.3 + phase - 3.5 * uTime));
    float yaw = 1.19 * sin(phase * 3.0);
    vec2 flight = vec2(sin(yaw), cos(yaw));
    if (aJet.w > 2.0) {
      // A travelling, curling crest with a steep trailing face. Each crest
      // flattens at its ends rather than meeting the pool in a vertical wall.
      float swell = sin(phase + uTime * 3.1 - u * 2.4);
      float curl = sin(3.14159 * v);
      float shoulder = sin(4.9 * u + 1.8 * v + phase - uTime * 3.1);
      float push = 0.5 - 0.5 * cos(phase + uTime * 3.1);
      lane.x += ((1.24 + 0.53 * push) * u + 0.08 * swell + sign(lane.x) * push * curl * 0.71) * r;
      lane.y += r * (1.78 * v - 0.86 - 0.43 * u*u + 0.15 * swell + (0.25 + 0.11 * shoulder) * curl + push * 0.39);
      h = -0.12 + r * curl * (1.0 - u*u) * (0.79 - 0.29 * push + 0.16 * shoulder + 0.12 * pulse + 0.16 * fan);
      if (vRoll > 0.0) {
        // Two pressure maxima drive one lateral crest. The leading edge
        // rolls over the hollow and trails off in the direction of flow.
        float section = float(gl_InstanceID - ${firstRoll}) + 0.5 * (u + 1.0);
        float x = section * (20.0 / ${(fans.length / 4 - firstRoll).toFixed(1)}) - 10.0;
        vec2 jets = (vec2(x) - vec2(-4.7, 2.5)) / vec2(2.1, 3.0);
        float force = dot(exp(-jets * jets), vec2(1.0));
        float wave = 1.93 * x - 3.25 * uTime;
        float eddy = sin(0.87 * x + 2.51 * uTime + 0.53 * sin(wave));
        float tongue = sin(wave + 0.68 * eddy + 2.4 * v);
        float edge = 1.0 - smoothstep(8.0, 10.0, abs(x));
        float span = 0.63 + 0.92 * force + 0.16 * eddy + 0.13 * tongue;
        float front = 1.74 - 0.021 * x*x - 0.088 * x + 0.4 * force + 0.32 * eddy;
        float hook = 1.38 * v - 0.71 + 0.48 * curl + 0.21 * sin(6.283 * (v - 0.32));
        vec2 sheet = vec2(x + 0.17 * curl * eddy, front + hook * span + 0.12 * tongue);
        float rise = curl * (0.86 + 0.22 * cos(3.14 * v) + 0.11 * sin(3.7 * x - uTime * 5.3 + v));
        lane = mix(lane, sheet, vRoll);
        h = mix(h, -0.13 + edge * rise * span, vRoll);
        vSheet.x = mix(u, x / 10.0, vRoll);
      }
    } else if (aJet.w > 1.0) {
      float angle = (v - 0.50) * 3.14;
      float fold = sin(4.7 * u + phase + sin(uTime * 4.6 + phase) + v * 3.1);
      lane += flight * (sin(angle) * 0.62 + 0.13 * pulse + 0.07 * fold) * r;
      lane += vec2(flight.y, -flight.x) * u * r;
      h = -0.13 + r * cos(angle) * (0.65 + 0.14 * pulse + 0.12 * fold) * (1.0 - u * u);
    } else {
      lane += (v * (1.98 + 0.46 * pulse) - 0.59) * r * flight;
      lane += vec2(flight.y, -flight.x) * u * r * (0.61 + 0.38 * v);
      h = -0.23 + 4.0 * v * (1.0 - v) * r * (0.34 + 0.21 * pulse + 0.88 * fan);
    }
    // Keep the higher thrown tongues behind the wave while flattening
    // the little detached fans on the downstream side.
    if (aJet.w < 2.0) {
      float forward = smoothstep(0.15, 2.45, lane.y);
      h = mix(h, (h + 0.16) * (0.84 - 0.53 * forward) - 0.16, vRoll);
    }
  } else {
    float speed = 4.7 + seed * 6.0;
    float age = fract(uTime * (4.9 / speed) + seed * 19.0);
    float t = age * speed / 4.9;
    h = 0.32 + t * (speed - 4.9 * t);
    lane += vec2(sin(phase * 3.0) * 2.6, 1.35 + cos(phase) * 2.25) * t;
    r *= 1.0 - smoothstep(0.81, 1.0, age);
    vSeed = -1.0;
  }
  vec2 offset = vec2(-uFlow.y, uFlow.x) * lane.x + uFlow * lane.y;
  vWorld = (modelMatrix * vec4(offset.x, h, offset.y, 1.0)).xyz;
  vec4 view = viewMatrix * vec4(vWorld, 1.0);
  if (r <= 0.2) view.xy += position.xy * vec2(0.84, 1.13 + 0.61 * seed) * r;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `
varying vec3 vWorld;
varying vec2 vSheet;
varying float vSeed;
varying float vRoll;
uniform float uTime;
uniform vec2 uFlow;
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  float cover, white;
  if (vSeed < 0.0) {
    cover = 1.0 - smoothstep(0.58, 0.98, length(vSheet * vec2(1.0, 2.0) - vec2(0.0, 1.0)));
    white = 0.98;
  } else {
    vec2 uv = vSheet * vec2(114.0, 132.0) + vec2(vSeed * 118.0, -uTime * 61.0);
    if (vSeed > 2.0 && vRoll > 0.0) {
      // Carry the foam over the whole sheet without resetting at joins.
      vec2 stream = vec2(207.0 * vSheet.x - 8.0 * uTime, 147.0 * vSheet.y - 72.0 * uTime);
      uv = mix(uv, stream, vRoll);
    }
    vec2 billow = ntex(uv).rg;
    float cell = billow.x * 0.69 + ntex(uv * 2.24).a * 0.31;
    float lip = vSheet.y + (billow.y - 0.5) * 0.29;
    float rim = 1.0 - smoothstep(0.071, 0.22, abs(lip - 0.46));
    float web = 1.0 - smoothstep(0.0, 0.054, abs(billow.x - billow.y));
    float fringe = smoothstep(0.32, 0.82, abs(vSheet.x)) + smoothstep(0.51, 0.92, vSheet.y);
    if (vSeed > 2.0) {
      // Leave a teal face under the narrow crest. Break the leading edge
      // into small outward streaks before it joins the foam on the pool.
      float hollow = smoothstep(0.52, 0.71, lip);
      float lace = smoothstep(0.70, 0.95, lip);
      float froth = ntex(uv * vec2(4.7, 2.7) + 24.0 * billow).b;
      cover = smoothstep(0.34, 0.44, cell + 0.15 * rim + 0.16 * lace * web - 0.13 * fringe - 0.04 * hollow + (froth - 0.5) * 0.43);
      white = smoothstep(0.49, 0.58, cell + 0.16 * rim + 0.065 * web - 0.055 * fringe - 0.11 * hollow);
      white = max(white, max(lace * web, smoothstep(0.56, 0.64, froth + 0.06 * web - 0.09 * lace)));
      float line = 1.0 - smoothstep(0.036, 0.112, abs(lip - 0.50 + 0.055 * (froth - 0.5)));
      float skin = smoothstep(0.39, 0.48, cell + 0.14 * rim + 0.09 * web - 0.105 * lace + 0.21 * (froth - 0.5));
      float trace = smoothstep(0.53, 0.63, cell + 0.095 * web + 0.11 * rim - 0.085 * hollow);
      cover = mix(cover, max(skin, line), vRoll);
      white = mix(white, max(line, max(trace, web * lace)), vRoll);
    } else if (vSeed > 1.0) {
      cover = smoothstep(0.42, 0.61, cell + 0.14 * web + 0.04 * rim - 0.13 * fringe);
      white = smoothstep(0.51, 0.65, cell + 0.10 * rim + 0.075 * web - 0.046 * fringe);
    } else {
      cover = smoothstep(0.35, 0.53, cell + 0.18 * web + rim * 0.08 - fringe * 0.17);
      white = smoothstep(0.48, 0.58, cell + 0.07 * web + rim * 0.13 - 0.07 * fringe);
      white *= 0.68 + 0.32 * smoothstep(0.11, 0.53, vSheet.y + 0.27 * cell);
    }
    // Keep a broken shadow under each crest even where several white
    // splashes overlap. Anchor its foot to the pool, independent of fan UVs.
    vec2 current = ntex(vWorld.xz * 64.0 - uFlow * (uTime * 44.0)).ra;
    float foot = 1.0 - smoothstep(0.27, 0.82, vWorld.y + (current.x - 0.5) * 0.58);
    float nearFoam = 1.0 - smoothstep(2.5, 7.0, distance(cameraPosition, vWorld));
    white *= 1.0 - (0.91 - .42 * nearFoam) * foot * smoothstep(0.35, 0.58, current.y);
    white = mix(white, .69 + .31 * white, nearFoam * .56 * (1.0 - vRoll));
    cover *= 1.0 - 0.81 * foot * smoothstep(0.61, 0.73, current.x);
  }
  if (cover < 0.42) discard;
  vec3 silk = mix(vec3(0.073, 0.323, 0.427), vec3(0.81, 0.90, 0.94), white);
  vec3 light = (uSunColor * 0.15 + uAmbSky * 0.66) * ${island.timeOfDay === 'afternoon' ? '0.68' : island.timeOfDay === 'night' ? '4.4' : '0.93'};
  gl_FragColor = vec4(applyAtmosphere(silk * light, vWorld), 0.0);
}`,
  });
  function jets(name, geometry, seeds) {
    geometry.setAttribute('aJet', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
    const mesh = new THREE.InstancedMesh(geometry, material, seeds.length / 4);
    mesh.name = name;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 21);
    return mesh;
  }
  const foam = jets('cascade-impact-foam', new THREE.PlaneGeometry(2, 2, 16, 14), fans);
  foam.position.copy(impact);
  foam.add(jets('cascade-impact-droplets', new THREE.PlaneGeometry(2, 2), drops));
  return foam;
}

export function addCascadeMist(island) {
  const { impact: base, dir } = island.river.fall;
  const afternoon = island.timeOfDay === 'afternoon';
  const centers = [], offsets = [], indices = [];
  for (const [across, ahead, y, width, height, phase] of PLUMES) {
    const i = centers.length / 3;
    const x = base.x + dir.x * ahead - dir.y * across;
    const z = base.z + dir.y * ahead + dir.x * across;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      centers.push(x, base.y + y, z);
      offsets.push(u * width, v * height, u, v, phase);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(centers, 3));
  // These are per-vertex attributes on one mesh. All six cards share one draw.
  const cardData = new THREE.InterleavedBuffer(new Float32Array(offsets), 5);
  geometry.setAttribute('aCorner', new THREE.InterleavedBufferAttribute(cardData, 4, 0));
  geometry.setAttribute('aPhase', new THREE.InterleavedBufferAttribute(cardData, 1, 4));
  geometry.setIndex(indices);
  // The CPU only sees the card centers. Include the projected corners and drift.
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 7;

  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uTime', 'uNoiseTex'].map(name => [name, island.U[name]]));
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
attribute vec4 aCorner;
attribute float aPhase;
uniform float uTime;
varying vec2 vCorner;
varying float vPhase;
varying vec3 vWorld;
void main(){
  vCorner = aCorner.zw;
  vPhase = aPhase;
  vWorld = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  p.xy += aCorner.xy + vec2(sin(uTime * 0.93 + aPhase) * 0.39, sin(uTime * 1.48 + aPhase) * 0.5);
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: `
varying vec2 vCorner;
varying float vPhase;
varying vec3 vWorld;
uniform float uTime;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  vec2 p = vCorner;
  float volume = ntex(p * vec2(26.0, 34.0) + vec2(vPhase * 17.0, -uTime * 9.0)).r;
  float billows = ntex(p * 69.0 + vec2(uTime * 6.0, vPhase * 31.0 - uTime * 12.0)).g;
  float edge = 1.0 - smoothstep(0.33, 1.0, length(p) + (volume - 0.5) * 0.40);
  float alpha = edge * smoothstep(0.34, 0.74, volume * 0.74 + billows * 0.26) * ${afternoon ? '0.18' : '0.19'};
  alpha *= (1.0 - smoothstep(0.83, 1.0, abs(p.x))) * (1.0 - smoothstep(0.8, 1.0, abs(p.y)));
  vec3 light = vec3(0.90, 0.95, 1.0) * (uSunColor * ${afternoon ? '0.22' : '0.18'} + uAmbSky * ${island.timeOfDay === 'night' ? '2.55' : '0.78'});
  gl_FragColor = vec4(applyAtmosphere(light, vWorld), alpha);
}`,
  });
  const mist = new THREE.Mesh(geometry, material);
  mist.name = 'cascade-plunge-mist';
  mist.renderOrder = 15;
  mist.add(impactFoam(island));
  island.river.group.add(mist);
  return mist;
}
