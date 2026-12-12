import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadModel, makeBatch, limitInstancedDetailDistance } from './scatter-common.js';

const ASSETS = '/station-foliage/';
const SHRUBS = ['cascade-spreading', 'cascade-upright', 'cascade-trailing'];
const GRASSES = ['meadow-ribbon-a', 'meadow-ribbon-b'];

// Authored world-space groups on bank pockets and the two shoulders of the upper stream.
// Entries are model, x, z, yaw, lateral scale, and height scale.
const POCKETS = [
  ['inner-bank', null, [
    [0, -204.90, -494.55, 0.6, 2.13, 1.92], [1, -203.74, -493.95, -1.4, 1.58, 1.52],
    [2, -205.43, -495.64, -0.4, 2.24, 1.77], [3, -204.34, -495.22, 2.1, 2.18, 1.57],
    [2, -203.84, -495.29, 1.1, 1.86, 1.45],
  ]],
  ['cliff-foot', null, [
    [0, -214.01, -484.18, -0.8, 2.17, 1.86], [1, -215.16, -484.36, 2.6, 1.52, 1.46],
    [3, -213.35, -485.28, 0.7, 1.85, 1.54], [2, -214.45, -485.02, -2.2, 1.83, 1.45],
  ]],
  ['outer-bank', null, [
    [0, -199.55, -500.11, 1.6, 2.32, 2.15], [1, -198.49, -500.87, -0.1, 1.61, 1.73],
    [2, -198.08, -500.33, 0.4, 2.36, 1.80], [3, -199.42, -501.27, -1.5, 2.25, 1.86],
    [3, -200.63, -500.91, 1.4, 1.82, 1.57],
  ]],
  ['west-lip', null, [
    [0, -204.50, -470.00, 1.1, 2.28, 2.09], [1, -206.80, -472.30, -1.3, 2.03, 2.25],
    [0, -208.35, -472.15, 0.2, 1.46, 1.67], [2, -205.74, -471.00, 0.5, 2.55, 1.84],
    [3, -204.25, -468.65, 1.9, 2.20, 1.68],
  ]],
  ['east-lip', null, [
    [1, -189.50, -480.50, -1.5, 1.90, 2.00], [0, -187.00, -480.10, 0.9, 2.15, 1.83],
    [1, -186.15, -480.62, 2.2, 1.18, 1.29], [3, -188.30, -481.20, -0.3, 2.25, 1.71],
    [2, -189.80, -481.60, 1.4, 1.68, 1.61],
  ]],
  ['rock-pocket', 'cascade-terrace', [
    [0, -223.65, -485.38, 0.0, 1.78, 1.67], [3, -223.00, -485.54, -1.2, 1.51, 1.51],
    [2, -224.37, -485.13, 0.6, 1.52, 1.47],
  ]],
  ['gorge-shoulders', 'cascade-cliff-buttresses', [
    [0, -223.19, -473.36, 0.31, 3.72, 2.65], [1, -225.07, -474.30, -1.8, 2.51, 2.96],
    [4, -221.31, -473.83, 2.1, 2.10, 2.90], [4, -218.81, -477.56, -0.4, 2.54, 3.36],
    [1, -214.32, -474.32, 2.31, 2.8, 3.32], [0, -212.91, -475.73, -1.19, 2.58, 1.99],
    [0, -208.72, -475.53, -1.44, 3.18, 2.04], [4, -210.13, -476.94, -0.92, 2.87, 2.4],
    [1, -189.72, -487.82, -0.4, 2.94, 3.22], [4, -191.60, -487.82, 2.5, 2.32, 3.76],
    [0, -188.61, -492.64, 0.83, 3.4, 2.35], [1, -184.85, -492.17, 1.95, 2.9, 3.21],
    [0, -183.72, -504.73, -0.3, 4.15, 2.67], [4, -185.6, -505.2, 0.56, 2.45, 3.7],
  ]],
  ['pool-garden', 'cascade-cliff-buttresses', [
    [1, -233.86, -474.09, -0.4, 3.2, 3.8], [0, -233.86, -475.97, 1.44, 4.1, 3.15],
    [4, -225.4, -480.02, 2.87, 2.62, 4.23], [0, -223.52, -478.61, -0.37, 3.46, 2.4],
    [0, -213.90, -481.16, 0.5, 3.12, 2.34], [4, -213.43, -483.04, -1.34, 2.1, 3.5],
    [1, -194.82, -495.71, 0.7, 2.45, 3.1], [0, -196.23, -494.3, -1.08, 3.1, 2.5],
    [4, -196.70, -496.18, -0.4, 2.54, 3.3], [0, -200.30, -490.42, 0.67, 2.92, 2.61],
    [0, -201.53, -506.83, 2.7, 2.3, 1.86], [1, -201.53, -508.71, -1.0, 1.95, 2.33],
    [3, -203.41, -506.83, -0.42, 2.45, 1.66], [4, -202.16, -512.58, 2.33, 1.73, 1.87],
    [0, -230.63, -484.15, 1.1, 2.78, 2.48], [4, -228.75, -483.68, 2.41, 1.83, 1.42],
  ]],
  ['upper-ledge', 'cascade-high-ledge', [
    [0, -195.15, -490.57, -0.5, 2.85, 2.29], [1, -195.18, -489.34, 1.4, 2.16, 2.05],
    [1, -194.61, -491.52, 0.4, 1.75, 1.60], [4, -195.82, -490.81, -2.07, 1.22, 1.15],
    [2, -195.04, -491.60, -2.3, 2.16, 1.42],
    [4, -194.82, -491.66, -2.31, 0.93, 0.83],
  ]],
];

async function loadShrubs() {
  const { scene } = await new GLTFLoader().loadAsync(`${ASSETS}cascade-shrubs.glb`);
  return SHRUBS.map(name => {
    const mesh = scene.getObjectByName(name);
    if (!mesh?.isMesh || !mesh.geometry.index || !mesh.geometry.hasAttribute('color') || !mesh.geometry.hasAttribute('normal')) {
      throw new Error(`Cascade foliage: missing indexed painted geometry ${name}`);
    }
    // The editable Blender gallery places the variants side by side, so use their local geometry.
    mesh.material.dispose();
    return { id: name, geometry: mesh.geometry, shrub: true };
  });
}

function rootHeight(surface, x, z, radius) {
  const probes = [surface(x, z), surface(x - radius, z), surface(x + radius, z),
    surface(x, z - radius), surface(x, z + radius)];
  const lo = Math.min(...probes), hi = Math.max(...probes);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0.24 || hi - lo > radius * 1.65) return null;
  // Sink the root slightly into the lowest part of its footprint. The crowns keep their upright form.
  return lo - 0.035;
}

// Break up the near bank with clumps of folded grass. Probe outward
// from the water on both banks, avoiding stems rooted in the river.
function riverGrass(island, model, material) {
  const { rows, group } = island.river;
  const items = [];
  let seed = 6829;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 10; i < rows.length - 2; i += 2 + Math.floor(random() * 5)) {
    const r = rows[i];
    const side = random() > 0.5 ? 1 : -1;
    let d = r.hw * 0.58;
    while (d < r.hw * 2.4 && island.heightAt(r.x - r.tz * d * side, r.z + r.tx * d * side) < r.y + 0.09) d += 0.23;
    const count = 3 + Math.floor(random() * 9);
    for (let j = 0; j < count; ++j) {
      const lane = (d + random() * 0.88) * side, along = (random() - 0.5) * 3.4;
      const x = r.x - r.tz * lane + r.tx * along, z = r.z + r.tx * lane + r.tz * along;
      const y = rootHeight(island.heightAt, x, z, 0.13);
      if (y == null || y <= r.y || y > r.y + 0.81) continue;
      const sx = 0.74 + random() * 1.41;
      items.push({ x, y, z, yaw: random() * 6.28, sx, sy: sx * (0.82 + random() * 0.61), tint: 0.72 + random() * 0.22 });
    }
  }
  const mesh = makeBatch({ name: 'riverbank-ribbon-grass', model, material, items });
  limitInstancedDetailDistance(mesh, 270);
  group.add(mesh);
}

export async function addCascadeFoliage(island, { gradientMap = null, shelves = null } = {}) {
  const [[spreading, upright, trailing], ...grasses] = await Promise.all([loadShrubs(), ...GRASSES.map(name =>
    loadModel(`${ASSETS}${name}.glb`, { vertexColors: true, snapGround: true }, name))]);
  const models = [spreading, upright, ...grasses, trailing];
  const positions = models.map(() => []);
  const group = new THREE.Group();
  group.name = 'cascade-bank-foliage';
  group.userData.noDecal = true;

  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const normalMatrix = new THREE.Matrix3();
  const normal = new THREE.Vector3();
  shelves?.updateWorldMatrix(true, true);
  const placements = [];
  const skipped = [];
  for (const [pocket, shelfName, rows] of POCKETS) {
    const shelf = shelfName ? shelves?.getObjectByName(shelfName) : null;
    const surface = shelfName ? (x, z) => {
      if (!shelf) return NaN;
      ray.ray.origin.set(x, island.river.fall.top.y + 1, z);
      normalMatrix.getNormalMatrix(shelf.matrixWorld);
      const top = ray.intersectObject(shelf, false).find(hit => normal.copy(hit.face.normal).applyNormalMatrix(normalMatrix).y > 0.42);
      return top?.point.y ?? NaN;
    } : island.heightAt;
    rows.forEach(([id, x, z, yaw, sx, sy], i) => {
      // Shelf shrubs can spill over their stone, but all stem-base probes stay on its top face.
      const model = models[id];
      const radius = shelf ? Math.min(0.38, sx * 0.18) : sx * (model.shrub ? 0.27 : 0.18);
      const y = rootHeight(surface, x, z, radius);
      const insideStream = island.river.rows.some(r => Math.hypot(r.x - x, r.z - z) < r.hw * 1.12 + radius);
      if (y === null || insideStream) {
        skipped.push({ pocket, model: model.id, x, z, reason: insideStream ? 'stream' : 'support' });
        return;
      }
      const pose = { x, y, z, yaw, sx, sy, sz: sx * (i % 2 ? 0.92 : 1), tint: i % 2 ? 0.93 : 1.04 };
      positions[id].push(pose);
      placements.push({ pocket, model: model.id, ...pose });
    });
  }

  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, name: 'vegetation-cascade-bank' });
  let triangles = 0;
  models.forEach((model, i) => {
    const items = positions[i];
    if (!items.length) return;
    const mesh = makeBatch({ name: `foliage-${model.id}`, model, material, items });
    mesh.receiveShadow = true;
    mesh.castShadow = model.shrub === true;
    group.add(mesh);
    triangles += model.geometry.index.count * items.length / 3;
  });
  riverGrass(island, grasses[1], material);
  island.root.add(group);
  return { group, placements, skipped, triangles };
}
