import * as THREE from 'three';
const W = worldBase;
export const describe = (o) => `${o.name || '?'}<${o.parent?.name || ''}<${o.parent?.parent?.name || ''}`;
export function setCam(name) { W.setView(name); W.vegetation?.update?.(W.camera); W.camera.updateMatrixWorld(); }
const vs = `#include <common>
varying vec2 vUv; uniform mat3 uvT;
void main(){ vUv=(uvT*vec3(uv,1.0)).xy; vec4 p=vec4(position,1.0);
#ifdef USE_INSTANCING
 p=instanceMatrix*p;
#endif
 gl_Position=projectionMatrix*modelViewMatrix*p; }`;
const fs = `uniform vec3 id; uniform sampler2D map; uniform float cut; varying vec2 vUv;
void main(){ if(cut>0.0 && texture2D(map,vUv).a<cut) discard; gl_FragColor=vec4(id,1.0); }`;
export function visibility(views = ['lab-wagashi', 'lab-wagashi-near', 'lab-shops']) {
  const R = W.renderer, S = W.scene, counts = new Map(), list = [];
  S.traverseVisible((o) => { if (o.isMesh) list.push(o); });
  const saved = list.map((o) => [o.material, o.visible, o.onBeforeRender]);
  const hidden = [];
  S.traverseVisible((o) => { if (o.isPoints || o.isLine || o.isSprite) hidden.push(o); });
  hidden.forEach((o) => (o.visible = false));
  const skip = new Set([W.island.sky.mesh, W.island.water.mesh, W.island.river.mesh, W.island.river.fallMesh]);
  list.forEach((o, i) => {
    const m = [].concat(o.material)[0];
    if (skip.has(o) || !m.visible || m.transparent || m.colorWrite === false || m.blending === 2 || m.uniforms?.uTint) { o.material = new THREE.MeshBasicMaterial({ visible: false }); return; }
    // terrain displaces vertices in its own shader: keep it, but flat
    if (m.isShaderMaterial && o.geometry.attributes.aNode) {
      const c = m.clone(); c.uniforms = m.uniforms; const n = i + 1;
      c.fragmentShader = `void main(){gl_FragColor=vec4(${(n & 255)}./255.,${(n >> 8) & 255}./255.,0.,1.);}`;
      c.vertexShader = m.vertexShader; o.material = c; return;
    }
    const n = i + 1, t = m.map, cut = m.alphaTest > 0 && t ? m.alphaTest : 0;
    if (t && t.matrixAutoUpdate) t.updateMatrix();
    o.material = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, side: m.side,
      uniforms: { id: { value: new THREE.Vector3((n & 255) / 255, ((n >> 8) & 255) / 255, 0) }, map: { value: cut ? t : null }, cut: { value: cut }, uvT: { value: cut ? t.matrix : new THREE.Matrix3() } } });
    o.onBeforeRender = () => {};
  });
  const rt = new THREE.WebGLRenderTarget(1600, 900), buf = new Uint8Array(1600 * 900 * 4);
  const before = S.onBeforeRender, bg = S.background, col = new THREE.Color();
  R.getClearColor(col); const alpha = R.getClearAlpha(), prevRT = R.getRenderTarget(), auto = R.shadowMap.autoUpdate, need = R.shadowMap.needsUpdate;
  S.onBeforeRender = () => {}; S.background = null; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false;
  const per = {};
  for (const v of views) {
    setCam(v); R.setRenderTarget(rt); R.setClearColor(0, 1); R.clear(); R.render(S, W.camera);
    R.readRenderTargetPixels(rt, 0, 0, 1600, 900, buf);
    const c = new Map();
    for (let k = 0; k < buf.length; k += 4) { const n = buf[k] + 256 * buf[k + 1]; if (n) c.set(n, (c.get(n) || 0) + 1); }
    per[v] = c;
    for (const [n, k] of c) counts.set(list[n - 1], Math.max(counts.get(list[n - 1]) || 0, k));
  }
  list.forEach((o, i) => { [o.material, o.visible, o.onBeforeRender] = saved[i]; });
  hidden.forEach((o) => (o.visible = true));
  S.onBeforeRender = before; S.background = bg; R.setClearColor(col, alpha); R.setRenderTarget(prevRT); R.shadowMap.autoUpdate = auto; R.shadowMap.needsUpdate = need;
  rt.dispose();
  return counts;
}
