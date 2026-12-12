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
// The small spray droplets use the same grid and a ballistic trajectory.
function impactFoam(island) {
  const { impact, dir } = island.river.fall;
  const count = 235;
  const geometry = new THREE.PlaneGeometry(2, 2, 7, 8);
  const seeds = [];
  let seed = 6741;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; ++i) {
    const x = (random() - 0.5) * 20;
    const edge = 1 - 0.45 * Math.abs(x / 10);
    const r = i < 61 ? 0.36 + (0.34 + random() * 1.16) * edge : 0.022 + random() ** 3 * 0.068;
    seeds.push(x, (random() - 0.47) * 3.4, r, random());
  }
  geometry.setAttribute('aJet', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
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
void main(){
  vec2 lane = aJet.xy;
  float r = aJet.z, seed = aJet.w;
  float phase = 6.283 * seed;
  float h;
  float u = position.x, v = uv.y;
  vSeed = seed;
  vSheet = vec2(u, v);
  if (r > 0.2) {
    float pulse = sin(phase + uTime * (3.4 + seed));
    float fan = (1.0 - u*u) * (0.67 + 0.30 * sin(u * 8.3 + phase - 3.5 * uTime));
    float yaw = 1.19 * sin(phase * 3.0);
    vec2 flight = vec2(sin(yaw), cos(yaw));
    lane += (v * (2.24 + 0.40 * pulse) - 0.53) * r * flight;
    lane += vec2(flight.y, -flight.x) * u * r * (0.61 + 0.68 * v);
    h = -0.36 + 4.0 * v * (1.0 - v) * r * (0.57 + 0.38 * pulse + 0.69 * fan);
  } else {
    float speed = 4.0 + seed * 5.4;
    float age = fract(uTime * (4.9 / speed) + seed * 19.0);
    float t = age * speed / 4.9;
    h = 0.32 + t * (speed - 4.9 * t);
    lane += vec2(sin(phase * 3.0) * 2.8, 1.8 + cos(phase) * 2.6) * t;
    r *= 1.0 - smoothstep(0.81, 1.0, age);
    vSeed = -1.0;
  }
  vec2 offset = vec2(-uFlow.y, uFlow.x) * lane.x + uFlow * lane.y;
  vWorld = (modelMatrix * vec4(offset.x, h, offset.y, 1.0)).xyz;
  vec4 view = viewMatrix * vec4(vWorld, 1.0);
  if (r <= 0.2) view.xy += position.xy * vec2(0.81, 1.43) * r;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `
varying vec3 vWorld;
varying vec2 vSheet;
varying float vSeed;
uniform float uTime;
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  float cover, white;
  if (vSeed < 0.0) {
    cover = 1.0 - smoothstep(0.58, 0.98, length(vSheet * vec2(1.0, 2.0) - vec2(0.0, 1.0)));
    white = 0.98;
  } else {
    vec2 uv = vSheet * vec2(46.0, 65.0) + vec2(vSeed * 118.0, -uTime * 59.0);
    float cell = ntex(uv).r * 0.68 + ntex(uv * 2.71).a * 0.32;
    cover = smoothstep(0.36, 0.60, cell + 0.12 * (1.0 - vSheet.y) - 0.24 * abs(vSheet.x));
    white = smoothstep(0.31, 0.61, cell + vWorld.y * 0.19);
  }
  if (cover < 0.42) discard;
  vec3 silk = mix(vec3(0.087, 0.31, 0.32), vec3(0.72, 0.85, 0.91), white);
  vec3 light = (uSunColor * 0.16 + uAmbSky * 0.68) * ${island.timeOfDay === 'afternoon' ? '0.73' : '1.0'};
  gl_FragColor = vec4(applyAtmosphere(silk * light, vWorld), 0.0);
}`,
  });
  const foam = new THREE.InstancedMesh(geometry, material, count);
  foam.name = 'cascade-impact-foam';
  foam.position.copy(impact);
  foam.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 19);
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
  float alpha = edge * smoothstep(0.34, 0.74, volume * 0.74 + billows * 0.26) * ${afternoon ? '0.28' : '0.25'};
  alpha *= (1.0 - smoothstep(0.83, 1.0, abs(p.x))) * (1.0 - smoothstep(0.8, 1.0, abs(p.y)));
  vec3 light = vec3(0.90, 0.95, 1.0) * (uSunColor * ${afternoon ? '0.28' : '0.22'} + uAmbSky * 0.83);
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
