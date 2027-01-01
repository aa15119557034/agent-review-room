import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 实验区（?lab=1）街边添的东西：自行车、木桶、箱子、垃圾桶和街灯。
// 模型是林离用 Blender 做的（assets/model-kit-2026-12-30/，两个引擎共用）。位置按俯视高度图挑过，不压着原有的东西。`?dressing=old` 不装。

const HALF = Math.PI / 2;
// [file, node, x, z, turn, lift above the terrain]: metres in the station's own frame.
const ITEMS = [
  ['street-props', 'cycle-teal', 5.3, 11, 0, 0.02],
  ['street-props', 'cycle-cherry', -5.4, 33.6, 0.03, 0.04],
  ['street-props', 'recycling', -5.35, 9, HALF, 0.04],
  ['street-props', 'barrel', 5.85, 45.3, 0.4, 0.06],
  ['street-props', 'beer-crate', 5.75, 46.3, HALF, 0.06],
  ['street-props', 'beer-crate', 5.73, 46.29, HALF + 0.08, 0.36],
  ['street-props', 'beer-crate', 5.3, 14.05, 0.1, 0.02],
  ['street-props', 'board-0', -5, 54.4, HALF - 0.15, 0.06],
];
// Street lamps where the pavement ends and the street had no light: [z, side].
const LAMPS = [[60, 1], [76, -1], [90, 1], [104, -1], [119, 1]];

/** Warm pools under the lamps, one mesh that follows the slope. */
function pools(spots, L) {
  const position = [], uv = [], index = [], n = 6;
  for (const [x, z] of spots) {
    const first = position.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i / n, v = j / n, px = x + (u - 0.5) * 9, pz = z + (v - 0.5) * 9;
      position.push(px, L.heightAt(px, pz) + 0.035, pz); uv.push(u, v);
      if (i < n && j < n) { const k = first + j * (n + 1) + i; index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uOn: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 vUv; uniform float uOn; void main() { float r = length(vUv - .5) * 2.; float k = max(0., 1. - r); gl_FragColor = vec4(vec3(1., .74, .44) * k * k * .5 * uOn, 1.); }',
    name: 'lab-dressing-pool',
  });
  return new THREE.Mesh(geometry, material);
}

export async function createLabDressing({ scene, station }) {
  const { ctx } = station, { L } = ctx, loader = new GLTFLoader(), models = new Map(), maps = new Map();
  for (const [folder, wanted] of [['street-props', null], ['poles', ['streetlamp']], ['florist', ['trellis-rose']]]) {
    const { scene: file } = await loader.loadAsync(new URL(`../model-kit/${folder}/${folder}.glb`, import.meta.url).href);
    file.updateMatrixWorld(true);
    for (const node of file.children) {
      if (wanted && !wanted.includes(node.name)) continue;
      const home = node.matrixWorld.clone().invert(), parts = [];
      node.traverse((o) => {
        if (!o.isMesh) return;
        const geometry = o.geometry.clone().applyMatrix4(home.clone().multiply(o.matrixWorld)), n = geometry.attributes.position.count;
        const baked = geometry.attributes.color, shade = new Float32Array(n * 3).fill(1);
        if (baked) for (let i = 0; i < n * 3; i++) shade[i] = baked.getComponent(i / 3 | 0, i % 3);
        geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
        for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geometry.deleteAttribute(key);
        maps.set(folder, o.material.map);
        parts.push([/^lamp/.test(o.material.name) ? 'lamp' : folder, geometry]);
      });
      models.set(node.name, parts);
    }
  }
  const root = new THREE.Group(), groups = {}, spots = [], m = new THREE.Matrix4(), places = [];
  root.name = 'lab-dressing';
  root.position.copy(station.root.position); root.quaternion.copy(station.root.quaternion);
  const put = (file, name, x, z, turn, lift, slope = true) => {
    // Things stand square to the gentle slope of the street; lamps stand upright.
    const tilt = slope ? Math.atan2(L.heightAt(x, z + 0.5) - L.heightAt(x, z - 0.5), 1) : 0;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, 0, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn));
    const at = new THREE.Vector3(x, L.heightAt(x, z) + lift, z);
    m.compose(at, q, new THREE.Vector3(1, 1, 1));
    if (!models.has(name)) throw Error(`model kit lacks ${name}`);
    for (const [kind, geometry] of models.get(name)) (groups[kind] ??= []).push(geometry.clone().applyMatrix4(m));
    places.push({ file: `${file}.glb`, node: name, position: at.toArray(), quaternion: q.toArray() });
  };
  for (const item of ITEMS) put(...item);
  {
    // Climbing roses on the flower shop's side wall, above the garden wall.
    const lot = L.lotFrame(L.lotById('W2')), x = -3.17, z = -3.68, c = Math.cos(lot.rotY), s = Math.sin(lot.rotY);
    const wx = lot.x + x * c + z * s, wz = lot.z - x * s + z * c;
    put('florist', 'trellis-rose', wx, wz, lot.rotY - HALF, 0.8, false);
  }
  for (const [z, side] of LAMPS) {
    const f = L.streetFrame(z, side, 3.5);
    put('poles', 'streetlamp', f.x, f.z, f.rotY - HALF, 0, false); // the arm (+X) reaches over the street
    const reach = L.streetFrame(z, side, 1.9);
    spots.push([reach.x, reach.z]);
  }
  const { gradientMap } = ctx.mat, toon = (options) => new THREE.MeshToonMaterial({ gradientMap, vertexColors: true, ...options });
  const material = {
    'street-props': toon({ map: maps.get('street-props'), name: 'street-props-dressing' }),
    poles: toon({ map: maps.get('poles'), name: 'street-props-lamps' }),
    florist: toon({ map: maps.get('florist'), side: THREE.DoubleSide, name: 'street-props-roses' }),
    lamp: toon({ map: maps.get('poles'), emissive: 0xffd9a0, emissiveIntensity: 0, name: 'street-props-lamp-glass' }),
  };
  maps.forEach((map) => { map.anisotropy = 8; });
  let triangles = 0;
  for (const [kind, list] of Object.entries(groups)) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material[kind]);
    mesh.name = 'lab-dressing'; mesh.castShadow = kind !== 'lamp'; mesh.receiveShadow = true;
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    root.add(mesh);
  }
  const glow = pools(spots, L);
  glow.name = 'lab-dressing-pool'; glow.renderOrder = 3; glow.userData.noDecal = true;
  ctx.noOutline(glow);
  root.add(glow);
  // The lamps come on at dusk, like the windows. The pools leave the frame by day.
  const night = (h) => Math.min(1, Math.max(0, h > 12 ? (h - 17.4) / 1 : (6 - h) / 0.8));
  scene.add(root);
  root.updateMatrixWorld(true);
  return {
    items: places.length, triangles,
    update(h) { const on = night(h); material.lamp.emissiveIntensity = 1.5 * on; glow.material.uniforms.uOn.value = on; glow.visible = on > 0; },
    places: () => places.map((p) => ({ ...p, position: new THREE.Vector3(...p.position).applyMatrix4(root.matrixWorld).toArray().map((v) => +v.toFixed(4)), quaternion: p.quaternion.map((v) => +v.toFixed(5)) })),
  };
}
