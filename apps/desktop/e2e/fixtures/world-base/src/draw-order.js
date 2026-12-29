import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 少让程序忙（只在 ?lab=1 时装，`?order=off` 关掉）。林离实测：主街掉帧时多半是每帧准备画面超时，不是显卡画不完。
//   1. 同一个着色器的材质排在一起画：three 默认按材质编号排，着色器来回换，每换一次都要重传镜头和灯光；
//   2. 店面和园子里不动、材质又相同的零件合成一个网格，一次画完；
//   3. 整条街和灌木是不动的，不再每帧逐个检查位置。

/** Opaque things: by shader first. Shaders keep the order of their oldest material, so that decals still follow the walls they lie on. */
export function shaderOrder(programOf) {
  const rank = new WeakMap(), first = new Map();
  let frame = 0;
  const of = (material) => {
    const known = rank.get(material);
    if (known && known.until > frame) return known.value;
    const program = programOf(material);
    if (program === undefined) return material.id; // not compiled yet
    let value = first.get(program);
    if (value === undefined || material.id < value) first.set(program, value = material.id);
    rank.set(material, { value, until: frame + 90 + (material.id % 60) });
    return value;
  };
  return {
    next() { frame++; },
    sort: (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder
      || (a.material === b.material ? 0 : of(a.material) - of(b.material) || a.material.id - b.material.id)
      || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id,
  };
}

const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);

/** Merge the still parts of `root` that share material and flags. Returns how many meshes went away. */
export function mergeStill(root, keep = () => false) {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert(), groups = new Map();
  const walk = (o) => {
    if (!o.visible || o.name === 'dynamic' || keep(o)) return;
    const { geometry: g, material: m } = o;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(m) && !m.isShaderMaterial && !m.transparent && !g.isInstancedBufferGeometry && !o.children.length
      && o.frustumCulled && !own(o, 'onBeforeRender') && !own(o, 'onAfterRender') && !o.customDepthMaterial && !o.userData.sway && !Object.keys(g.morphAttributes).length
      && g.drawRange.start === 0 && g.drawRange.count === Infinity && !/vegetation|sakura|foliage|flag|koi/i.test(`${o.name} ${m.name}`) && o.matrixWorld.determinant() > 0) {
      const layout = Object.entries(g.attributes).map(([k, a]) => `${k}${a.itemSize}${a.array.constructor.name}${a.normalized}`).sort();
      const key = [m.uuid, o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder, o.userData.noDecal, layout].join('|');
      groups.has(key) ? groups.get(key).push(o) : groups.set(key, [o]);
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  let gone = 0;
  const move = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const indexed = list.every((o) => o.geometry.index);
    const parts = list.map((o) => {
      const g = !indexed && o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      return g.applyMatrix4(move.multiplyMatrices(back, o.matrixWorld));
    });
    const geometry = mergeGeometries(parts);
    if (!geometry) continue;
    const from = list[0], mesh = new THREE.Mesh(geometry, from.material);
    for (const k of ['name', 'castShadow', 'receiveShadow', 'renderOrder', 'userData']) mesh[k] = from[k];
    mesh.layers.mask = from.layers.mask;
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    for (const o of list) o.removeFromParent();
    gone += list.length - 1;
  }
  return gone;
}

export function installDrawOrder({ renderer, scene, roots, still = [] }) {
  if (new URLSearchParams(location.search).get('order') === 'off') return null;
  const order = shaderOrder((material) => renderer.properties.get(material).currentProgram?.id);
  renderer.setOpaqueSort(order.sort);
  const stats = { merged: 0 };
  for (const root of roots) if (root) stats.merged += mergeStill(root);
  // The street and the bushes stand still, but three walks through every object of the scene each frame to see whether it moved.
  scene.updateMatrixWorld();
  for (const root of still) if (root) root.updateMatrixWorld = function (force) { if (force) THREE.Object3D.prototype.updateMatrixWorld.call(this, true); };
  return { next: order.next, stats };
}
