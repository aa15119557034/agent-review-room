import { createKoi } from './koi.js';
import { buildPond, pondStyle } from './lab-pond.js';
import { shootFace, PARTS } from './cube-shot.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadScans, scanned, scansEnabled } from './light-textures.js';
import { heightAt as stationHeight } from '../upstream/sakuragaoka/src/world/layout.js';

// 实验区的水景园（只在 ?lab=1 时安装）：清掉站前街东侧一块宅基，放一口抬高的水池、树草花，
// 再把最近做的港口长桌、鱼市路牌、救生架复制一份摆到池边。原来的场景文件不改。
// 水面：平面反射（镜像相机再画一遍）＋几组正弦波扰动＋Schlick 菲涅耳。

/** The cleared lot in station-local metres. */
// Lot E3 itself: the side wall of the sweet shop (E2) stands at z 21.75 and the house beyond (E4) begins at z 30.4. Both stay whole.
export const LOT = Object.freeze({ x0: 6.05, x1: 18.2, z0: 22.0, z1: 30.35 });
export const POND = { x: 11.4, z: 26.6, rx: 3.6, rz: 3.2 };

// Awning, banners and vending stands of the removed shop hang over the pavement: clear those above knee height too.
const inLot = (x, z, up = 0) => x > (up > 0.3 ? 4.9 : LOT.x0) && x < LOT.x1 && z > LOT.z0 && z < LOT.z1;

/** The parts of a triangle outside the lot, as polygons of corner weights. Big paving triangles would leave a hole or a flap otherwise. */
function outsideLot(corners) {
  const at = (w, axis) => w[0] * corners[0][axis] + w[1] * corners[1][axis] + w[2] * corners[2][axis];
  const cut = (poly, axis, limit, sign) => { // keep sign * (value - limit) >= 0
    const out = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], da = sign * (at(a, axis) - limit), db = sign * (at(b, axis) - limit);
      if (da >= 0) out.push(a);
      if (da * db < 0) out.push(a.map((v, k) => v + (b[k] - v) * da / (da - db)));
    });
    return out;
  };
  let rest = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const pieces = [];
  for (const [axis, limit, sign] of [[0, LOT.x0, -1], [0, LOT.x1, 1], [1, LOT.z0, -1], [1, LOT.z1, 1]]) {
    pieces.push(cut(rest, axis, limit, sign));
    rest = cut(rest, axis, limit, -sign);
  }
  return rest.length > 2 ? pieces.filter((p) => p.length > 2) : null; // null: the triangle does not touch the lot
}

/** Drop every triangle and instance whose centre stands on the lot. Ground shaders stay. */
function clearLot(scene, origin, keep, floor) {
  const centre = new THREE.Vector3(), v = new THREE.Vector3(), inst = new THREE.Matrix4(), world = new THREE.Matrix4();
  const lotBox = new THREE.Box3(new THREE.Vector3(origin.x + 4.9, origin.y - 2, origin.z + LOT.z0),
    new THREE.Vector3(origin.x + LOT.x1, origin.y + 25, origin.z + 36.5));
  const bounds = new THREE.Box3();
  let triangles = 0, instances = 0;
  scene.updateMatrixWorld(true);
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || keep.has(mesh)) return;
    const geometry = mesh.geometry;
    if (!geometry.attributes.position || geometry.isInstancedBufferGeometry) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (mesh.isInstancedMesh) {
      let changed = false;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, inst);
        world.multiplyMatrices(mesh.matrixWorld, inst);
        geometry.boundingBox.getCenter(centre).applyMatrix4(world);
        if (!inLot(centre.x - origin.x, centre.z - origin.z, centre.y - floor)) continue;
        mesh.setMatrixAt(i, inst.makeScale(0, 0, 0));
        instances++; changed = true;
      }
      if (changed) mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    if (!bounds.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld).intersectsBox(lotBox)) return;
    const position = geometry.attributes.position, index = geometry.index;
    const at = (i) => (index ? index.getX(i) : i);
    const total = index ? index.count : position.count;
    const groups = Array.isArray(mesh.material) && geometry.groups.length
      ? geometry.groups : [{ start: 0, count: total, materialIndex: 0 }];
    const kept = [], keptGroups = [], added = []; // added: [corner, corner, corner, weights]
    let removed = 0;
    for (const group of groups) {
      const start = kept.length;
      for (let t = group.start; t + 2 < Math.min(group.start + group.count, total); t += 3) {
        centre.set(0, 0, 0);
        const corners = [];
        let low = Infinity, high = -Infinity;
        for (let k = 0; k < 3; k++) {
          centre.add(v.fromBufferAttribute(position, at(t + k)).applyMatrix4(mesh.matrixWorld));
          corners.push([v.x - origin.x, v.z - origin.z]);
          low = Math.min(low, v.y); high = Math.max(high, v.y);
        }
        centre.divideScalar(3);
        const [a, b, c] = corners, area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
        const pieces = area > 0.8 && high - low < 0.6 && low - floor < 0.3 ? outsideLot(corners) : null;
        if (pieces) {
          for (const piece of pieces) for (let k = 1; k + 1 < piece.length; k++) for (const w of [piece[0], piece[k], piece[k + 1]]) {
            kept.push(position.count + added.length);
            added.push([at(t), at(t + 1), at(t + 2), w]);
          }
          removed++;
        } else if (inLot(centre.x - origin.x, centre.z - origin.z, centre.y - floor)) removed++;
        else kept.push(at(t), at(t + 1), at(t + 2));
      }
      keptGroups.push({ start, count: kept.length - start, materialIndex: group.materialIndex });
    }
    if (!removed) return;
    triangles += removed;
    const next = geometry.clone();
    if (added.length) for (const [key, from] of Object.entries(geometry.attributes)) {
      const n = from.itemSize, whole = from.normalized || !(from.array instanceof Float32Array);
      const data = new from.array.constructor((from.count + added.length) * n);
      for (let i = 0; i < from.count; i++) for (let j = 0; j < n; j++) data[i * n + j] = from.array[from.isInterleavedBufferAttribute ? i * from.data.stride + from.offset + j : i * n + j];
      added.forEach(([p, q, r, w], i) => {
        for (let j = 0; j < n; j++) {
          const value = data[p * n + j] * w[0] + data[q * n + j] * w[1] + data[r * n + j] * w[2];
          data[(from.count + i) * n + j] = whole ? Math.round(value) : value;
        }
      });
      next.setAttribute(key, new THREE.BufferAttribute(data, n, from.normalized));
    }
    next.setIndex(kept);
    next.clearGroups();
    if (Array.isArray(mesh.material)) for (const g of keptGroups) next.addGroup(g.start, g.count, g.materialIndex);
    mesh.geometry = next;
  });
  return { triangles, instances };
}

/** Copy the triangles of a named mesh inside a world box, stand them on `to` turned by `turn`. */
// One cluster of five-petal blossoms in three pinks, with gaps so the sky shows through.
function blossomTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [count, radius, colours] of [
    [70, 0.40, ['#e8a3ba', '#efb3c6']],
    [60, 0.37, ['#f8cbd9', '#fcd9e3']],
    [34, 0.30, ['#ffeff4', '#fffafb']],
  ]) {
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2, d = Math.sqrt(random()) * radius * size;
      const r = size * (0.026 + random() * 0.016), turn = random() * Math.PI;
      g.save();
      g.translate(size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d);
      g.rotate(turn);
      g.fillStyle = colours[i % 2];
      for (let petal = 0; petal < 5; petal++) {
        g.rotate((Math.PI * 2) / 5);
        g.beginPath();
        g.ellipse(0, -r * 0.62, r * 0.46, r * 0.66, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#cf7896';
      g.beginPath();
      g.arc(0, 0, r * 0.2, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

/** Petals are thin: they pass the light on, so the side away from the sun stays pink instead of going maroon. */
function blossomMaterial(toon) {
  const material = toon({ map: blossomTexture(), alphaTest: 0.45, side: THREE.DoubleSide, name: 'vegetation-garden' });
  material.customProgramCacheKey = () => 'garden-blossom';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      reflectedLight.directDiffuse *= vec3(.56, .6, .74);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.42, .31, .33) * dot(irradiance, vec3(.21, .72, .07));
    `);
  };
  return material;
}

function transplant(scene, parent, name, box, from, to, turn) {
  const made = [];
  const centre = new THREE.Vector3(), v = new THREE.Vector3();
  const move = new THREE.Matrix4().makeTranslation(to.x, to.y, to.z)
    .multiply(new THREE.Matrix4().makeRotationY(turn))
    .multiply(new THREE.Matrix4().makeTranslation(-from.x, -from.y, -from.z));
  const sources = [];
  scene.traverse((o) => { if (o.isMesh && o.name === name) sources.push(o); });
  for (const mesh of sources) {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const position = geometry.attributes.position, keep = [];
    for (let t = 0; t + 2 < position.count; t += 3) {
      centre.set(0, 0, 0);
      for (let k = 0; k < 3; k++) centre.add(v.fromBufferAttribute(position, t + k).applyMatrix4(mesh.matrixWorld));
      if (box.containsPoint(centre.divideScalar(3))) keep.push(t, t + 1, t + 2);
    }
    if (!keep.length) continue;
    const out = new THREE.BufferGeometry();
    for (const [key, a] of Object.entries(geometry.attributes)) {
      const data = new a.array.constructor(keep.length * a.itemSize);
      keep.forEach((from_, i) => data.set(a.array.subarray(from_ * a.itemSize, (from_ + 1) * a.itemSize), i * a.itemSize));
      out.setAttribute(key, new THREE.BufferAttribute(data, a.itemSize, a.normalized));
    }
    out.applyMatrix4(new THREE.Matrix4().multiplyMatrices(move, mesh.matrixWorld));
    const copy = new THREE.Mesh(out, mesh.material);
    copy.name = `garden-${name}`;
    copy.castShadow = copy.receiveShadow = true;
    parent.add(copy);
    made.push(copy);
  }
  return made.reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0);
}

function speckle(base, dots, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [colour, count, r] of dots) {
    g.fillStyle = colour;
    for (let i = 0; i < count; i++) {
      g.beginPath();
      g.ellipse(random() * size, random() * size, r * (0.5 + random()), r * 0.6, random() * 3.14, 0, 6.29);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Wobbly ellipse shared by water, rim stones and lawn hole. */
const shore = (a, grow = 0) => {
  const k = 1 + 0.11 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 5 + 2);
  return [Math.cos(a) * (POND.rx * k + grow), Math.sin(a) * (POND.rz * k + grow)];
};

function pondShape(grow) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 64; i++) {
    const [x, z] = shore((i / 64) * Math.PI * 2, grow);
    if (i) shape.lineTo(x, -z); else shape.moveTo(x, -z);
  }
  return shape;
}

const WATER_VERT = /* glsl */`
uniform mat4 uTextureMatrix;
varying vec4 vReflect;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4( position, 1.0 );
  vWorld = world.xyz;
  vReflect = uTextureMatrix * world;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const WATER_FRAG = /* glsl */`
uniform sampler2D uReflection;
uniform float uTime, uRain, uWind;
uniform vec2 uDistort;
uniform vec3 uDeep, uCentre;
varying vec4 vReflect;
varying vec3 vWorld;
#ifdef CUBE_MIRROR
uniform samplerCube uCube;
uniform vec3 uBoxMin, uBoxMax, uProbe;
// The cube was shot from one point: aim the ray at where it leaves the garden's box instead.
vec3 boxed( vec3 from, vec3 ray ) {
  vec3 t = max( ( uBoxMax - from ) / ray, ( uBoxMin - from ) / ray );
  return from + ray * max( min( min( t.x, t.y ), t.z ), 0.0 ) - uProbe;
}
#endif
// Sum of directional sines; slope only (the surface stays flat).
vec2 slope( vec2 p ) {
  vec2 s = vec2( 0.0 );
  vec4 w[4] = vec4[4]( vec4( 0.92, 0.39, 5.1, 0.012 ), vec4( -0.55, 0.83, 8.3, 0.008 ), vec4( 0.21, -0.98, 13.7, 0.0045 ), vec4( -0.87, -0.49, 21.0, 0.0025 ) );
  for ( int i = 0; i < 4; i++ ) {
    vec2 d = w[i].xy;
    float k = w[i].z;
    s += d * ( w[i].w * k * cos( dot( d, p ) * k + uTime * sqrt( 9.8 * k ) * 0.45 ) );
  }
  s *= 0.24 + 2.6 * uWind; // a garden pond on a calm day is nearly a mirror
  // Rain: one expanding ring per cell, three offset grids (after Lagarde's ripple layers).
  for ( int layer = 0; layer < 3; layer++ ) {
    if ( uRain <= float( layer ) * 0.3 ) break;
    vec2 q = p * ( 2.6 + float( layer ) * 0.7 ) + float( layer ) * 17.31;
    vec2 cell = floor( q );
    float h = fract( sin( dot( cell, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
    vec2 from = fract( q ) - 0.5 - ( vec2( h, fract( h * 57.3 ) ) - 0.5 ) * 0.5;
    float age = fract( uTime * 1.3 + h * 7.0 );
    float r = length( from ), band = r - age * 0.48;
    float ring = sin( band * 46.0 ) * exp( -band * band * 260.0 ) * ( 1.0 - age );
    s += from / max( r, 0.02 ) * ring * 0.55 * min( 1.0, uRain * 1.6 );
  }
  return s;
}
void main() {
  vec2 s = slope( vWorld.xz - uCentre.xz );
  vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );
  vec3 v = normalize( cameraPosition - vWorld );
  float fresnel = 0.02 + 0.98 * pow( 1.0 - max( dot( n, v ), 0.0 ), 5.0 );
#ifdef CUBE_MIRROR
  vec3 ray = reflect( -v, n );
  ray.y = max( ray.y, 0.02 );
  vec3 mirror = texture( uCube, boxed( vWorld, ray ) ).rgb;
#else
  vec3 mirror = texture( uReflection, vReflect.xy / vReflect.w + n.xz * 0.06 * uDistort ).rgb;
#endif
  // Art choice: a little more mirror than physics, so the pond reads from standing height.
  float share = clamp( fresnel * 1.6 + 0.16, 0.0, 1.0 );
  vec3 colour = mix( uDeep, mirror, share );
  gl_FragColor = vec4( colour, mix( 0.36, 0.97, share ) );
}`;

/** Meshes the pond cannot usefully mirror: anything far away, and island-wide ground cover.
 *  Without this the mirror redraws the whole island and doubles the frame. */
// Test switches for frame-time comparisons: ?mirrorSize= (pixels), ?mirrorEvery= (frames).
const option = (name, fallback, min, max) => {
  const value = Number(typeof location !== 'undefined' && new URLSearchParams(location.search).get(name));
  return value ? Math.min(max, Math.max(min, value)) : fallback;
};
const MIRROR_REACH = 60; // metres from the pond to the nearest point of the mesh
const COVER = /^(vegetation-|riverbank-|env-flora|env-terrain-)/;

function mirrorSkips(centre) {
  const sphere = new THREE.Sphere();
  // Checked every frame: the sky dome and the trains move.
  return (mesh) => {
    if (!mesh.frustumCulled) return false; // sky and other always-drawn layers
    const source = mesh.isInstancedMesh ? mesh : mesh.geometry;
    if (!source.boundingSphere) source.computeBoundingSphere();
    sphere.copy(source.boundingSphere).applyMatrix4(mesh.matrixWorld);
    return sphere.center.distanceTo(centre) - sphere.radius > MIRROR_REACH || (COVER.test(mesh.name) && sphere.radius > MIRROR_REACH);
  };
}

/** Narrow the mirror's projection to the part of the screen the pond covers, so
 *  three.js culls everything that cannot show up in it. */
function cropToPond(mirror, outline, centre, distort) {
  const point = new THREE.Vector4();
  let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
  for (const p of outline) {
    point.set(centre.x + p.x, centre.y, centre.z - p.y, 1).applyMatrix4(mirror.matrixWorldInverse).applyMatrix4(mirror.projectionMatrix);
    if (point.w <= 0) { distort.set(1, 1); return; } // part of the pond is behind the camera: keep the full view
    x0 = Math.min(x0, point.x / point.w); x1 = Math.max(x1, point.x / point.w);
    y0 = Math.min(y0, point.y / point.w); y1 = Math.max(y1, point.y / point.w);
  }
  const PAD = 0.12; // ripples look a little past the edge
  x0 = Math.max(-1, x0 - PAD); x1 = Math.min(1, x1 + PAD); y0 = Math.max(-1, y0 - PAD); y1 = Math.min(1, y1 + PAD);
  if (x1 - x0 < 0.05 || y1 - y0 < 0.05) { distort.set(1, 1); return; }
  distort.set(2 / (x1 - x0), 2 / (y1 - y0));
  mirror.projectionMatrix.premultiply(new THREE.Matrix4().set(
    distort.x, 0, 0, -(x1 + x0) / (x1 - x0),
    0, distort.y, 0, -(y1 + y0) / (y1 - y0),
    0, 0, 1, 0,
    0, 0, 0, 1));
}

function cubeMirror(water, centre, box, hidden) {
  // Two maps: one is shown while the other is being drawn over many frames.
  let target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), shown = target.clone();
  const cube = new THREE.CubeCamera(0.1, 2000, target);
  cube.position.set(centre.x, centre.y + 0.5, centre.z);
  Object.assign(water.material.uniforms, {
    uCube: { value: target.texture }, uBoxMin: { value: box.min }, uBoxMax: { value: box.max }, uProbe: { value: cube.position },
  });
  water.material.defines = { CUBE_MIRROR: '' };
  water.onBeforeRender = () => { water.material.uniforms.uTime.value = performance.now() / 1000; };
  /** One of the six faces; the lab decides when (light-weather.js). */
  water.userData.shoot = (renderer, scene, camera, face, part = 0) => {
    const saved = { auto: renderer.shadowMap.autoUpdate, need: renderer.shadowMap.needsUpdate };
    const off = [water, ...hidden].filter((o) => o.visible);
    for (const o of off) o.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    cube.renderTarget = target;
    cube.children[face].layers.mask = camera.layers.mask;
    shootFace(cube, renderer, scene, face, part, PARTS);
    renderer.shadowMap.autoUpdate = saved.auto;
    renderer.shadowMap.needsUpdate = saved.need;
    for (const o of off) o.visible = true;
    if (face === 5 && part === PARTS - 1) { [target, shown] = [shown, target]; water.material.uniforms.uCube.value = shown.texture; }
  };
}

function createWater(centre, hidden, box, grow = 0.05) {
  const target = new THREE.WebGLRenderTarget(option('mirrorSize', 768, 128, 2048), option('mirrorSize', 768, 128, 2048), { type: THREE.HalfFloatType });
  const uniforms = {
    uReflection: { value: target.texture }, uTextureMatrix: { value: new THREE.Matrix4() },
    uTime: { value: 0 }, uRain: { value: 0 }, uWind: { value: 0 }, uDistort: { value: new THREE.Vector2(1, 1) }, uDeep: { value: new THREE.Color(0x0d3b44) }, uCentre: { value: centre.clone() },
  };
  const geometry = new THREE.ShapeGeometry(pondShape(grow)).rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false,
    // The destination alpha carries the outline mask: blend colour only.
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }));
  water.position.copy(centre);
  water.name = 'garden-water';
  // One cube map, shot again only when the hour or the weather changes, keeps the frame under 16.7 ms.
  // ?mirror=planar brings back the live mirror (about 10 ms more per frame on an RTX 3060); ?mirror=full is that without culling.
  const mode = typeof location !== 'undefined' && new URLSearchParams(location.search).get('mirror');
  if (mode !== 'planar' && mode !== 'full') {
    cubeMirror(water, centre, box, hidden);
    return water;
  }

  const mirror = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(), rotation = new THREE.Matrix4();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -centre.y + 0.02);
  const skips = mirrorSkips(centre);
  const outline = pondShape(0.05).getPoints();
  const full = mode === 'full';
  const every = Math.round(option('mirrorEvery', 1, 1, 8));
  const drawnFrom = new THREE.Matrix4();
  let age = Infinity;
  water.onBeforeRender = (renderer, scene, camera) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (eye.y <= centre.y || eye.distanceTo(centre) > 60) return;
    // A skipped frame reuses the image together with the matrix it was drawn with. Redraw at once after a jump or a turn.
    const moved = camera.matrixWorld.elements.some((v, i) => Math.abs(v - drawnFrom.elements[i]) > (i < 12 ? 0.05 : 0.4));
    if (++age < every && !moved) { uniforms.uTime.value = performance.now() / 1000; return; }
    age = 0;
    drawnFrom.copy(camera.matrixWorld);
    rotation.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rotation).add(eye);
    up.set(0, 1, 0).applyMatrix4(rotation);
    mirror.position.set(eye.x, 2 * centre.y - eye.y, eye.z);
    mirror.up.set(up.x, -up.y, up.z);
    mirror.lookAt(look.x, 2 * centre.y - look.y, look.z);
    mirror.near = camera.near; mirror.far = camera.far;
    mirror.layers.mask = camera.layers.mask;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    if (full) uniforms.uDistort.value.set(1, 1);
    else cropToPond(mirror, outline, centre, uniforms.uDistort.value);
    uniforms.uTextureMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    const saved = { target: renderer.getRenderTarget(), planes: renderer.clippingPlanes, auto: renderer.shadowMap.autoUpdate, need: renderer.shadowMap.needsUpdate };
    const shown = hidden.filter((o) => o.visible);
    if (!full) scene.traverseVisible((o) => { if (o.isMesh && !o.children.length && skips(o)) shown.push(o); });
    water.visible = false;
    for (const o of shown) o.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.clippingPlanes = [plane];
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, mirror);
    renderer.clippingPlanes = saved.planes;
    renderer.shadowMap.autoUpdate = saved.auto;
    renderer.shadowMap.needsUpdate = saved.need;
    renderer.setRenderTarget(saved.target);
    for (const o of shown) o.visible = true;
    water.visible = true;
    uniforms.uTime.value = performance.now() / 1000;
  };
  return water;
}

/** Call after the town is built and before the shop-room boxes are derived. */
export async function createGarden({ scene, station, island, city }) {
  const origin = station.root.position;
  const ground = (x, z) => origin.y + stationHeight(x, z);
  const floor = Math.max(ground(LOT.x0, LOT.z0), ground(LOT.x1, LOT.z1), ground(POND.x, POND.z)) + 0.04;
  // Island terrain, sea and sky stay as they are.
  const keep = new Set();
  island.root.traverse((o) => keep.add(o));
  for (const mesh of station.groundBlend.meshes) keep.add(mesh);
  const cleared = clearLot(scene, origin, keep, floor);
  const services = station.ctx.services;
  // Rooms and lamps that belonged to the cleared house must not keep shading or glowing here.
  const L = station.ctx.L;
  services.shopInteriors = (services.shopInteriors || []).filter((room) => {
    const frame = room.frame ?? L.lotFrame(L.lotById(room.lot));
    const x = (room.box[0] + room.box[3]) / 2, z = (room.box[2] + room.box[5]) / 2;
    const c = Math.cos(frame.rotY), s = Math.sin(frame.rotY);
    return !inLot(frame.x + x * c + z * s, frame.z - x * s + z * c);
  });

  const root = new THREE.Group();
  root.name = 'garden';
  scene.add(root);
  const gradientMap = station.ctx.mat.gradientMap;
  const toon = (options) => new THREE.MeshToonMaterial({ gradientMap, ...options });
  const add = (geometry, material, x, y, z, name) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(origin.x + x, y, origin.z + z);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name;
    root.add(mesh);
    return mesh;
  };

  // ?hd=0 keeps the flat colours, for comparison.
  const hd = scansEnabled();
  if (hd) await loadScans();
  const surface = (kind, color, rx = 1, ry = 1) => toon(hd ? scanned(kind, color, rx, ry) : { color });

  // Lawn with a hole for the pond.
  const w = LOT.x1 - LOT.x0, d = LOT.z1 - LOT.z0, cx = (LOT.x0 + LOT.x1) / 2, cz = (LOT.z0 + LOT.z1) / 2;
  const lawnShape = new THREE.Shape([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => new THREE.Vector2(x, y)));
  const hole = new THREE.Path(pondShape(0.1).getPoints(64).map((p) => new THREE.Vector2(p.x + POND.x - cx, p.y - (POND.z - cz))));
  lawnShape.holes.push(hole);
  const grass = speckle('#6f9a4e', [['#85b056', 500, 3], ['#557f43', 500, 3], ['#a8c66c', 130, 2]]);
  grass.repeat.set(0.45, 0.45);
  const lawn = add(new THREE.ShapeGeometry(lawnShape).rotateX(-Math.PI / 2), toon(hd ? scanned('grass', 0x7ba552, 0.6, 0.6) : { map: grass }), cx, floor, cz, 'garden-lawn');
  lawn.castShadow = false;

  // The lawn lies up to 20 cm above the pavement: a stone edging closes the step on all four sides.
  const curb = surface('stone', 0xd2cabd, 1, 1);
  for (const [long, deep, x, z] of [[0.16, d + 0.32, LOT.x0 - 0.08, cz], [0.16, d + 0.32, LOT.x1 + 0.08, cz], [w, 0.16, cx, LOT.z0 - 0.08], [w, 0.16, cx, LOT.z1 + 0.08]]) {
    add(new THREE.BoxGeometry(long, 0.55, deep), curb, x, floor - 0.235, z, 'garden-curb');
  }

  // Pond bed with pebbles, then the raised stone rim.
  const pebbles = speckle('#3c5a58', [['#6f8c84', 260, 5], ['#c9b991', 90, 4], ['#27413f', 160, 6]]);
  pebbles.repeat.set(0.5, 0.5);
  const bed = add(new THREE.ShapeGeometry(pondShape(0.05)).rotateX(-Math.PI / 2), toon(hd ? scanned('pebble', 0x5c7470, 0.6, 0.6) : { map: pebbles }), POND.x, floor + 0.01, POND.z, 'garden-bed');
  bed.castShadow = false;
  const stones = [0xc4b8a7, 0xa89e91, 0xd6cab3].map((color) => surface('stone', color));
  const drawn = pondStyle();
  const rock = new THREE.DodecahedronGeometry(1, 0);
  if (!drawn) for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2, [x, z] = shore(a, 0.2);
    const stone = add(rock, stones[i % 3], POND.x + x, floor + 0.12, POND.z + z, 'garden-rim');
    stone.scale.set(0.27 + 0.07 * Math.sin(i * 7), 0.17 + 0.05 * Math.sin(i * 11), 0.24);
    stone.rotation.set(Math.sin(i) * 0.3, -a + Math.PI / 2, Math.cos(i * 3) * 0.3);
  }

  // Stepping stones from the pavement to the bench side.
  for (let i = 0; i < 6; i++) {
    const slab = add(new THREE.CylinderGeometry(0.42, 0.45, 0.07, 7), stones[(i + 1) % 3], 6.6 + i * 0.34, floor + 0.035, 30.0 - i * 0.12 - (i % 2) * 0.35, 'garden-step');
    slab.rotation.y = i * 1.7;
  }

  // Planting: Quaternius' CC0 nature kit (src/veg-q, see SOURCES.md).
  const loader = new GLTFLoader();
  const cache = new Map();
  const VEG = new URL('./veg-q/', import.meta.url).href;
  const load = (name) => {
    if (!cache.has(name)) cache.set(name, loader.loadAsync(`${VEG}${name}.gltf`).then((gltf) => {
      const made = new Map();
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const grassy = o.material.name === 'Grass';
        // The kit's vertex colours are wind weights (dark at the root). Grass keeps them as a soft root shade.
        const weight = o.geometry.getAttribute('color');
        if (grassy && weight) {
          const shade = new Float32Array(weight.count * 3);
          for (let i = 0; i < weight.count; i++) shade.fill(0.55 + 0.45 * weight.getX(i), i * 3, i * 3 + 3);
          o.geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
        }
        const m = o.material;
        if (!made.has(m)) {
          made.set(m, toon({ map: m.map, vertexColors: grassy && !!weight, alphaTest: m.alphaTest > 0 ? 0.45 : 0,
            side: m.side, name: 'vegetation-garden' }));
        }
        o.material = made.get(m);
        o.castShadow = o.receiveShadow = true;
      });
      return gltf.scene;
    }));
    return cache.get(name);
  };
  const plant = async (name, x, z, height, turn = 0, lift = 0) => {
    const object = (await load(name)).clone(true);
    const size = new THREE.Box3().setFromObject(object);
    const k = height / Math.max(size.max.y - size.min.y, 0.01);
    object.scale.setScalar(k);
    object.rotation.y = turn;
    object.position.set(origin.x + x, floor + lift - size.min.y * k, origin.z + z);
    root.add(object);
    return object;
  };
  const jobs = drawn ? [] : [
    plant('CommonTree_1', 17.0, 29.5, 4.6, 2.1),
    plant('CommonTree_3', 8.6, 22.7, 3.4, 1.2),
    plant('CommonTree_3', 17.2, 27.0, 3.9, 0.3),
  ].map((job) => job.then((tree) => { tree.scale.x *= 1.3; tree.scale.z *= 1.3; }));
  // The cherry and the shrubs come from the same models as the street's (`?greens=old`: Quaternius' tree with painted blossom clusters).
  const { sakuraKit, greens } = services;
  const planted = new THREE.Group();
  planted.name = 'garden-trees';
  planted.position.copy(origin);
  root.add(planted);
  if (sakuraKit && greens) {
    const spot = { id: 'garden', kind: 'young', x: 15.6, z: 23.75 }, lift = floor - ground(spot.x, spot.z);
    planted.add(sakuraKit.tree({ ...spot, height: 5.9, spread: 3, floorAt: () => 1.9, keepOut: [{ x0: 0, x1: 30, y0: -5, y1: 20, z0: 18, z1: 21.95 }] }));
    sakuraKit.finish(planted);
    planted.children.forEach((o) => { o.position.y += lift; });
  } else jobs.push(plant('TwistedTree_2', 15.6, 23.4, 5.2, 0.8).then((cherry) => {
    const blossom = blossomMaterial(toon);
    cherry.scale.x *= 1.5;
    cherry.scale.z *= 1.5;
    cherry.traverse((o) => { if (o.isMesh && o.material.alphaTest > 0) o.material = blossom; });
  }));
  for (const [i, [x, z]] of [[17.4, 25.2], [17.6, 28.4], [13.3, 29.95], [7.2, 23.4], [14.9, 22.4]].entries()) {
    if (greens) { greens.add(i % 2 ? 'flowers' : 'bush', x, floor - origin.y, z, 0.62 + 0.14 * (i % 3), i * 2.3); continue; }
    jobs.push(plant(i % 2 ? 'Bush_Common_Flowers' : 'Bush_Common', x, z, 0.85 + 0.25 * (i % 3), i * 2.3));
  }
  greens?.finish(planted);
  greens?.release();
  sakuraKit?.release();
  for (let i = 0; i < 90; i++) {
    const a = i * 2.39996, ring = 0.55 + (i % 5) * 0.19, [x, z] = shore(a, ring);
    const px = POND.x + x, pz = POND.z + z;
    if (px < LOT.x0 + 0.5 || px > LOT.x1 - 0.3 || pz > LOT.z1 - 0.4 || pz < LOT.z0 + 0.3 || (px < 9 && pz > 28.9)) continue;
    const kind = i % 9;
    const name = kind === 0 ? 'Flower_3_Group' : kind === 3 || kind === 6 ? 'Flower_4_Group'
      : i % 2 ? 'Grass_Common_Short' : 'Grass_Wispy_Short';
    jobs.push(plant(name, px, pz, kind % 3 === 0 ? 0.36 : 0.3, a));
  }
  await Promise.all(jobs);

  // Lily pads, and koi swimming underneath.
  const pad = toon({ color: 0x4f8a4a, side: THREE.DoubleSide });
  if (!drawn) for (const [i, [x, z, r]] of [[11.2, 25.4, 0.3], [11.7, 25.0, 0.2], [13.9, 28.1, 0.34], [13.3, 28.5, 0.22], [10.6, 27.6, 0.24]].entries()) {
    add(new THREE.CircleGeometry(r, 16, i, Math.PI * 1.85).rotateX(-Math.PI / 2), pad, x, floor + 0.215, z, 'garden-pad');
  }
  root.add(createKoi({ toon, centre: new THREE.Vector3(origin.x + POND.x, floor + 0.135, origin.z + POND.z), rx: POND.rx, rz: POND.rz }));

  // Stone lanterns: real emitters, so the light bake and the reflection both see them.
  const glow = toon({ color: 0xffd9a0, emissive: 0xffa94d, emissiveIntensity: 2.8 });
  if (!drawn) for (const [x, z] of [[7.4, 27.4], [15.4, 25.0], [12.4, 30.05], [8.7, 23.6], [16.0, 29.9]]) {
    add(new THREE.CylinderGeometry(0.11, 0.17, 0.62, 6), stones[1], x, floor + 0.31, z, 'garden-lantern');
    add(new THREE.BoxGeometry(0.3, 0.26, 0.3), glow, x, floor + 0.75, z, 'garden-lantern');
    add(new THREE.ConeGeometry(0.34, 0.2, 4), stones[0], x, floor + 0.98, z, 'garden-lantern').rotation.y = Math.PI / 4;
  }

  if (drawn) {
    const barkMap = await new THREE.TextureLoader().loadAsync(`${VEG}Bark_NormalTree.png`);
    barkMap.colorSpace = THREE.SRGBColorSpace;
    barkMap.wrapS = barkMap.wrapT = THREE.RepeatWrapping;
    const from = (x, z) => [x - POND.x, z - POND.z];
    buildPond({ root, toon, shore, barkMap, at: new THREE.Vector3(origin.x + POND.x, floor, origin.z + POND.z),
      stoneMaterial: toon({ ...(hd ? scanned('stone', 0xc4b8a7) : { color: 0xc4b8a7 }), vertexColors: true }),
      // Fresh green, and one red-leaved kind.
      trees: [[...from(17.0, 29.5), 4.4, 2.6, [0.5, 0.78, 0.22]], [...from(8.6, 22.9), 3.5, 2.0, [0.52, 0.8, 0.22]], [...from(17.0, 26.9), 3.5, 2.3, [0.86, 0.22, 0.14]]],
      lanterns: [['kasuga', ...from(7.35, 27.4), 0.3], ['yukimi', ...from(15.35, 25.0), 0.2], ['kasuga', ...from(12.4, 30.05), 0], ['yukimi', ...from(8.75, 23.95), 0.9], ['kasuga', ...from(16.0, 29.9), 0.5]] });
  }

  // The sweet shop's side wall has a hairline joint here, and the pale window lattice inside shone through as a thin line. A drain pipe covers it.
  if (drawn) {
    const line = new THREE.CatmullRomCurve3([[3.62, -0.06], [3.62, 0.03], [3.57, 0.045], [3.45, 0.05], [2, 0.05], [0.2, 0.05]].map(([y, z]) => new THREE.Vector3(0, y, z)), false, 'catmullrom', 0.1);
    const metal = toon({ color: 0x5a4a40 });
    add(new THREE.TubeGeometry(line, 48, 0.036, 14), metal, 12.835, origin.y, 21.75, 'garden-pipe');
    for (const y of [0.75, 1.93, 3.1]) add(new THREE.CylinderGeometry(0.044, 0.044, 0.05, 16).translate(0, 0, 0.05), metal, 12.835, origin.y + y, 21.75, 'garden-pipe');
  }
  // That wall was blank, since a house used to stand against it: lattice windows between its posts, each under a small board roof.
  if (drawn && station.fittings?.active) {
    const beam = toon({ color: 0x5b4234 }), boards = toon({ color: 0x75543f });
    for (const [x, y] of [[8.83, 4.45], [12.43, 4.45], [10.63, 2.18]]) {
      const group = new THREE.Group();
      group.position.set(origin.x + x, origin.y + y, origin.z + 21.75);
      station.fittings.list.push({ model: 'window-lattice-110x110', lot: 'E2', group, offset: [0, 0, 0.1], stays: true });
      const roof = new THREE.Group(), piece = (geometry, material, px, py, pz) => { const m = new THREE.Mesh(geometry, material); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; m.name = 'garden-eaves'; roof.add(m); return m; };
      roof.position.set(origin.x + x, origin.y + y + 1.36, origin.z + 21.75);
      const slope = 0.3;
      for (let i = 0; i < 4; i++) piece(new THREE.BoxGeometry(1.62, 0.022, 0.15), boards, 0, 0.1 - Math.sin(slope) * 0.125 * i + 0.012 * (i % 2), 0.07 + 0.125 * i).rotation.x = slope;
      piece(new THREE.BoxGeometry(1.66, 0.05, 0.04), beam, 0, -0.045, 0.5);
      piece(new THREE.BoxGeometry(1.62, 0.07, 0.05), beam, 0, 0.12, 0.025);
      for (const s of [-1, 1]) {
        piece(new THREE.BoxGeometry(0.05, 0.05, 0.48), beam, s * 0.72, 0.01, 0.25).rotation.x = slope;
        piece(new THREE.BoxGeometry(0.045, 0.045, 0.46), beam, s * 0.72, -0.14, 0.2).rotation.x = -0.72;
      }
      root.add(roof);
    }
  }

  // Recent harbour work (#344), copied from Larkhaven quay: picnic set, fish-market sign, life station.
  const terrainY = (x, z) => island.terrain.heightAt(x, z);
  const copied = {};
  for (const [key, from, half, to, turn] of [
    ['picnic', [-41.6, 1119.1], [1.55, 1.6], [15.6, 28.2], -Math.PI / 2],
    ['sign', [-41.35, 1125.12], [0.75, 1.3], [9.0, 29.95], Math.PI / 2 + 0.5],
    ['lifebuoy', [-43.58, 1125.1], [0.85, 0.85], [10.9, 30.0], 2.6],
  ]) {
    const y = terrainY(from[0], from[1]);
    const box = new THREE.Box3(new THREE.Vector3(from[0] - half[0], y + 0.015, from[1] - half[1]),
      new THREE.Vector3(from[0] + half[0], y + 2.6, from[1] + half[1]));
    copied[key] = transplant(scene, root, 'port-quay-props-5c', box, new THREE.Vector3(from[0], y, from[1]),
      new THREE.Vector3(origin.x + to[0], floor, origin.z + to[1]), turn);
  }

  // Town work from batch 6c: the rear-lane pennant string.
  const shop = city.placements.find((p) => p.name === 'town-apartment-4f');
  const at = (x, y, z) => new THREE.Vector3(origin.x + x, y, origin.z + z);
  const local = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(at(x0, origin.y + y0, z0), at(x1, origin.y + y1, z1));
  const wood = surface('wood', 0x8a6650, 1, 1);
  const BUNTING = { x: 15.4, z: 29.7, y: 2.35 };
  for (const [i, x] of [-1.02, 1.02].entries()) {
    add(new THREE.CylinderGeometry(0.05, 0.07, BUNTING.y + 0.1, 8), wood, BUNTING.x + x * 2, floor + (BUNTING.y + 0.1) / 2, BUNTING.z, 'garden-post');
    const line = shop.baseY + 2.45;
    copied[`pennants${i}`] = transplant(scene, root, 'alley-door-fittings', local(2.64, line - 0.34, -131.25, 4.76, line + 0.04, -131.12),
      at(3.7, origin.y + line, -131.19), new THREE.Vector3(origin.x + BUNTING.x + x, floor + BUNTING.y, origin.z + BUNTING.z), Math.PI);
  }
  // A string of bulbs under the pennants and along the back: real emitters, so the bake lights the garden at night.
  const bulb = toon({ color: 0xffe2b0, emissive: 0xffb45e, emissiveIntensity: 2.6 });
  const ball = new THREE.SphereGeometry(0.055, 8, 6);
  const string = (x0, x1, z, y) => {
    const n = Math.round((x1 - x0) / 0.45);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      add(ball, bulb, x0 + (x1 - x0) * t, floor + y - 0.5 * t * (1 - t), z, 'garden-bulb').castShadow = false;
    }
  };
  string(BUNTING.x - 2.04, BUNTING.x + 2.04, BUNTING.z + 0.05, BUNTING.y);

  const groundMeshes = [island.terrain.mainView.mesh, island.transition, ...station.groundBlend.meshes, lawn, bed];
  const water = createWater(new THREE.Vector3(origin.x + POND.x, floor + 0.2, origin.z + POND.z), groundMeshes, new THREE.Box3(
    new THREE.Vector3(origin.x + LOT.x0, floor, origin.z + LOT.z0), new THREE.Vector3(origin.x + LOT.x1, floor + 7, origin.z + LOT.z1)), drawn ? 0.15 : 0.05);
  root.add(water);
  return { cleared, copied, floor: +(floor - origin.y).toFixed(3), water };
}
