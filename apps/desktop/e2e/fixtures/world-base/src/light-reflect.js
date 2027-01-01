import * as THREE from 'three';
import { glassMaterial } from './street-reflections.js';
import { shootFace, PARTS } from './cube-shot.js';
import { ZONE } from './light-lab.js';

// 实验区的玻璃反射（只在 ?lab=1 时安装）。原来的橱窗和湿路面反射的是一张事先拍好的静态街景，
// 不随时间和灯变化。这里在街中间按当前时刻现拍一张立方体贴图换上去（改时间或天气时重拍，每帧拍一个面），
// 并让实验区里其余的玻璃（原来只有天空渐变）也用同一张。`?glass=0` 保持原样，用来对比。

export function createLiveReflections({ renderer, scene, station, hidden = [] }) {
  if (new URLSearchParams(location.search).get('glass') === '0') return null;
  const reflections = station.streetReflections, uniforms = reflections.uniforms;
  const baked = uniforms.uStreetEnvironment.value;
  // Two maps: one is shown while the other is being drawn over many frames.
  const make = () => new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  let target = make(), shown = make(), complete = false;
  const camera = new THREE.CubeCamera(0.1, 4000, target);
  camera.position.copy(uniforms.uStreetOrigin.value).applyMatrix4(station.root.matrixWorld);

  // The other panes in the zone: same glass, so they reflect the street too.
  const centre = new THREE.Vector3(), clones = new Map();
  let panes = 0;
  station.root.updateMatrixWorld(true);
  scene.traverse((mesh) => {
    const m = mesh.material;
    if (!mesh.isMesh || mesh.isInstancedMesh || m?.uniforms?.uStreaks?.value !== 1 || m.uniforms.uFrost.value) return;
    if (m.name === 'station-street-window') return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox.getCenter(centre).applyMatrix4(mesh.matrixWorld).sub(station.root.position);
    if (centre.x < ZONE.min[0] || centre.x > ZONE.max[0] || centre.z < ZONE.min[2] || centre.z > ZONE.max[2] || centre.y > 6) return;
    if (!clones.has(m)) clones.set(m, glassMaterial(m, uniforms));
    mesh.material = clones.get(m);
    panes++;
  });

  return {
    panes,
    /** One of the six faces, or a part of it. The windows change over once all six are done. */
    capture(face, part = 0) {
      // Windows and the wet road sample this map: give them the baked one while it is being drawn.
      uniforms.uStreetEnvironment.value = baked;
      uniforms.uStreetScale.value = 2;
      const off = hidden.filter((o) => o.visible);
      for (const o of off) o.visible = false;
      camera.renderTarget = target;
      shootFace(camera, renderer, scene, face, part, PARTS);
      for (const o of off) o.visible = true;
      if (face === 5 && part === PARTS - 1) { [target, shown] = [shown, target]; complete = true; }
      if (!complete) return;
      uniforms.uStreetEnvironment.value = shown.texture;
      uniforms.uStreetScale.value = 1;
    },
  };
}
