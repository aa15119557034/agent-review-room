import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from '../upstream/petalwake/vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from '../upstream/petalwake/vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import { U, World, ENV, applyEnv } from '../upstream/petalwake/src/core/ctx.js';
import { Terrain, loadImage, makeNoiseTexture } from '../upstream/petalwake/src/world/terrain.js';
import { Sky } from '../upstream/petalwake/src/world/sky.js';
import { CloudBaker } from '../upstream/petalwake/src/world/clouds.js';
import { Water } from '../upstream/petalwake/src/world/water.js';
import { River } from '../upstream/petalwake/src/world/river.js';
import { Meadow } from '../upstream/petalwake/src/world/meadow.js';
import { Town } from '../upstream/petalwake/src/world/town.js';
import { addHarbourFacades, addHarbourQuayProps } from './city-harbour.js';
import { addHarbourCart } from './harbour-cart.js';
import { Props } from '../upstream/petalwake/src/world/props.js';
import { heightAt as stationHeight } from '../upstream/sakuragaoka/src/world/layout.js';
import { gravelShelf } from './shore-water.js';
import { createGroundTransition } from './transition.js';

export const stationPlacement = Object.freeze({
  x: 280, y: 8, z: 900, position: Object.freeze([280, 8, 900]), rotationY: 0,
  width: 184, depth: 225,
  bounds: Object.freeze({ minX: -92, maxX: 92, minZ: -97, maxZ: 128 }),
});

const stationRect = { minX: 188, maxX: 372, minZ: 803, maxZ: 1028 };
const blend = 32;
const inRect = (x, z, margin = 0) => x >= stationRect.minX - margin && x <= stationRect.maxX + margin
  && z >= stationRect.minZ - margin && z <= stationRect.maxZ + margin;

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// Irregular ribbons on the dry shoulders above the falls. Bake before
// Meadow caches flower coverage, so its coarse cells and ground wash agree.
function paintRiverFlowers(terrain) {
  const n = terrain.splatN, cell = World.size / n;
  const drifts = [
    [-192, -461, 9, 3.8, 53], [-177, -452, 11, 5, 34], [-172, -440, 7, 4, 59],
    [-181, -478, 8, 4, 46], [-171, -472, 11, 4, 55], [-159, -462, 11, 4, 42],
    [-141, -451, 12, 5, 42], [-153, -436, 8, 3, 39],
  ];
  for (const [x, z, length, width, strength] of drifts) {
    const ix = Math.floor((x + World.half) / cell), iz = Math.floor((z + World.half) / cell);
    const size = Math.ceil(length / cell);
    for (let j = iz - size; j <= iz + size; j++) for (let i = ix - size; i <= ix + size; i++) {
      const k = (j * n + i) * 4;
      if (terrain.splat[k + 3] < 185 || terrain.splat[k + 2] > 218) continue;
      const dx = (i + 0.5) * cell - World.half - x, dz = (j + 0.5) * cell - World.half - z;
      const u = (dx * 0.81 + dz * 0.586) / length;
      const v = (dz * 0.81 - dx * 0.586) / width + 0.29 * Math.sin(5.1 * u);
      const gain = Math.max(0, 1 - u * u - v * v) * (0.76 + 0.24 * Math.sin(10 * u + 2 * v));
      terrain.splat[k] = Math.max(terrain.splat[k], Math.round(strength * gain * 1.8));
    }
  }
}

function clearStationVegetation(terrain) {
  const S = terrain.splatN, cell = World.size / S;
  const fadeWidth = 12;
  const reach = cell + fadeWidth;
  for (let iz = 0; iz < S; iz++) {
    const z = (iz + 0.5) * cell - World.half;
    if (z < stationRect.minZ - reach || z > stationRect.maxZ + reach) continue;
    for (let ix = 0; ix < S; ix++) {
      const x = (ix + 0.5) * cell - World.half;
      if (!inRect(x, z, reach)) continue;
      const dx = Math.max(stationRect.minX - x, 0, x - stationRect.maxX);
      const dz = Math.max(stationRect.minZ - z, 0, z - stationRect.maxZ);
      // A zero texel guard keeps bilinear grass/flower samples zero throughout
      // the core, including corners. Outside it, retain the original field's
      // species and wetness while its cover returns gradually over 12 metres.
      const t = THREE.MathUtils.clamp((Math.hypot(dx, dz) - cell) / fadeWidth, 0, 1);
      const cover = t * t * (3 - 2 * t);
      const index = (iz * S + ix) * 4;
      terrain.splat[index] = Math.round(terrain.splat[index] * cover);
      terrain.splat[index + 3] = Math.round(terrain.splat[index + 3] * cover);
    }
  }
  // The original bitmap and CPU pixels are separate; replace the GPU texture as well.
  const texture = new THREE.DataTexture(terrain.splat, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  terrain.splatTex.dispose();
  terrain.splatTex = texture;
  U.uSplatTex.value = texture;
}

/** Clear only background lots/approaches before Meadow creates its first cells. */
export function clearVegetationAreas(terrain, areas, localToWorld, feather = null) {
  const S = terrain.splatN, cell = World.size / S, changed = new Set();
  const point = new THREE.Vector3();
  for (const area of areas) {
    const bounds = new THREE.Box3();
    for (const x of [area.minX, area.maxX]) for (const z of [area.minZ, area.maxZ]) {
      bounds.expandByPoint(point.set(x, 0, z).applyMatrix4(localToWorld));
    }
    // Include both bilinear contributors at the edge; this is a texel-support
    // guard, not an extra geometric margin around the supplied rectangles.
    const ix0 = Math.max(0, Math.floor((bounds.min.x + World.half) / cell - 0.5));
    const ix1 = Math.min(S - 1, Math.ceil((bounds.max.x + World.half) / cell - 0.5));
    const iz0 = Math.max(0, Math.floor((bounds.min.z + World.half) / cell - 0.5));
    const iz1 = Math.min(S - 1, Math.ceil((bounds.max.z + World.half) / cell - 0.5));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const index = (iz * S + ix) * 4;
      if (terrain.splat[index] || terrain.splat[index + 3]) changed.add(index);
      terrain.splat[index] = terrain.splat[index + 3] = 0;
    }
  }
  const featherStats = feather ? featherVegetation(terrain, areas, localToWorld, feather, changed) : null;
  // clearStationVegetation made this DataTexture share the CPU array. Updating
  // it in place preserves all existing shader references and texture ownership.
  terrain.splatTex.needsUpdate = true;
  return { areas, changedTexels: changed.size, texelSizeM: cell, feather: featherStats, channels: 'R flowers / A grass; G species and B wetness retained' };
}

// Feather flowers outside the protected footprint. The hard clear already includes
// all bilinear support texels; attenuating grass again can erase another whole 3m
// row even with a sub-metre ramp. Preserve A so lawn can recover at the hard edge.
function featherVegetation(terrain, areas, localToWorld, { flowers = 8, jitter = 2.5 }, cleared) {
  const S = terrain.splatN, cell = World.size / S, inverse = localToWorld.clone().invert();
  const reach = cell + flowers + jitter;
  const world = new THREE.Box3(), point = new THREE.Vector3();
  for (const area of areas) for (const x of [area.minX - reach, area.maxX + reach]) for (const z of [area.minZ - reach, area.maxZ + reach])
    world.expandByPoint(point.set(x, 0, z).applyMatrix4(localToWorld));
  const ix0 = Math.max(0, Math.floor((world.min.x + World.half) / cell)), ix1 = Math.min(S - 1, Math.ceil((world.max.x + World.half) / cell));
  const iz0 = Math.max(0, Math.floor((world.min.z + World.half) / cell)), iz1 = Math.min(S - 1, Math.ceil((world.max.z + World.half) / cell));
  const hash = (x, z) => { const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); };
  const smooth = t => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  // Value noise at ~6 m so the edge wanders in lobes instead of per-texel speckle.
  const noise = (x, z) => {
    const fx = x / 6, fz = z / 6, x0 = Math.floor(fx), z0 = Math.floor(fz), tx = smooth(fx - x0), tz = smooth(fz - z0);
    const a = hash(x0, z0), b = hash(x0 + 1, z0), c = hash(x0, z0 + 1), d = hash(x0 + 1, z0 + 1);
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  };
  let touched = 0;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const index = (iz * S + ix) * 4;
    if (cleared.has(index) || !terrain.splat[index]) continue;
    point.set((ix + 0.5) * cell - World.half, 0, (iz + 0.5) * cell - World.half);
    const wx = point.x, wz = point.z; point.applyMatrix4(inverse);
    let d = Infinity;
    for (const a of areas) d = Math.min(d, Math.hypot(Math.max(a.minX - point.x, 0, point.x - a.maxX), Math.max(a.minZ - point.z, 0, point.z - a.maxZ)));
    // Distance beyond the bilinear guard texel, shifted by the wandering noise.
    const e = d - cell + (noise(wx, wz) - 0.5) * 2 * jitter;
    const kR = smooth(e / flowers);
    if (kR >= 1) continue;
    const next = Math.round(terrain.splat[index] * kR);
    if (next === terrain.splat[index]) continue;
    terrain.splat[index] = next;
    touched++;
  }
  return { flowerFadeM: flowers, jitterM: jitter, texels: touched };
}

async function loadProps(assetBase, terrain) {
  const placements = await json(`${assetBase}/terrain/props.json`);
  const loader = new GLTFLoader();
  let removed = 0, reseated = 0;
  const loaded = await Promise.all(Object.entries(placements).map(async ([name, placements]) => {
    const [gltf, info] = await Promise.all([
      loader.loadAsync(`${assetBase}/models/${name}.glb`), json(`${assetBase}/models/${name}.json`),
    ]);
    const list = placements.filter(([x, , z, , scale]) => {
      const remove = inRect(x, z, info.radius * scale);
      if (remove) removed++;
      return !remove;
    }).map((placement) => {
      const [x, , z] = placement;
      if (!inRect(x, z, blend)) return placement;
      reseated++;
      return [x, terrain.heightAt(x, z), ...placement.slice(2)];
    });
    return { name, gltf, info, list };
  }));
  return { props: new Props(loaded), removed, reseated };
}

/** Art round 14: new sky palette + cloud look from sky.json, flagged on through uFog.z (the old sky is every uniform at zero). */
export function applySkyLook(p) {
  U.uSkyZenith.value.fromArray(p.zenith);
  U.uSkyMid.value.fromArray(p.mid);
  U.uSunHalo.value.fromArray(p.halo);
  U.uFog.value.z = 1;
  U.uSkyP0.value.set(...p.bandSun, p.bandSunK);
  U.uSkyP1.value.set(...p.bandAnti, p.bandAntiK);
  U.uSkyP2.value.set(p.zenithPow, p.haloWide, p.haloMid, p.haloTight);
  U.uSkyP3.value.set(p.haloCore, p.dither, p.antiDarken, p.sunSideWidth);
  U.uSkyP4.value.set(...p.low, p.lowK);
  const c = p.cloud;
  U.uCloudP0.value.set(...c.sunTint, c.sunGain);
  U.uCloudP1.value.set(...c.shadeLow, c.ambGain);
  U.uCloudP2.value.set(...c.shadeTop, c.cirrus);
  U.uCloudP3.value.set(c.rimGain, c.rimPower, c.density, c.scale);
}

// The Last Lantern's three pale infills sit on the tapered east gable.
// Keep the source walls and their LODs intact. These returns join the
// existing dressed-stone batch before it casts the town's baked shadow.
function seatInnStones(town) {
  const inn = town.buildings.find(b => b.town === 'cairnwick' && b.id === 'v_inn');
  if (!inn) return;
  const trim = town.group.getObjectByName('cairnwick-trim');
  const local = new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(inn.yaw)).setPosition(...inn.pos);
  const parts = [trim.geometry];

  // Outward face, height and depth at the original panel centres, then
  // course height, width, atlas row and base tint. Local -X faces the yard.
  for (const [face, y, z, h, w, row, colour] of [
    [5.931, 3.763, 4.236, .316, .444, 4, 0xb19b7d],
    [5.944, 2.639, 4.806, .424, .628, 2, 0xb19a7a],
    [5.977, 1.933, 5.640, .302, .552, 1, 0xae9676],
  ]) {
    // A short bed of mortar returns into the original wall below the lip.
    for (const bed of [false, true]) {
      const stone = new RoundedBoxGeometry(.16, bed ? .029 : h, bed ? w - .032 : w,
        bed ? 1 : 2, bed ? .009 : .024);
      const { position, normal, uv } = stone.attributes;
      const count = position.count, tint = new Uint8Array(count * 4), ao = new Float32Array(count);
      const base = new THREE.Color(bed ? 0x857867 : colour);
      for (let i = 0; i < count; i++) {
        const a = position.getX(i), b = position.getY(i), c = position.getZ(i);
        const rise = b - (bed ? h * .5 - .001 : 0);
        const chip = .004 * Math.sin(13 * c + row) * Math.sin(9 * rise + row);
        position.setXYZ(i, -face + .08 + a + .041 * rise + .021 * c + chip + (bed ? .033 : 0),
          y + rise + .007 * c, z + c);
        // Use one existing ashlar cell per block, in the trim stream's
        // float UV range above the source mesh's signed 16-bit coordinates.
        uv.setXY(i, 256 * (128 + (row - 1 + .5 * (row % 2) + .022 + .956 * uv.getX(i)) / 5),
          256 * (row + .022 + .956 * uv.getY(i)) / 6);
        const down = Math.max(0, -normal.getY(i));
        const shade = bed ? .80 : .92 + .18 * b / h - .24 * down;
        const k = 4 * i;
        tint[k] = Math.round(255 * (base.r * shade) ** (1 / 2.2));
        tint[k + 1] = Math.round(255 * (base.g * shade) ** (1 / 2.2));
        tint[k + 2] = Math.round(255 * (base.b * shade) ** (1 / 2.2));
        tint[k + 3] = 255;
        ao[i] = bed ? .67 : .92 - .24 * down - .38 * THREE.MathUtils.smoothstep(a, -.078, .012);
      }
      stone.deleteAttribute('uv');
      stone.setAttribute('aUv', uv);
      stone.setAttribute('aCol', new THREE.BufferAttribute(tint, 4, true));
      stone.setAttribute('aMw', new THREE.Uint8BufferAttribute(new Uint8Array(count).fill(16), 1));
      stone.setAttribute('aAo', new THREE.Float32BufferAttribute(ao, 1));
      stone.setIndex(Array.from({ length: count }, (_, i) => i));
      parts.push(stone.applyMatrix4(local));
    }
  }
  const joined = mergeGeometries(parts, false);
  town.tris += (joined.index.count - trim.geometry.index.count) / 3;
  trim.geometry = joined;
  for (const part of parts) part.dispose();
}

/** Adopt the native island into the caller's renderer and scene, without starting the game. */
export async function createIsland({ scene, renderer, camera, assetBase = '/assets', timeOfDay = 'evening' }) {
  if (!['afternoon', 'evening', 'night'].includes(timeOfDay)) throw new Error('Unknown time of day: ' + timeOfDay);
  // Night keeps the original terrain bake as low moonlight.
  const [evening, night] = await Promise.all([
    timeOfDay === 'evening' ? json(new URL('./evening.json', import.meta.url)) : null,
    timeOfDay === 'night' ? json(new URL('./night.json', import.meta.url)) : null,
  ]);
  if (evening) ENV.evening = evening.env;
  if (night) ENV.night = night.env;
  applyEnv(timeOfDay);
  const skyNew = new URLSearchParams(location.search).get('sky') !== 'old';
  const skyLook = skyNew ? night?.sky ?? (await json(new URL('./sky.json', import.meta.url)))[timeOfDay] : null;
  if (skyLook) applySkyLook(skyLook);
  U.uTime.value = 0;
  U.uShadowOn.value = 0;
  U.uRider.value.set(1e6, 1e6, 1e6, 0);
  U.uRiderVel.value.set(0, 0, 0);
  const noise = makeNoiseTexture();
  U.uNoiseTex.value = noise.texture;
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  for (const name of ['uWakeTex', 'uStripTex', 'uShadowTex', 'uTownSh0', 'uTownSh1', 'uTownMask0', 'uTownMask1']) U[name].value = blank;

  const clouds = new CloudBaker(renderer);
  if (skyLook) {
    clouds.mat.uniforms.uCoverage.value = skyLook.cloud.coverage;
    clouds.mat.uniforms.uSeed.value.fromArray(skyLook.cloud.seed);
  }
  // Let the driver link the bake shader while the town and terrain load.
  // The actual bake still waits for the terrain's sun and sky uniforms.
  if (renderer.extensions.has('KHR_parallel_shader_compile')) {
    const target = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(clouds.acc);
      renderer.compile(clouds.scene, clouds.cam);
    } finally {
      renderer.setRenderTarget(target);
    }
  }

  // Town.load intentionally tolerates absent assets upstream. This fixture requires a real port.
  const index = await json(`${assetBase}/town/index.json`);
  if (!index.towns.some((town) => town.id === 'larkhaven')) throw new Error('Petalwake assets contain no Larkhaven harbour.');
  await json(`${assetBase}/town/masks.json`);
  const [terrain, town, marks, contacts, bank, dressing] = await Promise.all([
    Terrain.load(renderer, assetBase), Town.load(renderer, assetBase),
    loadImage(new URL('./surface-marks.png', import.meta.url)),
    loadImage(new URL('./pool-contacts.png', import.meta.url)),
    loadImage(new URL('./bank-shade.png', import.meta.url)),
    loadImage(new URL('./dressed-stone.png', import.meta.url)),
  ]);
  // Terrain already uses all 16 fragment samplers. Its normal array only
  // reads RGB. Pack the linear masks into spare alpha planes before
  // the first upload, so all ground passes share the same filtered marks.
  const normals = terrain.material.uniforms.uMatN.value.image;
  const { width, height } = normals;
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  function readMask(image) {
    if (image.width !== width || image.height !== height) throw Error('Surface bake size differs from terrain');
    ctx.drawImage(image, 0, 0);
    image.close();
    return ctx.getImageData(0, 0, width, height).data;
  }
  const pixels = readMask(marks), levels = readMask(contacts), shade = readMask(bank);
  const stride = pixels.length;
  for (let i = 0; i < stride; i += 4) {
    // Rock contacts sampled at the trough, mean water level and crest.
    normals.data[i + 3] = levels[i];
    normals.data[stride + i + 3] = levels[i + 1];
    normals.data[2 * stride + i + 3] = levels[i + 2];
    normals.data[3 * stride + i + 3] = pixels[i];     // ground: dry earth
    normals.data[5 * stride + i + 3] = pixels[i + 1]; // pebbles: wet shingle
    normals.data[4 * stride + i + 3] = pixels[i + 2]; // sand: foam pocket distance
    normals.data[6 * stride + i + 3] = shade[i];      // cobble: bank occlusion
  }
  // Painted masonry and ashlar skip the source normal map. Install both
  // 512² relief tiles in that array before its first upload.
  const stone = town.material.uniforms.uMatN.value.image;
  if (dressing.width !== stone.width || dressing.height !== 2 * stone.height) {
    throw new Error('Dressed stone bake does not match town materials');
  }
  ctx.drawImage(dressing, 0, 0);
  stone.data.set(ctx.getImageData(0, 0, dressing.width, dressing.height).data);
  dressing.close();
  if (!town.towns.some((entry) => entry.id === 'larkhaven')) throw new Error('Larkhaven geometry failed to load.');
  const sunLook = evening ?? night;
  if (sunLook) {
    // Terrain's constructor installed meta.sun and the afternoon light map; swap both
    // before anything else (clouds, water, props, station lights) reads them.
    const url = `${assetBase}/${sunLook.lightMap}`;
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch {
      throw new Error(`${url} is missing: run scripts/bake-evening-light.py once (local Petalwake checkout).`);
    }
    if (image.naturalWidth !== terrain.lightTex.image.width) throw new Error('Evening light map size differs from light.png');
    terrain.lightTex.image = image;
    terrain.lightTex.needsUpdate = true;
    const elev = THREE.MathUtils.degToRad(sunLook.sunElevDeg), az = THREE.MathUtils.degToRad(sunLook.sunAzDeg);
    U.uSunDir.value.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev)).normalize();
  }
  const surface = (x, z) => {
    const localX = THREE.MathUtils.clamp(x - stationPlacement.x, stationPlacement.bounds.minX, stationPlacement.bounds.maxX);
    const localZ = THREE.MathUtils.clamp(z - stationPlacement.z, stationPlacement.bounds.minZ, stationPlacement.bounds.maxZ);
    return stationPlacement.y + stationHeight(localX, localZ) - 0.08;
  };
  // flattenRect rebuilds the height bounds and uploads this same array.
  for (const [index, y] of gravelShelf(terrain.meta)) terrain.h[index] = y;
  const flatten = terrain.flattenRect({ ...stationRect, height: stationPlacement.y, blend, surface });
  // The station owns core colour and depth. Fitting a coarser island heightfield alone
  // cannot reproduce its narrow railway cut and levee without terrain poking through.
  terrain.material.uniforms.uStationCutout.value.set(stationRect.minX, stationRect.minZ, stationRect.maxX, stationRect.maxZ);
  const transition = createGroundTransition({ rect: stationRect,
    terrainMaterial: terrain.material,
    stationHeight: (x, z) => stationPlacement.y + stationHeight(x - stationPlacement.x, z - stationPlacement.z),
    islandHeight: (x, z) => terrain.heightAt(x, z),
  });
  paintRiverFlowers(terrain);
  clearStationVegetation(terrain);

  const root = new THREE.Group();
  root.name = 'petalwake-island';
  scene.add(root);
  terrain.mainView.mesh.renderOrder = 500;
  const meadow = new Meadow(terrain, 'medium');
  const sky = new Sky();
  clouds.begin();
  while (!clouds.done) {
    clouds.step(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  sky.cloudTex.value = clouds.texture;
  sky.cloudOn.value = 1;
  // The cloud map holds the sun it was baked with; the experiment clock (?lab=1) bakes it again.
  const rebakeClouds = () => {
    clouds.begin();
    while (!clouds.done) clouds.step(2);
    sky.cloudTex.value = clouds.texture;
  };
  const water = new Water(sky);
  const river = new River(terrain, terrain.meta, sky);
  water.material.uniforms.uFallBase.value.set(river.fall.base.x, river.fall.base.z, river.fall.hw * 1.6);
  const { props, removed, reseated } = await loadProps(assetBase, terrain);
  root.add(terrain.mainView.mesh, meadow.group, sky.mesh, water.mesh, river.group, town.group, props.group, transition);
  if (props.overlay) root.add(props.overlay);
  addHarbourFacades(town);
  addHarbourQuayProps(town, terrain);
  seatInnStones(town);
  await addHarbourCart(town, terrain, timeOfDay);
  town.bakeShadows();

  const stats = { towns: town.towns.map((entry) => entry.id), townTriangles: town.tris,
    props: props.counts, removedProps: removed, reseatedProps: reseated, flatten,
    transition: { width: 2, spacing: 1, triangles: transition.geometry.index.count / 3 } };
  function update(dt, time) {
    U.uTime.value = time;
    U.uCamPos.value.copy(camera.position);
    camera.updateMatrixWorld();
    terrain.select(terrain.mainView, camera);
    meadow.update(camera);
    town.update(dt, time, camera);
    water.update(camera);
    stats.terrainNodes = terrain.mainView.count;
    stats.meadow = { ...meadow.stats };
  }
  return {
    rebakeClouds,
    ready: true, root, terrain, town, props, meadow, water, sky, river, transition, U, stationPlacement, stats, update, timeOfDay,
    heightAt: (x, z) => terrain.heightAt(x, z),
    // Meadow allocates materials lazily as camera cells enter view.
    get materials() {
      const materials = new Set();
      root.traverse((object) => {
        if (object.material) for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      });
      return [...materials];
    },
  };
}
