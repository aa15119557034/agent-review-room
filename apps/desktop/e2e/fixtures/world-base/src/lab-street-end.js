import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 实验区主街的尽头：原来路面在 130 米处直接断在草地上。现在铺地、护栏、转弯镜、箭头牌、长椅、救生圈和海边的松树，
// 模型是 Blender 做的（assets/street-kit-2026-12-29/street-end.glb，两个引擎共用）。`?end=old` 保留原样。

const FILE = '../street-kit/street-end.glb';
const Z = 131.4, X = 7; // the middle of the paving, station-local metres; the road's centre line arrives at x = 7

/** [node, x, z, turn about y, scale, follows the slope] */
const PLACES = [
  ['paving', X, Z, 0, 1, true],
  ...Array.from({ length: 10 }, (_, i) => ['sea-rail-400', X - 18 + i * 4, Z + 2.15, 0, 1]),
  ['arrow-board', X, Z + 1.8, 0, 1],
  ['traffic-mirror', X - 4.3, Z + 1.75, 0, 1],
  ['bench', X + 5.4, Z + 0.75, 0, 1], ['bench', X - 8.6, Z + 0.75, 0, 1],
  ['life-ring', X + 7.6, Z + 1.75, 0, 1],
  ['pine-a', X - 12.5, Z + 6, 0.4, 1.05], ['pine-b', X - 8.2, Z + 8.6, 2.5, 1.15],
  ['pine-b', X + 11.5, Z + 6.6, 0.2, 1.1], ['pine-a', X + 16.4, Z + 8.8, -0.7, 1.2], ['pine-b', X + 21, Z + 6.2, 2.9, 0.95],
];

export async function createLabStreetEnd({ scene, station }) {
  if (new URLSearchParams(location.search).get('end') === 'old') return null;
  const { ctx } = station, { gradientMap } = ctx.mat, height = ctx.L.heightAt;
  const { scene: model } = await new GLTFLoader().loadAsync(new URL(FILE, import.meta.url).href);
  const parts = new Map();
  let map;
  model.updateMatrixWorld(true);
  for (const node of model.children) node.traverse((o) => {
    if (!o.isMesh) return;
    const kind = o.material.name.endsWith('leaves') ? 'leaves' : 'body', geometry = o.geometry.clone();
    geometry.applyMatrix4(node.matrixWorld.clone().invert().multiply(o.matrixWorld));
    map ??= o.material.map;
    const n = geometry.attributes.position.count, baked = geometry.attributes.color, shade = new Float32Array(n * 3).fill(1);
    if (baked) for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) shade[i * 3 + k] = baked.getComponent(i, k);
    geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geometry.deleteAttribute(key);
    if (!parts.has(node.name)) parts.set(node.name, {});
    parts.get(node.name)[kind] = geometry;
  });
  const slope = Math.atan((height(X, Z + 2) - height(X, Z - 2)) / 4), groups = { body: [], leaves: [] }, items = [];
  for (const [node, x, z, turn, scale, lies] of PLACES) {
    const place = new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z) + (lies ? 0.035 : 0.04), z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(lies ? -slope : 0, turn, 0)), new THREE.Vector3(scale, scale, scale));
    items.push([node, place, scale]);
    for (const [kind, geometry] of Object.entries(parts.get(node))) groups[kind].push(geometry.clone().applyMatrix4(place));
  }
  const root = new THREE.Group();
  root.name = 'lab-street-end';
  root.position.copy(station.root.position); root.quaternion.copy(station.root.quaternion);
  let triangles = 0;
  for (const [kind, list] of Object.entries(groups)) {
    const mesh = new THREE.Mesh(mergeGeometries(list), new THREE.MeshToonMaterial({ gradientMap, map, vertexColors: true, side: kind === 'leaves' ? THREE.DoubleSide : THREE.FrontSide, name: kind === 'leaves' ? 'street-props-end-leaves' : 'street-props-end' }));
    mesh.name = 'lab-street-end'; mesh.castShadow = mesh.receiveShadow = true;
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    root.add(mesh);
  }
  scene.add(root);
  // The town used to stop the walker at z = 128: let people reach the bench and the rail.
  station.walkExtra.push({ x0: X - 19.5, x1: X + 19.5, z0: 126.5, z1: Z + 2 }); // both areas shrink by the walker's radius (0.3 m): overlap by a metre, or normal steps snap back
  const solid = (x, z, w, d, h) => ctx.physics.addBox(x, z, w, d, 0, height(x, z) - 1, height(x, z) + h);
  solid(X, Z + 2.15, 40, 0.3, 1.2);
  for (const [node, x, z] of PLACES) if (node === 'bench') solid(x, z, 1.8, 0.6, 0.9); else if (node === 'traffic-mirror' || node === 'life-ring') solid(x, z, 0.2, 0.2, 2.9);
  root.updateMatrixWorld(true);
  return {
    pieces: PLACES.length, triangles,
    /** For placement.json, in world metres. */
    places: () => items.map(([node, matrix, scale]) => {
      const p = new THREE.Vector3(), q = new THREE.Quaternion();
      root.matrixWorld.clone().multiply(matrix).decompose(p, q, new THREE.Vector3());
      return { file: 'street-end.glb', node, position: p.toArray().map((v) => +v.toFixed(4)), quaternion: q.toArray().map((v) => +v.toFixed(5)), scale };
    }),
  };
}
