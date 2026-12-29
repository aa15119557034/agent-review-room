import * as THREE from 'three';
import { shareOut, spreadWanted } from './spread.js';

// 立方体反射贴图分摊到多帧拍：一次拍完六个面会让那一帧卡六七十毫秒。
// 贴图很小，拍的时候跳过在里面不到八个像素的东西和铺满全岛的草花、铁轨零件。`?shots=full` 不跳过，用来对比。

const FULL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shots') === 'full';
const COVER = /^(vegetation-|riverbank-|env-flora|rw-(clips|plates|stones))/;
// 任何距离都不画：草皮；店门口的小摆件（花、书、面碗，倒影里认不出）；新雪面（下面的地本来就刷白了）。远处的草木整片不画，远山和地形还在。
const NEVER = /sward|grass|^lab-snow$|^lab-shop$/, GREEN = /^vegetation-/, GREEN_REACH = 60; // metres
const SMALLEST = 8; // texels
/** Draws of one face, one per frame: opaque things shared out, then whatever is see-through. */
export const PARTS = typeof location !== 'undefined' && !spreadWanted() ? 1 : 3;
const sphere = new THREE.Sphere(), eye = new THREE.Vector3();

/** Hide what cannot be made out in a cube map of this size; returns the meshes to show again. */
function hideSmall(cube, scene) {
  const hidden = [];
  if (FULL) return hidden;
  const texel = Math.PI / 2 / cube.renderTarget.width;
  eye.setFromMatrixPosition(cube.matrixWorld);
  scene.traverseVisible((mesh) => {
    if (!mesh.isMesh || !mesh.frustumCulled || mesh.children.length) return; // the sky and other always-drawn layers stay
    const source = mesh.isInstancedMesh ? mesh : mesh.geometry;
    if (!source.boundingSphere) source.computeBoundingSphere();
    sphere.copy(source.boundingSphere).applyMatrix4(mesh.matrixWorld);
    const small = 2 * sphere.radius < SMALLEST * texel * sphere.center.distanceTo(eye);
    const far = GREEN.test(mesh.name) && sphere.center.distanceTo(eye) - sphere.radius > GREEN_REACH;
    if (small || far || NEVER.test(mesh.name) || (COVER.test(mesh.name) && sphere.radius > 60)) hidden.push(mesh);
  });
  for (const mesh of hidden) mesh.visible = false;
  return hidden;
}

const inView = new THREE.Frustum(), matrix = new THREE.Matrix4();
let plan = null; // the face being drawn in parts
/** Hide what belongs to another part. The sky and everything with children stays in part 0. */
function hideOthers(cube, scene, face, part, parts) {
  const hidden = [], seeThrough = (m) => (Array.isArray(m) ? m : [m]).some((x) => x.transparent);
  const camera = cube.children[face];
  if (part === 0) {
    camera.updateMatrixWorld();
    inView.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const solid = [], last = [];
    scene.traverseVisible((o) => {
      if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite) || o.children.length) return;
      if (seeThrough(o.material)) { last.push(o); return; }
      if (!o.isMesh || !o.frustumCulled || !inView.intersectsObject(o)) return;
      solid.push(o);
    });
    const bins = shareOut(solid, parts);
    bins[parts - 1].push(...last);
    plan = { cube, face, of: new Map(bins.flatMap((list, i) => list.map((o) => [o, i]))) };
  }
  if (plan?.cube !== cube || plan.face !== face) throw new Error('Reflection parts out of order');
  scene.traverseVisible((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite) || o.children.length) return;
    if ((plan.of.get(o) ?? 0) !== part) hidden.push(o);
  });
  for (const o of hidden) o.visible = false;
  return hidden;
}

const speck = new THREE.WebGLRenderTarget(1, 1), nowhere = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02);
/** A shadow map that is due has to be drawn with everything in place, before things are hidden for the reflection. */
function drawDueShadow(renderer, scene) {
  if (!renderer.shadowMap.needsUpdate && !renderer.shadowMap.autoUpdate) return;
  renderer.setRenderTarget(speck);
  renderer.render(scene, nowhere);
}

/** Draw one face of a THREE.CubeCamera, or one part of it. Mipmaps follow the last face, as in CubeCamera.update(). */
export function shootFace(cube, renderer, scene, face, part = 0, parts = 1) {
  if (cube.parent === null) cube.updateMatrixWorld();
  if (cube.coordinateSystem !== renderer.coordinateSystem) {
    cube.coordinateSystem = renderer.coordinateSystem;
    cube.updateCoordinateSystem();
  }
  const { renderTarget } = cube, { texture } = renderTarget;
  const before = renderer.getRenderTarget(), auto = texture.mipmapsAutoUpdate;
  texture.mipmapsAutoUpdate = auto && face === 5 && part === parts - 1;
  const { occlusion } = scene.userData;
  occlusion?.pause();
  if (part === 0) drawDueShadow(renderer, scene);
  const { shadowMap } = renderer, shadows = shadowMap.autoUpdate, due = shadowMap.needsUpdate;
  shadowMap.autoUpdate = shadowMap.needsUpdate = false;
  renderer.setRenderTarget(renderTarget, face);
  const hidden = hideSmall(cube, scene), clear = renderer.autoClear;
  if (parts > 1) hidden.push(...hideOthers(cube, scene, face, part, parts));
  if (part > 0) renderer.autoClear = false;
  renderer.render(scene, cube.children[face]);
  for (const mesh of hidden) mesh.visible = true;
  occlusion?.resume();
  renderer.autoClear = clear;
  shadowMap.autoUpdate = shadows; shadowMap.needsUpdate = due;
  texture.mipmapsAutoUpdate = auto;
  renderer.setRenderTarget(before);
}

/**
 * Runs shots one every EVERY steps. `groups` = { name: [shot, …] }; `start(name)` takes one group, `start()` all of them.
 * The first round is done at once, so nothing is ever shown empty.
 */
const EVERY = 6 / PARTS;
export function createShotQueue(groups) {
  const all = Object.values(groups).flat();
  let shots = all, next = all.length, first = true, again = false, wait = 0, drew = false;
  const queue = {
    /** The latest step drew a shot. */
    get drew() { return drew; },
    get idle() { return next >= shots.length; },
    /** Shots are waiting, or the latest step drew one (the last of a round leaves the queue idle in its own frame). */
    get busy() { return !queue.idle || drew; },
    /** The next step draws a shot: leave other heavy work for the frame after. */
    get due() { return !queue.idle && wait === 0; },
    /** Asking again half way lets the round finish, then starts another. */
    start(name) {
      const wanted = name && !first ? groups[name] : all;
      if (!queue.idle) { if (shots === all || wanted === all) again = all; else again = wanted; return; }
      if (!wanted.length) return;
      shots = wanted;
      next = 0;
      wait = 1; // the sky has already worked in this frame
      if (first) { first = false; queue.finish(); }
    },
    step() {
      drew = false;
      if (queue.idle) return;
      if (wait > 0) { wait--; return; }
      wait = EVERY - 1;
      shots[next++]();
      drew = true;
      if (queue.idle && again) { shots = again; again = false; next = 0; }
    },
    finish() { while (!queue.idle) queue.step(); },
  };
  return queue;
}
