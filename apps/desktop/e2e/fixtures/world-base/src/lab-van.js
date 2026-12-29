import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { labEnabled } from './light-lab.js';

// 实验区（?lab=1）街上停的两辆白色小货车：换成 Blender 做的车模（assets/street-kit-2026-12-29/，自己做的，两个引擎共用）。
// 位置、坡度和碰撞盒沿用旧车。`?van=old` 保留旧车。

const FILE = '../street-kit/kei-van.glb';

/** Before the street is merged: lift the old vans out and remember where they stood. */
export function takeOldVans(root) {
  if (!labEnabled() || new URLSearchParams(location.search).get('van') === 'old') return [];
  const old = [], places = [];
  root.traverse((o) => { if (o.name === 'keiVan') old.push(o); });
  root.updateMatrixWorld(true);
  const home = root.matrixWorld.clone().invert();
  for (const van of old) {
    const inner = van.userData.inner;
    let glass = null;
    van.traverse((o) => { if (o.isMesh && o.material.uniforms?.uFrost) glass = o.material; });
    places.push({ matrix: home.clone().multiply(inner.matrixWorld), glass });
    van.removeFromParent();
  }
  return places;
}

export async function createLabVans({ scene, station }) {
  const places = station.vans;
  if (!places.length) return null;
  const { gradientMap } = station.ctx.mat;
  const { scene: model } = await new GLTFLoader().loadAsync(new URL(FILE, import.meta.url).href);
  const paint = [];
  let map, glass, decal, letters;
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld), group = o.material.name;
    if (group.endsWith('glass')) { glass = geometry; return; }
    if (group.endsWith('decal')) { decal = geometry; letters = o.material.map; return; }
    // The lamps share the body's palette, so paint, tyres and lamps are drawn in one go.
    if (group.endsWith('body')) map = o.material.map;
    const n = geometry.attributes.position.count, shade = new Float32Array(n * 3).fill(1), baked = geometry.attributes.color;
    if (baked) for (let i = 0; i < n; i++) { shade[i * 3] = baked.getX(i); shade[i * 3 + 1] = baked.getY(i); shade[i * 3 + 2] = baked.getZ(i); }
    geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geometry.deleteAttribute(key);
    paint.push(geometry);
  });
  letters.anisotropy = 8;
  const body = mergeGeometries(paint);
  const skin = new THREE.MeshToonMaterial({ gradientMap, map, vertexColors: true, name: 'street-props-van' });
  const print = new THREE.MeshToonMaterial({ gradientMap, map: letters, transparent: true, depthWrite: false, name: 'lab-van-print' });
  const root = new THREE.Group();
  root.name = 'lab-van';
  root.position.copy(station.root.position);
  root.quaternion.copy(station.root.quaternion);
  for (const { matrix, glass: pane } of places) {
    for (const [geometry, material, order] of [[body, skin, 0], [decal, print, 1], [glass, pane, 2]]) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'lab-van';
      mesh.applyMatrix4(matrix);
      mesh.renderOrder = order;
      mesh.castShadow = material === skin;
      mesh.receiveShadow = material !== pane;
      root.add(mesh);
    }
  }
  scene.add(root);
  root.updateMatrixWorld(true);
  return { vans: places.length, triangles: body.index ? body.index.count / 3 : body.attributes.position.count / 3 };
}
