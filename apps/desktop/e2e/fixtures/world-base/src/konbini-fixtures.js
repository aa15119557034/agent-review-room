import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createKonbiniFront } from './konbini-front.js';

// The GLB batches whole shelves. Join the UV/normal seams at shared vertices to
// recover the individual packs without allocating a mesh or draw per product.
function varyStock(geometry, chilled) {
  const { position, uv, normal, color } = geometry.attributes;
  const parent = new Int32Array(position.count), seams = new Map();
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  }
  for (let i = 0; i < position.count; i++) {
    // Quantise to 0.1 mm within the 13 m × 3 m × 13 m fixture envelope.
    const key = Math.round(position.getX(i) * 1e4) * 2 ** 32 +
      Math.round(position.getY(i) * 1e4) * 2 ** 17 + Math.round(position.getZ(i) * 1e4);
    if (!seams.has(key)) seams.set(key, i);
    parent[i] = seams.get(key);
  }
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const k = root(indices[i]);
    parent[root(indices[i + 1])] = k;
    parent[root(indices[i + 2])] = k;
  }
  const packs = new Map(), point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const id = root(i);
    if (!packs.has(id)) packs.set(id, { bounds: new THREE.Box3(), vertices: [] });
    const pack = packs.get(id);
    pack.bounds.expandByPoint(point.fromBufferAttribute(position, i));
    pack.vertices.push(i);
  }
  // 8 × 8 printed atlas. Only substitute flavours within a product line.
  const flavours = [1, 0, 11, 3, 4, 6, 5, 7, 9, 8, 0, 2, 13, 14, 15, 12, 17, 18, 16, 23, 22, 21, 20, 19];
  const size = new THREE.Vector3(), center = new THREE.Vector3();
  const shelfX = geometry.boundingBox.getCenter(point).x;
  for (const { bounds, vertices } of packs.values()) {
    const first = vertices[0];
    const col = Math.floor(uv.getX(first) * 8), row = Math.floor(uv.getY(first) * 8);
    const product = row * 8 + col;
    if (product > 34) continue; // section signs & shelf prices
    bounds.getSize(size); bounds.getCenter(center);
    const along = chilled ? center.x : center.z;
    const facing = Math.floor(along * 3.2 + center.y * 5);
    const tile = facing % 3 === 0 ? (flavours[product] ?? product) : product;
    const u = tile % 8, v = Math.floor(tile / 8);
    const height = Math.min(chilled ? 0.236 : 0.218, size.y * (1.13 + 0.21 * Math.sin(facing * 9 + tile)));
    // Leave the top shelf's deep metal cap clear of the stock.
    const depth = !chilled && bounds.min.y > 1.5 ? 0.032 : 0.07;
    const recess = depth * (0.5 + 0.5 * Math.sin(along * 28 + center.y * 11));
    const side = Math.sign(center.x - shelfX);
    for (const i of vertices) {
      const h = (position.getY(i) - bounds.min.y) / size.y;
      const x = position.getX(i), z = position.getZ(i);
      position.setXYZ(i, chilled ? x : x - side * recess, bounds.min.y + h * height, chilled ? z - recess : z);
      const fx = (x - bounds.min.x) / size.x, fz = (z - bounds.min.z) / size.z;
      if (normal.getY(i) > 0.98) {
        uv.setXY(i, (u + 0.05 + fx * 0.9) / 8, (v + 0.05 + fz * 0.9) / 8);
      } else if (!chilled && Math.abs(normal.getZ(i)) > 0.96) {
        // Wrap the motif onto the narrow spine instead of a flat swatch.
        uv.setXY(i, (u + 0.25 + fx * 0.5) / 8, (v + 0.06 + (1 - h) * 0.88) / 8);
      } else if (Math.floor(uv.getY(i) * 8) === row) {
        uv.setXY(i, uv.getX(i) + (u - col) / 8, uv.getY(i) + (v - row) / 8);
      }
      const shade = (0.71 + 0.29 * h) * (1 - 2.1 * recess);
      color.setXYZ(i, shade, shade, shade);
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** Authored fixture meshes in the W1 lot's coordinate system. */
export async function loadKonbiniFixtures(ctx) {
  const { scene } = await new GLTFLoader().loadAsync('/konbini-interior/konbini-interior.glb');
  const warmInterior = new URLSearchParams(location.search).get('time') !== 'afternoon';
  const areaFill = warmInterior ? '0.32, 0.31, 0.29' : '0.32, 0.36, 0.44';
  const materials = new Map();
  const toToon = (source) => {
    if (materials.has(source)) return materials.get(source);
    const material = new THREE.MeshToonMaterial({
      name: source.name,
      color: source.color,
      map: source.map,
      gradientMap: ctx.mat.gradientMap,
      vertexColors: source.vertexColors,
      emissive: source.emissive ?? new THREE.Color(),
      emissiveMap: source.emissiveMap ?? null,
      emissiveIntensity: source.emissiveIntensity ?? 1,
      alphaTest: source.alphaTest,
      opacity: source.opacity,
      transparent: source.transparent,
      depthWrite: source.depthWrite,
      side: source.side,
    });
    if (!source.transparent) {
      // Area fill from the fluorescent strips. Keep printed and painted colours
      // readable while their direct light still uses the station's cel bands.
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vec3(${areaFill});
        `);
      };
      material.customProgramCacheKey = () => `w1-fluorescent-fill:${areaFill}`;
    } else {
      // A cool rim and a narrow strip-light reflection on cabinet glazing.
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 eye = normalize(vViewPosition);
          float rim = pow(max(0.0, 1.0 - abs(dot(normal, eye))), 3.0);
          vec3 reflection = reflect(-eye, normal) * mat3(viewMatrix);
          float strip = 1.0 - smoothstep(0.012, 0.024, abs(reflection.x + 0.21 * reflection.y - 0.16));
          float gloss = rim * 0.15 + strip * 0.052;
          outgoingLight += vec3(0.29, 0.45, 0.58) + gloss;
          diffuseColor.a += gloss;
          #include <opaque_fragment>`);
      };
      material.customProgramCacheKey = () => 'w1-cabinet-glass';
    }
    materials.set(source, material);
    return material;
  };
  scene.name = 'w1-authored-interior';
  scene.userData.warmInterior = warmInterior;
  // The source is already grouped by fixture and material.
  scene.userData.noBatch = true;
  // The exterior decal rays do not need to consider these enclosed shelves.
  scene.userData.noDecal = true;
  scene.traverse(object => {
    if (!object.isMesh) return;
    if (/^gondola-[abc]-labels$/.test(object.name)) varyStock(object.geometry, false);
    if (object.name === 'back-drink-coolers-labels') varyStock(object.geometry, true);
    object.material = toToon(object.material);
    if (object.material.map) object.material.map.anisotropy = 8;
    object.castShadow = false;
    object.receiveShadow = !object.material.transparent;
    if (object.material.transparent) ctx.noOutline(object);
  });
  for (const source of materials.keys()) source.dispose();
  scene.add(createKonbiniFront(ctx));
  const bakes = (ctx.services.weatheringBakes ??= []);
  bakes.push(new URL('./weathering-decals-konbini.json', import.meta.url));
  const vendingBake = new URL('./weathering-decals-vending.json', import.meta.url).href;
  if (bakes.some(url => url.href === vendingBake)) bakes.push(new URL('./weathering-decals-combined.json', import.meta.url));
  return scene;
}

/** Reuse the floor's existing instanced draw and anchor its contact shade to the exported shelf feet. */
export function shadeKonbiniFloor(floor, fixtures) {
  if (!floor?.isInstancedMesh) throw new Error('W1 instanced floor is missing');
  fixtures.updateWorldMatrix(true, true);
  floor.updateWorldMatrix(true, false);
  const lotInverse = fixtures.matrixWorld.clone().invert();
  const floorToLot = lotInverse.clone().multiply(floor.matrixWorld);
  const point = new THREE.Vector3();
  const footprints = ['gondola-a', 'gondola-b', 'gondola-c', 'magazine-rack'].map(name => {
    const shelf = fixtures.getObjectByName(`${name}-paint`);
    if (!shelf?.isMesh) throw new Error(`W1 contact shelf is missing: ${name}`);
    const position = shelf.geometry.attributes.position;
    const shelfToLot = lotInverse.clone().multiply(shelf.matrixWorld);
    const bounds = new THREE.Box3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(shelfToLot);
      if (Math.abs(point.y - 0.30) <= 0.012) bounds.expandByPoint(point);
    }
    if (bounds.isEmpty()) throw new Error(`W1 shelf has no floor support: ${name}`);
    return new THREE.Vector4(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z);
  });

  const original = floor.material, material = original.clone();
  const tileGrade = fixtures.userData.warmInterior ? 'vec3(0.92, 0.87, 0.76)' : 'vec3(1.0)';
  material.onBeforeCompile = (shader, renderer) => {
    original.onBeforeCompile.call(material, shader, renderer);
    shader.uniforms.uW1FloorToLot = { value: floorToLot };
    shader.uniforms.uW1ShelfFeet = { value: footprints };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uW1FloorToLot;\nvarying vec2 vW1Floor;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vW1Floor = (uW1FloorToLot * instanceMatrix * vec4(transformed, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uW1ShelfFeet[${footprints.length}];
        varying vec2 vW1Floor;`)
      .replace('#include <opaque_fragment>', `
        float shelfDistance = 1e4;
        for (int i = 0; i < ${footprints.length}; i++) {
          vec4 foot = uW1ShelfFeet[i];
          vec2 gap = max(max(foot.xy - vW1Floor, vW1Floor - foot.zw), vec2(0.0));
          shelfDistance = min(shelfDistance, length(gap));
        }
        float contact = 1.0 - smoothstep(0.065, 0.105, shelfDistance);
        float penumbra = 1.0 - smoothstep(0.105, 0.24, shelfDistance);
        outgoingLight *= ${tileGrade} * (1.0 - 0.36 * contact - 0.20 * penumbra);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `${original.customProgramCacheKey()}|w1-floor-contact:${tileGrade}`;
  floor.material = material;
}

/** The W1 panes keep their shared batch. Only these surveyed glass surfaces lose the painted streaks. */
export function softenKonbiniGlazing({ material, fixtures, front, corner, bottom, top }) {
  const uniforms = material.uniforms;
  uniforms.uW1GlassToLot = { value: fixtures.matrixWorld.clone().invert() };
  uniforms.uW1GlassFront = { value: new THREE.Vector4(...front) };
  uniforms.uW1GlassCorner = { value: new THREE.Vector4(...corner) };
  uniforms.uW1GlassHeight = { value: new THREE.Vector2(bottom, top) };
  material.fragmentShader = material.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform mat4 uW1GlassToLot;
      uniform vec4 uW1GlassFront, uW1GlassCorner;
      uniform vec2 uW1GlassHeight;
      bool wbW1Pane(vec2 point, vec4 bounds) {
        return all(greaterThanEqual(point, bounds.xy)) && all(lessThanEqual(point, bounds.zw));
      }`)
    .replace('col += vec3(1.0) * streak * 0.55;', `
      vec3 w1Glass = (uW1GlassToLot * vec4(vW, 1.0)).xyz;
      bool w1Pane = w1Glass.y >= uW1GlassHeight.x && w1Glass.y <= uW1GlassHeight.y &&
        (wbW1Pane(w1Glass.xz, uW1GlassFront) || wbW1Pane(w1Glass.xz, uW1GlassCorner));
      if (w1Pane) streak *= 0.16;
      col += vec3(1.0) * streak * 0.55;`)
    .replace('float a = uOpacity + fres * 0.35 + streak * 0.35;',
      'float a = (w1Pane ? 0.13 : uOpacity) + fres * 0.35 + streak * 0.35;');
  material.needsUpdate = true;
}
