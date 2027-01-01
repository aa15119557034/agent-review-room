import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plain } from './lab-sakura.js';

// 实验区（?lab=1）的绿树：神社的两棵樟树和山茶、住宅院子里的小树，换成林离用 Blender 做的（assets/model-kit-2026-12-30/evergreen，两个引擎共用）。
// 位置和碰撞不变，只换看得见的部分。`?greens=old` 保留原来圆球叠成的树冠。

const FAR = 17; // metres off the street beyond which the light version stands in
const LOOKS = { // what the layout asks for: [model, scale per unit of its own size]
  pine: ['garden-a', 0.78], maple: ['garden-b', 1.15], round: ['garden-b', 1.05], olive: ['garden-b', 0.95], osmanthus: ['garden-c', 0.76], camellia: ['garden-c', 0.62],
  'shrine-0': ['kusu-a', 1], 'shrine-1': ['kusu-b', 0.92], bush: ['shrub-a', 2.05], flowers: ['shrub-b', 1.85],
};

function leafMaterial(ctx, map) {
  map.anisotropy = 8;
  const material = ctx.mat.toon('#ffffff', { map, alphaTest: 0.42, side: 'double', vertexColors: true, name: 'foliage-kit' }); // the name ties it to the wind and the seasons
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'foliage-kit';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // Smaller mips average the leaves away; keep the crown as full in the distance as it is up close.
          vec2 kitX = dFdx(vMapUv) * 2048., kitY = dFdy(vMapUv) * 2048.;
          diffuseColor.a *= 1. + .14 * max(0., .5 * log2(max(max(dot(kitX, kitX), dot(kitY, kitY)), 1.)));
        }`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        // Three tones, as painted foliage has them: yellow-green on top, plain green at the side, blue-green underneath.
        float kitUp = ( vec4( normal, 0. ) * viewMatrix ).y;
        vec3 kitTone = mix( vec3( .30, .44, .52 ), vec3( .68, .76, .64 ), smoothstep( -.35, .75, kitUp ) );
        reflectedLight.directDiffuse *= kitTone;
        reflectedLight.indirectDiffuse *= mix( kitTone, vec3( 1. ), .35 );
      `);
  };
  return material;
}

/** Something to hand to a builder that should draw nothing but still take its random numbers. */
export const mute = (target) => new Proxy(target, { get: (t, key) => (/^(raw|cyl|beam|box|rbox|boxB|mesh|plane|sphere)$/.test(key) ? () => new THREE.Mesh() : t[key]) });

export async function loadGreens(ctx) {
  const { scene } = await new GLTFLoader().loadAsync(new URL('../model-kit/evergreen/evergreen.glb', import.meta.url).href);
  scene.updateMatrixWorld(true);
  const nodes = new Map(), cells = new Map(), stats = { trees: 0, triangles: 0 };
  let bark, leaves;
  for (const node of scene.children) {
    const home = node.matrixWorld.clone().invert(), parts = {};
    node.traverse((o) => {
      if (!o.isMesh) return;
      const leaf = o.material.alphaTest > 0;
      if (leaf) leaves ??= leafMaterial(ctx, o.material.map);
      else bark ??= ctx.mat.toon('#ffffff', { map: o.material.map, vertexColors: true, paint: 0.03, name: 'foliage-bark-kit' });
      (parts[leaf ? 'leaves' : 'bark'] ??= []).push(plain(o.geometry, home.clone().multiply(o.matrixWorld)));
    });
    nodes.set(node.name, parts);
  }
  return {
    stats,
    /** Only gardens that can be seen from the street; the town behind keeps its own trees. */
    near: (p) => Math.abs(p.x) < 30 && p.z > -24 && p.z < 135,
    /** Station-local place on the ground. */
    add(look, x, y, z, size, turn) {
      const [name, unit] = LOOKS[look] ?? LOOKS.round, far = Math.abs(x) > FAR;
      const parts = nodes.get(`evergreen-${name}${far ? '-lod1' : ''}`);
      if (!parts) throw Error(`model kit lacks evergreen-${name}`);
      const s = size * unit, place = new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.03, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(s, s, s));
      const key = `${Math.floor(x / 48)},${Math.floor(z / 48)}`;
      const cell = cells.get(key) ?? cells.set(key, { bark: [], leaves: [] }).get(key);
      for (const kind of ['bark', 'leaves']) for (const g of parts[kind] ?? []) { cell[kind].push(g.clone().applyMatrix4(place)); stats.triangles += (g.index?.count ?? g.attributes.position.count) / 3; }
      stats.trees++;
    },
    finish(root) {
      for (const [key, cell] of cells) for (const kind of ['bark', 'leaves']) {
        if (!cell[kind].length) continue;
        const mesh = new THREE.Mesh(mergeGeometries(cell[kind]), kind === 'bark' ? bark : leaves);
        mesh.name = `foliage-kit-${kind}-${key}`; mesh.castShadow = true; mesh.receiveShadow = kind === 'bark'; mesh.userData.noDecal = true;
        mesh.geometry.computeBoundingSphere(); mesh.geometry.computeBoundingBox();
        if (kind === 'leaves') ctx.noOutline(mesh);
        ctx.noBatch(mesh);
        root.add(mesh);
      }
      cells.clear();
    },
    release: () => nodes.clear(),
  };
}
