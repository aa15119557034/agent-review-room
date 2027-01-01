import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plain } from './lab-sakura.js';
import { mute } from './lab-greens.js';

// 实验区（?lab=1）的广场设施、神社木件和停着的车：换成林离用 Blender 做的（assets/model-kit-2026-12-30 的 plaza、shrine-wood、cars，两个引擎共用）。
// 位置、碰撞和字都是原来的。灯箱、电话亭和出租车顶灯天黑后亮。`?plaza=old`、`?shrine=old`、`?cars=old` 保留原来拼的。

const CELLS = 8, SQUARE = 48; // cells across the shared picture; size of a merged square in metres

/** Triangles of a part, without those painted from cell [row, column] of the picture. */
function without(geometry, [row, column]) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, uv = g.attributes.uv, keep = [];
  for (let i = 0; i < uv.count; i += 3) {
    const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
    if (Math.floor(u * CELLS) !== column || Math.floor(v * CELLS) !== row) keep.push(i, i + 1, i + 2);
  }
  g.setIndex(keep);
  return g;
}

/** Large faces decide the normals of the corners they share, so that long panels are lit evenly and only the rounded edges bend the light. */
function levelNormals(g, crease = 40) {
  const p = g.attributes.position, n = g.attributes.normal, count = p.count, faces = [], corners = new Map(), limit = Math.cos(crease * Math.PI / 180);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), sum = new THREE.Vector3();
  const key = (i) => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    const across = b.clone().cross(c), area = across.length(), face = { across, unit: across.clone().divideScalar(area || 1) };
    faces.push(face);
    for (let k = 0; k < 3; k++) { const at = key(i + k); (corners.get(at) ?? corners.set(at, []).get(at)).push(face); }
  }
  for (let i = 0; i < count; i++) {
    const own = faces[i / 3 | 0];
    sum.set(0, 0, 0);
    for (const face of corners.get(key(i))) if (face.unit.dot(own.unit) > limit) sum.addScaledVector(face.across, face.across.length());
    if (sum.lengthSq() > 0) { sum.normalize(); n.setXYZ(i, sum.x, sum.y, sum.z); }
  }
  return g;
}

async function loadParts(file, skip = /^$/) {
  const { scene } = await new GLTFLoader().loadAsync(new URL(`../model-kit/${file}/${file}.glb`, import.meta.url).href);
  scene.updateMatrixWorld(true);
  const nodes = new Map();
  let map;
  for (const node of scene.children) {
    const home = node.matrixWorld.clone().invert(), parts = [];
    node.traverse((o) => {
      if (!o.isMesh || skip.test(o.name) || skip.test(o.parent.name)) return;
      map ??= o.material.map;
      parts.push([o.material.name, plain(o.geometry, home.clone().multiply(o.matrixWorld))]);
    });
    nodes.set(node.name, parts);
  }
  map.anisotropy = 8;
  return { nodes, map };
}

const dusk = (hour, from) => Math.min(1, Math.max(0, hour > 12 ? hour - from : (6 - hour) / 0.8));

/** Standing pieces that never move, merged by material in squares. `materials(map)` gives one per material name. */
async function standing(ctx, file, materials, options = {}) {
  const { nodes, map } = await loadParts(file, options.skip), material = materials(map), squares = new Map(), at = new THREE.Vector3();
  for (const [name, cell] of Object.entries(options.without ?? {})) for (const part of nodes.get(name)) part[1] = without(part[1], cell);
  return {
    mute,
    /** `place`: matrix into station space. */
    add(name, place) {
      const parts = nodes.get(name);
      if (!parts) throw Error(`model kit lacks ${name}`);
      at.setFromMatrixPosition(place);
      const key = `${Math.floor(at.x / SQUARE)},${Math.floor(at.z / SQUARE)}`, square = squares.get(key) ?? squares.set(key, {}).get(key);
      for (const [kind, g] of parts) (square[kind] ??= []).push((g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(place));
    },
    finish(root) {
      for (const [key, square] of squares) for (const [kind, list] of Object.entries(square)) {
        const mesh = new THREE.Mesh(mergeGeometries(list), material[kind]), solid = !/glass|lamp/.test(kind);
        mesh.name = `${file}-kit-${kind}-${key}`; mesh.castShadow = solid; mesh.receiveShadow = !/glass/.test(kind);
        if (!solid) ctx.noOutline(mesh);
        ctx.noBatch(mesh);
        root.add(mesh);
      }
      squares.clear(); nodes.clear();
    },
    update(hour) { for (const m of Object.values(material)) if (m.userData.night) m.emissiveIntensity = m.userData.night * dusk(hour, 17.2); },
  };
}

function lamp(ctx, map, name, night, colour = 0xffe2b8) {
  const m = new THREE.MeshToonMaterial({ gradientMap: ctx.mat.gradientMap, map, vertexColors: true, emissive: colour, emissiveIntensity: 0, name });
  m.userData.night = night;
  return m;
}

export const loadPlaza = (ctx) => standing(ctx, 'plaza', (map) => ({
  'plaza-frame': ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.03, name: 'plaza-frame-kit' }),
  'plaza-glass': ctx.mat.glass({ tint: '#a9c1cf', opacity: 0.2 }),
  'lamp-paper': lamp(ctx, map, 'plaza-lamp-kit', 1.1),
}), { skip: /^hand-/ }); // the old hands keep turning

export const loadShrineWood = (ctx) => standing(ctx, 'shrine-wood', (map) => ({
  stone: ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.03, name: 'shrine-wood-stone' }),
  'wood-lacquer': ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.03, name: 'shrine-wood-lacquer' }),
}), { without: { 'ema-rack': [1, 4] } }); // the painted tablets are the old ones, each with its own wish

/** Cars come as meshes for the vehicle builder, which sets them on the road. */
export async function loadCars(ctx) {
  const { nodes, map } = await loadParts('cars');
  const enamel = ctx.mat.toon('#ffffff', { map, vertexColors: true, paint: 0.02, name: 'car-enamel-kit' });
  const plainLamp = ctx.mat.toon('#ffffff', { map, vertexColors: true, name: 'car-lamp-kit' }), sign = lamp(ctx, map, 'car-sign-kit', 1.2);
  const ray = new THREE.Raycaster(), skin = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  return {
    /** Everything of a car, merged by material; the roof sign apart from the head lamps, because only it is lit when parked. */
    meshes(name, glass) {
      const lists = { body: [], glass: [], lamp: [], sign: [] };
      for (const [kind, source] of nodes.get(name)) {
        const g = source.index ? source.toNonIndexed() : source.clone();
        if (kind !== 'lamp-head') { lists[kind === 'enamel' ? 'body' : kind === 'car-glass' ? 'glass' : 'lamp'].push(g); continue; }
        const p = g.attributes.position, high = [], low = [];
        for (let i = 0; i < p.count; i += 3) (p.getY(i) > 1.2 ? high : low).push(i, i + 1, i + 2);
        for (const [list, index] of [['sign', high], ['lamp', low]]) if (index.length) { const part = g.clone(); part.setIndex(index); lists[list].push(part.toNonIndexed()); }
      }
      return Object.entries({ body: enamel, glass, lamp: plainLamp, sign }).filter(([kind]) => lists[kind].length).map(([kind, material]) => {
        const mesh = new THREE.Mesh(kind === 'body' ? levelNormals(mergeGeometries(lists.body)) : mergeGeometries(lists[kind]), material);
        mesh.castShadow = kind === 'body'; mesh.receiveShadow = kind !== 'glass';
        if (kind !== 'body') ctx.noOutline(mesh);
        if (kind === 'glass') mesh.renderOrder = 1;
        return mesh;
      });
    },
    /** A sheet laid on the side of a car (side 1 or -1), following its curve. */
    drape(body, side, y, z, w, h, lift = 0.006) {
      const g = new THREE.PlaneGeometry(w, h, 12, 6), p = g.attributes.position, probe = new THREE.Mesh(body.geometry, skin), from = new THREE.Vector3(), dir = new THREE.Vector3(-side, 0, 0);
      for (let i = 0; i < p.count; i++) {
        const py = y + p.getY(i), pz = z - side * p.getX(i);
        ray.set(from.set(side * 1.5, py, pz), dir);
        const hit = ray.intersectObject(probe)[0];
        p.setXYZ(i, side * ((hit ? Math.abs(hit.point.x) : 0.84) + lift), py, pz);
      }
      g.computeVertexNormals();
      return g;
    },
    /** A cream plate on the side of the body for the name of the firm. */
    plate(body, side, y, z, w, h) {
      const g = this.drape(body, side, y, z, w, h, 0.003).toNonIndexed(), n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(0.5 / CELLS), 2));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      return g;
    },
    update(hour) { sign.emissiveIntensity = sign.userData.night * dusk(hour, 17.2); },
  };
}
