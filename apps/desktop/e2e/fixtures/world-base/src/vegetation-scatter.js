import * as THREE from 'three';
import { loadTable, loadModels, pickWeighted, makeMaterial, makeMaterialSet, makeBatch, makeBatches, partitionOpaqueInstances, limitInstancedDetailDistance, getAerial, getContext, hash32, rngFrom, fbm, noise2, smooth, focusFalloff } from './scatter-common.js';
import { plantReach } from './quality-options.js';
import { addStationLawn } from './transition.js';
import { NANO_E } from '../upstream/sakuragaoka/src/world/environment/common.js';
import { groundFor, SWARD_COOL, SWARD_WARM, SWARD_WARMTH, SWARD_DAPPLE, SWARD_PAINT_FIELD, SWARD_EXPOSURE } from './island-ground.js';
import { ATMOSPHERE, CLOUD_SHADOW, NOISE, TERRAIN_LOOKUP, VALUE_NOISE_2D } from '../upstream/petalwake/src/shaders/common.js';
import { SKY_UNIFORMS } from '../upstream/petalwake/src/world/sky.js';
import { SWARD_SHADOW, createSwardShadows } from './sward-shadows.js';
import { createGroveFloor } from './grove-floor.js';

// X-51 vegetation (2026-11-21): island-wide trees, bushes, hedges and grass tufts as InstancedMesh batches (one draw call per GLB, materials baked into
// vertex colours, toon ramp + camera-distance fog from scatter-common.js). Models, sizes, origin offsets, radii, species weights and scale ranges live in
// src/props-veg.json ("vegetation"); the rules below ask for a species and never name a GLB.
// ?veg=off loads nothing (this file is not even imported) and the page is the one before.
//
// Rules (all of them ask scatter-common's context, none knows a camera):
//   trees      jittered grid of `tree.cell` m over the whole island. Chance = (bg + (density - bg) x forest) x focus, where `forest` is a smooth noise mask (patches of
//              `forestScale` m, not an even sprinkle) and `focus` falls from 1 (near the station and the two towns) to `far` at 1800 m. Skipped: underwater / beach
//              (< `minH` m), above the tree line, slopes > `maxSlope`, where the grass cover of the splat map is < `coverMin` (towns, lots, station, facade rows were all
//              cleared there before this runs), near the river, inside a town's box (x `townKeep`), `walkMargin` m from the walkable area, `bldMargin` m from any building /
//              lot / slot / mesh box, inside a town's solid heightmap, on a road or its corridor, on an old Petalwake prop. Species: conifer on slopes, high ground and in
//              far forests, cherry a few percent near the settlements (more near roads), otherwise broadleaf.
//   street     young trees along every street of the towns, alternate sides, every `street.spacing` m.
//   bushes     one beside `bush.share` of the trees + free bushes along forest edges.
//   hedges     a trimmed row outside the walkable rectangle, layered with lower shrubs where the border has room.
//   grass      small clumps and flowers at tree feet, road verges and town walls. The original
//              open-meadow scattering is retained for the comparison with ?ground=off.
//   LOD        trees with a named near model use the light model beyond the configured camera distance.
// Caps (`cap`) thin a class uniformly when the budget (1.5 M triangles, 60 draw calls for props + vegetation) would be exceeded.

export const vegEnabled = () => new URLSearchParams(location.search).get('veg') !== 'off';
// Keep the complete F and H plantings in their own approved views.
const MEADOW_DETAIL_DISTANCE = 110;
const ISLAND_BATCH_CELL = 640;
// Four broadleaf outlines share the same far draw budget the original two
// used. Split the 6144 m island into six cells per axis for these meshes.
const GROVE_BATCH_CELL = 1024;

export const PARAMS = {
  seed: 2112,
  tree: { cell: 9, density: 0.5, bg: 0.03, far: 0.07, forestScale: 230, forestLo: 0.55, forestHi: 0.7, minH: 1.2, maxSlope: 0.5, coverMin: 0.25, treeline: [170, 300],
    walkMargin: 5, bldMargin: 3, corrMargin: 2, roadMargin: 1.5, townKeep: 0.12, cap: 4200,
    conifer: { slope: 0.3, height: 140, farShare: 0.82 }, cherry: { near: 0.06, byRoad: 0.14, roadReach: 45 } },
  street: { spacing: [9, 13], offset: 1.9, keep: 0.75, minHalfW: 1.8 },
  bush: { share: 0.55, cell: 14, edge: 0.3, base: 0.05, cap: 3500, walkMargin: 2.5 },
  hedge: { offset: 1.4, overlap: 0.92 },   // segment spacing = model length x overlap
  // World-space grass focuses include the extra meadow around (60, 110).
  grass: { cell: 4, p: 0.2, meadowBoost: 1.7, perTree: 2, cap: 30000, coverMin: 0.45, radius: [[280, 900, 450], [176, -1182, 150], [60, 110, 200]], flowerShare: 0.27,
    edge: { step: 1.7, p: 0.6, reach: [0.4, 2.6], reachFocus: 1.25, flower: 0.4, coverMin: 0.2 } },
  skipRoads: /:(mole|pier)$/,
};

const _cam = new THREE.Vector3(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3(), _t = new THREE.Vector3();
const facing = (x, y, z, fx, fz, sy) => _m.clone().makeBasis(_x.set(fz, 0, -fx), _y.set(0, sy, 0), _z.set(fx, 0, fz)).setPosition(_t.set(x, y, z));

const meadowBlockers = ['walk', 'bld', 'corr', 'prop', 'town', 'solid'];
function canPlantMeadow(ctx, x, z, clearance) {
  const road = ctx.roadDist(x, z);
  return ctx.cover(x, z) >= 0.6 && ctx.slope(x, z) <= 0.92 && !ctx.isWater(x, z, 0.6)
    && (!road || road.over >= 0.55 + clearance) && !ctx.obstacle(x, z, clearance, meadowBlockers);
}

function growFlowerCluster(ctx, cluster, r, size, neighbours = []) {
  const [cx, cz, radius, count, primary, accent, scale = 1] = cluster;
  const start = r() * Math.PI * 2;
  const roots = [];
  for (let i = 0; i < count * 8 && roots.length < count; i++) {
    const theta = start + i * 2.399963 + (r() - 0.5) * 0.32;
    const reach = radius * Math.pow(r(), 0.76);
    const x = cx + Math.cos(theta) * reach, z = cz + Math.sin(theta) * reach;
    if (roots.some(p => Math.hypot(p.x - x, p.z - z) < 0.105) || !canPlantMeadow(ctx, x, z, 0.16)) continue;
    if (neighbours.some(p => Math.hypot(p.x - x, p.z - z) < 0.125)) continue;
    const species = r() < 0.14 ? accent : primary;
    const headScale = (1.24 + 0.49 * r()) * size * scale;
    roots.push({ x, y: ctx.groundY(x, z), z, species, headScale });
  }
  return { roots, start };
}

function plantFlowerBeds(ctx, habitats, grassModels, seed) {
  return habitats.map(({ name, clusters, extraClusters = [], flowerHeadScale = 1 }, habitatIndex) => {
    const flowers = [], grass = [], counts = [];
    for (const [index, cluster] of clusters.entries()) {
      const [cx, cz, radius] = cluster;
      const r = rngFrom(hash32(seed, 80 + habitatIndex, index));
      const { roots, start } = growFlowerCluster(ctx, cluster, r, flowerHeadScale);
      if (roots.length < 15) continue;
      flowers.push(...roots);
      counts.push(roots.length);
      // Overlap wider low blades in the centre and round the rim to cover the flower stems' bases.
      const grassCount = Math.round(4 + radius * 7);
      for (let i = 0; i < grassCount; i++) {
        const theta = start + i * 2.399963 + (r() - 0.5) * 0.4;
        const reach = radius * (0.14 + r() * 0.72);
        const x = cx + Math.cos(theta) * reach, z = cz + Math.sin(theta) * reach;
        if (!canPlantMeadow(ctx, x, z, 0.4)) continue;
        const kind = pickWeighted(r, grassModels), s = 0.89 + 0.34 * r();
        grass.push({ kind, x, y: ctx.groundY(x, z) - 0.017, z, yaw: r() * Math.PI * 2,
          sx: s, sy: 0.30 + 0.15 * r(), sz: s, tint: 0.82 + 0.15 * r() });
      }
    }
    // Extend the flower drifts separately from their established grass underplanting.
    for (const [index, cluster] of extraClusters.entries()) {
      const r = rngFrom(hash32(seed, 95 + habitatIndex, index));
      const { roots } = growFlowerCluster(ctx, cluster, r, flowerHeadScale, flowers);
      // Small verge groups need all their blooms. Keep the usual minimum for larger drifts.
      if (roots.length < Math.min(15, cluster[3])) continue;
      flowers.push(...roots);
      counts.push(roots.length);
    }
    return { name, flowers, grass, counts };
  });
}

function plantGrassBands(ctx, habitats, seed) {
  const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();
  const tilt = new THREE.Quaternion(), rotate = new THREE.Quaternion();
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  return habitats.map(({ name, clusters, grassBands }, habitatIndex) => {
    const grass = [], counts = [];
    for (const [index, [cx, cz, length, width, angle, count, height]] of grassBands.entries()) {
      const r = rngFrom(hash32(seed, 112 + habitatIndex, index));
      const c = Math.cos(angle), s = Math.sin(angle), tufts = [];
      for (let i = 0; i < count * 6 && tufts.length < count; i++) {
        const theta = i * 2.399963 + r() * 0.63;
        const radius = i === 0 ? 0 : 0.34 + 0.66 * Math.sqrt(r());
        const u = Math.cos(theta) * radius * length, v = Math.sin(theta) * radius * width;
        const x = cx + u * c - v * s, z = cz + u * s + v * c;
        if (!canPlantMeadow(ctx, x, z, 0.58) || clusters.some(([fx, fz, fr]) => Math.hypot(fx - x, fz - z) < fr + 0.28)) continue;
        if (tufts.some(t => Math.hypot(t.x - x, t.z - z) < 0.24)) continue;
        const kind = r() < 0.48 ? 'meadowFan' : 'meadowSweep';
        const yaw = angle + (r() - 0.5) * 2.3 + (i % 2) * Math.PI;
        const size = 0.74 + 0.32 * r(), bladeHeight = height * (0.74 + 0.28 * r());
        const y = ctx.groundY(x, z) - 0.045;
        ctx.terrain.normalAt(x, z, normal, 0.56).lerp(up, 0.51).normalize();
        tilt.setFromUnitVectors(up, normal).multiply(rotate.setFromAxisAngle(up, yaw));
        const matrix = new THREE.Matrix4().compose(position.set(x, y, z), tilt, scale.set(size, bladeHeight, size));
        const tint = 0.78 + 0.21 * r();
        tufts.push({ kind, x, y, z, matrix, tint, tr: 0.88 + 0.11 * r(), tb: 0.94 + 0.1 * r() });
      }
      grass.push(...tufts);
      counts.push(tufts.length);
    }
    return { name, grass, counts };
  });
}

function plantShortSward(ctx, habitats, seed) {
  const up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3();
  const tilt = new THREE.Quaternion(), rotate = new THREE.Quaternion();
  const position = new THREE.Vector3(), scale = new THREE.Vector3();
  const cell = 12;
  return habitats.map(({ name, carpet, bounds: [x0, z0, x1, z1], clusters, swardAreas }, habitatIndex) => {
    const step = carpet ? 0.56 : 0.88;
    const patches = swardAreas.map(([x, z, length, width, angle, density]) =>
      ({ x, z, length, width, density, c: Math.cos(angle), s: Math.sin(angle) }));
    const cells = new Map();
    for (let gz = Math.ceil(z0 / step); gz * step < z1; gz++) for (let gx = Math.ceil(x0 / step); gx * step < x1; gx++) {
      const r = rngFrom(hash32(seed, gx, gz, habitatIndex + 135));
      const x = (gx + (r() - 0.5) * 0.83) * step, z = (gz + (r() - 0.5) * 0.83) * step;
      const field = noise2(x, z, 3.0, seed + 39);
      let cover = 0;
      for (const area of patches) {
        const dx = x - area.x, dz = z - area.z;
        const u = (dx * area.c + dz * area.s) / area.length;
        const v = (dz * area.c - dx * area.s) / area.width;
        const wobble = (carpet ? 0.12 : 0.22) * (field - 0.5);
        cover = Math.max(cover, area.density * (1 - smooth(0.45, 1.03, u * u + v * v + wobble)));
      }
      // Keep a continuous core. Shape low, overlapping blades at the edge instead of scattering single tiles beyond it.
      if ((carpet ? cover < 0.24 : r() > cover * (0.51 + 0.60 * field)) || !canPlantMeadow(ctx, x, z, 0.90)) continue;
      // Short, sparse blades under the flowers support the bed while leaving its color visible.
      const underFlowers = clusters.some(([fx, fz, fr]) => Math.hypot(fx - x, fz - z) < fr);
      const kind = r() < (underFlowers ? 0.88 : 0.52) ? 'swardLow' : 'swardBowed';
      const yaw = r() * Math.PI * 2, size = 0.84 + 0.20 * r();
      const rim = carpet ? smooth(0.24, 0.78, cover) : 1;
      const bladeHeight = (underFlowers ? 0.56 : 0.82) * (0.77 + 0.26 * field + 0.26 * r());
      const y = ctx.groundY(x, z) - 0.048;
      ctx.terrain.normalAt(x, z, normal, 0.60).lerp(up, 0.26).normalize();
      tilt.setFromUnitVectors(up, normal).multiply(rotate.setFromAxisAngle(up, yaw));
      const spread = size * (carpet ? 0.72 + 0.17 * rim : 1);
      const height = bladeHeight * (carpet ? 0.43 + 0.43 * rim : 1);
      const matrix = new THREE.Matrix4().compose(position.set(x, y, z), tilt, scale.set(spread, height, spread));
      const key = `${Math.floor(x / cell)}:${Math.floor(z / cell)}:${kind}`;
      if (!cells.has(key)) cells.set(key, { kind, items: [] });
      cells.get(key).items.push({ x, y, z, matrix, tint: 0.87 + 0.18 * r(), tr: 0.93 + 0.11 * field, tb: 1.03 - 0.14 * field });
    }
    return { name, carpet, cells };
  });
}

// Project the actual river ribbon and the exposed bank stones onto the
// same alternating ground triangles used by grass and flowers. At a bend
// the wet width can be twice the centreline estimate, and differs per side.
export function riverMask(water, stone, terrain) {
  const bounds = new THREE.Box3().setFromBufferAttribute(water.attributes.position);
  bounds.union(new THREE.Box3().setFromBufferAttribute(stone.attributes.position)).expandByScalar(1);
  const { x: x0, z: z0 } = bounds.min, scale = 3;
  const w = Math.ceil((bounds.max.x - x0) * scale), h = Math.ceil((bounds.max.z - z0) * scale);
  const data = new Uint8Array(w * h);
  const floor = groundFor(terrain.heightAt.bind(terrain), terrain.cell);
  function stamp({ index, attributes: { position: p } }, margin) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let k = 0; k < index.count; k += 3) {
      a.fromBufferAttribute(p, index.getX(k));
      b.fromBufferAttribute(p, index.getX(k + 1));
      c.fromBufferAttribute(p, index.getX(k + 2));
      const xMin = Math.ceil((Math.min(a.x, b.x, c.x) - x0) * scale - .5);
      const xMax = (Math.max(a.x, b.x, c.x) - x0) * scale - .5;
      const zMin = Math.ceil((Math.min(a.z, b.z, c.z) - z0) * scale - .5);
      const zMax = (Math.max(a.z, b.z, c.z) - z0) * scale - .5;
      b.sub(a);
      c.sub(a);
      const det = b.x * c.z - b.z * c.x;
      if (Math.abs(det) < 1e-9) continue;
      for (let j = zMin; j <= zMax; j++) for (let i = xMin; i <= xMax; i++) {
        const x = x0 + (i + .5) / scale, z = z0 + (j + .5) / scale;
        const u = ((x - a.x) * c.z - (z - a.z) * c.x) / det;
        const v = ((z - a.z) * b.x - (x - a.x) * b.z) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const above = a.y + b.y * u + c.y * v - floor(x, z);
        const at = j * w + i;
        data[at] = Math.max(data[at], Math.round(255 * smooth(-margin, .002, above)));
      }
    }
  }
  stamp(water, .053);
  stamp(stone, .009);
  const mask = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  mask.minFilter = mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  return { uBankMask: { value: mask }, uBankRect: { value: new THREE.Vector4(x0, z0, w / scale, h / scale) } };
}

// The authored clumps and the moving blades share the terrain palette,
// slope lighting and cloud shapes, including the crest above the flower beds.
const BLADE_PAINT = /* glsl */ `
uniform mat4 uWbWorldToStation;
uniform vec3 uBladeCool, uBladeWarm;
uniform float uBladeExposure;
${SWARD_SHADOW}
${CLOUD_SHADOW}
${SWARD_WARMTH}
${SWARD_DAPPLE}
vec3 swardPaint(vec3 P, float dist, float shadow, float gust, float t) {
    vec2 localXZ = (uWbWorldToStation * vec4(P, 1.0)).xz;
    float lod = mix(mix(0.72, 1.28, swardMeadow(P.xz)), 2.35, smoothstep(32.0, 430.0, dist));
    float direct = dot(terrainN(P.xz, lod), uSunDir);
    float sunlit = smoothstep(0.18, 0.70, shadow) * smoothstep(-0.13, 0.12, direct);
${SWARD_PAINT_FIELD}
${SWARD_EXPOSURE}
    float cs = cloudShadow(P.xz, uTime);
    vec3 ground = mix(uBladeCool, uBladeWarm, warmth) * light * mix(0.92, 1.0, cs) * uBladeExposure;
    ground *= mix(vec3(1.0), vec3(0.54, 0.73, 0.88), dappleShade * mix(0.65, 1.0, sunlit));
    float opening = sunlit * (1.0 - max(dappleShade, canopy));
    vec3 tip = mix(vec3(.98, 1.10, 1.31), vec3(1.88, 1.47, .86), opening);
    // Let a few lit tips lift out of the cool mass, retaining a darker
    // blade root even where the two surfaces share the same base colour.
    tip += vec3(.37, .35, .16) * reach * (1.0 - .56 * opening);
    float root = 1.0 - reach * (.24 - .08 * clump);
    vec3 blade = ground * mix(vec3(root), tip, t * (0.83 + 0.34 * gust));
    blade += vec3(.074, .067, .018) * uBladeExposure * t * t * max(0., clump - .48) * (.31 + opening);
    // Keep the cool root in contact with the floor. Let the sun tint
    // broad mid-blade strokes while holding back the brightest tips.
    vec3 gladeTint = vec3(.83, .89, 1.09);
    float sunLuma = dot(uSunColor, vec3(.2126, .7152, .0722));
    vec3 sunHue = clamp(uSunColor / max(.01, sunLuma), vec3(.38), vec3(1.86));
    vec3 stroke = mix(vec3(1.32, .88, .63), sunHue, .51);
    stroke *= 1. + .08 * clearing - .24 * smoothstep(.64, 1., t);
    gladeTint = mix(gladeTint, stroke, smoothstep(.04, .42, t) * smoothstep(.21, .91, sunLuma));
    blade *= mix(vec3(1.0), gladeTint, glade * opening);
    return blade + vec3(.082, .054, .008) * (opening * t * t * uBladeExposure);
}`;

function hillsideBladeMaterial(island) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uTime', 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex']
    .map(name => [name, island.U[name]]));
  const swatch = hex => new THREE.Vector3(...new THREE.Color(hex).toArray().map(value => +value.toFixed(4)));
  Object.assign(uniforms, {
    uBladeCool: { value: swatch(SWARD_COOL) }, uBladeWarm: { value: swatch(SWARD_WARM) },
    uBladeExposure: { value: island.timeOfDay === 'night' ? 0.35 : 1 },
    uWbWorldToStation: island.terrain.material.uniforms.uWbWorldToStation,
  });
  return new THREE.ShaderMaterial({
    name: 'vegetation-hillside-blade-paint', uniforms,
    vertexShader: /* glsl */ `
varying vec3 vBladeWorld;
varying float vBladeHeight;
void main(){
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vBladeWorld = world.xyz;
  vBladeHeight = position.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vBladeWorld;
varying float vBladeHeight;
uniform float uTime;
${NOISE}
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${BLADE_PAINT}
void main(){
    vec3 P = vBladeWorld;
    float dist = distance(uCamPos, P);
    float shadow = texture(uLightTex, worldUV(P.xz)).r;
    float tip = smoothstep(0.012, 0.17, vBladeHeight);
    vec3 colour = applyAtmosphere(swardPaint(P, dist, shadow, 0.5, tip), P);
    gl_FragColor = vec4(colour, 0.0);
}`,
  });
}

// The original grass cards share the lawn's horizontal normals. Tone down
// their warm direct band after toon quantisation, leaving flowers unaffected.
function shadeStationTufts(station) {
  for (const material of station.ctx.mat.cache.values()) {
    if (material.name !== 'env-sway-tufts') continue;
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        float tip = smoothstep(0.06, 0.90, vMapUv.y);
        reflectedLight.directDiffuse *= mix(vec3(0.14, 0.25, 0.44), vec3(0.35, 0.53, 0.72), tip);
        reflectedLight.indirectDiffuse *= mix(vec3(0.7, 0.86, 1.05), vec3(1.0), tip);
      `);
    };
    material.customProgramCacheKey = () => key + '|sward-tufts';
    material.needsUpdate = true;
  }
}

function shortSwardMaterial(gradientMap, aerial, time) {
  const material = makeMaterial({ gradientMap, aerial, name: 'vegetation-short-sward' });
  const before = material.onBeforeCompile, cacheKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSwardTime = time;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main()', `uniform float uSwardTime;\n${VALUE_NOISE_2D}\n${SWARD_DAPPLE}\nvoid main()`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.70, 0.86, 0.98), swardDapple(vBkPos.xz, uSwardTime));`);
  };
  material.customProgramCacheKey = () => `${cacheKey.call(material)}|short-sward-dapple`;
  return material;
}

// All four broadleaf skeletons have the same clearance radius and the tallest
// leader on +X. Give it more sky, keeping the seeded heading in open ground.
// Use the terrain bake's daylight, so changing the clock never rotates trees.
function orientCrowns(trees, species, [sunX, , sunZ]) {
  const kinds = species.models.map(m => m.id);
  const reach = 16, cells = new Map();
  const key = t => Math.floor(t.x / reach) * 4096 + Math.floor(t.z / reach);
  trees.forEach((t, i) => {
    const k = key(t);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  });
  trees.forEach((t, i) => {
    const start = kinds.indexOf(t.kind);
    if (start < 0) return;
    let x = .63 * Math.cos(t.yaw) + .5 * sunX;
    let z = -.63 * Math.sin(t.yaw) + .5 * sunZ;
    const k = key(t), occupied = new Set();
    for (let a = -1; a <= 1; ++a) for (let b = -1; b <= 1; ++b) {
      const neighbours = cells.get(k + a * 4096 + b);
      if (!neighbours) continue;
      for (const j of neighbours) {
        const n = trees[j], dx = t.x - n.x, dz = t.z - n.z;
        const d = Math.hypot(dx, dz);
        if (d >= reach || d === 0) continue;
        // Nearby, larger and uphill neighbours occlude more of the sky.
        const shade = (1 - d / reach) * n.r / t.r * Math.max(0, 1 + (n.y - t.y) / 6);
        x += shade * dx / d;
        z += shade * dz / d;
        if (j < i && d < 12) occupied.add(n.kind);
      }
    }
    t.yaw = Math.atan2(-z, x);
    // Resolve local repeats without consuming another draw from the scatter RNG.
    if (!occupied.has(t.kind)) return;
    for (let offset = 1; offset < kinds.length; ++offset) {
      const alternative = kinds[(start + offset) % kinds.length];
      if (!occupied.has(alternative)) { t.kind = alternative; break; }
    }
  });
}

// Keep the measured footprints and the planting transforms: the solid
// six-lobed centre should read through the leaves only as a deep shadow.
function dressHedge(model) {
  const core = model.geometry;
  core.scale(1, .79, .79);
  const paint = core.attributes.color;
  for (let i = 0; i < paint.count; i++) {
    const light = .75 + .21 * smooth(0, .42, core.attributes.position.getY(i));
    paint.setXYZ(i, paint.getX(i) * light, paint.getY(i) * light, paint.getZ(i) * (.24 + .76 * light));
  }
  // The outer sprays carry the skyline. Fan the second layer out of the
  // core onto both flanks. Stagger the tips instead of repeating a cut edge.
  const leaves = model.cardGeometry;
  const { position, color, uv } = leaves.attributes;
  const first = position.count / 2;
  for (let i = first; i < position.count; i += 4) {
    const n = (i - first) / 4, side = n % 2 ? 1 : -1;
    const phase = n * 2.39996, along = Math.floor(n / 2);
    const x = (along - 8.5) * .107 + .034 * Math.sin(phase);
    const top = .66 + .11 * Math.sin(phase) + .09 * Math.cos(11 * x);
    const base = .055 + .055 * Math.cos(phase);
    const fine = n % 5 === 2;
    for (let j = 0; j < 4; j++) {
      const k = i + j, tip = j >= 2, sign = j === 0 || j === 3 ? -1 : 1;
      const half = (fine ? .16 : .215) + .032 * Math.sin(phase);
      position.setXYZ(k, x + half * sign + (tip ? .036 : 0) * Math.cos(phase),
        tip ? top + sign * .061 * Math.cos(phase) : base,
        side * ((tip ? .36 : .27) + sign * .077 * Math.sin(phase)));
      if (fine) uv.setX(k, uv.getX(k) + .5);
      const light = tip ? .98 : .48;
      color.setXYZ(k, color.getX(k) * light, color.getY(k) * light, color.getZ(k) * (.21 + .79 * light));
    }
  }
  leaves.computeVertexNormals();
  leaves.computeBoundingBox();
  leaves.computeBoundingSphere();
}

// A second flush of leaves on the existing five-stem bank shrubs. This
// uses the hedge spray sheet; the forest shrubs keep their original mesh.
function basalShoots() {
  const p = [], c = [], uv = [], idx = [];
  for (let n = 0; n < 10; n++) {
    const a = n * 2.39996, x = Math.cos(a), z = Math.sin(a);
    const tip = .40 + .19 * (.5 + .5 * Math.sin(3 * a));
    const u = n % 3 === 0 ? 0 : .50;
    for (const [side, top] of [[-1,0], [1,0], [1,1], [-1,1]]) {
      const r = top ? .39 : .07, w = side * (top ? .29 : .17);
      p.push(x * r - z * w, top ? tip + .09 * w : .025, z * r + x * w);
      c.push(...(top ? [.23, .39, .105] : [.035, .103, .068]));
      uv.push(u + (side < 0 ? .005 : .495), top ? .004 : .996);
    }
    const i = n * 4;
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// groundY switches at the cutout, but the visible join has its own sloping
// triangles. Sample them only after all position and exclusion decisions.
function seatBorder(rows, shrubs, join, ctx) {
  const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0));
  const hits = [];
  const surface = (x, y, z) => {
    ray.ray.origin.set(x, y + 4, z);
    hits.length = 0;
    ray.intersectObject(join, false, hits);
    return hits.length ? hits[0].point.y : y;
  };
  for (const { matrix, y } of rows) {
    const e = matrix.elements;
    const seat = Math.max(y - e[13], .12 * e[5]);
    e[13] = surface(e[12], y, e[14]) - seat;
  }
  for (const plant of shrubs) {
    const { x, z, sy } = plant;
    const h = surface(x, ctx.groundY(x, z), z);
    plant.y = h - .05 - .041 * sy;
  }
}

// The bank beside the rapeseed field is seen along its length. Bury
// the tapered cores up to their broad shoulders, then carry leaves down
// the field side with the same shrub batches used along the lawn.
function fieldBorder({ rows, x1, seed, bushes, models, ctx, addShrub, room, nearProp, onRoad }) {
  const tilt = new THREE.Matrix4();
  for (const { x, y, z, matrix } of rows) {
    if (x !== x1 || z < ctx.oz + NANO_E.z0 - 5 || z > ctx.oz + NANO_E.z1 + 9) continue;
    const random = rngFrom(hash32(seed, 918, x * 100, z * 100));
    const sweep = smooth(.31, .72, noise2(x, z, 5.7, seed + 82));
    const sy = .55 + .36 * matrix.elements[5] + .21 * sweep + .14 * random();
    const pitch = Math.atan2(ctx.groundY(x, z - 1) - ctx.groundY(x, z + 1), 2);
    const yaw = (random() < .5 ? 1 : -1) * Math.PI / 2 + .45 * (random() - .5);
    matrix.makeRotationY(yaw).premultiply(tilt.makeRotationX(pitch))
      .scale(new THREE.Vector3(.99 + .16 * random(), sy, .93 + .23 * random()));
    matrix.setPosition(x + .17 * (random() - .5), y - .32 * sy, z);

    const shoots = random() < .31 ? 2 : 3;
    for (let i = 0; i < shoots; ++i) {
      const low = i < 2;
      const px = x + (low ? -.43 : .13) + .16 * (random() - .5);
      const pz = z + (low ? i - .5 : 0) + (low ? .53 : 1.54) * (random() - .5);
      const kind = pickWeighted(random, bushes.models);
      const scale = low ? .42 + .15 * random() : .59 + .21 * random();
      const size = models[kind].size;
      const r = Math.hypot(size[0], size[2]) * scale / 2;
      if (room(px, pz, r, { corr: 1.5 }) || onRoad(px, pz, r + 1.2) || nearProp(px, pz, r + .4)) continue;
      const height = low ? .42 + .25 * random() + .11 * sweep : .83 + .34 * random() + .31 * sweep;
      addShrub({ x: px, y: ctx.groundY(px, pz) - .078, z: pz, r, kind, yaw: random() * Math.PI * 2,
        sx: scale, sz: scale, sy: height, tint: (low ? .71 : .86) + .26 * random(), tr: .87, tb: .96 });
    }
  }
}

// Break the long clipped silhouette into low banks under groups of taller
// shoots. Only the two sides facing the south-east lawn take this treatment.
function lawnBorder({ rows, x1, z1, seed, bushes, models, ctx, addShrub, room, nearProp, onRoad }) {
  for (const row of rows) {
    const { x, y, z, matrix } = row;
    const east = x === x1 && z > z1 - 36;
    const south = z === z1 && x > x1 - 23;
    if (!east && !south) continue;
    // Independent of the island scatter stream, including its hedge gaps.
    const random = rngFrom(hash32(seed, 915, x * 100, z * 100));
    const outward = east ? Math.PI / 2 : 0;
    const sweep = smooth(.31, .68, noise2(x, z, 4.7, seed + 73));
    const rise = matrix.elements[5] * .34 + .21 + sweep * .29;
    const yaw = outward + (random() < .5 ? Math.PI : 0) + .37 * (random() - .5);
    const offset = .32 * (random() - .5);
    matrix.makeRotationY(yaw).scale(new THREE.Vector3(.99 + .18 * random(), rise, .81 + .35 * random()));
    matrix.setPosition(x + (east ? offset : 0), y - .047, z + (south ? offset : 0));
    row.tint *= .87 + .18 * random();

    // Let some stretches show just the low, darker leaves. Broad sprays
    // are seated at different depths, not at the centre of each module.
    const count = sweep > .64 ? 2 : random() < .41 ? 0 : 1;
    for (let i = 0; i < count; i++) {
      const along = (i ? .72 : -.47) + .88 * (random() - .5);
      const behind = i ? .18 + .68 * random() : .22 * random() - .17;
      const px = x + (east ? behind : along), pz = z + (south ? behind : along);
      const kind = pickWeighted(random, bushes.models);
      const size = models[kind].size, scale = .58 + .26 * random() + .11 * sweep;
      const r = Math.hypot(size[0], size[2]) * scale / 2;
      const h = ctx.groundY(px, pz);
      if (Math.abs(h - y) > .3 || ctx.isWater(px, pz, 1) || ctx.slope(px, pz) > .5) continue;
      if (room(px, pz, r, { corr: 1.5 }) || onRoad(px, pz, r + 1.2) || nearProp(px, pz, r + .4)) continue;
      const sy = .66 + .53 * sweep + .33 * random() - .18 * i;
      addShrub({ x: px, y: h - .046, z: pz, r, kind, yaw: random() * Math.PI * 2,
        sx: scale, sz: scale, sy, tint: .86 + .29 * random(), tr: 1.05, tb: .90 });
    }
  }
}

// Placement only needs a yes/no answer. Sort a copy once, preserving the
// original prop order and exact radius check, including across street edges.
export function indexStreetProps(items) {
  const props = items.filter(p => p.kind !== 'wire').sort((a, b) => a.x - b.x);
  const maxRadius = props.reduce((r, p) => Math.max(r, p.r), 0);
  return (x, z, d) => {
    const reach = d + maxRadius;
    let lo = 0, hi = props.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (props[mid].x - x < -reach) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < props.length; i++) {
      const p = props[i];
      if (p.x - x > reach) break;
      if (Math.hypot(p.x - x, p.z - z) < d + p.r) return true;
    }
    return false;
  };
}

export async function createVegetation({ scene, worldBase, island, station, flowerBeds = [], dryRun = false }) {
  const t0 = performance.now(), P = PARAMS, T = P.tree, rng = rngFrom(hash32(P.seed, 1));
  const ctx = await getContext({ worldBase, island, station, scene });
  const [aerial, table, brush, bark] = await Promise.all([
    getAerial(worldBase, island), loadTable(),
    dryRun ? null : new THREE.TextureLoader().loadAsync(new URL('./lawn-brush.png', import.meta.url).href),
    dryRun ? null : new THREE.TextureLoader().loadAsync(new URL('./grove-bark.png', import.meta.url).href),
  ]);
  if (bark) {
    bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
    bark.anisotropy = 8;
  }
  const model = await loadModels(table.vegetation), SP = table.vegetation.species, kindOf = sp => pickWeighted(rng, SP[sp].models), scaleOf = sp => range(SP[sp].scale);
  const materials = makeMaterialSet({ gradientMap: station.ctx.mat.gradientMap, aerial, name: 'vegetation', timeOfDay: island.timeOfDay, bark });
  if (bark) materials.shared.addEventListener('dispose', () => bark.dispose());
  const root = new THREE.Group(); root.name = 'vegetation-scatter';
  const items = {}, rejects = {}, bump = k => { rejects[k] = (rejects[k] ?? 0) + 1; return null; };
  const push = (kind, it) => (items[kind] ??= []).push(it);
  const tint = (k = 1, v = 0.3) => { const t = (1 - v / 2 + rng() * v) * k; return { tint: t, tr: 1 + (rng() - 0.5) * 0.1, tg: 1, tb: 1 + (rng() - 0.5) * 0.1 }; };
  const range = ([a, b]) => a + rng() * (b - a);
  const nearProp = indexStreetProps(worldBase.scatter?.props?.items ?? []);
  // the two shared checks of every class
  const room = (x, z, r, margins) => ctx.obstacle(x, z, r, ['walk', 'bld', 'corr', 'prop', 'town'], margins);
  const onRoad = (x, z, r) => { const rd = ctx.roadDist(x, z, 30); return rd && rd.over < r; };
  const half = 3072, bases = [], trees = [];

  // ---- trees ------------------------------------------------------------------------------------------------------------------------------------
  let attempts = 0;
  for (let gz = -half; gz < half; gz += T.cell) for (let gx = -half; gx < half; gx += T.cell) {
    const x = gx + rng() * T.cell, z = gz + rng() * T.cell, f = focusFalloff(ctx, x, z, 1, T.far);
    const n = fbm(x, z, T.forestScale, P.seed), mask = smooth(T.forestLo, T.forestHi, n);
    let p = (T.bg + (T.density - T.bg) * mask) * f.k;
    const roll = rng(), town = island.town.nameAt(x, z);
    if (town) p *= T.townKeep;
    if (roll > p) continue;
    attempts++;
    const h = ctx.groundY(x, z);
    if (h < T.minH) { bump('tree-low'); continue; }
    if (rng() < smooth(T.treeline[0], T.treeline[1], h)) { bump('tree-line'); continue; }
    const sl = ctx.slope(x, z);
    if (sl > T.maxSlope) { bump('tree-slope'); continue; }
    if (ctx.cover(x, z) < T.coverMin) { bump('tree-cover'); continue; }
    if (ctx.isWater(x, z, 5)) { bump('tree-water'); continue; }
    // species
    let sp;
    const rd = ctx.roadDist(x, z, T.cherry.roadReach + 5), nearSettlement = f.d < 150;
    if (sl > T.conifer.slope || h > T.conifer.height || (f.d > 350 && fbm(x, z, 300, P.seed + 3) > T.conifer.farShare)) sp = 'conifer';
    else if (nearSettlement && rng() < (rd && rd.d < T.cherry.roadReach ? T.cherry.byRoad : T.cherry.near)) sp = 'cherry';
    else sp = 'broadleaf';
    const kind = kindOf(sp), s = scaleOf(sp), r = model[kind].radius * s;
    const why = room(x, z, r * 0.7, { walk: T.walkMargin, bld: T.bldMargin, corr: T.corrMargin });
    if (why) { bump('tree-' + why.split(':')[0]); continue; }
    if (rd && rd.over < r + T.roadMargin) { bump('tree-road'); continue; }
    // Vary the height of the broadleaf canopy without changing footprint,
    // random sequence or the clearance of roadside trees.
    const spread = sp === 'broadleaf' && !rd ? 0.27 : 0.08;
    const rec = { kind, x, y: h - 0.2, z, yaw: rng() * Math.PI * 2, sx: s, sy: s * (1 + (rng() * 2 - 1) * spread), sz: s, r, ...tint(1, 0.3) };
    trees.push(rec);
  }
  // street trees (young): along the settlements' streets
  let streetTrees = 0;
  for (const r of ctx.roads) {
    if (r.group === 'station' || r.halfW < P.street.minHalfW || P.skipRoads.test(r.name)) continue;
    let s = 3 + rng() * P.street.spacing[1], side = hash32(P.seed, r.pts.length) & 1 ? 1 : -1;
    while (s < r.length - 3) {
      const q = r.pts[Math.round(s)], d = r.halfW + P.street.offset, x = q.x - q.tz * side * d, z = q.z + q.tx * side * d;
      s += range(P.street.spacing); side = -side;
      if (rng() > P.street.keep) continue;
      const h = ctx.groundY(x, z), sc = scaleOf('young');
      if (h < T.minH || ctx.isWater(x, z, 1) || ctx.slope(x, z) > T.maxSlope) { bump('street-ground'); continue; }
      if (ctx.obstacle(x, z, 0.9, ['bld', 'prop', 'town', 'solid'], null, ctx.groundY(q.x, q.z))) { bump('street-blocked'); continue; }
      const rd = ctx.roadDist(x, z, 14, r.i ?? ctx.roads.indexOf(r)); if (rd && rd.over < 0.8) { bump('street-road'); continue; }
      if (nearProp(x, z, 0.8) || trees.some(t => t.street && Math.hypot(t.x - x, t.z - z) < 4)) { bump('street-prop'); continue; }
      const yk = kindOf('young');
      // The grove shader uses vertex luminance to gate the warm sun on exposed tips.
      const yaw = rng() * Math.PI * 2, shade = tint(.38, .2);
      trees.push({ kind: yk, x, y: h - 0.05, z, yaw, sx: sc, sy: sc, sz: sc, r: model[yk].radius * sc, street: true, ...shade });
      streetTrees++;
    }
  }
  // cap: uniform thinning keeps the pattern (street trees are never dropped)
  const treeCap = T.cap + streetTrees; let thinned = 0;
  const keptTrees = trees.length > treeCap ? trees.filter(t => { const keep = t.street || rng() < (T.cap / (trees.length - streetTrees)); if (!keep) thinned++; return keep; }) : trees;
  orientCrowns(keptTrees, SP.broadleaf, island.terrain.meta.sun);
  for (const t of keptTrees) { push(t.kind, t); bases.push(t); }

  // ---- bushes -----------------------------------------------------------------------------------------------------------------------------------
  const B = P.bush; let bushCount = 0; const bushes = [];
  const tryBush = (x, z, why) => {
    const h = ctx.groundY(x, z);
    if (h < T.minH || ctx.slope(x, z) > 0.6 || ctx.cover(x, z) < 0.2 || ctx.isWater(x, z, 2)) return bump('bush-ground');
    const bk = kindOf('bush'), s = scaleOf('bush'), reason = room(x, z, model[bk].radius * s, { walk: B.walkMargin, bld: 1.5, corr: 1 }); if (reason) return bump('bush-' + reason.split(':')[0]);
    if (onRoad(x, z, model[bk].radius * s + 0.6) || nearProp(x, z, 0.9)) return bump('bush-road');
    bushes.push({ kind: bk, r: model[bk].radius * s, x, y: h - 0.08, z, yaw: rng() * Math.PI * 2, sx: s, sy: s * (0.85 + rng() * 0.3), sz: s, ...tint(1, 0.35), companion: why }); return true;
  };
  for (const t of keptTrees) {
    if (t.street || t.kind === 'conifer' && rng() < 0.5) continue;
    if (rng() > B.share) continue;
    const a = rng() * Math.PI * 2, d = t.r * 0.9 + 1.2 + rng() * 2.2;
    tryBush(t.x + Math.cos(a) * d, t.z + Math.sin(a) * d, 'tree');
  }
  for (let gz = -half; gz < half; gz += B.cell) for (let gx = -half; gx < half; gx += B.cell) {
    const x = gx + rng() * B.cell, z = gz + rng() * B.cell, f = focusFalloff(ctx, x, z, 1, T.far), n = fbm(x, z, T.forestScale, P.seed);
    const edge = smooth(T.forestLo - 0.12, T.forestLo, n) * (1 - smooth(T.forestHi, T.forestHi + 0.1, n));
    if (rng() > (B.base + B.edge * edge) * f.k * (island.town.nameAt(x, z) ? T.townKeep : 1)) continue;
    tryBush(x, z, 'free');
  }
  const keptBushes = bushes.length > B.cap ? bushes.filter(() => rng() < B.cap / bushes.length) : bushes;
  for (const b of keptBushes) push(b.kind, b);

  // ---- hedges along the walkable rectangle ---------------------------------------------------------------------------------------------------------
  let hedgeCount = 0; const hk = kindOf('hedge'), hedgeBushes = [];
  {
    const b = station.bounds, o = station.root.position, H = P.hedge, d = H.offset;
    const x0 = b.x0 + o.x - d, x1 = b.x1 + o.x + d, z0 = b.z0 + o.z - d, z1 = b.z1 + o.z + d;
    const step = model[hk].size[0] * H.overlap;
    const borderTrees = keptTrees.filter(t => t.x >= x0 - 7 && t.x <= x1 + 7 && t.z >= z0 - 7 && t.z <= z1 + 7);
    const hedgeRng = rngFrom(hash32(P.seed, 43));
    const tryHedgeBush = (x, z, hedgeY, scale) => {
      const kind = pickWeighted(hedgeRng, SP.bush.models), size = model[kind].size;
      const r = Math.hypot(size[0], size[2]) * scale / 2, y = ctx.groundY(x, z);
      if (y < T.minH || Math.abs(y - hedgeY) > 0.45 || ctx.isWater(x, z, 1) || ctx.slope(x, z) > 0.6) return;
      if (room(x, z, r, { corr: 1.5 }) || onRoad(x, z, r + 1.2) || nearProp(x, z, r + 0.4)) return;
      if (borderTrees.some(t => Math.hypot(t.x - x, t.z - z) < r + 0.55)) return;
      if (hedgeBushes.some(bush => Math.hypot(bush.x - x, bush.z - z) < 2.4)) return;
      const shrub = { kind, r, x, y: y - 0.06, z, yaw: hedgeRng() * Math.PI * 2, sx: scale, sy: scale * 0.95, sz: scale, tint: 0.94 };
      hedgeBushes.push(shrub);
      push(kind, shrub);
    };
    const edges = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]]; // from, to, outward normal
    for (const [ax, az, bx, bz, nx, nz] of edges) {
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let s = step / 2; s < len - step / 2; s += step) {
        const x = ax + ux * s, z = az + uz * s;
        // Keep the original sampling sequence for the seeded grass pass below.
        const wasGap = rng() < 0.06;
        const y = ctx.groundY(x, z);
        if (y < T.minH || ctx.isWater(x, z, 1) || ctx.slope(x, z) > 0.8) { bump('hedge-ground'); continue; }
        if (ctx.obstacle(x, z, 1.0, ['walk', 'bld', 'corr', 'prop', 'town'], { corr: 1.5 })) { bump('hedge-blocked'); continue; }
        if (onRoad(x, z, 2.2) || nearProp(x, z, 1.0)) { bump('hedge-road'); continue; }
        // Let low runs expose the shrubs behind the clipped hedge. Keep the
        // planting centres and safety clearances along the footpath unchanged.
        const mass = smooth(0.22, 0.76, noise2(x, z, 10.4, P.seed + 29));
        const height = (0.40 + 0.82 * mass + 0.22 * noise2(x, z, 3, P.seed + 36)) * (wasGap ? 0.54 : 1);
        const color = wasGap ? { tint: 1 } : tint(1, 0.2);
        push(hk, { matrix: facing(x, y - 0.03, z, nx, nz, height), ...color, hedge: true, x, z, y, r: 1.2 });
        hedgeCount++;
        // Keep most of the clipped row open to view and add depth at selected clusters and tree feet.
        const nearCorner = Math.min(s, len - s) < 6;
        const nearTree = borderTrees.some(t => Math.hypot(t.x - x, t.z - z) < 5);
        const cluster = noise2(x, z, 9, P.seed + 37) > 0.61 || mass < 0.29;
        if ((nearCorner || nearTree || cluster) && hedgeRng() > 0.26) {
          const shift = (hedgeRng() - 0.5) * step;
          tryHedgeBush(x + ux * shift - nx * 0.64, z + uz * shift - nz * 0.64, y, 0.41 + hedgeRng() * 0.09);
        }
        if ((nearCorner || nearTree) && hedgeRng() > 0.32) {
          tryHedgeBush(x + nx * 1.25, z + nz * 1.25, y, 0.65 + hedgeRng() * 0.14);
        }
      }
    }
    const border = { rows: items[hk] ?? [], x1, z1, seed: P.seed, bushes: SP.bush, models: model,
      ctx, room, nearProp, onRoad, addShrub(shrub) {
        hedgeBushes.push(shrub);
        push(shrub.kind, shrub);
      } };
    lawnBorder(border);
    fieldBorder(border);
    dressHedge(model[hk]);
    seatBorder(border.rows, hedgeBushes, island.transition, ctx);
  }

  // ---- grass: tuft rings at tree feet and clusters along roads and walls ----
  const Gp = P.grass, tufts = [];
  const paintedSward = worldBase.ground?.islandSward;
  const makeTuft = (x, z, hy, flower = Gp.flowerShare) => {
    const sp = rng() < flower ? 'flower' : 'grass', s = scaleOf(sp);
    const kind = kindOf(sp), yaw = rng() * Math.PI * 2, h = s * (0.8 + rng() * 0.5);
    return { kind, x, y: hy - 0.02, z, yaw, sx: s, sy: h, sz: s, ...tint(1, 0.35) };
  };
  for (const t of [...keptTrees, ...keptBushes]) {
    if (t.street) continue;
    const heading = paintedSward ? rng() * Math.PI * 2 : 0;
    const groups = paintedSward && t.r >= 1.65 && focusFalloff(ctx, t.x, t.z).d < 120 ? 2 : 1;
    for (let i = 0; i < Gp.perTree * groups; i++) {
      const angle = paintedSward
        ? heading + Math.floor(i / Gp.perTree) * Math.PI + (i % Gp.perTree - 0.5) * 0.26
        : rng() * Math.PI * 2;
      const radius = (t.r ?? 1) * 0.35;
      const distance = paintedSward ? radius + 0.53 + rng() * 0.55 : radius + 0.8 + rng() * 1.5;
      const x = t.x + Math.cos(angle) * distance, z = t.z + Math.sin(angle) * distance;
      if (ctx.cover(x, z) > 0.3 && !onRoad(x, z, 0.5)) {
        // The meadow already carries wildflowers. Keep the roots low and green.
        const tuft = makeTuft(x, z, ctx.groundY(x, z), paintedSward ? 0 : Gp.flowerShare);
        if (paintedSward) tuft.sy *= 0.71;
        tufts.push(tuft);
      }
    }
  }
  const rootGrass = tufts.length;
  // open meadow around the focus points: patchy, `meadowBoost` over the old density (the foreground was bare), flower patches on a 14 m noise
  let open = 0, edge = 0;
  const meadowWeight = (x, z) => 0.25 + noise2(x, z, 22, P.seed + 5) * 1.2;
  const meadowFlowers = (x, z) => Gp.flowerShare * (0.3 + 1.6 * smooth(0.45, 0.7, noise2(x, z, 14, P.seed + 9)));
  const openReject = (x, z, y, lawn = false) => {
    if (y < T.minH || ctx.slope(x, z) > 0.6 || (!lawn && ctx.cover(x, z) < Gp.coverMin) || ctx.isWater(x, z, 1.5)) return 'grass-ground';
    if (ctx.obstacle(x, z, 0.3, lawn ? ['bld', 'prop', 'town', 'solid'] : ['walk', 'bld', 'prop', 'town'], lawn ? null : { walk: 0.8 })) return lawn ? 'grass-lawn-blocked' : 'grass-blocked';
    if (onRoad(x, z, 0.6) || nearProp(x, z, 0.5)) return 'grass-road';
    return null;
  };
  if (!paintedSward) {
    for (const [fx, fz, R] of Gp.radius) for (let gz = fz - R; gz < fz + R; gz += Gp.cell) for (let gx = fx - R; gx < fx + R; gx += Gp.cell) {
      const x = gx + rng() * Gp.cell, z = gz + rng() * Gp.cell;
      if (Math.hypot(x - fx, z - fz) > R) continue;
      if (rng() > Gp.p * Gp.meadowBoost * meadowWeight(x, z) * (1 - smooth(R * 0.6, R, Math.hypot(x - fx, z - fz)) * 0.8)) continue;
      if (island.town.nameAt(x, z)) continue;
      const y = ctx.groundY(x, z);
      const reason = openReject(x, z, y);
      if (reason) { bump(reason); continue; }
      tufts.push(makeTuft(x, z, y, meadowFlowers(x, z))); open++;
    }
  }
  // verges: both sides of every road near the focus points, `edge.reach` m beyond the kerb, thicker and with more flowers than the open meadow
  const E = Gp.edge;
  for (const r of ctx.roads) {
    if (r.halfW < 1 || P.skipRoads.test(r.name)) continue;
    for (let s = rng() * E.step; s < r.length; s += E.step) {
      const q = r.pts[Math.round(s)]; if (!q) break;
      if (!Gp.radius.some(([fx, fz, R]) => Math.hypot(q.x - fx, q.z - fz) < R * E.reachFocus)) continue;
      for (const side of [-1, 1]) {
        if (rng() > E.p * (0.35 + noise2(q.x, q.z, 18, P.seed + 7) * 1.3)) continue;
        const d = r.halfW + E.reach[0] + rng() * (E.reach[1] - E.reach[0]), x = q.x - q.tz * side * d + (rng() - 0.5) * 0.6, z = q.z + q.tx * side * d + (rng() - 0.5) * 0.6, y = ctx.groundY(x, z);
        if (y < T.minH || ctx.slope(x, z) > 0.6 || ctx.cover(x, z) < Gp.edge.coverMin || ctx.isWater(x, z, 1.5)) { bump('edge-ground'); continue; }
        if (ctx.obstacle(x, z, 0.3, ['walk', 'bld', 'prop', 'town'], { walk: 0.8 })) { bump('edge-blocked'); continue; }
        const rd = ctx.roadDist(x, z, 14, r.i ?? ctx.roads.indexOf(r)); if (rd && rd.over < 0.4) { bump('edge-road'); continue; }
        if (nearProp(x, z, 0.5)) { bump('edge-prop'); continue; }
        tufts.push(makeTuft(x, z, y, E.flower)); edge++;
      }
    }
  }
  const beforeWalls = tufts.length;
  if (paintedSward) {
    const occupied = new Set(), wallRng = rngFrom(hash32(P.seed, 64));
    const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const addWallClump = (wallX, wallZ, dx, dz) => {
      const spacing = 3.4;
      const key = `${Math.floor(wallX / spacing)},${Math.floor(wallZ / spacing)}`;
      if (occupied.has(key) || wallRng() > 0.22) return;
      let placed = false;
      for (const tangent of [-0.28, 0.28]) {
        const x = wallX + dx * 0.86 + dz * tangent, z = wallZ + dz * 0.86 - dx * tangent;
        const y = ctx.groundY(x, z);
        if (y < T.minH || ctx.cover(x, z) < E.coverMin || ctx.slope(x, z) > 0.6 || ctx.isWater(x, z, 1.2)) continue;
        if (onRoad(x, z, 0.52) || nearProp(x, z, 0.35) || room(x, z, 0.3, { walk: 0.8 })) continue;
        tufts.push(makeTuft(x, z, y, 0.18));
        placed = true;
      }
      if (placed) occupied.add(key);
    };
    for (const s of [...island.town.solids].sort((a, b) => a.x0 - b.x0 || a.z0 - b.z0)) {
      for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
        const height = s.grid[iz * s.nx + ix];
        if (!height) continue;
        const x = s.x0 + (ix + 0.5) * s.cell, z = s.z0 + (iz + 0.5) * s.cell;
        for (const [dx, dz] of sides) {
          const nx = ix + dx, nz = iz + dz;
          if (nx >= 0 && nz >= 0 && nx < s.nx && nz < s.nz && s.grid[nz * s.nx + nx]) continue;
          if (s.y0 + height * s.step < ctx.groundY(x, z) + 0.8) break;
          addWallClump(x + dx * s.cell / 2, z + dz * s.cell / 2, dx, dz);
        }
      }
    }
  }
  const wallGrass = tufts.length - beforeWalls;
  const planted = tufts.length > Gp.cap ? tufts.filter(() => rng() < Gp.cap / tufts.length) : tufts;
  const habitats = paintedSward ? flowerBeds : [];
  const flowerKinds = new Set(SP.flower.models.map(m => m.id));
  const keptTufts = planted.filter(({ kind, x, z }) => !flowerKinds.has(kind) || !habitats.some(({ bounds: [x0, z0, x1, z1], feather }) =>
    x > x0 + feather && x < x1 - feather && z > z0 + feather && z < z1 - feather));
  // The station lawn has a separate seed and leaves the existing island batches intact.
  if (paintedSward && !dryRun) shadeStationTufts(station);
  const stationLawn = dryRun ? null : addStationLawn({
    station, brush, footings: worldBase.blocks?.footings,
    border: [...(items[hk] ?? []), ...hedgeBushes],
    groundMaterials: paintedSward ? [island.terrain.material, island.transition.material] : [],
    time: island.U.uTime,
    random: rngFrom(hash32(P.seed, 51)),
    heightAt: (x, z) => ctx.groundY(x + ctx.ox, z + ctx.oz) - ctx.oy,
    canGrow: (x, z) => {
      const wx = x + ctx.ox, wz = z + ctx.oz;
      return !island.town.nameAt(wx, wz) && !openReject(wx, wz, ctx.groundY(wx, wz), true);
    },
    shadeAt: (x, z) => smooth(0.31, 0.69, 0.7 * noise2(x, z, 14, P.seed + 17) + 0.3 * noise2(x, z, 4, P.seed + 19)),
    // Broad, oblique patches in station space give the paint a canopy-shadow shape.
    paintAt: (x, z) => {
      const u = x + 0.43 * z, v = z * 0.72;
      const field = 0.74 * noise2(u, v, 13, P.seed + 53)
        + 0.18 * noise2(u, v, 5, P.seed + 59)
        + 0.08 * noise2(u, v * 1.65, 2.8, P.seed + 61);
      const streaks = noise2(u, v * 2.6, 3.8, P.seed + 67);
      return 0.49 * smooth(0.39, 0.53, field) + 0.33 * smooth(0.52, 0.65, field) + 0.18 * streaks;
    },
  });
  for (const g of keptTufts) push(g.kind, g);
  const beds = plantFlowerBeds(ctx, habitats, SP.grass.models, P.seed);
  const wildflowers = [], countsWest = [];
  for (const [index, cluster] of [
    [-350.5, -511.65, .72, 26, .56, .64], [-346.3, -508.4, .86, 29, .56, .87],
    [-342.5, -512.2, .84, 26, .85, .56], [-340, -511.5, .55, 18, .56, .64],
    [-338.5, -506.8, 1.32, 43, .56, .87], [-335.9, -507.4, 1.13, 34, .85, .56],
    [-333.5, -512.8, 1.67, 68, .56, .87], [-331.6, -511.75, .74, 16, .56, .87],
    [-328.8, -513.4, 1.24, 38, .85, .56], [-326.1, -507.8, 1.42, 41, .56, .87],
    [-324.5, -507.2, .91, 22, .64, .87], [-321.2, -512.7, .73, 19, .56, .87],
  ].entries()) {
    const { roots } = growFlowerCluster(ctx, cluster, rngFrom(hash32(P.seed, 111, index)), .31, wildflowers);
    wildflowers.push(...roots);
    countsWest.push(roots.length);
  }
  beds.push({ name: 'west', flowers: wildflowers, counts: countsWest, grass: [] });
  const grassBands = plantGrassBands(ctx, habitats, P.seed);
  const meadowSward = plantShortSward(ctx, habitats, P.seed);
  const carpetMaterial = paintedSward ? hillsideBladeMaterial(island) : null;
  const grove = createGroveFloor({
    ctx, trees: keptTrees, bushes: keptBushes, params: T, seed: P.seed, root,
    gradientMap: station.ctx.mat.gradientMap, aerial,
  });
  // Plant after seeded scatter so the authored stands leave other cells unchanged.
  // Each group steps down from the ridge towards the open meadow.
  for (const [x, z, form, width, height, yaw] of [
    [1025, 554, 'B', 1.62, 1.41, .4], [1029, 551, 'A', 1.32, 1.06, 2],
    [1032, 554, 'C', .89, .72, 4], [1024, 560, 'D', 1.12, .93, 5],
    [1068, 547, 'C', 1.1, .94, .3], [1072, 544, 'A', 1.55, 1.28, 3],
    [1077, 546, 'D', 1.27, .93, 1], [1074, 549, 'B', .76, .69, 4],
    [1081, 543, 'C', .95, .71, 2],
    [1044, 514, 'A', 1.46, 1.36, 3], [1039, 516, 'C', 1.2, .98, 1],
    [1048, 517, 'D', 1.28, 1.09, 5], [1052, 514, 'B', .96, .81, 4],
    [1034, 511, 'B', 1.39, 1.17, 2], [1030, 515, 'C', 1.07, .82, 5],
    [1088, 502, 'D', 1.57, 1.26, 2], [1093, 505, 'C', 1.48, 1.1, 5],
    [1084, 505, 'B', 1.22, .95, 1], [1098, 501, 'A', 1.13, .89, 4],
    [166, -1234, 'C', .92, .69, 4], [169, -1236, 'A', .76, .58, 2],
    [163, -1237, 'D', 1.03, .88, 1],
    [195, -1238, 'B', .82, .63, 5], [192, -1240, 'C', .67, .51, 2],
    [198, -1237, 'D', .89, .72, .4],
  ]) {
    const kind = 'broadleaf' + form;
    const tree = { kind, x, y: ctx.groundY(x, z) - .2, z, yaw, sx: width, sy: height, sz: width,
      r: model[kind].radius * width, tint: .91 + .03 * yaw };
    keptTrees.push(tree);
    push(kind, tree);
    grove.obstacles.push({ x, z, r: .39 * width, h: 4 * height });
  }
  // In the cell above the south-east lawn the steep shoulder otherwise
  // selects a cedar. Change just the rendered specimen after the seeded
  // planting passes, before canopy shadows and all three LODs are built.
  const corner = items.conifer?.findIndex(t => t.x >= 375 && t.x < 384 && t.z >= 1032 && t.z < 1041);
  if (corner >= 0) {
    const [tree] = items.conifer.splice(corner, 1);
    tree.kind = 'broadleafD';
    tree.r = model[tree.kind].radius * tree.sx;
    push(tree.kind, tree);
  }
  const shade = paintedSward && !dryRun ? createSwardShadows(island, keptTrees, model, grove.shadeVolumes, grove.transmission) : null;
  if (shade) {
    Object.assign(carpetMaterial.uniforms, shade.uniforms);
    island.meadow.setSward({
      uniforms: carpetMaterial.uniforms,
      masks: { ...riverMask(island.river.mesh.geometry, worldBase.cascadeRocks.bend.geometry, island.terrain), ...shade.uniforms },
      shader: `uniform vec3 uSunDir, uSunColor;\n${BLADE_PAINT}`,
    });
  }
  if (!dryRun) for (const bed of beds) island.meadow.addFlowerBed(bed.name, bed.flowers);

  // ---- batches --------------------------------------------------------------------------------------------------------------------------------------
  let drawCalls = 0, triangles = 0; const counts = {}, lods = [], LP = table.vegetation.lod;
  drawCalls += grove.drawCalls;
  triangles += grove.triangles;
  const grassModels = new Set(SP.grass.models.map(({ id }) => id));
  for (const [kind, list] of Object.entries(items)) {
    const near = LP && model[kind].spec.near ? model[model[kind].spec.near] : null;
    if (near) { const lod = makeTreeLod({ far: model[kind], middle: model[model[kind].spec.middle], near, list, params: LP, materials, root, name: 'vegetation-' + kind }); lods.push(lod); drawCalls += lod.drawCalls; triangles += model[kind].tris * list.length; counts[kind] = list.length; continue; }
    const groups = grassModels.has(kind) ? partitionOpaqueInstances(model[kind], list, ISLAND_BATCH_CELL) : [list];
    for (const [index, batch] of groups.entries()) {
      const name = 'vegetation-' + kind + (groups.length > 1 ? '-cell-' + index : '');
      for (const mesh of makeBatches({ name, model: model[kind], materials, items: batch })) { root.add(mesh); drawCalls++; }
    }
    triangles += model[kind].tris * list.length; counts[kind] = list.length;
  }
  if (hedgeBushes.length) {
    const geometry = basalShoots();
    root.add(makeBatch({ name: 'vegetation-bank-shoots', model: { geometry },
      material: materials.card(model[hk]), items: hedgeBushes }));
    drawCalls++;
    triangles += geometry.index.count / 3 * hedgeBushes.length;
  }
  // Root grass and the folded blades are visible only in their own habitats, even in reflection views.
  for (const [index, { name, grass }] of grassBands.entries()) {
    const patchItems = {};
    for (const tuft of [...beds[index].grass, ...grass]) (patchItems[tuft.kind] ??= []).push(tuft);
    for (const [kind, list] of Object.entries(patchItems)) {
      const batchName = `vegetation-${name}-${kind}`;
      const batches = meadowSward[index].carpet
        ? [makeBatch({ name: batchName, model: model[kind], material: carpetMaterial, items: list })]
        : makeBatches({ name: batchName, model: model[kind], materials, items: list });
      for (const mesh of batches) {
        // Flower-bed base clumps can still use the existing island grass assets.
        // Only the sculpted Blender tuft variants use this distance tier.
        if (kind === 'meadowFan' || kind === 'meadowSweep') limitInstancedDetailDistance(mesh, MEADOW_DETAIL_DISTANCE);
        root.add(mesh);
      }
      drawCalls += batches.length;
      triangles += model[kind].tris * list.length;
      counts[kind] = (counts[kind] ?? 0) + list.length;
    }
  }
  if (meadowSward.length) {
    const material = shortSwardMaterial(station.ctx.mat.gradientMap, aerial, island.U.uTime);
    for (const { name, carpet, cells } of meadowSward) for (const [key, { kind, items: tiles }] of cells) {
      const mesh = makeBatch({ name: `vegetation-${name}-sward-${key}`, model: model[kind], material: carpet ? carpetMaterial : material, items: tiles });
      limitInstancedDetailDistance(mesh, MEADOW_DETAIL_DISTANCE);
      root.add(mesh);
      drawCalls++;
      triangles += model[kind].tris * tiles.length;
      counts[kind] = (counts[kind] ?? 0) + tiles.length;
    }
  }
  /** Called every frame with the camera; cheap unless the camera moved by `lod.step` m. Returns { near, far } counts of the LOD trees. */
  const update = camera => {
    camera.getWorldPosition(_cam);
    stationLawn?.update(_cam);
    shade?.update(_cam);
    grove.update(_cam);
    const r = { near: 0, far: 0 }; for (const l of lods) { const c = l.update(_cam); r.near += c.near; r.far += c.far; }
    return r;
  };
  if (!dryRun) scene.add(root);
  const summary = { sizeWarnings: model.warnings, trees: keptTrees.length, streetTrees, bushes: keptBushes.length + hedgeBushes.length, hedges: hedgeCount, hedgeBushes: hedgeBushes.length, grass: keptTufts.length, rootGrass, openGrass: open, edgeGrass: edge, wallGrass, flowers: keptTufts.filter(g => flowerKinds.has(g.kind)).length, thinned, stationLawn,
    grovePatches: grove.patches,
    flowerBeds: beds.map(({ name, grass, counts }) => ({ name, flowersPerCluster: counts, grass: grass.length })),
    grassBands: grassBands.map(({ name, counts }) => ({ name, tuftsPerBand: counts })),
    meadowSward: meadowSward.map(({ name, cells }) => ({ name, cells: cells.size, tiles: [...cells.values()].reduce((n, c) => n + c.items.length, 0) })) };
  const hillsideBatch = carpetMaterial && root.children.find(mesh => mesh.material === carpetMaterial);
  worldBase.scatter = { ...(worldBase.scatter ?? {}), veg: { root, trailObstacles: grove.obstacles, counts, summary, update, lods, materials, hillsideBatch, drawCalls, triangles, rejects, attempts, ms: +(performance.now() - t0).toFixed(1),
    trees: keptTrees.map(t => ({ kind: t.kind, x: t.x, z: t.z, r: t.r })), bushes: [...keptBushes, ...hedgeBushes].map(t => ({ kind: t.kind, x: t.x, z: t.z, r: t.r })), hedges: items[hk]?.map(h => ({ x: h.x, z: h.z })) ?? [], grass: keptTufts.map(t => ({ x: t.x, z: t.z })) } };
  console.info('[world-base] vegetation', JSON.stringify({ ...summary, drawCalls, triangles, ms: worldBase.scatter.veg.ms }));
  return worldBase.scatter.veg;
}

/**
 * Distance LOD of one far (light) model and its near (v2) model, per instance but without a mesh per tree. A far batch holds its own part of the island;
 * a tree that is near is collapsed there (zero matrix) and written into the near InstancedMesh(es) (capacity `nearMax`, nearest first). The camera
 * is only compared with the cells' boxes first, and nothing is recomputed until it moved `params.step` m. Hysteresis: near at < nearDist, far again at > nearDist + hysteresis.
 */
function makeTreeLod({ far: farModel, near, middle, list, params, materials, root, name }) {
  const cell = params.cell, key = r => Math.floor(r.x / cell) * 4096 + Math.floor(r.z / cell), nearMax = params.nearMax;
  const sorted = [...list].sort((a, b) => key(a) - key(b));
  const batchCell = farModel.spec.toonCrown === 'grove' ? GROVE_BATCH_CELL : ISLAND_BATCH_CELL;
  const groups = partitionOpaqueInstances(farModel, sorted, batchCell);
  const farSlots = new Map();
  const farMeshes = groups.flatMap((items, index) => {
    const groupName = groups.length > 1 ? `${name}-cell-${index}` : name;
    const meshes = makeBatches({ name: groupName, model: farModel, materials, items });
    const matrices = meshes[0].instanceMatrix.array.slice();
    const colors = meshes[0].instanceColor.array;
    items.forEach((item, slot) => farSlots.set(item, { meshes, matrices, colors, slot }));
    return meshes;
  });
  const dummy = Array.from({ length: nearMax }, () => ({ x: 0, y: 0, z: 0 })), nearMeshes = makeBatches({ name: name + '-near', model: near, materials, items: dummy });
  for (const m of nearMeshes) { m.count = 0; m.frustumCulled = false; }
  for (const m of farMeshes) root.add(m); for (const m of nearMeshes) root.add(m);
  const isNear = new Uint8Array(sorted.length), hidden = new Uint8Array(sorted.length);
  const cells = new Map();
  sorted.forEach((t, i) => { const k = key(t); let c = cells.get(k); if (!c) cells.set(k, (c = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, idx: [] })); c.idx.push(i); c.minX = Math.min(c.minX, t.x); c.maxX = Math.max(c.maxX, t.x); c.minZ = Math.min(c.minZ, t.z); c.maxZ = Math.max(c.maxZ, t.z); });
  // debug ?lod=near / ?lod=far: force every tree within `nearForceDist` m to v2 (still capped by nearMax), or none
  const lodForce = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lod');
  const useMiddle = middle && lodForce !== 'far';
  const [fadeStart, fadeEnd] = useMiddle ? params.middleFade : [0, 0];
  const middleMeshes = useMiddle ? makeBatches({ name: name + '-mid', model: middle, materials, items: sorted }) : [];
  const eye = new THREE.Vector2();
  if (useMiddle) {
    for (const mesh of middleMeshes) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      root.add(mesh);
    }
    // The two batches use complementary screen samples during the hand-off.
    // Their coverage follows the actual eye even between cell updates.
    for (const [mesh, mid] of [[farMeshes[0], false], [middleMeshes[0], true]]) {
      const material = mesh.material, compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + '-grove-fade';
      material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.uGroveEye = { value: eye };
        shader.uniforms.uGroveFade = { value: new THREE.Vector2(fadeStart, fadeEnd) };
        shader.uniforms.uGroveMiddle = { value: mid };
        shader.vertexShader = 'uniform vec2 uGroveEye, uGroveFade; varying float vGroveDistance;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            vGroveDistance = smoothstep(uGroveFade.x, uGroveFade.y, length(instanceMatrix[3].xz - uGroveEye));`);
        shader.fragmentShader = 'uniform bool uGroveMiddle; varying float vGroveDistance;\n' +
          shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            float threshold = fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
            if ((threshold < vGroveDistance) == uGroveMiddle) discard;`);
      };
    }
  }
  const nearDist = lodForce === 'far' ? -1 : lodForce === 'near' ? (params.nearForceDist ?? 400) : params.nearDist;
  const cellList = [...cells.values()];
  let far = 0, reach = 0, scale = 0, lastX = Infinity, lastZ = Infinity, nearCount = 0;
  const update = cam => {
    eye.set(cam.x, cam.z);
    if (scale !== plantReach.value) { scale = plantReach.value; far = nearDist * scale; reach = Math.max(0, far + params.hysteresis); lastX = Infinity; }
    if (Math.hypot(cam.x - lastX, cam.z - lastZ) < params.step) return { near: nearCount, far: sorted.length - nearCount };
    lastX = cam.x; lastZ = cam.z;
    const cand = [];
    for (const c of cellList) {
      const dx = Math.max(c.minX - cam.x, 0, cam.x - c.maxX), dz = Math.max(c.minZ - cam.z, 0, cam.z - c.maxZ);
      if (dx * dx + dz * dz > reach * reach) continue;
      for (const i of c.idx) { const t = sorted[i], d = Math.hypot(t.x - cam.x, t.z - cam.z); if (d < far || (isNear[i] && d < reach)) cand.push([d, i]); }
    }
    cand.sort((a, b) => a[0] - b[0]); if (cand.length > nearMax) cand.length = nearMax;
    const chosen = new Set(cand.map(c => c[1])), changed = new Set();
    // Include one update step of padding so an instance is already present
    // in the other batch before the first screen sample changes hands.
    let middleCount = 0;
    for (const c of cellList) {
      const dx = Math.max(c.minX - cam.x, 0, cam.x - c.maxX), dz = Math.max(c.minZ - cam.z, 0, cam.z - c.maxZ);
      const inReach = dx * dx + dz * dz <= Math.max(reach, fadeEnd + params.step) ** 2;
      for (const i of c.idx) {
        if (!inReach && !hidden[i]) continue;
        const want = chosen.has(i);
        isNear[i] = want ? 1 : 0;
        const t = sorted[i], d = useMiddle && !want ? Math.hypot(t.x - cam.x, t.z - cam.z) : Infinity;
        const hide = want || d < fadeStart - params.step;
        const drawMiddle = d < fadeEnd + params.step;
        if (!drawMiddle && hide === !!hidden[i]) continue;
        const { meshes, matrices, colors, slot } = farSlots.get(t);
        const start = slot * 16;
        if (drawMiddle) {
          for (const mesh of middleMeshes) {
            mesh.instanceMatrix.array.set(matrices.subarray(start, start + 16), middleCount * 16);
            mesh.instanceColor.array.set(colors.subarray(slot * 3, slot * 3 + 3), middleCount * 3);
          }
          middleCount++;
        }
        if (hide === !!hidden[i]) continue;
        hidden[i] = hide ? 1 : 0;
        for (const mesh of meshes) {
          const far = mesh.instanceMatrix.array;
          if (hide) far.fill(0, start, start + 16);
          else far.set(matrices.subarray(start, start + 16), start);
          changed.add(mesh);
        }
        // Far instance colours are never changed when a tree is hidden.
      }
    }
    for (const mesh of changed) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of middleMeshes) {
      mesh.count = middleCount;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    // the near meshes: the chosen trees, nearest first
    nearCount = cand.length;
    for (const m of nearMeshes) {
      cand.forEach(([, i], n) => {
        const { matrices, colors, slot } = farSlots.get(sorted[i]);
        m.instanceMatrix.array.set(matrices.subarray(slot * 16, slot * 16 + 16), n * 16);
        m.instanceColor.array.set(colors.subarray(slot * 3, slot * 3 + 3), n * 3);
      });
      m.count = nearCount; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    }
    return { near: nearCount, far: sorted.length - nearCount };
  };
  return { kind: farModel.id, update, drawCalls: farMeshes.length + nearMeshes.length + middleMeshes.length, cells: cellList.length, get nearCount() { return nearCount; }, total: sorted.length, nearMeshes, farMeshes, middleMeshes };
}
