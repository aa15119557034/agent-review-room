import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 少让程序忙（只在 ?lab=1 时装，`?order=off` 关掉）。林离实测：主街掉帧时多半是每帧准备画面超时，不是显卡画不完。
//   1. 同一个着色器的材质排在一起画：three 默认按材质编号排，着色器来回换，每换一次都要重传镜头和灯光；
//   2. 店面和园子里不动、材质又相同的零件合成一个网格，一次画完；只有颜色或发光不同的灯牌、陈设，把颜色写进顶点，也合成一个；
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

const plain = (o) => {
  const { geometry: g, material: m } = o;
  return o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(m) && !m.isShaderMaterial && !m.transparent && !g.isInstancedBufferGeometry && !o.children.length
    && o.frustumCulled && !own(o, 'onBeforeRender') && !own(o, 'onAfterRender') && !o.customDepthMaterial && !o.userData.sway && !Object.keys(g.morphAttributes).length
    && g.drawRange.start === 0 && g.drawRange.count === Infinity && !/vegetation|sakura|foliage|flag|koi/i.test(`${o.name} ${m.name}`) && o.matrixWorld.determinant() > 0;
};
const flags = (o) => [o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder, o.userData.noDecal].join('|');
const middle = new THREE.Box3(), at = new THREE.Vector3();
/** Which square of the ground it stands on: a merged mesh must stay small enough to be left out as a whole. */
function square(o, size) {
  if (!size) return '';
  if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
  middle.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).getCenter(at);
  return `${Math.floor(at.x / size)},${Math.floor(at.z / size)}`;
}
function put(root, geometry, material, from) {
  const mesh = new THREE.Mesh(geometry, material);
  for (const k of ['name', 'castShadow', 'receiveShadow', 'renderOrder', 'userData']) mesh[k] = from[k];
  mesh.layers.mask = from.layers.mask;
  root.add(mesh);
  mesh.updateMatrixWorld(true);
}

/** toon.js puts the hook on the prototype, so its text tells whether a material brings a shader of its own. */
const ownShader = (m) => own(m, 'customProgramCacheKey') || !/^onBeforeCompile\([^)]*\)\s*\{\s*\}$/.test(String(m.onBeforeCompile));

// Everything besides the colours that decides how a toon material looks.
const LOOK = ['side', 'opacity', 'alphaTest', 'depthWrite', 'depthTest', 'blending', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'fog', 'toneMapped', 'flatShading', 'visible', 'colorWrite'];
/** Lamps, signs and shop fittings: many materials that differ only in colour or glow. Both go into the corners, and one material is left. */
export function mergeColours(root, size = 0) {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert(), groups = new Map(), materials = new Map();
  root.traverse((o) => {
    if (!o.visible || !plain(o)) return;
    for (let p = o.parent; p && p !== root; p = p.parent) if (!p.visible || p.name === 'dynamic') return;
    const m = o.material, hooked = ownShader(m), t = m.userData.toon;
    if (!m.isMeshToonMaterial || m.map || m.emissiveMap || m.alphaMap || m.normalMap || m.bumpMap || m.lightMap || m.aoMap || m.displacementMap || Object.keys(m.defines ?? {}).some((k) => k !== 'TOON')) return;
    if (hooked && !(t && m.onBeforeCompile === t.obc && m.customProgramCacheKey() === 'paint')) return; // somebody else's shader: leave it
    const look = [hooked ? `${t.paint},${t.grime}` : m.name, m.gradientMap?.uuid, ...LOOK.map((k) => m[k])].join('|');
    const key = [look, flags(o), square(o, size)].join('#');
    materials.set(key, look);
    groups.has(key) ? groups.get(key).push(o) : groups.set(key, [o]);
  });
  const shared = new Map(), move = new THREE.Matrix4();
  let gone = 0;
  for (const [key, list] of groups) {
    if (new Set(list.map((o) => o.material)).size < 2) continue; // mergeStill takes these
    const parts = list.map((o) => {
      const from = o.geometry, m = o.material, n = from.attributes.position.count, g = new THREE.BufferGeometry();
      g.setAttribute('position', from.attributes.position.clone());
      g.setAttribute('normal', from.attributes.normal.clone());
      const c = m.vertexColors && from.attributes.color, colour = new Float32Array(n * 3), glow = new Float32Array(n * 3), k = m.emissiveIntensity;
      for (let i = 0; i < n; i++) {
        colour[i * 3] = m.color.r * (c ? c.getX(i) : 1); colour[i * 3 + 1] = m.color.g * (c ? c.getY(i) : 1); colour[i * 3 + 2] = m.color.b * (c ? c.getZ(i) : 1);
        glow[i * 3] = m.emissive.r * k; glow[i * 3 + 1] = m.emissive.g * k; glow[i * 3 + 2] = m.emissive.b * k;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colour, 3)); g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 3));
      g.setIndex(from.index ? Array.from(from.index.array) : Array.from({ length: n }, (_, i) => i));
      return g.applyMatrix4(move.multiplyMatrices(back, o.matrixWorld));
    });
    const geometry = mergeGeometries(parts);
    if (!geometry) continue;
    const look = materials.get(key);
    if (!shared.has(look)) shared.set(look, oneMaterial(list[0].material));
    const lamp = list.map((o) => o.material).find((m) => m.emissiveIntensity > 0 && Math.max(m.emissive.r, m.emissive.g, m.emissive.b) > 0);
    if (lamp) shared.get(look).userData.lamps.push([lamp, lamp.emissiveIntensity]);
    put(root, geometry, shared.get(look), list[0]);
    for (const o of list) o.removeFromParent();
    gone += list.length - 1;
  }
  return gone;
}
function oneMaterial(from) {
  const m = from.clone(), compile = from.onBeforeCompile, key = from.customProgramCacheKey();
  const lamps = [];
  m.userData = { ...from.userData, lamps };
  m.color.set(0xffffff); m.emissive.set(0xffffff); m.vertexColors = true;
  // The lamp switch still turns the old materials on and off.
  Object.defineProperty(m, 'emissiveIntensity', { get: () => (lamps.length ? lamps[0][0].emissiveIntensity / lamps[0][1] : 0), set() {} });
  m.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGlow;\nvarying vec3 vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    if (!shader.fragmentShader.includes('vec3 totalEmissiveRadiance = emissive;')) throw new Error('No place for the glow');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlow;').replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vGlow;');
  };
  m.customProgramCacheKey = () => `${key}|glow`;
  return m;
}

/** Merge the still parts of `root` that share material and flags. Returns how many meshes went away. */
export function mergeStill(root, size = 0) {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert(), groups = new Map();
  const walk = (o) => {
    if (!o.visible || o.name === 'dynamic') return;
    if (plain(o)) {
      const layout = Object.entries(o.geometry.attributes).map(([k, a]) => `${k}${a.itemSize}${a.array.constructor.name}${a.normalized}`).sort();
      const key = [o.material.uuid, flags(o), layout, square(o, size)].join('|');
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
    put(root, geometry, list[0].material, list[0]);
    for (const o of list) o.removeFromParent();
    gone += list.length - 1;
  }
  return gone;
}

/** Plants sway by the height above their own root, so they keep their own shape and place: the same tuft drawn many times becomes instances. */
export function instancePlants(root) {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert(), groups = new Map(), move = new THREE.Matrix4();
  root.traverse((o) => {
    const { geometry: g, material: m } = o;
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(m) || !/^vegetation-/.test(m.name) || m.transparent || m.isShaderMaterial || g.isInstancedBufferGeometry || o.children.length || !o.visible
      || !o.frustumCulled || own(o, 'onBeforeRender') || own(o, 'onAfterRender') || o.customDepthMaterial || o.userData.sway || o.matrixWorld.determinant() <= 0) return;
    const key = [g.uuid, m.uuid, flags(o)].join('|');
    groups.has(key) ? groups.get(key).push(o) : groups.set(key, [o]);
  });
  let gone = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const from = list[0], mesh = new THREE.InstancedMesh(from.geometry, from.material, list.length);
    list.forEach((o, i) => { mesh.setMatrixAt(i, move.multiplyMatrices(back, o.matrixWorld)); o.removeFromParent(); });
    for (const k of ['name', 'castShadow', 'receiveShadow', 'renderOrder', 'userData']) mesh[k] = from[k];
    mesh.layers.mask = from.layers.mask;
    mesh.computeBoundingSphere(); mesh.computeBoundingBox();
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    gone += list.length - 1;
  }
  return gone;
}

export function installDrawOrder({ renderer, scene, roots, still = [] }) {
  if (new URLSearchParams(location.search).get('order') === 'off') return null;
  const order = shaderOrder((material) => renderer.properties.get(material).currentProgram?.id);
  renderer.setOpaqueSort(order.sort);
  const stats = { merged: 0, colours: 0, plants: 0 };
  for (const [root, size] of roots) if (root) { stats.colours += mergeColours(root, size); stats.merged += mergeStill(root, size); if (!size) stats.plants += instancePlants(root); }
  // The street and the bushes stand still, but three walks through every object of the scene each frame to see whether it moved.
  scene.updateMatrixWorld();
  for (const root of still) if (root) root.updateMatrixWorld = function (force) { if (force) THREE.Object3D.prototype.updateMatrixWorld.call(this, true); };
  return { next: order.next, stats };
}
