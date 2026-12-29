import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 实验区（?lab=1）的樱花树：林离用 Blender 做的树干、枝和花簇（assets/model-kit-2026-12-30/ 的 sakura、other-sakura，两个引擎共用）。
// 位置、碰撞和落花的数据还是原来那一套，只换看得见的部分。`?sakura=old` 保留原来的树。

const MEDIUM = [['a', 7, 4.2], ['b', 7.45, 4.5], ['c', 8.05, 4.9], ['d', 8.5, 5.2]], SMALL = [['a', 5, 2], ['b', 6.4, 3.5]]; // height, crown radius in metres
const hash = (text) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const DETAIL = 62; // metres from the middle of the street within which a tree keeps its full mesh

/** Which model stands in for a tree of the layout: { node, wide, tall, turn, lean }. */
function choose(spec) {
  const h = hash(spec.id);
  if (spec.id === 'w3') return { node: 'sakura-street', wide: 1, tall: 1, turn: 0 };
  if (spec.id === 'plaza') return { node: 'sakura-plaza', wide: 1, tall: 1, turn: 0 };
  const far = Math.hypot(spec.x, (spec.z - 20) * 0.75) > DETAIL ? '-lod1' : '', turn = (h % 628) / 100;
  if (spec.kind === 'weeping') return { node: `sakura-weeping${far}`, wide: spec.spread / 3.9, tall: spec.height / 6.9, turn };
  const list = spec.kind === 'young' ? SMALL : MEDIUM, r = Math.max(spec.spread, spec.spreadZ ?? 0);
  // The nearest shape by proportion; equally good ones take turns.
  const [name, tall, wide] = [...list].sort((a, b) => score(a) - score(b))[0];
  function score([n, H, R]) { return Math.abs(Math.log(spec.height / H)) + Math.abs(Math.log(r / R)) + (hash(spec.id + n) % 100) / 250; }
  return { node: `sakura-${spec.kind === 'young' ? 'small' : 'medium'}-${name}${far}`, wide: r / wide, tall: spec.height / tall, turn, offset: spec.offset };
}

function plain(geometry, matrix) {
  const g = geometry.clone().applyMatrix4(matrix);
  for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
  const c = g.attributes.color, n = g.attributes.position.count, shade = new Float32Array(n * 3).fill(1);
  if (c) for (let i = 0; i < n * 3; i++) shade[i] = c.getComponent(i / 3 | 0, i % 3);
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  return g;
}

function flowerMaterial(ctx, map) {
  map.anisotropy = 8;
  const material = ctx.mat.toon('#ffffff', { map, alphaTest: 0.42, side: 'double', vertexColors: true, name: 'sakura:sprays-swaying' }); // the name ties it to the wind and the season
  material.userData.sakuraKit = true;
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'sakura-kit-flowers';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      // Smaller mips average the petals away; keep the crown as full in the distance as it is up close.
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 kitX = dFdx(vMapUv) * 2048., kitY = dFdy(vMapUv) * 2048.;
          diffuseColor.a *= 1. + .25 * max(0., .5 * log2(max(max(dot(kitX, kitX), dot(kitY, kitY)), 1.)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .88, .93), .58); // the painted petals read as salmon under this sun
        }`)
      // Both sides of a card take the outward direction of the clump.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        // Petals are thin: they pass the light on, so the shaded side stays bright and turns a little warmer pink.
        reflectedLight.directDiffuse *= vec3(.62, .7, .84);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.34, .28, .33) * dot(irradiance, vec3(.21, .72, .07));
      `);
  };
  return material;
}

export async function loadSakuraKit(ctx) {
  const nodes = new Map(), loader = new GLTFLoader();
  let bark, flowers;
  for (const name of ['sakura', 'other-sakura']) {
    const { scene } = await loader.loadAsync(new URL(`../model-kit/${name}/${name}.glb`, import.meta.url).href);
    scene.updateMatrixWorld(true);
    for (const node of scene.children) {
      const home = node.matrixWorld.clone().invert(), parts = {};
      node.traverse((o) => {
        if (!o.isMesh) return;
        const leaf = o.material.alphaTest > 0 || o.material.name === 'sakura-sprays';
        if (leaf) flowers ??= flowerMaterial(ctx, o.material.map);
        else if (!bark) {
          bark = ctx.mat.toon('#ffffff', { map: o.material.map, vertexColors: true, paint: 0.03, name: 'sakura:bark-kit' });
          bark.normalMap = o.material.normalMap; bark.map.anisotropy = 8;
        }
        (parts[leaf ? 'flowers' : 'bark'] ??= []).push(plain(o.geometry, home.clone().multiply(o.matrixWorld)));
      });
      nodes.set(node.name, parts);
    }
  }
  const cells = new Map(), stats = { trees: 0, triangles: 0, dropped: 0 };

  /** Bark mesh for one tree of the layout; its flowers join the shared mesh of their 48 m square. */
  function tree(spec) {
    const pick = choose(spec), parts = nodes.get(pick.node);
    if (!parts) throw Error(`model kit lacks ${pick.node}`);
    const ground = ctx.L.heightAt(spec.x, spec.z);
    const place = new THREE.Matrix4().compose(new THREE.Vector3(spec.x, ground, spec.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pick.turn), new THREE.Vector3(pick.wide, pick.tall, pick.wide));
    const [ox, oz] = pick.offset ?? [0, 0];
    const stand = (source) => {
      const g = source.clone().applyMatrix4(place), p = g.attributes.position;
      // Trees beside the railway and the houses lean away from them: the crown moves, the foot stays.
      if (ox || oz) for (let i = 0; i < p.count; i++) { const t = Math.max(0, (p.getY(i) - ground - 1) / spec.height) ** 1.3 * 1.25; p.setX(i, p.getX(i) + ox * t); p.setZ(i, p.getZ(i) + oz * t); }
      return g;
    };
    const wood = mergeGeometries(parts.bark.map(stand)), bloom = mergeGeometries(parts.flowers.map(stand));
    // Flowers that would hang into a house, the tracks or the traffic are left out.
    const p = bloom.attributes.position, index = bloom.index.array, kept = [];
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
      const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3, y = (p.getY(a) + p.getY(b) + p.getY(c)) / 3, z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
      if (y < spec.floorAt(x, z) || spec.keepOut?.some((k) => x > k.x0 && x < k.x1 && z > k.z0 && z < k.z1 && y > k.y0 && y < k.y1)) { stats.dropped++; continue; }
      kept.push(a, b, c);
    }
    bloom.setIndex(kept);
    const key = `${Math.floor(spec.x / 48)},${Math.floor(spec.z / 48)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)).push(bloom);
    stats.trees++; stats.triangles += (wood.index.count + kept.length) / 3;
    const mesh = new THREE.Mesh(wood, bark);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  function finish(root) {
    for (const [key, list] of cells) {
      const mesh = new THREE.Mesh(mergeGeometries(list), flowers);
      mesh.name = `sakura-kit-${key}`; mesh.castShadow = true; mesh.receiveShadow = false; mesh.userData.noDecal = true;
      mesh.geometry.computeBoundingSphere(); mesh.geometry.computeBoundingBox();
      ctx.noOutline(mesh); ctx.noBatch(mesh);
      root.add(mesh);
    }
    cells.clear(); nodes.clear();
  }
  return { tree, finish, stats };
}
