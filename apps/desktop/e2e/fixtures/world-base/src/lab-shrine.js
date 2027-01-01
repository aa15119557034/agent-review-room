import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plain } from './lab-sakura.js';

// 实验区（?lab=1）的小神社：鸟居、石灯笼、石狐、手水钵、社殿和赛钱箱换成林离用 Blender 做的（assets/model-kit-2026-12-30/shrine，两个引擎共用）。
// 位置、碰撞和字都是原来的。石灯笼天黑后亮。`?shrine=old` 保留原来用方块和圆柱拼的。

// Cells of the shared picture (gltf uv) left blank for lettering.
const BLANK = { 'shrine-torii': [0, 0.5], 'shrine-saisen': [0.125, 0.5] }, CELL = 0.125;

export async function loadShrine(ctx) {
  const { scene } = await new GLTFLoader().loadAsync(new URL('../model-kit/shrine/shrine.glb', import.meta.url).href);
  scene.updateMatrixWorld(true);
  const nodes = new Map(), groups = {}, boards = {}, water = new THREE.Vector3();
  let map;
  for (const node of scene.children) {
    const home = node.matrixWorld.clone().invert(), parts = [];
    node.traverse((o) => {
      if (/^water/.test(o.name)) o.getWorldPosition(water).applyMatrix4(home);
      if (!o.isMesh) return;
      const kind = /^lamp/.test(o.material.name) ? 'lamp' : /^stone/.test(o.material.name) ? 'stone' : 'wood', g = plain(o.geometry, home.clone().multiply(o.matrixWorld));
      map ??= o.material.map;
      parts.push([kind, g]);
      const cell = BLANK[node.name];
      if (!cell) return;
      const { position: p, uv } = g.attributes, box = boards[node.name] ??= new THREE.Box3();
      for (let i = 0; i < p.count; i++) if (uv.getX(i) > cell[0] && uv.getX(i) < cell[0] + CELL && uv.getY(i) > cell[1] && uv.getY(i) < cell[1] + CELL) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
    });
    nodes.set(node.name, parts);
  }
  map.anisotropy = 8;
  const toon = (name, more) => ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.03, name, ...more });
  const material = { stone: toon('shrine-stone-kit'), wood: toon('shrine-wood-kit'), lamp: new THREE.MeshToonMaterial({ gradientMap: ctx.mat.gradientMap, map, vertexColors: true, emissive: 0xffc988, emissiveIntensity: 0, name: 'shrine-lamp-kit' }) };
  return {
    boards, water,
    /** `place`: station-local matrix. */
    add(name, place) {
      const parts = nodes.get(name);
      if (!parts) throw Error(`model kit lacks ${name}`);
      for (const [kind, g] of parts) (groups[kind] ??= []).push(g.clone().applyMatrix4(place));
    },
    finish(root) {
      for (const [kind, list] of Object.entries(groups)) {
        const mesh = new THREE.Mesh(mergeGeometries(list), material[kind]);
        mesh.name = `shrine-kit-${kind}`; mesh.castShadow = kind !== 'lamp'; mesh.receiveShadow = true;
        ctx.noBatch(mesh);
        root.add(mesh);
      }
      nodes.clear();
    },
    update(hour) { material.lamp.emissiveIntensity = 1.3 * Math.min(1, Math.max(0, hour > 12 ? (hour - 17.4) : (6 - hour) / 0.8)); },
  };
}
