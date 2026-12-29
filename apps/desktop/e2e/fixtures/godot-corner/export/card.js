// 远山画片：三个时刻各拍一张。透明通道存的是描边遮罩，所以用底色分辨有没有东西，再自己写透明度。
import * as THREE from 'three';
import { setCam } from '/__x/vis.js';
const W = worldBase, R = W.renderer, S = W.scene, w = 3200, h = 1800;
export async function cards() {
  const out = [];
  const all = []; S.traverse((o) => { if (o.isMesh) all.push(o); });
  const keep = new Set(all.filter((o) => (o.material.isShaderMaterial && o.geometry.attributes.aNode) || o.name === 'env-ring'));
  for (const hour of [14, 17.3, 21]) {
    W.lab.setHour(hour); W.lab.settle(); setCam('lab-shops'); W.camera.updateMatrixWorld();
    const hidden = [];
    S.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !keep.has(o)) hidden.push(o); });
    hidden.forEach((o) => (o.visible = false));
    const before = S.onBeforeRender, bg = S.background, auto = R.shadowMap.autoUpdate;
    S.onBeforeRender = () => {}; S.background = null; R.shadowMap.autoUpdate = false;
    const shots = [];
    for (const key of [0x000000, 0xffffff]) {
      const rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
      R.setRenderTarget(rt); R.setClearColor(key, 1); R.clear(); R.render(S, W.camera);
      const buf = new Uint8Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, buf); shots.push(buf); rt.dispose();
    }
    R.setRenderTarget(null); hidden.forEach((o) => (o.visible = true));
    S.onBeforeRender = before; S.background = bg; R.shadowMap.autoUpdate = auto;
    const [a, b] = shots, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h); let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((h - 1 - y) * w + x) * 4, j = (y * w + x) * 4;
      const same = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 6;
      if (same) { img.data[j] = a[i]; img.data[j + 1] = a[i + 1]; img.data[j + 2] = a[i + 2]; img.data[j + 3] = 255; n++; }
    }
    g.putImageData(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await fetch(`/__save?name=far-card-${hour}.png`, { method: 'POST', body: blob });
    out.push([hour, n / (w * h)]);
  }
  return out;
}
