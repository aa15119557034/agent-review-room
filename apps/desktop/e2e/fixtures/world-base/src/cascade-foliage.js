import * as THREE from 'three';
import { groundFor } from './island-ground.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadModel, makeBatch, limitInstancedDetailDistance } from './scatter-common.js';

const ASSETS = '/station-foliage/';
const SHRUBS = ['cascade-spreading', 'cascade-upright', 'cascade-trailing'];
const GRASSES = ['river-sedge-a', 'river-sedge-b'];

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
  ['gorge-shoulders', 'cascade-gorge', [
    [0, -225.49, -479.4, 0.31, 5.54, 4.08], [1, -227.29, -476.34, -1.8, 2.51, 2.96],
    [4, -228.78, -480.01, 2.1, 3.75, 3.48], [4, -236.67, -484.12, -0.4, 2.54, 3.36],
    [1, -217, -478.09, 2.31, 2.8, 3.32], [0, -215.62, -479.75, -1.19, 2.58, 1.99],
    [0, -213.63, -477.38, -1.44, 3.18, 2.04], [4, -220.81, -484.55, -0.92, 2.87, 2.4],
    [1, -194.47, -489.69, -0.4, 2.94, 3.22], [4, -195.22, -491.81, 2.5, 2.32, 3.76],
    [0, -187.52, -504.33, 0.83, 3.4, 2.35], [1, -186.78, -506.2, 1.95, 2.9, 3.21],
    [0, -192.68, -498.69, -0.3, 4.15, 2.67], [4, -190.82, -500.1, 0.56, 2.45, 3.7],
  ]],
  ['pool-garden', 'cascade-gorge', [
    [1, -238.86, -471.36, -0.4, 3.2, 3.8], [0, -234.77, -475.13, 1.44, 4.1, 3.15],
    [4, -227.26, -486.6, 2.87, 2.62, 4.23], [0, -198.03, -495.25, -0.37, 3.46, 2.4],
    [0, -244.43, -482.70, 0.5, 3.12, 2.34], [4, -190.4, -496.5, -1.34, 2.1, 3.5],
    [1, -189.23, -509.7, 0.7, 2.45, 3.1], [0, -191.87, -511.07, -1.08, 3.1, 2.5],
    [4, -193.82, -506.78, -0.4, 2.54, 3.3], [0, -194.12, -514.77, 0.67, 2.92, 2.61],
    [0, -204.01, -493.99, 2.7, 2.3, 1.86], [1, -202.68, -496.09, -1.0, 1.95, 2.33],
    [3, -201.26, -491.25, -0.42, 2.45, 1.66], [4, -195.57, -512.77, 2.33, 2.11, 1.87],
    [0, -186.37, -520.92, 1.1, 2.78, 2.48], [4, -183.78, -523.59, 2.41, 2.11, 1.42],
  ]],
  ['spur-gardens', 'cascade-gorge', [
    [0, -195.35, -536.65, 0.59, 7.32, 5.63], [4, -190.34, -536.82, -0.27, 5.11, 5.46],
    [0, -203.62, -522.75, -0.91, 4.19, 3.50], [1, -201.53, -521.97, 0.18, 4.64, 6.75],
    [0, -276.89, -485.6, 0.74, 4.65, 3.56], [4, -279.53, -499.22, 2.15, 3.79, 3.3],
    // The rear saddle and two broken beds on the south spur. Keep the
    // pale face between them open; only the lower lips carry hanging stems.
    [0, -266.00, -472.70, -2.16, 4.42, 3.08], [1, -266.80, -471.40, 0.20, 3.28, 4.16],
    [0, -273.20, -474.20, -2.28, 3.23, 2.24], [4, -272.15, -474.00, -2.53, 2.21, 1.56],
    [0, -274.35, -472.00, 0.88, 2.19, 1.37],
    [0, -265.00, -484.40, -2.42, 3.77, 2.67], [4, -265.60, -484.00, -2.28, 1.73, 2.12],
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

// Static shelves are laid out in contiguous rock faces. Cull whole runs
// in world XZ, leaving the exact hit, side and face index to Three.
function shelfRaycast(shelf) {
  const g = shelf.geometry, { start, count } = g.drawRange;
  const end = Math.min(start + count, g.index?.count ?? g.attributes.position.count);
  const step = 64 * 3;
  // Grouped materials have their own traversal order for tied hits.
  if (end - start <= step || Array.isArray(shelf.material)) return ray => ray.intersectObject(shelf, false);
  const runs = [], point = new THREE.Vector3();
  for (let first = start; first < end; first += step) {
    const stop = Math.min(first + step, end), box = new THREE.Box3();
    for (let i = first; i < stop; i++) {
      shelf.getVertexPosition(g.index ? g.index.getX(i) : i, point);
      box.expandByPoint(point.applyMatrix4(shelf.matrixWorld));
    }
    // Allow for roundoff when Three transforms the world ray back to local space.
    box.expandByScalar(1e-5);
    runs.push({ first, count: stop - first, box });
  }
  return ray => {
    const { x, z } = ray.ray.origin, hits = [];
    try {
      for (const run of runs) {
        const { min, max } = run.box;
        if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
        g.setDrawRange(run.first, run.count);
        ray.intersectObject(shelf, false, hits);
      }
    } finally {
      g.setDrawRange(start, count);
    }
    return hits;
  };
}

function rootHeight(surface, x, z, radius) {
  const probes = [surface(x, z), surface(x - radius, z), surface(x + radius, z),
    surface(x, z - radius), surface(x, z + radius)];
  const lo = Math.min(...probes), hi = Math.max(...probes);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0.24 || hi - lo > radius * 1.65) return null;
  // Sink the root slightly into the lowest part of its footprint. The crowns keep their upright form.
  return lo - 0.035;
}

// The instanced ribbon clumps are separate from the meadow shader. Move
// blocked crowns together with their roots, without consuming another RNG
// sample (or moving the remaining beds further down the river).
function settleBankTufts(island, items) {
  const masks = island.meadow.sward?.masks;
  if (!masks) return;
  const { data, width, height } = masks.uBankMask.value.image;
  const rect = masks.uBankRect.value;
  const floor = groundFor(island.heightAt, island.terrain.cell);
  const vacant = (x, z) => {
    const i = Math.floor((x - rect.x) * width / rect.z), j = Math.floor((z - rect.y) * height / rect.w);
    return i >= 0 && j >= 0 && i < width && j < height && data[j * width + i] < 26;
  };
  for (const item of items) {
    const { x, z, yaw } = item;
    if (Math.abs(x + 159) > 18 || Math.abs(z + 445) > 25) continue;
    const radius = .105 * item.sx;
    for (let i = 0; i < 96; i++) {
      const angle = yaw + i * 2.399963, d = .26 * Math.sqrt(i);
      const u = x + Math.cos(angle) * d, v = z + Math.sin(angle) * d;
      if (!vacant(u, v) || !vacant(u + radius, v) || !vacant(u - radius, v)
          || !vacant(u, v + radius) || !vacant(u, v - radius)) continue;
      const y = rootHeight(floor, u, v, radius);
      if (y == null) continue;
      item.x = u;
      item.z = v;
      item.y = y;
      item.sx *= .77;
      item.sy *= .92;
      item.tint *= .63 + .095 * Math.cos(yaw);
      item.tr = .93;
      item.tb = 1.18;
      break;
    }
  }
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
  settleBankTufts(island, items);
  const mesh = makeBatch({ name: 'riverbank-ribbon-grass', model, material, items });
  limitInstancedDetailDistance(mesh, 270);
  group.add(mesh);
}

// Interrupted sedge beds follow the waterline and trail up the open
// shoulders. Offsets are metres upstream from the lip and away from the
// wet edge. Keep gravel gaps between the bends and a clear spillway.
function bankBeds(island, positions) {
  const surface = groundFor(island.heightAt, island.terrain.cell);
  const { rows } = island.river;
  const lip = rows.at(-1).s;
  let seed = 2319;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  // side, upstream, setback, half length, half breadth, shrub height
  const beds = [
    [-1, 5, 2.2, 4, 2.1, 0], [1, 7, 1.7, 6, 1.8, 0],
    [-1, 11, 6, 8, 3.5, 2.4], [1, 15, 5.6, 7, 4, 1.6],
    [-1, 17, 1.3, 5, 1.6, 0], [1, 22, 1.8, 7, 1.7, 0],
    [-1, 24, 4.5, 8, 4.1, 1.8], [1, 29, 10, 11, 4, 3.2],
    [-1, 31, 1.2, 6, 1.4, 0], [-1, 40, 7, 8, 5, 2.6],
    [1, 44, 2.4, 8, 2.6, 1.8], [-1, 51, 1.2, 9, 1.5, 0],
    [1, 59, 4.7, 10, 4, 2.6], [-1, 72, 3, 8, 2.4, 2.1],
    [1, 79, 1.1, 5, 1, 0],
  ];
  for (const [side, upstream, offset, length, width, shrub] of beds) {
    const r = rows.find(v => v.s >= lip - upstream);
    let lane = r.hw * 0.55;
    while (lane <= r.hw * 2.4 && island.heightAt(r.x - r.tz * lane * side, r.z + r.tx * lane * side) < r.y + 0.08) lane += 0.18;
    const place = (id, across, along, sx, sy, tint) => {
      const d = (lane + offset + across) * side;
      const x = r.x - r.tz * d + r.tx * along, z = r.z + r.tx * d + r.tz * along;
      const y = rootHeight(surface, x, z, sx * (id < 2 ? 0.25 : 0.145));
      if (y === null || y < r.y + 0.04 - r.slope * along) return;
      positions[id].push({ x, y, z, sx, sy, yaw: random() * 6.28,
        tint, tr: 1.06, tg: 1.17, tb: 1.18 });
    };
    if (shrub) {
      place(0, 0, 0, 1.25 * shrub, shrub, 0.96);
      place(1, 0.65, -shrub * 0.77, shrub * 0.87, shrub * 1.11, 0.85);
    }
    for (let j = 0; j < 1.9 * length * width; j++) {
      const angle = 6.28 * random(), radius = Math.sqrt(random());
      const along = length * Math.sin(angle) * radius;
      const across = width * Math.cos(angle) * radius + along * side * 0.23;
      const swell = (1.48 - radius * 0.75) * (0.88 + random() * 0.94);
      const light = (1.2 + 0.46 * random()) * (1 + across * 0.07);
      for (let i = 0; i < 4; i++) {
        const sx = swell * (0.63 + 0.55 * random());
        place(i % 2 + 2, across + 0.7 * (random() - 0.5), along + 1.7 * (random() - 0.5),
          sx, sx * (0.86 + random() * 0.57), light);
      }
    }
  }
}

export async function addCascadeFoliage(island, { gradientMap = null, shelves = null } = {}) {
  const [[spreading, upright, trailing], ...grasses] = await Promise.all([loadShrubs(), ...GRASSES.map(name =>
    loadModel(`${ASSETS}river-sedge/${name}.glb`, { vertexColors: true, snapGround: true }, name))]);
  const models = [spreading, upright, ...grasses, trailing];
  const positions = models.map(() => []);
  const group = new THREE.Group();
  group.name = 'cascade-bank-foliage';
  group.userData.noDecal = true;

  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const normalMatrix = new THREE.Matrix3();
  const normal = new THREE.Vector3();
  shelves?.updateWorldMatrix(true, true);
  const casts = new Map();
  const placements = [];
  const skipped = [];
  for (const [pocket, shelfName, rows] of POCKETS) {
    const shelf = shelfName ? shelves?.getObjectByName(shelfName) : null;
    if (shelf && !casts.has(shelf)) casts.set(shelf, shelfRaycast(shelf));
    const cast = casts.get(shelf);
    const surface = shelfName ? (x, z) => {
      if (!shelf) return NaN;
      // The highest rock spur rises above the lip. Start clear of its cap.
      ray.ray.origin.set(x, Math.max(island.river.fall.top.y, shelf.geometry.boundingBox.max.y) + 1, z);
      normalMatrix.getNormalMatrix(shelf.matrixWorld);
      const top = cast(ray).find(hit => normal.copy(hit.face.normal).applyNormalMatrix(normalMatrix).y > 0.42);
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
  bankBeds(island, positions);
  for (const items of positions.slice(2, 4)) settleBankTufts(island, items);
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
