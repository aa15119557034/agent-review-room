import * as THREE from 'three';
import { createSeen } from './gpu-seen.js';

// 看不见的不画（只在 ?lab=1 且开着时间超分时装，`?occlude=off` 关掉）。
// three 自己会跳过视野外的整块，但被房子挡住的照样画：站在街上时，一千多次绘制、上千万三角形里大半看不见。
//   1. 每画完一帧，把深度缩成 1/16，每格只留最远的那一点，异步读回来（不等显卡）；
//   2. 每个东西的包围盒投到那一帧上，盒子最近处还在格子最远处的后面，就是被挡住了，主画面里不画；
//   盒子试不出来的另外直接问显卡有没有露出像素，见 gpu-seen.js。
//   3. 拿不准的一律照画：当时在画面外、离镜头太近、刚跳过镜头。走得越快，盒子放得越宽，免得边上突然冒出东西。
// 阴影和倒影用的是别的视角，仍然画全部（主镜头不看第 30 层，阴影和倒影看）。

const LAYER = 30, HIDDEN_MASK = (1 << LAYER) | 0;

const DOWN = /* glsl */`
precision highp float;
uniform sampler2D tDepth;
uniform vec3 uLens; // near, far, 1 = raw depth in, 0 = distance in
uniform float uReversed;
float metres(float z) { return uLens.x * uLens.y / mix(uLens.y + (uLens.x - uLens.y) * z, uLens.x + (uLens.y - uLens.x) * z, uReversed); }
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 4, top = textureSize(tDepth, 0) - 1;
  bool raw = uLens.z > .5;
  float far = raw && uReversed > .5 ? 1. : 0.;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    float d = texelFetch(tDepth, min(base + ivec2(x, y), top), 0).r;
    far = raw && uReversed > .5 ? min(far, d) : max(far, d);
  }
  gl_FragColor = vec4(raw ? metres(far) : far, 0., 0., 1.);
}`;

/** Splits instanced batches that span the island into square cells, so that each cell can be skipped by itself. */
export function splitWide(scene, wanted, cell = 320) {
  const batches = [];
  scene.traverse((o) => { if (o.isInstancedMesh && wanted.test(o.name) && o.count > 64) batches.push(o); });
  let made = 0;
  for (const mesh of batches) {
    const groups = new Map(), a = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      const key = `${Math.floor(a[i * 16 + 12] / cell)},${Math.floor(a[i * 16 + 14] / cell)}`;
      groups.has(key) ? groups.get(key).push(i) : groups.set(key, [i]);
    }
    if (groups.size < 2) continue;
    for (const list of groups.values()) {
      const part = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
      list.forEach((from, to) => {
        part.instanceMatrix.array.set(a.subarray(from * 16, from * 16 + 16), to * 16);
      });
      if (mesh.instanceColor) {
        const n = mesh.instanceColor.itemSize, colour = new Float32Array(list.length * n);
        list.forEach((from, to) => colour.set(mesh.instanceColor.array.subarray(from * n, from * n + n), to * n));
        part.instanceColor = new THREE.InstancedBufferAttribute(colour, n);
      }
      for (const k of ['name', 'castShadow', 'receiveShadow', 'renderOrder', 'frustumCulled', 'visible', 'matrixAutoUpdate', 'customDepthMaterial']) if (mesh[k] !== undefined) part[k] = mesh[k];
      part.layers.mask = mesh.layers.mask;
      part.position.copy(mesh.position); part.quaternion.copy(mesh.quaternion); part.scale.copy(mesh.scale); part.matrix.copy(mesh.matrix);
      part.userData = mesh.userData;
      part.computeBoundingSphere(); part.computeBoundingBox();
      mesh.parent.add(part);
      made++;
    }
    mesh.removeFromParent();
  }
  return made;
}

const point = new THREE.Vector4();
/**
 * Is this world box behind everything drawn in `shot`? shot = { far: Float32Array, w, h (cells), px, py (pixels), view: Matrix4 }.
 * `slide` = how far something one metre away may have moved across the picture since, in cells; `steady` = the camera has not turned since, so what lay outside the picture still does.
 */
export function isCovered(box, shot, slide, steady) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, near = Infinity;
  const { min, max } = box;
  for (let i = 0; i < 8; i++) {
    point.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z, 1).applyMatrix4(shot.view);
    if (point.w < 0.6) return false;
    near = Math.min(near, point.w);
    const x = point.x / point.w, y = point.y / point.w;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (!steady && (x0 < -1 || x1 > 1 || y0 < -1 || y1 > 1)) return false;
  if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return false; // outside: three decides
  const cx = shot.px / 32, cy = shot.py / 32; // clip units to cells of 16 pixels
  const limit = near - 0.05 - near * 0.002;
  let closest = Infinity;
  const behind = (spread) => {
    const a = Math.max(0, Math.floor((x0 + 1) * cx) - spread), b = Math.min(shot.w - 1, Math.floor((x1 + 1) * cx) + spread);
    const c = Math.max(0, Math.floor((y0 + 1) * cy) - spread), d = Math.min(shot.h - 1, Math.floor((y1 + 1) * cy) + spread);
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) {
      const far = shot.far[y * shot.w + x];
      if (far >= limit) return false;
      if (far < closest) closest = far;
    }
    return true;
  };
  if (!behind(1)) return false;
  // Then as far round it as whatever stands in front may have slid aside: a lot for a pole, little for a house across the road.
  const more = Math.ceil(slide / Math.max(closest, 0.5));
  return more < 1 || behind(1 + more);
}

export function installOcclusion({ renderer, scene, camera, pipeline }) {
  if (new URLSearchParams(location.search).get('occlude') === 'off') return null;
  const target = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const quarter = target(), small = target();
  const material = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: null }, uLens: { value: new THREE.Vector3() }, uReversed: { value: pipeline.reversed ? 1 : 0 } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: DOWN, depthTest: false, depthWrite: false,
  });
  camera.layers.disable(LAYER);

  const items = [];
  const own = (o) => Object.prototype.hasOwnProperty.call(o, 'onBeforeRender') || Object.prototype.hasOwnProperty.call(o, 'onAfterRender');
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.frustumCulled || own(mesh) || !(mesh.layers.mask & ~HIDDEN_MASK)) return;
    if (mesh.geometry.isInstancedBufferGeometry || !mesh.geometry.attributes.position) return;
    items.push({ mesh, box: new THREE.Box3(), at: new Float64Array(16).fill(NaN), mask: 0, wide: false });
  });
  const size = new THREE.Vector3();
  let tick = 0;
  function refreshBox(item) {
    const { mesh, box, at } = item, e = mesh.matrixWorld.elements;
    let same = true;
    for (let i = 0; i < 16; i++) if (at[i] !== e[i]) { same = false; at[i] = e[i]; }
    if (same) return;
    item.moved = tick;
    const source = mesh.isInstancedMesh ? mesh : mesh.geometry;
    if (!source.boundingBox) source.computeBoundingBox();
    box.copy(source.boundingBox).applyMatrix4(mesh.matrixWorld);
    // Leaves, flags and wires sway in the shader.
    box.expandByScalar(/vegetation|sakura|foliage|tree|banner|flag|wire|garland|lab-shop/i.test(`${mesh.name} ${mesh.material.name}`) ? 0.6 : 0.12);
    box.getSize(size);
    item.wide = box.isEmpty() || Math.max(size.x, size.z) > 260; // reaches round the camera, never covered
  }

  /** The whole box lies inside the picture, so turning the head cannot uncover a part that was never asked about. */
  const clip = new THREE.Matrix4();
  function inPicture(item) {
    if (item.loose) return false;
    refreshBox(item);
    const { min, max } = item.box;
    for (let i = 0; i < 8; i++) {
      point.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z, 1).applyMatrix4(clip);
      if (point.w < 0.1 || Math.abs(point.x) > point.w * 0.98 || Math.abs(point.y) > point.w * 0.98) return false;
    }
    return true;
  }
  const seen = new URLSearchParams(location.search).get('ask') === 'off' ? null : createSeen({ gl: renderer.getContext(), camera, whole: inPicture, near: (item) => { if (item.loose) return false; refreshBox(item); return item.box.distanceToPoint(eye) < 25 || (item.dynamic && tick - item.moved < 40); } });
  if (seen) {
    const known = new Map(items.map((item) => [item.mesh, item]));
    scene.traverse((mesh) => {
      if (!mesh.isMesh || mesh.isSkinnedMesh || Array.isArray(mesh.material) || !(mesh.layers.mask & ~HIDDEN_MASK)) return;
      const { geometry: g } = mesh, corners = (g.index || g.attributes.position)?.count ?? 0;
      const copies = mesh.isInstancedMesh ? mesh.count : g.isInstancedBufferGeometry ? Math.min(g.instanceCount, 1e5) : 1;
      // Boxes of the shader-placed ones are not to be trusted.
      const light = corners / 3 * copies < 9000; // little to draw, but every single draw costs the program time
      if (light && !known.has(mesh)) return;
      const item = known.get(mesh) ?? { mesh, box: new THREE.Box3(), at: new Float64Array(16).fill(NaN), mask: 0, wide: true, loose: true };
      for (let o = mesh; o; o = o.parent) if (o.name === 'dynamic') item.dynamic = true; // trains and cars come into sight by themselves: only asked about while they stand still
      if (item.dynamic && item.loose) return;
      item.asks = true;
      if (item.loose) items.push(item);
      // After everything else, so that whatever hides them is already there.
      if (!light && !mesh.renderOrder && /sakura|vegetation|massing|skyline|town|foliage/.test(`${mesh.name} ${mesh.material.name}`)) mesh.renderOrder = 1;
      seen.add(item, light);
    });
  }

  const show = (item) => { if (item.mask) { item.mesh.layers.mask = item.mask; item.mask = 0; } };
  const hide = (item) => { if (!item.mask) { item.mask = item.mesh.layers.mask; item.mesh.layers.mask = HIDDEN_MASK; } };
  let shot = null, reading = false, paused = null, round = 0;
  const lastEye = new THREE.Vector3(NaN, 0, 0), eye = new THREE.Vector3(), way = new THREE.Vector3(), stats = { covered: 0, of: items.length };
  const settle = (item) => (item.covered || item.unseen ? hide(item) : show(item));
  const showAll = () => { seen?.reset(); for (const item of items) { item.covered = item.unseen = false; show(item); } stats.covered = 0; shot = null; round++; };

  function test() {
    camera.getWorldPosition(eye); camera.getWorldDirection(way);
    const moved = eye.distanceTo(shot.eye) + eye.distanceTo(lastEye) * 2, steady = way.dot(shot.way) > 0.9999995 && moved < 0.01;
    const slide = moved < 0.01 ? 0 : shot.focal * moved / 16;
    stats.covered = 0;
    for (const item of items) {
      if (item.loose) continue;
      refreshBox(item);
      item.covered = !item.wide && isCovered(item.box, shot, slide, steady);
      if (item.covered) stats.covered++;
      settle(item);
    }
  }

  const render = pipeline.render.bind(pipeline);
  pipeline.render = (world, cam, dt) => {
    tick++;
    cam.updateMatrixWorld(); cam.getWorldPosition(eye);
    if (!pipeline.hasPrev || !(eye.distanceToSquared(lastEye) < 4)) showAll(); // a cut
    else if (shot?.fresh) { test(); shot.fresh = false; }
    lastEye.copy(eye);
    if (seen) {
      clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      seen.begin(eye, cam.getWorldDirection(way), (item, wanted) => { item.unseen = !wanted; settle(item); });
      stats.unseen = seen.hidden;
    }
    render(world, cam, dt);
    seen?.end();
    if (reading) return;
    // Shrink the depth of this frame and ask for it; it arrives a few frames later.
    const { x, y } = pipeline.size, w4 = Math.ceil(x / 4), h4 = Math.ceil(y / 4), w = Math.ceil(w4 / 4), h = Math.ceil(h4 / 4);
    if (quarter.width !== w4 || quarter.height !== h4) { quarter.setSize(w4, h4); small.setSize(w, h); }
    const u = material.uniforms;
    u.tDepth.value = pipeline.uDepth.value; u.uLens.value.set(cam.near, cam.far, 1);
    pipeline._blit(material, quarter);
    u.tDepth.value = quarter.texture; u.uLens.value.z = 0;
    pipeline._blit(material, small);
    renderer.setRenderTarget(null);
    const pixels = new Float32Array(w * h * 4), asked = round;
    const next = { w, h, px: x, py: y, view: new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), eye: eye.clone(), way: cam.getWorldDirection(new THREE.Vector3()), focal: y / 2 / Math.tan(cam.fov * Math.PI / 360), fresh: true };
    reading = true;
    renderer.readRenderTargetPixelsAsync(small, 0, 0, w, h, pixels).then(() => {
      reading = false;
      if (asked !== round) return; // taken before a cut
      next.far = new Float32Array(w * h);
      for (let i = 0; i < next.far.length; i++) next.far[i] = pixels[i * 4];
      shot = next;
    }, () => { reading = false; });
  };
  const api = {
    stats, items, seen,
    /** Reflections look from elsewhere: put everything back while one is drawn. */
    pause() { if (paused) return; paused = items.filter((i) => i.mask); for (const item of paused) { show(item); } },
    resume() { if (!paused) return; for (const item of paused) hide(item); paused = null; },
    showAll,
  };
  scene.userData.occlusion = api;
  return api;
}
