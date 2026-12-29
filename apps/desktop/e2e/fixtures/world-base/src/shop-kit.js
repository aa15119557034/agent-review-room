import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 实验区店面共用的工具（lab-wagashi.js、lab-shops.js）：清掉旧摆件、放 CC0 模型、画立牌、做花、合并。
// 坐标都是店铺自己的：x 沿街，z 朝马路，米。

export const TAU = Math.PI * 2;

const corners = [0, 1, 2].map(() => new THREE.Vector3()), edge = new THREE.Vector3(), normal = new THREE.Vector3();
/** A wide flat piece facing up at foot level is the floor, not a thing standing on it. */
const paving = ([a, b, c], y) => {
  normal.subVectors(b, a).cross(edge.subVectors(c, a));
  const twice = normal.length();
  return y < 0.14 && twice > 0.05 && normal.y > 0.97 * twice;
};

const centre = new THREE.Vector3(), corner = new THREE.Vector3(), world = new THREE.Matrix4(), bounds = new THREE.Box3();

/** Drop old pieces (`near(x, z)`: every corner has to pass too, so a long paving slab stays whole): every triangle (merged meshes) or instance whose centre lies in `inside(x, z, height above ground)`. */
export function clearOld({ scene, frame, keep, area, ground, inside, near = () => true }) {
  const toShop = frame.clone().invert(), box = area.clone().applyMatrix4(frame), m = new THREE.Matrix4(), one = new THREE.Matrix4();
  const gone = new THREE.Matrix4().makeScale(0, 0, 0);
  let removed = 0;
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || keep.has(mesh)) return;
    const geometry = mesh.geometry, position = geometry.attributes.position, index = geometry.index;
    if (!position || geometry.isInstancedBufferGeometry || Array.isArray(mesh.material)) return;
    m.multiplyMatrices(toShop, mesh.matrixWorld);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (mesh.isInstancedMesh) {
      let hit = 0;
      geometry.boundingBox.getCenter(corner);
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, one);
        centre.copy(corner).applyMatrix4(world.multiplyMatrices(m, one));
        if (!area.containsPoint(centre) || !inside(centre.x, centre.z, centre.y - ground(centre.x, centre.z))) continue;
        mesh.setMatrixAt(i, gone); hit++;
      }
      if (hit) { mesh.instanceMatrix.needsUpdate = true; removed += hit; }
      return;
    }
    if (!bounds.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld).intersectsBox(box)) return;
    const total = index ? index.count : position.count, at = (i) => (index ? index.getX(i) : i), kept = [];
    for (let t = 0; t + 2 < total; t += 3) {
      centre.set(0, 0, 0);
      for (let k = 0; k < 3; k++) centre.add(corner.fromBufferAttribute(position, at(t + k)));
      centre.divideScalar(3).applyMatrix4(m);
      let drop = area.containsPoint(centre) && inside(centre.x, centre.z, centre.y - ground(centre.x, centre.z));
      for (let k = 0; drop && k < 3; k++) { corners[k].fromBufferAttribute(position, at(t + k)).applyMatrix4(m); drop = near(corners[k].x, corners[k].z); }
      if (drop && paving(corners, centre.y - ground(centre.x, centre.z))) drop = false;
      if (!drop) kept.push(at(t), at(t + 1), at(t + 2));
    }
    if (kept.length === total) return;
    removed += (total - kept.length) / 3;
    const next = geometry.clone();
    next.setIndex(kept);
    mesh.geometry = next;
  });
  return removed;
}

export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Small repeatable random numbers. */
export const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function flower(g, x, y, r, colour, heart = '#e06f92') {
  g.save(); g.translate(x, y); g.fillStyle = colour;
  for (let i = 0; i < 5; i++) { g.rotate(TAU / 5); g.beginPath(); g.ellipse(0, -r * 0.55, r * 0.4, r * 0.55, 0, 0, TAU); g.fill(); }
  g.fillStyle = heart; g.beginPath(); g.arc(0, 0, r * 0.16, 0, TAU); g.fill(); g.restore();
}

export function lathe(points, segments = 20) { return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments); }

/** Nothing here moves: one mesh per material instead of a hundred and fifty. */
export function mergeByMaterial(root, name) {
  const groups = new Map(), back = root.matrixWorld.clone().invert(), done = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const key = `${o.material.uuid}|${o.castShadow}`;
    if (!groups.has(key)) groups.set(key, { material: o.material, cast: o.castShadow, parts: [] });
    const from = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, part = new THREE.BufferGeometry();
    for (const attribute of ['position', 'normal', 'uv']) {
      const a = from.attributes[attribute];
      const flat = new Float32Array(a.count * a.itemSize); // the kits may store packed or interleaved numbers
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) flat[i * a.itemSize + k] = a.getComponent(i, k);
      part.setAttribute(attribute, new THREE.BufferAttribute(flat, a.itemSize));
    }
    groups.get(key).parts.push(part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld)));
    done.push(o);
  });
  for (const o of done) o.removeFromParent();
  for (const { material, cast, parts } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
}

export function woodGrain(seed = 11) {
  return canvas(256, 256, (g, w, h) => {
    const r = random(seed);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const y = r() * h, a = 0.05 + r() * 0.13;
      g.strokeStyle = `rgba(70,38,20,${a})`; g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3);
      g.stroke();
    }
  });
}

// ------------------------------------------------ flowers: real petals, a few hundred triangles a bloom
// Petals let light through, so their colours go a little above 1 in the shade of an awning.
/** One petal growing up +y from the middle: `lean` opens it, `cup` curls it across, `curl` bends the tip. */
function petal({ long, wide, lean = 0, cup = 0.3, curl = 0, out = 0, tip = 1, up = 0 }, turn) {
  const g = new THREE.PlaneGeometry(1, 1, 2, 4), p = g.attributes.position, shade = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, side = p.getX(i) * 2;
    const width = wide / 2 * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t) ** tip) ** 0.7 + 0.0006;
    let a = lean, y = 0, r = out;
    for (let s = 0; s < 6; s++) { y += Math.cos(a) * long * t / 6; r += Math.sin(a) * long * t / 6; a += curl * t / 6; }
    r -= cup * width * side * side;
    const x = side * width;
    p.setXYZ(i, x * Math.cos(turn) + r * Math.sin(turn), y + up, r * Math.cos(turn) - x * Math.sin(turn));
    shade.fill(0.8 + 0.5 * t ** 0.6, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  g.computeVertexNormals();
  return g.toNonIndexed();
}
const ring = (n, options, from = 0) => Array.from({ length: n }, (_, i) => petal(options, from + i / n * TAU));
const tinted = (geometry, level) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(level), 3));
  return g;
};
export const BLOOMS = {
  tulip: () => mergeGeometries([...ring(3, { long: 0.062, wide: 0.05, lean: 0.55, curl: -1.0, cup: 0.6 }), ...ring(3, { long: 0.06, wide: 0.046, lean: 0.42, curl: -0.85, cup: 0.6 }, 1.05)]),
  rose: () => mergeGeometries([
    ...ring(5, { long: 0.04, wide: 0.05, lean: 1.05, curl: -0.35, cup: 0.35 }), ...ring(5, { long: 0.04, wide: 0.046, lean: 0.72, curl: -0.7, cup: 0.5 }, 0.6),
    ...ring(4, { long: 0.038, wide: 0.036, lean: 0.4, curl: -0.7, cup: 0.7 }, 0.2), ...ring(3, { long: 0.037, wide: 0.024, lean: 0.12, curl: -0.4, cup: 0.9 }, 0.9)]),
  gerbera: () => mergeGeometries([...ring(16, { long: 0.052, wide: 0.0165, lean: 1.3, curl: 0.25, cup: 0.2, tip: 1.3 }), ...ring(13, { long: 0.036, wide: 0.013, lean: 1.0, curl: 0.3, cup: 0.2, tip: 1.3 }, 0.2)]),
  gerberaHeart: () => tinted(lathe([[0, 0.014], [0.009, 0.013], [0.014, 0.007], [0.0145, 0]], 10), 1),
  sunflower: () => mergeGeometries([...ring(17, { long: 0.066, wide: 0.024, lean: 1.2, curl: 0.1, cup: 0.3, tip: 1.2, out: 0.028 }), ...ring(15, { long: 0.058, wide: 0.022, lean: 0.95, curl: 0.4, cup: 0.3, tip: 1.2, out: 0.026 }, 0.2)]),
  sunflowerHeart: () => tinted(lathe([[0, 0.014], [0.022, 0.018], [0.034, 0.01], [0.036, 0]], 14), 1),
  blossom: () => mergeGeometries(ring(5, { long: 0.02, wide: 0.019, lean: 1.1, curl: -0.3, cup: 0.25, tip: 0.8 })),
  hydrangea: () => {
    const parts = [], q = random(41), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), n = 70;
    for (let i = 0; i < n; i++) {
      const y = 1 - i / n * 1.35, a = i * 2.39996, r = Math.sqrt(1 - y * y), direction = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      const floret = mergeGeometries(ring(4, { long: 0.021, wide: 0.022, lean: 1.35, curl: -0.2, cup: 0.15, tip: 0.8 }, q() * 2));
      m.compose(direction.clone().multiplyScalar(0.082 + q() * 0.008), new THREE.Quaternion().setFromUnitVectors(up, direction), new THREE.Vector3(1, 1, 1));
      floret.applyMatrix4(m);
      const c = floret.attributes.color; for (let k = 0; k < c.array.length; k++) c.array[k] *= 0.8 + 0.2 * Math.max(0, y);
      parts.push(floret);
    }
    return mergeGeometries(parts);
  },
  mist: () => { // baby's breath: a loose cloud of tiny heads
    const q = random(73), parts = [];
    for (let i = 0; i < 26; i++) parts.push(tinted(new THREE.OctahedronGeometry(0.0062 + q() * 0.003, 0), 0.85 + q() * 0.15).translate((q() - 0.5) * 0.13, q() * 0.09, (q() - 0.5) * 0.13));
    return mergeGeometries(parts);
  },
  lavender: () => {
    const q = random(19), parts = [];
    for (let i = 0; i < 16; i++) parts.push(tinted(new THREE.OctahedronGeometry(0.0095 * (1.15 - i / 26), 0), 0.72 + q() * 0.28).translate(Math.cos(i * 2.4) * 0.008, i * 0.0065, Math.sin(i * 2.4) * 0.008));
    return mergeGeometries(parts);
  },
  blade: () => petal({ long: 1, wide: 0.12, lean: 0.12, curl: 0.55, cup: 0.5, tip: 1.2 }, 0),
  leaf: () => petal({ long: 1, wide: 0.55, lean: 0.5, curl: 0.6, cup: 0.25, tip: 1.15 }, 0),
  stem: () => tinted(new THREE.CylinderGeometry(0.0032, 0.004, 1, 5).translate(0, 0.5, 0), 0.9),
};

/** The tools of one shop front, in its own coordinates. */
export function openShop({ scene, station, island, lot, name }) {
  const { ctx } = station, { L } = ctx, f = L.lotFrame(L.lotById(lot));
  const root = new THREE.Group();
  root.name = name;
  root.position.set(station.root.position.x + f.x, station.root.position.y + f.y, station.root.position.z + f.z);
  root.rotation.y = f.rotY;
  scene.add(root);
  root.updateMatrixWorld(true);
  const c = Math.cos(f.rotY), s = Math.sin(f.rotY);
  const at = (x, z) => ({ X: f.x + x * c + z * s, Z: f.z - x * s + z * c });
  const ground = (x, z) => { const { X, Z } = at(x, z); return ctx.physics.groundHeight(X, Z, L.heightAt(X, Z) + 0.3) - f.y; };
  const gradientMap = ctx.mat.gradientMap;
  const toon = (options) => new THREE.MeshToonMaterial({ gradientMap, ...options });
  const add = (geometry, material, x, y, z, parent = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, material, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);
  const group = (x, y, z, turn = 0, parent = root) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = turn; parent.add(g); return g; };
  const grain = woodGrain();
  const wood = { dark: toon({ color: 0x6b4630, map: grain }), light: toon({ color: 0xd9ad78, map: grain }), pale: toon({ color: 0xf0d3a2, map: grain }) };

  // CC0 models
  const loader = new GLTFLoader(), cache = new Map(), jobs = [];
  const load = (path) => {
    if (!cache.has(path)) cache.set(path, loader.loadAsync(new URL(path, import.meta.url).href).then(({ scene: model }) => {
      const made = new Map();
      model.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material, leafy = m.alphaTest > 0;
        if (!made.has(m)) made.set(m, toon({ map: m.map, normalMap: m.normalMap, side: m.side, alphaTest: leafy ? 0.45 : 0, name: leafy ? 'vegetation-lab-shop' : 'lab-shop-prop' }));
        o.material = made.get(m);
        o.castShadow = o.receiveShadow = true;
        o.name = name;
      });
      return model;
    }));
    return cache.get(path);
  };
  const tints = new Map();
  /** Stand a model at a place with a given height. A colour tints its picture, 'lift1.5' brightens it, 'glaze#rrggbb' replaces it. */
  const place = (path, x, y, z, height, turn = 0, colour, parent = root) => {
    const job = load(path).then((source) => {
      const model = source.clone(true), size = new THREE.Box3().setFromObject(model), k = height / (size.max.y - size.min.y);
      model.scale.setScalar(k);
      model.rotation.y = turn;
      model.position.set(x, y - size.min.y * k, z);
      if (colour) model.traverse((o) => {
        if (!o.isMesh) return;
        const key = o.material.uuid + colour;
        if (!tints.has(key)) { const m = o.material.clone(), glazed = colour.startsWith('glaze'); if (colour.startsWith('lift')) m.color.setScalar(+colour.slice(4)); else m.color.set(glazed ? colour.slice(5) : colour); if (glazed) m.map = null; tints.set(key, m); }
        o.material = tints.get(key);
      });
      parent.add(model);
      return model;
    });
    jobs.push(job);
    return job;
  };

  // Repeated small things: one instanced mesh per part, each piece with its own colour.
  const parts = new Map(), spot = new THREE.Object3D();
  const part = (key, geometry, material) => { if (!parts.has(key)) parts.set(key, { geometry, material, at: [], colour: [] }); return parts.get(key); };
  const put = (key, x, y, z, { turn = 0, tilt = 0, roll = 0, scale = 1, colour = '#ffffff', parent } = {}) => {
    spot.position.set(x, y, z); spot.rotation.set(tilt, turn, roll, 'YXZ');
    if (Array.isArray(scale)) spot.scale.set(...scale); else spot.scale.setScalar(scale);
    spot.updateMatrix();
    const matrix = spot.matrix.clone();
    if (parent) { parent.updateMatrix(); matrix.premultiply(parent.matrix); }
    parts.get(key).at.push(matrix);
    parts.get(key).colour.push(new THREE.Color(colour));
  };
  const petals = toon({ side: THREE.DoubleSide, vertexColors: true, name: 'vegetation-lab-petals' });
  const kind = (key) => part(key, parts.get(key)?.geometry ?? BLOOMS[key](), petals);
  /** A bloom on its stem: from (x, y, z), `long` metres, leaning `lean` towards `turn`. */
  const bloom = (type, x, y, z, long, lean, turn, colour, scale = 1, stem = '#6f9a4c') => {
    for (const key of ['stem', type, `${type}Heart`]) if (BLOOMS[key]) kind(key);
    put('stem', x, y, z, { turn, tilt: lean, scale: [1, long, 1], colour: stem });
    const r = Math.sin(lean) * long, X = x + Math.sin(turn) * r, Y = y + Math.cos(lean) * long, Z = z + Math.cos(turn) * r;
    const face = /gerbera|sunflower/.test(type) ? 0.75 : lean * 1.1;
    put(type, X, Y, Z, { turn: face === 0.75 ? turn * 0.3 : turn, tilt: face, scale, colour });
    if (BLOOMS[`${type}Heart`]) put(`${type}Heart`, X, Y, Z, { turn: turn * 0.3, tilt: face, scale, colour: type === 'sunflower' ? '#4a2a18' : '#f2d27a' });
  };
  const leafy = (type, x, y, z, long, turn, tilt, colour) => { kind(type); put(type, x, y, z, { turn, tilt, scale: long, colour }); };

  /** Painted folding board. `art(g, w, h)` fills a 512 x 860 picture. */
  const board = (x, y, z, turn, art, frame = wood.dark) => {
    const g = group(x, y, z, turn), face = toon({ map: canvas(512, 860, art) });
    for (const side of [1, -1]) {
      const leaf = new THREE.Group();
      leaf.position.set(0, 0.95, 0); leaf.rotation.set(-0.2, side < 0 ? Math.PI : 0, 0, 'YXZ');
      g.add(leaf);
      add(new THREE.PlaneGeometry(0.47, 0.79), face, 0, -0.45, 0.018, leaf).castShadow = false;
      box(0.5, 0.82, 0.012, frame, 0, -0.45, 0, leaf);
      for (const X of [-0.255, 0.255]) box(0.03, 0.96, 0.034, frame, X, -0.48, 0.006, leaf);
      for (const Y of [-0.035, -0.865]) box(0.5, 0.03, 0.034, frame, 0, Y, 0.006, leaf);
    }
    return g;
  };
  const fonts = ctx.tex.FONTS, text = (g, words, x, y, wide, size, colour, font = 'serif', weight = 900) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = colour;
    ctx.tex.fitText(g, words, x, y, wide, size, fonts[font] ?? fonts.sans, weight);
  };
  /** Handwritten price card on a thin stick, facing the street. */
  const card = (label, price, x, y, z, { ink = '#5a2430', paper = '#fff8ea', turn = 0, parent = root } = {}) => {
    const face = toon({ side: THREE.DoubleSide, map: canvas(256, 144, (g, w, h) => {
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
      text(g, label, w / 2, 54, w - 40, 58, ink, 'serif', 700); text(g, price, w / 2, 108, w - 60, 38, ink, 'sans', 800);
    }) });
    const g = group(x, y, z, turn, parent);
    add(new THREE.PlaneGeometry(0.15, 0.085), face, 0, 0.06, 0, g).rotation.x = -0.25;
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), wood.pale, 0, 0.01, -0.004, g);
  };
  /** The grey foot of a flag pole, where the old pieces around it were taken away. */
  const foot = (x, z) => add(new THREE.CylinderGeometry(0.12, 0.15, 0.16, 16), toon({ color: 0x57656e }), x, ground(x, z) + 0.08, z);

  const clear = (boxes, poles = []) => {
    const area = new THREE.Box3(), keep = new Set();
    for (const [x0, x1, y0, y1, z0, z1] of boxes) area.expandByPoint(corner.set(x0, y0 - 1, z0)).expandByPoint(corner.set(x1, y1 + 1, z1));
    island.root.traverse((o) => keep.add(o));
    root.traverse((o) => keep.add(o));
    for (const mesh of station.groundBlend.meshes) keep.add(mesh);
    scene.updateMatrixWorld(true);
    // Heights are asked beside the old pieces: on top of them the answer would be their own collision box.
    const floor = boxes.map(([x0, x1, , , z0, z1]) => Math.min(...[[x0, z1], [x1, z1], [x0, z0], [x1, z0]].map(([x, z]) => ground(x, z))));
    return clearOld({ scene, frame: root.matrixWorld, keep, area, ground: () => 0,
      near: (x, z) => boxes.some(([x0, x1, , , z0, z1]) => x > x0 - 0.2 && x < x1 + 0.2 && z > z0 - 0.2 && z < z1 + 0.2),
      inside: (x, z, y) => !poles.some(([X, Z]) => Math.hypot(x - X, z - Z) < 0.03)
        && boxes.some(([x0, x1, y0, y1, z0, z1], i) => x > x0 && x < x1 && z > z0 && z < z1 && y - floor[i] > y0 && y - floor[i] < y1) });
  };
  const solid = (x, z, w, d, y, tall) => { const { X, Z } = at(x, z); ctx.physics.addBox(X, Z, w, d, f.rotY, f.y + y, f.y + y + tall); };

  const finish = async () => {
    await Promise.all(jobs);
    for (const { geometry, material, at: list, colour } of parts.values()) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((matrix, i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, colour[i]); });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = name;
      mesh.computeBoundingSphere();
      root.add(mesh);
    }
    root.updateMatrixWorld(true);
    mergeByMaterial(root, name);
    let triangles = 0, meshes = 0;
    root.traverse((o) => { if (o.isMesh) { meshes++; triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o.count ?? 1); } });
    return { root, meshes, triangles: Math.round(triangles) };
  };
  return { ctx, f, root, ground, toon, add, box, group, wood, place, part, put, kind, bloom, leafy, board, text, card, foot, clear, solid, finish };
}
