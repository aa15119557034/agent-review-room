// Which things outside the street region can be seen from walkable places: draws ids from many eye points.
import * as THREE from 'three';
const W = worldBase, S = W.scene, R = W.renderer;
export const REGION = { x0: -62, x1: 62, z0: -60, z1: 130 };   // station-local metres
export const isAdditive = (m) => m.blending === THREE.AdditiveBlending;
export function worldBox(o) {
  const g = o.geometry; let b;
  if (o.isInstancedMesh) { o.computeBoundingBox(); b = o.boundingBox; } else { if (!g.boundingBox) g.computeBoundingBox(); b = g.boundingBox; }
  return b.clone().applyMatrix4(o.matrixWorld);
}
export const inRegion = (b, O, pad = 0) => b.max.x - O.x > REGION.x0 - pad && b.min.x - O.x < REGION.x1 + pad && b.max.z - O.z > REGION.z0 - pad && b.min.z - O.z < REGION.z1 + pad;
const cx = (z) => z < 28 ? 0 : 7 * Math.pow((z - 28) / 100, 1.5);
export function eyes() {
  const e = []; for (let z = 0; z <= 128; z += 9) e.push([cx(z), z]);
  e.push([4, -10], [18, -14], [-6, -18], [-12, -33], [-12, -43], [-12, -57], [-40, -2], [-20, -2], [20, -2], [40, -2], [9, 26], [16, 26], [-52, -2], [52, -2], [6, -56], [-32, -56]);
  return e.map(([x, z]) => [x, W.station.physics.heightAt(x, z) + 1.75, z]);
}
export function farVisibility(log) {
  const O = W.station.root.position, list = [], hidden = [];
  S.traverseVisible((o) => { if (o.isMesh) list.push(o); else if (o.isPoints || o.isLine || o.isSprite) hidden.push(o); });
  const skip = new Set([W.island.sky.mesh]);
  const save = list.map((o) => [o.material, o.visible, o.onBeforeRender]);
  const vs = `varying vec2 vUv; varying float vI; uniform mat3 uvT;
void main(){ vUv=(uvT*vec3(uv,1.0)).xy; vec4 p=vec4(position,1.0); vI=0.0;
#ifdef USE_INSTANCING
 p=instanceMatrix*p; vI=float(gl_InstanceID);
#endif
 gl_Position=projectionMatrix*modelViewMatrix*p; }`;
  const enc = (n) => `void idOut(float n,float i){ float a=mod(n,256.0), b=floor(n/256.0)+mod(i,16.0)*16.0, c=mod(floor(i/16.0),256.0), d=floor(i/4096.0); gl_FragColor=vec4(a,b,c,d)/255.0; }`;
  const fs = `varying vec2 vUv; varying float vI; uniform float id,cut; uniform sampler2D map; ${enc()} void main(){ if(cut>0.0&&texture2D(map,vUv).a<cut)discard; idOut(id,floor(vI+0.5)); }`;
  if (list.length > 4095) throw new Error('too many meshes');
  const off = new THREE.MeshBasicMaterial({ visible: false });
  list.forEach((o, i) => {
    const m = [].concat(o.material)[0], n = i + 1;
    const far = !m.isShaderMaterial || !o.geometry.attributes.aNode ? (() => { try { return !inRegion(worldBox(o), O); } catch { return true; } })() : true;
    if (skip.has(o) || !m.visible || m.colorWrite === false || isAdditive(m) || (m.transparent && !far && !m.name.includes('blend')) || /snow|weather/.test(o.name)) { o.material = off; return; }
    if (m.isShaderMaterial) {
      const c = m.clone(); c.uniforms = m.uniforms; c.transparent = false; c.blending = THREE.NoBlending;
      c.fragmentShader = `${/precision/.test(m.fragmentShader) && m.isRawShaderMaterial ? 'precision highp float;' : ''} ${enc()} void main(){ idOut(${n}.0,0.0); }`;
      o.material = c; return;
    }
    const t = m.map, cut = m.alphaTest > 0 && t ? m.alphaTest : 0;
    if (t && t.matrixAutoUpdate) t.updateMatrix();
    o.material = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, side: m.side, blending: THREE.NoBlending, uniforms: { id: { value: n }, cut: { value: cut }, map: { value: cut ? t : null }, uvT: { value: cut ? t.matrix : new THREE.Matrix3() } } });
    o.onBeforeRender = () => {};
  });
  hidden.forEach((o) => (o.visible = false));
  const N = 800, rt = new THREE.WebGLRenderTarget(N, N, { colorSpace: THREE.NoColorSpace }), buf = new Uint8Array(N * N * 4), u32 = new Uint32Array(buf.buffer);
  const before = S.onBeforeRender, bg = S.background, col = new THREE.Color(), alpha = R.getClearAlpha(), prev = R.getRenderTarget(), auto = R.shadowMap.autoUpdate; R.getClearColor(col);
  S.onBeforeRender = () => {}; S.background = null; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false;
  const counts = new Map(), cam = W.camera.clone(); cam.fov = 90; cam.aspect = 1; cam.clearViewOffset?.(); cam.updateProjectionMatrix();
  const t0 = performance.now(); let k = 0;
  try {
    for (const [x, y, z] of eyes()) for (let f = 0; f < 4; f++) {
      cam.position.set(O.x + x, O.y + y, O.z + z); cam.rotation.set(0, f * Math.PI / 2, 0); cam.updateMatrixWorld();
      R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(S, cam); R.readRenderTargetPixels(rt, 0, 0, N, N, buf);
      const c = new Map(); let last = 0, run = 0;
      for (let q = 0; q < u32.length; q++) { const v = u32[q]; if (v === last) run++; else { if (last) c.set(last, (c.get(last) || 0) + run); last = v; run = 1; } } if (last) c.set(last, (c.get(last) || 0) + run);
      for (const [v, n] of c) counts.set(v, Math.max(counts.get(v) || 0, n)); k++;
      if (k % 20 === 0) console.log('farvis', k, Math.round((performance.now() - t0) / 1000) + 's');
    }
  } finally {
    list.forEach((o, i) => { [o.material, o.visible, o.onBeforeRender] = save[i]; }); hidden.forEach((o) => (o.visible = true));
    S.onBeforeRender = before; S.background = bg; R.setClearColor(col, alpha); R.setRenderTarget(prev); R.shadowMap.autoUpdate = auto; R.shadowMap.needsUpdate = true; rt.dispose();
  }
  const seen = new Map();   // mesh -> Map(instance -> px)
  for (const [v, n] of counts) { const a = v & 255, b = (v >> 8) & 255, c = (v >> 16) & 255, d = v >>> 24; const id = a + (b & 15) * 256, inst = (b >> 4) + c * 16 + d * 4096; const o = list[id - 1]; if (!o) continue; if (!seen.has(o)) seen.set(o, new Map()); seen.get(o).set(inst, n); }
  return seen;
}
