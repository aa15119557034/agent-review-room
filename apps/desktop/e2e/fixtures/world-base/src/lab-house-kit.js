import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plain } from './lab-sakura.js';

// 实验区（?lab=1）主街两边住宅的门廊、门柱、院门和围墙：换成林离用 Blender 做的（assets/model-kit-2026-12-30/house-parts，两个引擎共用）。
// 房子主体、碰撞、名牌和门口的小物件都是原来的。门灯和门柱灯天黑后亮。`?porches=old` 保留原来用方块拼的。

const STREET = 17, CELL = 48; // metres off the middle of the street; size of a merged square
export const DECK = 0.26, PORCH_DEPTH = 0.82; // of the porch model: height of its floor, and how far that reaches out before the step

const nothing = () => {};
/** A frame that draws nothing but still answers questions about places. */
export function mute(frame) {
  return new Proxy(frame, { get: (t, key) => (key === 'hidden' ? true : /^(raw|cyl|beam|box|boxB)$/.test(key) ? nothing : key === 'sub' ? (...a) => mute(t.sub(...a)) : t[key]) });
}

export async function loadHouseKit(ctx) {
  const { scene } = await new GLTFLoader().loadAsync(new URL('../model-kit/house-parts/house-parts.glb', import.meta.url).href);
  scene.updateMatrixWorld(true);
  const nodes = new Map(), cells = new Map(), white = new THREE.Color(1, 1, 1);
  let map;
  for (const node of scene.children) {
    const home = node.matrixWorld.clone().invert(), parts = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      map ??= o.material.map;
      parts.push([/^lamp/.test(o.material.name) ? 'lamp' : /glass/.test(o.material.name) ? 'glass' : 'body', plain(o.geometry, home.clone().multiply(o.matrixWorld))]);
    });
    nodes.set(node.name, parts);
  }
  map.anisotropy = 8;
  const material = {
    body: ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.04, name: 'house-parts-kit' }),
    glass: ctx.mat.toon('#93a7b8', { vertexColors: true, paint: 0.02, name: 'house-parts-glass' }),
    lamp: new THREE.MeshToonMaterial({ gradientMap: ctx.mat.gradientMap, map, vertexColors: true, emissive: 0xffc27a, emissiveIntensity: 0, name: 'house-parts-lamp' }),
  };
  const stats = { parts: 0, triangles: 0 };
  return {
    stats,
    /** Houses along the main street; the rest of the town keeps its simple parts. */
    near: (p) => Math.abs(p.x - ctx.L.streetCenterX(p.z)) < STREET && p.z > 20 && p.z < 131,
    mute,
    /** The builder's context with everything drawn straight into the batch left out. */
    quiet: (H) => Object.assign(Object.create(H), { slopedWall: nothing, decal: (F, what, ...rest) => { if (what === 'moss') H.decal(F, what, ...rest); }, gb: { mesh: nothing, raw: nothing } }),
    /** `place`: matrix into station space; `tint` multiplies the painted colour. */
    add(name, place, tint = white) {
      const parts = nodes.get(name), at = new THREE.Vector3().setFromMatrixPosition(place);
      if (!parts) throw Error(`model kit lacks ${name}`);
      const key = `${Math.floor(at.x / CELL)},${Math.floor(at.z / CELL)}`, cell = cells.get(key) ?? cells.set(key, {}).get(key);
      for (const [kind, source] of parts) {
        const g = source.clone().applyMatrix4(place), c = g.attributes.color;
        if (kind === 'body' && tint !== white) for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
        (cell[kind] ??= []).push(g);
        stats.triangles += (g.index?.count ?? c.count) / 3;
      }
      stats.parts++;
    },
    /** A run of wall panels from a to b along the frame's x, following the ground. */
    wall(F, name, a, b, z, height, ground, tint) {
      const n = Math.max(1, Math.round((b - a) / 2)), step = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const x0 = a + i * step, g0 = ground(x0, z), g1 = ground(x0 + step, z), low = 0.02;
        // Upright panels, sheared so that they run down the slope without steps.
        const m = new THREE.Matrix4().set(step / 2, 0, 0, x0 + step / 2, (g1 - g0) / 2, (height + low) / 1.1, 0, (g0 + g1) / 2 - low, 0, 0, 1.2, z, 0, 0, 0, 1);
        this.add(name, F.m.clone().multiply(m), tint);
      }
    },
    finish(root) {
      for (const [key, cell] of cells) for (const [kind, list] of Object.entries(cell)) {
        const mesh = new THREE.Mesh(mergeGeometries(list), material[kind]);
        mesh.name = `house-parts-${kind}-${key}`; mesh.castShadow = kind === 'body'; mesh.receiveShadow = true;
        ctx.noBatch(mesh);
        root.add(mesh);
      }
      cells.clear(); nodes.clear();
    },
    update(hour) { material.lamp.emissiveIntensity = 1.4 * Math.min(1, Math.max(0, hour > 12 ? hour - 17.2 : (6 - hour) / 0.8)); },
  };
}
