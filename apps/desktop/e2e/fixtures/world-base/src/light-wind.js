import * as THREE from 'three';
import { GUST_GLSL, gustAt } from './light-gust.js';

// 让实验区里的东西跟着 light-gust.js 的阵风动：旗子、电线、三角旗，和车站原有的布、晾衣物。树草花在 weather-wind.js，雨在 light-rain.js。

// Moves a mesh in world space. body must set vec3 lbMove from lbAt (world position), aLbWind (attribute) and g (gust there).
function sway(mesh, uniforms, body) {
  const from = mesh.material, material = from.clone();
  const compile = from.onBeforeCompile, key = from.customProgramCacheKey.call(from);
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    bend(shader);
  };
  const bend = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const declare = Object.keys(uniforms).filter((name) => !shader.vertexShader.includes(`vec4 ${name}`)).map((name) => `uniform vec4 ${name};`).join('\n');
    if (!shader.vertexShader.includes('#include <project_vertex>')) throw new Error('No place to add the wind on ' + mesh.name);
    shader.vertexShader = shader.vertexShader
      .replace('void main', () => `attribute vec3 aLbWind;\n${declare}\n${GUST_GLSL}\nvoid main`)
      .replace('#include <project_vertex>', () => `{
        vec3 lbAt = (modelMatrix * vec4(transformed, 1.)).xyz, lbMove = vec3(0.);
        float t = uClimateFx.y;
        ${body}
        transformed += lbMove * mat3(modelMatrix); // these meshes are not scaled
      }
      #include <project_vertex>`);
  };
  mesh.userData.sway = bend; // upscale.js draws the outline of moving cloth with it
  material.customProgramCacheKey = () => `${key}|lab-sway|${body.length}`;
  mesh.material = material;
}

/** Connected parts of an indexed mesh, as lists of vertex numbers. */
function parts(geometry) {
  const index = geometry.index.array, root = Int32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) {
    root[find(index[i])] = find(index[i + 1]);
    root[find(index[i + 1])] = find(index[i + 2]);
  }
  const lists = new Map();
  for (let i = 0; i < root.length; i++) {
    const r = find(i);
    if (!lists.has(r)) lists.set(r, []);
    lists.get(r).push(i);
  }
  return [...lists.values()];
}

// Shop flags: the pack's cloth has two rows of points; give it nine so that it can billow.
function flags(mesh, uniforms) {
  const old = mesh.geometry, p = old.attributes.position, uv = old.attributes.uv, n = old.attributes.normal;
  const ROWS = 9, position = [], normal = [], uvs = [], weight = [], index = [];
  for (let flag = 0; flag < p.count / 14; flag++) {
    const start = position.length / 3, from = flag * 14, x0 = p.getX(from), span = p.getX(from + 12) - x0;
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < 7; col++) {
      const a = from + col * 2, k = row / (ROWS - 1), mix = (get) => get(a) * (1 - k) + get(a + 1) * k;
      position.push(p.getX(a), mix((i) => p.getY(i)), p.getZ(a));
      normal.push(0, 0, n.getZ(a));
      uvs.push(uv.getX(a), mix((i) => uv.getY(i)));
      weight.push((p.getX(a) - x0) / span, k, Math.sign(span));
    }
    const flip = n.getZ(from) * span < 0;
    for (let row = 0; row < ROWS - 1; row++) for (let col = 0; col < 6; col++) {
      const a = start + row * 7 + col, b = a + 7;
      index.push(...(flip ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aLbWind', new THREE.Float32BufferAttribute(weight, 3));
  geometry.setIndex(index);
  mesh.geometry = geometry;
  mesh.frustumCulled = false;
  old.dispose();
  // u: 0 at the pole, v: 0 at the arm on top. The lower outer corner is free: it swings out with the wind and rides up.
  sway(mesh, uniforms, /* glsl */`
    float u = aLbWind.x, v = aLbWind.y;
    float g = .10 + lbGust(lbAt.xz - vec2(u * aLbWind.z * .4, 0.), uClimateWind);
    float loose = u * (.18 + .82 * v), phase = lbAt.z * 1.7 + aLbWind.z;
    float wave = sin(u * 5.5 + v * 2.6 - t * (4. + 5. * min(g, 1.2)) + phase) + .45 * sin(u * 9.5 - v * 3.1 - t * 11.3 + phase * 2.1);
    float out_ = (uClimateWind.y >= 0. ? 1. : -1.) * min(.62 * g * (.35 + abs(uClimateWind.y)), .62) * loose + min(.035 + .075 * g, .13) * wave * loose;
    lbMove = vec3(-aLbWind.z * u * .38 * min(.45, 1.7 * out_ * out_) + uClimateWind.x * .10 * g * v * u, .9 * out_ * out_ * (.4 + v), out_);`);
}

// Overhead wires: each hangs between two ends, the middle swings.
function wires(mesh, uniforms) {
  const geometry = mesh.geometry, p = geometry.attributes.position, weight = new Float32Array(p.count * 3);
  let found = 0;
  for (const list of parts(geometry)) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const i of list) { x0 = Math.min(x0, p.getX(i)); x1 = Math.max(x1, p.getX(i)); z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i)); }
    const wide = x1 - x0 > z1 - z0, length = Math.hypot(x1 - x0, z1 - z0);
    if (length < 3) continue; // clamps, joints and short drops stay put
    found++;
    for (const i of list) {
      const k = wide ? (p.getX(i) - x0) / (x1 - x0) : (p.getZ(i) - z0) / (z1 - z0);
      weight[i * 3] = 4 * k * (1 - k) * Math.min(length, 40) * 0.0065;
      weight[i * 3 + 1] = (x0 * 0.7 + z0 * 1.3 + length) % 6.283;
    }
  }
  geometry.setAttribute('aLbWind', new THREE.BufferAttribute(weight, 3));
  sway(mesh, uniforms, /* glsl */`
    if (aLbWind.x > 0.) {
      float g = lbGust(lbAt.xz, uClimateWind);
      float swing = g * (.55 + .4 * sin(t * 1.9 + aLbWind.y)) + .10 * g * sin(t * 7.1 + aLbWind.y * 3.);
      lbMove = vec3(uClimateWind.x, .35 * swing, uClimateWind.y) * swing * aLbWind.x;
    }`);
  return found;
}

// The station's own wires are screen-space ribbons, one quad per piece with both of its ends in the vertex.
function ribbons(mesh, uniforms) {
  const g = mesh.geometry, a = g.attributes.position, b = g.attributes.pb, count = a.count / 4, weight = new Float32Array(a.count * 3);
  let found = 0;
  for (let first = 0, last; first < count; first = last + 1) {
    last = first;
    while (last + 1 < count && b.getX(last * 4) === a.getX(last * 4 + 4) && b.getY(last * 4) === a.getY(last * 4 + 4) && b.getZ(last * 4) === a.getZ(last * 4 + 4)) last++;
    const x0 = a.getX(first * 4), z0 = a.getZ(first * 4), x1 = b.getX(last * 4), z1 = b.getZ(last * 4), length = Math.hypot(x1 - x0, z1 - z0);
    if (length < 3) continue;
    found++;
    const hang = (x, z) => { const k = Math.min(1, Math.hypot(x - x0, z - z0) / length); return 4 * k * (1 - k) * Math.min(length, 40) * 0.0065; };
    for (let piece = first; piece <= last; piece++) for (let i = piece * 4; i < piece * 4 + 4; i++) {
      weight.set([hang(a.getX(i), a.getZ(i)), (Math.abs(x0) * 0.7 + Math.abs(z0) * 1.3 + length) % 6.283, hang(b.getX(i), b.getZ(i))], i * 3);
    }
  }
  g.setAttribute('aLbWind', new THREE.BufferAttribute(weight, 3));
  const m = mesh.material;
  Object.assign(m.uniforms, uniforms);
  m.vertexShader = `attribute vec3 aLbWind;\nuniform vec4 uClimateWind, uClimateFx;\n${GUST_GLSL}
    vec3 lbSwing(vec3 at, float hang) {
      if (hang <= 0.) return at;
      float t = uClimateFx.y, g = lbGust((modelMatrix * vec4(at, 1.)).xz, uClimateWind);
      float swing = g * (.55 + .4 * sin(t * 1.9 + aLbWind.y)) + .10 * g * sin(t * 7.1 + aLbWind.y * 3.);
      return at + vec3(uClimateWind.x, .35 * swing, uClimateWind.y) * swing * hang;
    }\n` + m.vertexShader.replaceAll('vec4(position, 1.0)', 'vec4(lbSwing(position, aLbWind.x), 1.0)').replaceAll('vec4(pb, 1.0)', 'vec4(lbSwing(pb, aLbWind.z), 1.0)');
  m.needsUpdate = true;
  return found;
}

// Pennants on a string: the string stays, the points flutter.
function pennants(mesh, uniforms) {
  const p = mesh.geometry.attributes.position, weight = new Float32Array(p.count * 3), at = new THREE.Vector3();
  mesh.updateWorldMatrix(true, false);
  const height = Array.from({ length: p.count }, (_, i) => at.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).y);
  const top = height.reduce((a, b) => Math.max(a, b), -Infinity);
  height.forEach((y, i) => { weight[i * 3] = Math.max(0, top - 0.09 - y); });
  mesh.geometry.setAttribute('aLbWind', new THREE.BufferAttribute(weight, 3));
  sway(mesh, uniforms, /* glsl */`
    float g = .06 + lbGust(lbAt.xz, uClimateWind), low = aLbWind.x;
    float swing = min(1.15 * g, 1.2) * (.8 + .3 * sin(t * 9. + lbAt.x * 5.)) + .25 * g * sin(t * 14. - lbAt.x * 9. + low * 20.);
    lbMove = vec3(uClimateWind.x, .55 * min(abs(swing), 1.), uClimateWind.y) * swing * low * .8;`);
}

export function installLabWind({ scene, garden, weather, station }) {
  const { uClimateWind, uClimateFx } = weather.uniforms, uniforms = { uClimateWind, uClimateFx }, stats = {};
  const cloth = scene.getObjectByName('art-r1-nobori-flags');
  if (cloth) { stats.flags = cloth.geometry.attributes.position.count / 14; flags(cloth, uniforms); }
  stats.wires = 0;
  const lines = [];
  scene.traverse((o) => { if (o.name === 'wires' || o.name === 'street-props-wires') lines.push(o); });
  for (const mesh of lines) stats.wires += (mesh.geometry.attributes.pb ? ribbons : wires)(mesh, uniforms);
  for (const key of ['pennants0', 'pennants1']) if (garden.copied[key]?.isMesh) pennants(garden.copied[key], uniforms);
  // The station's own cloth, washing, weeds and falling steam read these two; on a calm day they keep their light breeze.
  const { shared } = station.ctx, calm = shared.uWind.value.clone(), at = station.root.position;
  station.ctx.weatherGust = (breeze) => {
    const s = weather.state, near = gustAt(s, at.x, at.z + 20);
    shared.uWind.value.set(calm.x * (1 - s.wind) + s.dx * (s.wind + near), calm.y * (1 - s.wind) + s.dz * (s.wind + near));
    return breeze * (1 - 0.6 * s.wind) + near;
  };
  return stats;
}
