import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { patchAerial } from './block-common.js';

// 实验区（?lab=1）的雪山：林离用 Blender 做的整座山（assets/model-kit-2026-12-30/mountain）。原来是地形高度图上的一座，斜坡上有拉长的条纹。
// 地形在山体范围内、45 米以上不画，露出新山；更低的山脚还是原来的地形。雪斑和主峰还要改，默认不装，`?mountain=new` 试看。

const PEAK = [923, 35], REACH = 900, FOOT = 45; // world metres

export async function createLabMountain({ scene, island, shared }) {
  const { scene: file } = await new GLTFLoader().loadAsync(new URL('../model-kit/mountain/mountain.glb', import.meta.url).href);
  const source = file.getObjectByProperty('isMesh', true), geometry = source.geometry, { map, normalMap } = source.material;
  geometry.setAttribute('bkCrown', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(300), 1));
  map.anisotropy = normalMap.anisotropy = 8;
  const material = new THREE.MeshLambertMaterial({ map, normalMap, name: 'lab-mountain' });
  material.normalScale.set(1.8, 1.8);
  patchAerial(material, shared.aerial, 'lit', 0.62);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'lab-mountain'; mesh.castShadow = mesh.receiveShadow = false; mesh.userData.walkable = false;
  mesh.position.set(PEAK[0], 0, PEAK[1]);
  scene.add(mesh);

  const ground = island.terrain.material;
  const line = '  vec3 P = vWorld;\n';
  if (!ground.fragmentShader.includes(line)) throw Error('Terrain shader changed: the mountain cannot be cut out');
  ground.fragmentShader = ground.fragmentShader.replace(line, `${line}  if (P.y > ${FOOT.toFixed(1)} && distance(P.xz, vec2(${PEAK.map((v) => v.toFixed(1)).join(', ')})) < ${REACH.toFixed(1)}) discard;\n`);
  ground.needsUpdate = true;
  return { mesh };
}
