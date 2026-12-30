import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { labEnabled } from './light-lab.js';

// 实验区（?lab=1）店铺二楼的窗、花箱、栏杆和空调外机：换成 Blender 做的模型（assets/street-kit-2026-12-29/shop-front.glb，两个引擎共用）。
// 盖店铺时由 take() 决定哪些旧零件不做，记下位置；店盖好后一次装上，整条街只多几次绘制。`?upper=old` 保留旧零件。

const FILE = '../street-kit/shop-front.glb';
const SIZES = { // width x height in cm, as modelled
  wood: ['160x130', '160x140', '140x120', '160x193'], cream: ['160x110', '120x120', '100x120', '120x110', '100x110', '140x120'],
  alu: ['230x105', '200x105', '200x100'], grey: ['140x100', '120x100', '150x100', '100x90', '180x100'], lattice: ['110x110'],
};
const STYLES = { E1: ['wood'], E2: ['lattice', 'grey'], E3: ['alu', 'grey'], E5: ['alu', 'grey'], W2: ['cream'], W4: ['cream'], W6: ['alu', 'grey'] };
// What hangs on the windows towards the street, from left to right.
const EXTRAS = { E1: ['flower-box-160-a', 'rail-160x78', 'flower-box-160-b'], W2: ['flower-box-160-b', 'flower-box-160-a'], W6: ['flower-box-130'], E5: ['rail-200x50', 'rail-200x50'] };
const UNITS = [['ac-95x110', 0.95, 1.1], ['ac-95x80', 0.95, 0.8], ['ac-80x60', 0.8, 0.6]];

export function createFittings() {
  const active = labEnabled() && new URLSearchParams(location.search).get('upper') !== 'old', list = [], fronts = {};
  const put = (model, lot, group, offset = [0, 0, 0]) => list.push({ model, lot, group, offset });
  return {
    active, list,
    /** True when a new model takes the place of the old part. The group stands where the part would. */
    take(kind, name, group, { w, h, y, ductH }) {
      if (!active) return false;
      const lot = (name ?? 'other').replace('shopsB-', ''); // streetscape.js hangs units on walls of its own
      if (kind === 'ac') {
        const [model, , tall] = UNITS.find(([, a, b]) => Math.abs(a - w) < 0.06 && Math.abs(b - h) < 0.06) ?? [];
        if (!model) return false;
        put(model, lot, group);
        const back = model === 'ac-80x60' ? -0.2 : -0.24;
        if (y > 2 && lot !== 'W1' && lot !== 'other') put('ac-bracket', lot, group);
        if (ductH) put(ductH > 1.8 ? 'ac-duct-220' : 'ac-duct-120', lot, group, [w / 2 + 0.1, tall * 0.5, back + 0.02]);
        return true;
      }
      if (y < 3.5) return false; // the ground floor belongs to lab-shops.js
      for (const style of STYLES[lot] ?? []) {
        const size = SIZES[style].find((s) => { const [a, b] = s.split('x'); return Math.abs(a / 100 - w) < 0.06 && Math.abs(b / 100 - h) < 0.06; });
        if (!size) continue;
        const front = Math.abs(group.rotation.y) < 0.01;
        // The side and back windows of these shops were flat pictures in the wall plane; the new ones have depth and stand out a little.
        put(`window-${style}-${size}`, lot, group, [0, 0, name !== lot && !front ? 0.1 : 0]);
        if (front) {
          const extra = EXTRAS[lot]?.[fronts[lot] = (fronts[lot] ?? -1) + 1];
          if (extra) put(extra, lot, group, [0, extra.startsWith('flower') ? -0.32 : 0, 0]);
        }
        return true;
      }
      return false;
    },
  };
}

export async function createLabUpper({ scene, station, hour, garden = null }) {
  const { fittings } = station;
  if (!fittings?.active || !fittings.list.length) return null;
  const { gradientMap } = station.ctx.mat;
  const { scene: file } = await new GLTFLoader().loadAsync(new URL(FILE, import.meta.url).href);
  file.updateMatrixWorld(true);
  const models = new Map();
  let map;
  for (const node of file.children) {
    const parts = {}, home = node.matrixWorld.clone().invert();
    node.traverse((o) => {
      if (!o.isMesh) return;
      const group = o.material.name.replace('shop-front-', ''), n = o.geometry.attributes.position.count;
      const geometry = o.geometry.clone().applyMatrix4(home.clone().multiply(o.matrixWorld)), baked = geometry.attributes.color, shade = new Float32Array(n * 3).fill(1);
      if (group === 'body') map = o.material.map;
      // Leaves let light through: the baked shade on them is only half as deep.
      if (baked && group === 'leaves') for (let i = 0; i < n * 3; i++) shade[i] = 0.5 + 0.5 * baked.getComponent((i / 3) | 0, i % 3);
      else if (baked) for (let i = 0; i < n; i++) { shade[i * 3] = baked.getX(i); shade[i * 3 + 1] = baked.getY(i); shade[i * 3 + 2] = baked.getZ(i); }
      geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geometry.deleteAttribute(key);
      parts[group] = geometry;
    });
    models.set(node.name, parts);
  }
  // Rooms behind the curtains: the cloth and the room glow at night, in three windows out of five. By day a trace of it stands for the light that falls in.
  const glow = document.createElement('canvas');
  glow.width = map.image.width; glow.height = map.image.height;
  const ctx = glow.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(map.image, 0, 0);
  const cloth = [0x4a4557, 0xf1e8d8, 0xc9d5dc, 0xe3c3b4, 0xdcdad6, 0xf3ead6], image = ctx.getImageData(0, 0, glow.width, glow.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const [r, g, b] = image.data.subarray(i, i + 3), of = cloth.findIndex((c) => Math.abs((c >> 16) - r) + Math.abs(((c >> 8) & 255) - g) + Math.abs((c & 255) - b) < 9);
    if (of < 0) image.data.fill(0, i, i + 3); else if (of === 0) image.data.set([150, 105, 62], i);
  }
  ctx.putImageData(image, 0, 0);
  const emissiveMap = new THREE.CanvasTexture(glow);
  emissiveMap.flipY = map.flipY; emissiveMap.colorSpace = THREE.SRGBColorSpace; emissiveMap.channel = 1;
  const material = {
    body: new THREE.MeshToonMaterial({ gradientMap, map, vertexColors: true, emissive: 0xffc98c, emissiveMap, name: 'street-props-upper' }),
    leaves: new THREE.MeshToonMaterial({ gradientMap, map, vertexColors: true, side: THREE.DoubleSide, name: 'street-props-upper-leaves' }),
    glass: station.ctx.mat.glass({}),
    paper: new THREE.MeshToonMaterial({ gradientMap, color: 0xeee4cf, emissive: 0xffb866, name: 'street-props-upper-paper' }),
  };
  const root = new THREE.Group(), home = station.root.matrixWorld.clone().invert(), sides = {}, missing = [];
  root.name = 'lab-upper';
  root.position.copy(station.root.position); root.quaternion.copy(station.root.quaternion);
  station.root.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  // The house on lot E3 made way for the water garden: what hung on its walls goes with it.
  const at0 = new THREE.Vector3(), gone = ({ group, offset, stays }) => {
    if (stays) return false;
    group.updateWorldMatrix(true, false);
    at0.set(...offset).applyMatrix4(group.matrixWorld).applyMatrix4(home);
    return garden && at0.x > garden.x0 - 0.3 && at0.x < garden.x1 + 0.3 && at0.z > garden.z0 && at0.z < garden.z1 + 0.3;
  };
  const list = fittings.list.filter((item) => !gone(item));
  list.forEach(({ model, lot, group, offset, stays }, at) => {
    const parts = models.get(model);
    if (!parts) { missing.push(model); return; }
    group.updateWorldMatrix(true, false);
    const place = home.clone().multiply(group.matrixWorld).multiply(m.makeTranslation(...offset));
    for (const [kind, source] of Object.entries(parts)) {
      const geometry = source.clone().applyMatrix4(place), n = geometry.attributes.position.count;
      if (kind === 'body') geometry.setAttribute('uv1', (stays || at * 7 % 5 < 3) && model.startsWith('window') ? geometry.attributes.uv.clone() : new THREE.BufferAttribute(new Float32Array(n * 2).fill(0.06), 2));
      ((sides[lot[0]] ??= {})[kind] ??= []).push(geometry);
    }
    // Paper screens behind the lattice of the windows that look onto the garden; the room behind them is lit at night.
    if (stays) ((sides[lot[0]] ??= {}).paper ??= []).push(new THREE.PlaneGeometry(1.0, 0.98).translate(0, 0.56, 0.011).applyMatrix4(place));
  });
  if (missing.length) throw Error(`shop-front.glb lacks ${missing.join()}`);
  let triangles = 0;
  for (const kinds of Object.values(sides)) for (const [kind, list] of Object.entries(kinds)) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material[kind]);
    mesh.name = 'lab-upper'; mesh.castShadow = kind !== 'glass'; mesh.receiveShadow = true;
    mesh.renderOrder = kind === 'glass' ? 2 : 0;
    if (kind === 'body') mesh.onBeforeRender = () => {
      const h = hour(), night = Math.min(1, Math.max(0, h > 12 ? (h - 16.8) / 1.6 : (6.4 - h) / 1.2));
      material.body.emissiveIntensity = 0.16 + 0.62 * night;
      material.paper.emissiveIntensity = 0.02 + 0.8 * night;
    };
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    root.add(mesh);
  }
  scene.add(root);
  root.updateMatrixWorld(true);
  return {
    parts: list.length, triangles,
    /** For placement.json: where every model stands, in the station's own frame. */
    places: () => list.map(({ model, group, offset }) => {
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(...offset)).decompose(p, q, new THREE.Vector3());
      return { file: 'shop-front.glb', node: model, position: p.toArray().map((v) => +v.toFixed(4)), quaternion: q.toArray().map((v) => +v.toFixed(5)) };
    }),
  };
}
