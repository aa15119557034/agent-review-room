import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 实验区的样板店面：桜月堂（E2，和菓子店）门口（只在 ?lab=1 时安装，`?shopfront=old` 保留原来的）。
// 拿掉圆球灌木、方盒子陈列台和旧立牌，换成 Poly Haven / Quaternius 的 CC0 盆、箱、桶、凳、灌木，
// 免费包里没有的和菓子、纸灯笼、野点伞、立牌在这里用代码做。坐标是店铺自己的：x 沿街，z 朝马路，米。

const TAU = Math.PI * 2;
const inside = (x, z, y) => (x > -3.12 && x < -1.5 && z > -0.95 && z < -0.3 && y > 0.12 && y < 1.75) // display stand
  || (x > -3.25 && x < -2.1 && z > 0.22 && z < 0.95 && y > 0.06 && y < 1.3 && !(Math.hypot(x + 2.55, z - 0.6) < 0.03)) // ball bushes, not the flag pole
  || (x > -1.0 && x < -0.2 && z > 0.35 && z < 1.1 && y > 0.06 && y < 1.3); // the old folding board

/** Drop the old pieces from the merged street meshes: every triangle whose centre lies in `inside`. */
function clearOld(scene, frame, keep, ground) {
  const toShop = frame.clone().invert(), box = new THREE.Box3(new THREE.Vector3(-3.3, -0.2, -1), new THREE.Vector3(-0.1, 1.8, 1.2)).applyMatrix4(frame);
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), c = new THREE.Vector3(), bounds = new THREE.Box3();
  let triangles = 0;
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || keep.has(mesh)) return;
    const geometry = mesh.geometry, position = geometry.attributes.position, index = geometry.index;
    if (!position || geometry.isInstancedBufferGeometry || Array.isArray(mesh.material)) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!bounds.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld).intersectsBox(box)) return;
    m.multiplyMatrices(toShop, mesh.matrixWorld);
    const total = index ? index.count : position.count, at = (i) => (index ? index.getX(i) : i), kept = [];
    for (let t = 0; t + 2 < total; t += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(position, at(t + k)));
      c.divideScalar(3).applyMatrix4(m);
      if (!inside(c.x, c.z, c.y - ground(c.x, c.z))) kept.push(at(t), at(t + 1), at(t + 2));
    }
    if (kept.length === total) return;
    triangles += (total - kept.length) / 3;
    const next = geometry.clone();
    next.setIndex(kept);
    mesh.geometry = next;
  });
  return triangles;
}

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Small repeatable random numbers. */
const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function flower(g, x, y, r, colour, heart = '#e06f92') {
  g.save(); g.translate(x, y); g.fillStyle = colour;
  for (let i = 0; i < 5; i++) { g.rotate(TAU / 5); g.beginPath(); g.ellipse(0, -r * 0.55, r * 0.4, r * 0.55, 0, 0, TAU); g.fill(); }
  g.fillStyle = heart; g.beginPath(); g.arc(0, 0, r * 0.16, 0, TAU); g.fill(); g.restore();
}

// A cherry leaf wrapped round the back and underside of a rice cake.
function leafGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 10, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, side = p.getY(i) * 2, width = Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.25 * u);
    const a = u * 1.95 - 0.35, out = 1.07 + 0.03 * Math.cos(side * 9 + u * 4);
    p.setXYZ(i, Math.sin(a) * 0.036 * out, 0.021 - Math.cos(a) * 0.024 * out, side * width * 0.031);
  }
  g.computeVertexNormals();
  return g;
}

function lathe(points, segments = 20) { return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments); }

/** Nothing here moves: one mesh per material instead of a hundred and fifty. */
function mergeByMaterial(root) {
  const groups = new Map(), back = root.matrixWorld.clone().invert(), done = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const key = `${o.material.uuid}|${o.castShadow}`;
    if (!groups.has(key)) groups.set(key, { material: o.material, cast: o.castShadow, parts: [] });
    const from = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, part = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const a = from.attributes[name];
      const flat = new Float32Array(a.count * a.itemSize); // the kits may store packed or interleaved numbers
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) flat[i * a.itemSize + k] = a.getComponent(i, k);
      part.setAttribute(name, new THREE.BufferAttribute(flat, a.itemSize));
    }
    groups.get(key).parts.push(part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld)));
    done.push(o);
  });
  for (const o of done) o.removeFromParent();
  for (const { material, cast, parts } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.name = 'lab-wagashi';
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
}

export async function createLabWagashi({ scene, station, island }) {
  if (new URLSearchParams(location.search).get('shopfront') === 'old') return null;
  const { ctx } = station, { L } = ctx, f = L.lotFrame(L.lotById('E2'));
  const root = new THREE.Group();
  root.name = 'lab-wagashi';
  root.position.set(station.root.position.x + f.x, station.root.position.y + f.y, station.root.position.z + f.z);
  root.rotation.y = f.rotY;
  scene.add(root);
  root.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  const c = Math.cos(f.rotY), s = Math.sin(f.rotY);
  const ground = (x, z) => {
    const X = f.x + x * c + z * s, Z = f.z - x * s + z * c;
    return ctx.physics.groundHeight(X, Z, L.heightAt(X, Z) + 0.3) - f.y;
  };
  // Ground under the pieces themselves would be their own collision box: ask beside them.
  const keep = new Set();
  island.root.traverse((o) => keep.add(o));
  for (const mesh of station.groundBlend.meshes) keep.add(mesh);
  const base = { stand: ground(-1.35, -0.25), pots: ground(-3.3, 0.6), board: ground(-1.2, 0.7) };
  const removed = clearOld(scene, root.matrixWorld, keep, (x, z) => (z < 0.1 ? base.stand : x < -1.5 ? base.pots : base.board));

  const gradientMap = ctx.mat.gradientMap;
  const toon = (options) => new THREE.MeshToonMaterial({ gradientMap, ...options });
  const add = (geometry, material, x, y, z, parent = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'lab-wagashi';
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, material, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);

  // ------------------------------------------------ CC0 models
  const loader = new GLTFLoader(), cache = new Map();
  const load = (path) => {
    if (!cache.has(path)) cache.set(path, loader.loadAsync(new URL(path, import.meta.url).href).then(({ scene: model }) => {
      const made = new Map();
      model.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material, leafy = m.alphaTest > 0;
        if (!made.has(m)) made.set(m, toon({ map: m.map, normalMap: m.normalMap, side: m.side, alphaTest: leafy ? 0.45 : 0, name: leafy ? 'vegetation-lab-shop' : 'lab-shop-prop' }));
        o.material = made.get(m);
        o.castShadow = o.receiveShadow = true;
        o.name = 'lab-wagashi';
      });
      return model;
    }));
    return cache.get(path);
  };
  /** Stand a model at a place with a given height, or scale when `height` is negative. */
  const place = async (path, x, y, z, height, turn = 0, colour) => {
    const model = (await load(path)).clone(true), size = new THREE.Box3().setFromObject(model);
    const k = height < 0 ? -height : height / (size.max.y - size.min.y);
    model.scale.setScalar(k);
    model.rotation.y = turn;
    model.position.set(x, y - size.min.y * k, z);
    if (colour) model.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.set(colour); } });
    root.add(model);
    return model;
  };
  const PH = './props-ph/', VEG = './veg-q/';
  const jobs = [];
  // Azalea and evergreen in proper pots where the ball bushes stood, a low one on a stool.
  jobs.push(place(`${PH}ceramic_pot.gltf`, -2.95, base.pots, 0.5, 0.3, 0.4, '#b9c7d6'));
  jobs.push(place(`${VEG}Bush_Common_Flowers.gltf`, -2.95, base.pots + 0.22, 0.5, 0.62, 1.1));
  jobs.push(place(`${PH}planter_pot_clay.gltf`, -2.2, base.pots, 0.66, 0.27, 0.9, '#ffd9c2'));
  jobs.push(place(`${VEG}Bush_Common.gltf`, -2.2, base.pots + 0.2, 0.66, 0.4, 2.2));
  jobs.push(place(`${PH}wooden_stool_02.gltf`, -3.32, base.pots, 0.12, 0.3, 0.7));
  jobs.push(place(`${PH}planter_pot_clay.gltf`, -3.32, base.pots + 0.3, 0.12, 0.14, 0.2));
  jobs.push(place(`${VEG}Flower_4_Group.gltf`, -3.32, base.pots + 0.42, 0.12, 0.2, 0.3));
  // The foot of the flag pole went with the bushes.
  add(new THREE.CylinderGeometry(0.12, 0.15, 0.16, 16), toon({ color: 0x57656e }), -2.55, base.pots + 0.08, 0.6);

  // ------------------------------------------------ display stand: dark frame, stepped trays, cloth
  const stand = new THREE.Group();
  stand.position.set(-2.3, base.stand, -0.6);
  root.add(stand);
  const woodMap = canvas(256, 256, (g, w, h) => {
    const r = random(11);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const y = r() * h, a = 0.05 + r() * 0.13;
      g.strokeStyle = `rgba(70,38,20,${a})`; g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3);
      g.stroke();
    }
  });
  const dark = toon({ color: 0x6b4630, map: woodMap }), light = toon({ color: 0xd9ad78, map: woodMap }), pale = toon({ color: 0xf0d3a2, map: woodMap });
  const W = 1.56;
  for (const x of [-W / 2 + 0.03, W / 2 - 0.03]) {
    box(0.055, 0.66, 0.055, dark, x, 0.33, 0.25, stand);
    box(0.055, 1.5, 0.055, dark, x, 0.75, -0.25, stand);
    box(0.04, 0.05, 0.5, dark, x, 0.2, 0, stand);
    box(0.04, 0.05, 0.5, dark, x, 0.62, 0, stand);
  }
  box(W, 0.035, 0.6, light, 0, 0.665, 0.01, stand); // counter
  box(W, 0.03, 0.27, light, 0, 0.9, -0.12, stand);
  box(W, 0.03, 0.2, light, 0, 1.12, -0.17, stand);
  box(W - 0.06, 0.03, 0.5, dark, 0, 0.21, 0, stand); // bottom shelf
  for (const [y, z] of [[0.78, -0.02], [1.01, -0.09]]) box(W - 0.08, 0.2, 0.012, dark, 0, y, z - 0.21, stand);
  box(W + 0.1, 0.045, 0.045, dark, 0, 1.5, -0.25, stand);
  // Indigo cloth over the front with a white cherry crest, gathered in soft folds.
  const cloth = new THREE.PlaneGeometry(W - 0.02, 0.3, 60, 6), p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const down = 0.5 - p.getY(i) / 0.3;
    p.setZ(i, (0.006 + 0.016 * down) * Math.sin(p.getX(i) * 34 + Math.sin(p.getX(i) * 9) * 1.6));
    p.setY(i, p.getY(i) - 0.012 * down * Math.sin(p.getX(i) * 11));
  }
  cloth.computeVertexNormals();
  add(cloth, toon({ side: THREE.DoubleSide, map: canvas(1024, 200, (g, w, h) => {
    g.fillStyle = '#2f4474'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(214,226,244,.30)'; g.lineWidth = 2.5; // seigaiha waves along the hem
    for (let row = 0; row < 3; row++) for (let i = -1; i < 27; i++) for (const r of [20, 13, 6]) {
      g.beginPath(); g.arc(i * 40 + (row % 2) * 20, h - row * 14 + 8, r, Math.PI, TAU); g.stroke();
    }
    for (const x of [170, 512, 854]) flower(g, x, 82, 46, '#f7eef0', '#2f4474');
  }) }), 0, 0.52, 0.318, stand);

  // Sweets, one instanced mesh per part.
  const parts = new Map(), at = new THREE.Object3D();
  const part = (key, geometry, material) => { parts.set(key, { geometry, material, at: [] }); };
  const cake = new THREE.SphereGeometry(1, 18, 12);
  part('pink', cake.clone().scale(0.034, 0.024, 0.027), toon({ color: 0xf7b3c6 }));
  part('leaf', leafGeometry(), toon({ color: 0x7f8f45, side: THREE.DoubleSide }));
  part('white', cake.clone().scale(0.031, 0.024, 0.031), toon({ color: 0xfffaf0 }));
  part('green', cake.clone().scale(0.031, 0.023, 0.031), toon({ color: 0x9dbb6b }));
  part('ballPink', cake.clone().scale(0.017, 0.0165, 0.017), toon({ color: 0xf59fba }));
  part('ballWhite', cake.clone().scale(0.017, 0.0165, 0.017), toon({ color: 0xfffbf2 }));
  part('ballGreen', cake.clone().scale(0.017, 0.0165, 0.017), toon({ color: 0x9cc774 }));
  part('stick', new THREE.CylinderGeometry(0.0022, 0.0022, 0.175, 6).rotateZ(Math.PI / 2), toon({ color: 0xe3c58c }));
  part('dora', lathe([[0, 0], [0.026, 0.002], [0.039, 0.012], [0.041, 0.016], [0.036, 0.018], [0.036, 0.022], [0.041, 0.024], [0.039, 0.029], [0.026, 0.038], [0, 0.041]]), toon({ color: 0xc47a35 }));
  part('bean', lathe([[0.0355, 0.0165], [0.0385, 0.02], [0.0355, 0.0235]]), toon({ color: 0x4a2430 }));
  part('paper', new THREE.CylinderGeometry(0.043, 0.03, 0.012, 14, 1, true), toon({ color: 0xfffdf6, side: THREE.DoubleSide }));
  const put = (key, x, y, z, turn = 0, scale = 1) => { at.position.set(x, y, z); at.rotation.set(0, turn, 0); at.scale.setScalar(scale); at.updateMatrix(); parts.get(key).at.push(at.matrix.clone()); };
  const r = random(97);
  const tray = (x, y, z, w, d) => {
    box(w, 0.012, d, pale, x, y + 0.006, z, stand);
    for (const e of [-1, 1]) { box(w, 0.034, 0.01, pale, x, y + 0.017, z + e * d / 2, stand); box(0.01, 0.034, d, pale, x + e * w / 2, y + 0.017, z, stand); }
    box(w - 0.02, 0.002, d - 0.02, toon({ color: 0xfffdf7 }), x, y + 0.014, z, stand);
  };
  const fill = (x, y, z, w, d, nx, nz, draw) => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (r() < 0.07 && j === nz - 1) continue; // one has been sold
      draw(x - w / 2 + w * (i + 0.5) / nx + (r() - 0.5) * 0.006, y + 0.016, z - d / 2 + d * (j + 0.5) / nz + (r() - 0.5) * 0.006, (r() - 0.5) * 0.3);
    }
  };
  const mochi = (x, y, z, turn) => { put('leaf', x, y, z, turn); put('pink', x, y + 0.021, z, turn); };
  const round = (key) => (x, y, z, turn) => { put('paper', x, y + 0.006, z); put(key, x, y + 0.026, z, turn, 0.95 + r() * 0.1); };
  const dango = (x, y, z, turn) => {
    put('stick', x + 0.018, y + 0.014, z, turn * 0.3);
    for (const [i, key] of ['ballPink', 'ballWhite', 'ballGreen'].entries()) put(key, x - 0.05 + i * 0.033, y + 0.016, z + (0.05 - i * 0.033) * Math.sin(turn * 0.3), turn);
  };
  const dora = (x, y, z, turn) => { put('dora', x, y, z, turn); put('bean', x, y, z); if (r() > 0.4) { put('dora', x + 0.004, y + 0.041, z, turn); put('bean', x + 0.004, y + 0.041, z); } };
  const top = 0.6825;
  tray(-0.52, top, 0.14, 0.46, 0.27); fill(-0.52, top, 0.14, 0.43, 0.24, 5, 4, mochi);
  tray(0, top, 0.14, 0.5, 0.27); fill(0, top, 0.14, 0.44, 0.24, 2, 6, dango);
  tray(0.53, top, 0.14, 0.46, 0.27); fill(0.53, top, 0.14, 0.42, 0.25, 4, 3, dora);
  tray(-0.42, 0.915, -0.1, 0.6, 0.18); fill(-0.42, 0.915, -0.1, 0.56, 0.17, 6, 2, round('white'));
  tray(0.3, 0.915, -0.1, 0.6, 0.18); fill(0.3, 0.915, -0.1, 0.56, 0.17, 6, 2, round('green'));
  for (const { geometry, material, at: list } of parts.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'lab-wagashi';
    mesh.computeBoundingSphere();
    stand.add(mesh);
  }

  // Gift boxes in patterned paper with a cord, on the top step.
  const wraps = [['#f3b9c9', '#fff4f6', '#c2476a'], ['#dfe7c6', '#fbfdf2', '#54793c'], ['#33487c', '#e6ecf8', '#d9b35a'], ['#f7ecd6', '#e79ab0', '#b23a4a']];
  wraps.forEach(([ground_, print, cord], i) => {
    const paper = toon({ map: canvas(256, 256, (g, w, h) => {
      const q = random(31 + i);
      g.fillStyle = ground_; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 16; k++) flower(g, q() * w, q() * h, 14 + q() * 18, print, ground_);
    }) }), tie = toon({ color: cord });
    const x = -0.57 + i * 0.38, tall = i === 2 ? 2 : 1;
    for (let k = 0; k < tall; k++) {
      const y = 1.135 + k * 0.075, w = 0.29 - k * 0.05, d = 0.17 - k * 0.02;
      box(w, 0.07, d, paper, x, y + 0.035, -0.17, stand);
      box(0.012, 0.073, d + 0.004, tie, x, y + 0.036, -0.17, stand);
      box(w + 0.004, 0.073, 0.012, tie, x, y + 0.036, -0.17, stand);
      if (k === tall - 1) for (const e of [-1, 1]) {
        const bow = add(new THREE.TorusGeometry(0.02, 0.0045, 6, 14), tie, x + e * 0.02, y + 0.078, -0.17, stand);
        bow.scale.set(1.25, 0.75, 1); bow.rotation.set(-1.15, 0, e * 0.4);
      }
    }
  });

  // Price cards, handwritten, in split bamboo holders.
  const card = (label, price, x, y, z, ink = '#5a2430', paper = '#fff8ea') => {
    const face = toon({ side: THREE.DoubleSide, map: canvas(256, 144, (g, w, h) => {
      g.fillStyle = paper; g.fillRect(0, 0, w, h);
      g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
      ctx.tex.fitText(g, label, w / 2, 54, w - 40, 58, ctx.tex.FONTS.serif ?? ctx.tex.FONTS.sans, 700);
      ctx.tex.fitText(g, price, w / 2, 108, w - 60, 38, ctx.tex.FONTS.sans, 800);
    }) });
    add(new THREE.PlaneGeometry(0.15, 0.085), face, x, y + 0.06, z, stand).rotation.x = -0.25;
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), pale, x, y + 0.01, z - 0.004, stand);
  };
  card('桜もち', '180円', -0.52, top + 0.03, 0.27); card('三色だんご', '150円', 0, top + 0.03, 0.27); card('どら焼き', '200円', 0.53, top + 0.03, 0.27);
  card('豆大福', '180円', -0.42, 0.945, 0); card('草もち', '160円', 0.3, 0.945, 0, '#3c5a2c', '#f6fae8');

  // On the ground beside it.
  jobs.push(place(`${PH}wooden_crate_02.gltf`, -1.32, base.stand, -0.62, 0.3, 0.12));
  jobs.push(place(`${PH}wooden_bucket_02.gltf`, 1.35, base.board, -0.75, 0.27, 0.5));
  jobs.push(place(`${VEG}Flower_3_Group.gltf`, 1.35, base.board + 0.16, -0.75, 0.42, 0.5));

  // ------------------------------------------------ paper lanterns under the eave
  const paper = (glyphs) => canvas(1024, 512, (g, w, h) => {
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#f3c98d'); shade.addColorStop(0.3, '#fff0cf'); shade.addColorStop(0.65, '#ffeabf'); shade.addColorStop(1, '#eeb877');
    g.fillStyle = shade; g.fillRect(0, 0, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const x of [w * 0.25, w * 0.75]) {
      flower(g, x, h * 0.2, 46, '#e2557d', '#fff0cf');
      g.fillStyle = '#4b2420';
      [...glyphs].forEach((ch, i) => { g.font = `900 ${300 / glyphs.length}px ${ctx.tex.FONTS.serif ?? ctx.tex.FONTS.sans}`; g.fillText(ch, x, h * 0.4 + (i + 0.4) * 270 / glyphs.length); });
    }
    g.fillStyle = 'rgba(120,60,20,.16)';
    for (let i = 1; i < 15; i++) g.fillRect(0, i * h / 15, w, 3);
  });
  const profile = [];
  for (let i = 0; i <= 45; i++) {
    const t = i / 45, belly = 0.62 + 0.38 * Math.sin(Math.PI * t) ** 0.6;
    profile.push([0.15 * belly - 0.004 * Math.abs(Math.cos(t * 15 * Math.PI)), t * 0.4 - 0.2]); // ribs pull the paper in
  }
  const shell = lathe(profile, 28), cap = new THREE.CylinderGeometry(0.095, 0.095, 0.035, 20), black = toon({ color: 0x2c2422 });
  const eave = 2.98;
  const lanterns = ['和菓子', '桜月堂', '御茶'];
  for (const [i, x] of [-1.02, 1.5, 3.2].entries()) {
    const map = paper(lanterns[i]);
    const lantern = new THREE.Group();
    lantern.position.set(x, eave - 0.42, -0.24);
    lantern.rotation.y = -Math.PI / 2 + (i - 1) * 0.12;
    root.add(lantern);
    add(shell, toon({ map, emissive: 0xffb468, emissiveMap: map, emissiveIntensity: 1.25, name: 'lab-paper-lantern' }), 0, 0, 0, lantern);
    add(cap, black, 0, 0.205, 0, lantern); add(cap, black, 0, -0.205, 0, lantern);
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.26, 5), black, 0, 0.34, 0, lantern);
    const tassel = add(new THREE.ConeGeometry(0.022, 0.13, 10), toon({ color: 0xc2384a }), 0, -0.3, 0, lantern);
    tassel.castShadow = false;
  }

  // ------------------------------------------------ red paper parasol over the bench
  {
    const sun = new THREE.Group(), R = 1.05, RIBS = 24, y0 = ground(2.42, 0.05);
    sun.position.set(2.42, y0, 0.02);
    root.add(sun);
    const cover = new THREE.ConeGeometry(R, 0.36, RIBS * 2, 5, true), q = cover.attributes.position;
    for (let i = 0; i < q.count; i++) { // paper sags between the ribs
      const a = Math.atan2(q.getX(i), q.getZ(i)), out = Math.hypot(q.getX(i), q.getZ(i)) / R;
      q.setY(i, q.getY(i) - 0.018 * out * Math.abs(Math.sin(a * RIBS / 2)) + 0.05 * Math.sin(out * Math.PI));
    }
    cover.computeVertexNormals();
    const red = canvas(512, 256, (g, w, h) => {
      g.fillStyle = '#c93a3f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fbe9dc'; g.fillRect(0, h * 0.62, w, h * 0.1);
      g.fillStyle = '#8f2430'; g.fillRect(0, h - 10, w, 10); g.fillRect(0, 0, w, 22);
      g.strokeStyle = 'rgba(90,16,24,.35)'; g.lineWidth = 2;
      for (let i = 0; i <= RIBS; i++) { g.beginPath(); g.moveTo(i * w / RIBS, 0); g.lineTo(i * w / RIBS, h); g.stroke(); }
    });
    const canopy = new THREE.Group();
    canopy.position.y = 2.12; canopy.rotation.set(0.1, 0, -0.06);
    sun.add(canopy);
    add(cover, toon({ map: red, side: THREE.DoubleSide }), 0, 0.05, 0, canopy);
    const rib = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.004, 0.004, 0.98, 4), pale, RIBS);
    for (let i = 0; i < RIBS; i++) {
      const a = i / RIBS * TAU;
      at.position.set(Math.sin(a) * 0.5, 0.045, Math.cos(a) * 0.5); at.scale.setScalar(1);
      at.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.sin(a) * R, -0.36, Math.cos(a) * R).normalize());
      at.updateMatrix(); rib.setMatrixAt(i, at.matrix);
    }
    rib.name = 'lab-wagashi'; rib.castShadow = false;
    canopy.add(rib);
    at.quaternion.identity();
    add(new THREE.SphereGeometry(0.045, 12, 8), black, 0, 0.25, 0, canopy);
    add(new THREE.CylinderGeometry(0.022, 0.026, 2.2, 10), toon({ color: 0x3a2622 }), 0, 1.1, 0, sun);
    add(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 20), toon({ color: 0x9c958a }), 0, 0.06, 0, sun);
    const X = f.x + 2.42 * c + 0.02 * s, Z = f.z - 2.42 * s + 0.02 * c;
    ctx.physics.addBox(X, Z, 0.34, 0.34, 0, f.y + y0, f.y + y0 + 2.1);
  }

  // ------------------------------------------------ folding board with a painted sakura-mochi
  {
    const board = new THREE.Group();
    board.position.set(-0.6, base.board, 0.62);
    board.rotation.y = 0.18;
    root.add(board);
    const art = canvas(512, 860, (g, w, h) => {
      const serif = ctx.tex.FONTS.serif ?? ctx.tex.FONTS.sans, q = random(5);
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#fff3ee'); sky.addColorStop(1, '#fde0e4');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 13; i++) flower(g, q() * w * 1.1, q() * 190 - 20, 22 + q() * 26, i % 3 ? '#f6b3c5' : '#fbd3dd');
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#c23c56'; g.beginPath(); g.roundRect(150, 170, 212, 56, 28); g.fill();
      ctx.tex.fitText(Object.assign(g, { fillStyle: '#fff8f2' }), '春季限定', w / 2, 200, 180, 38, serif, 700);
      g.fillStyle = '#4b2420'; ctx.tex.fitText(g, '桜もち', w / 2, 305, w - 70, 128, serif, 900);
      // plate, two cakes, a leaf each, a blossom
      g.fillStyle = 'rgba(120,50,60,.16)'; g.beginPath(); g.ellipse(w / 2, 640, 205, 44, 0, 0, TAU); g.fill();
      g.fillStyle = '#6f8fb5'; g.beginPath(); g.ellipse(w / 2, 618, 200, 50, 0, 0, TAU); g.fill();
      g.fillStyle = '#f6f8fa'; g.beginPath(); g.ellipse(w / 2, 610, 186, 42, 0, 0, TAU); g.fill();
      for (const [x, y, k] of [[196, 540, 1], [324, 556, 1.06]]) {
        g.save(); g.translate(x, y); g.scale(k, k);
        g.fillStyle = '#ee8fab'; g.beginPath(); g.ellipse(0, 0, 82, 58, 0, 0, TAU); g.fill();
        g.fillStyle = '#f9bccd'; g.beginPath(); g.ellipse(-8, -12, 68, 42, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(-30, -28, 20, 8, -0.4, 0, TAU); g.fill();
        g.fillStyle = '#6d8a3e'; g.beginPath(); g.moveTo(-88, 18); g.quadraticCurveTo(-10, -26, 90, 6); g.quadraticCurveTo(60, 66, -20, 60); g.quadraticCurveTo(-70, 56, -88, 18); g.fill();
        g.strokeStyle = '#a5bd6c'; g.lineWidth = 4; g.beginPath(); g.moveTo(-84, 20); g.quadraticCurveTo(0, 14, 84, 10); g.stroke();
        g.lineWidth = 2; for (let i = -2; i < 3; i++) { g.beginPath(); g.moveTo(i * 28, 16); g.lineTo(i * 28 + 22, 42); g.stroke(); }
        g.restore();
      }
      flower(g, 404, 588, 26, '#f7a9bf'); flower(g, 126, 604, 20, '#fbd3dd');
      g.fillStyle = '#4b2420'; ctx.tex.fitText(g, '一個 160円', w / 2, 738, w - 120, 66, serif, 800);
      g.fillStyle = '#a5636c'; ctx.tex.fitText(g, '本日できたて ・ お茶もございます', w / 2, 806, w - 60, 28, serif, 600);
    });
    const face = toon({ map: art });
    for (const side of [1, -1]) {
      const leaf = new THREE.Group();
      leaf.position.set(0, 0.95, 0); leaf.rotation.set(-side * 0.2, side < 0 ? Math.PI : 0, 0);
      if (side < 0) leaf.rotation.x = -0.2;
      board.add(leaf);
      const plate = add(new THREE.PlaneGeometry(0.47, 0.79), face, 0, -0.45, 0.018, leaf);
      plate.castShadow = false;
      box(0.5, 0.82, 0.012, dark, 0, -0.45, 0, leaf);
      for (const x of [-0.255, 0.255]) box(0.03, 0.96, 0.034, dark, x, -0.48, 0.006, leaf);
      for (const y of [-0.035, -0.865]) box(0.5, 0.03, 0.034, dark, 0, y, 0.006, leaf);
    }
  }

  await Promise.all(jobs);
  root.updateMatrixWorld(true);
  mergeByMaterial(root);
  let triangles = 0, meshes = 0;
  root.traverse((o) => { if (o.isMesh) { meshes++; triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o.count ?? 1); } });
  return { root, removed, meshes, triangles: Math.round(triangles) };
}
