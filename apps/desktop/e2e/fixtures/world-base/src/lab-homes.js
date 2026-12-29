import * as THREE from 'three';

// 实验区住宅的夜灯：窗里的房间贴图白天是画上去的暗室，入夜后约一半的窗亮起来。
// 每扇窗在房间贴图前 6 毫米叠一片同图的加光面，全部合成一个网格；白天不画。`?homes=old` 关掉。

const LAMPS = [[1, 0.72, 0.42], [1, 0.8, 0.55], [1, 0.66, 0.36], [0.86, 0.92, 1]]; // warm bulbs, one in ten or so is a white tube

/** Called by houses/house.js for every window that is not shuttered. */
export const createHomePanes = () => {
  const list = [];
  return { list, add: (frame, u, y, w, h, z, rect, dim) => list.push({ frame, u, y, w, h, z, rect, dim }) };
};

export function createHomeLights({ station, hour }) {
  const { root, ctx } = station, { list } = ctx.services.homePanes, atlas = ctx.services.houses.buildContext.M.atlas.map, rng = ctx.rng('lab-homes');
  const out = { position: [], uv: [], color: [], index: [] };
  let lit = 0;
  for (const { frame, u, y, w, h, z, rect, dim } of list) {
    const on = rng() < 0.55, pick = rng(), level = (0.6 + 0.5 * rng()) * dim;
    if (!on) continue;
    const lamp = LAMPS[pick < 0.4 ? 0 : pick < 0.7 ? 1 : pick < 0.9 ? 2 : 3], first = out.position.length / 3;
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = frame.w(u + (s - 0.5) * w, y + (t - 0.5) * h, z + 0.011);
      out.position.push(p.x, p.y, p.z);
      out.uv.push(rect[0] + (rect[2] - rect[0]) * s, rect[1] + (rect[3] - rect[1]) * t);
      // Brighter near the ceiling lamp than at the floor.
      out.color.push(...lamp.map((c) => c * level * (t ? 1.12 : 0.72)));
    }
    out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    lit++;
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['uv', 2], ['color', 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(out[name], size));
  geometry.setIndex(out.index);
  const material = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, name: 'home-lights' });
  // The room pictures are dark paintings: lift them, so that a lamp seems to fill the room.
  material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= texture2D( map, vMapUv ).rgb * 0.85 + 0.2;'); };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'lab-home-lights'; mesh.renderOrder = 1; mesh.userData.noDecal = true;
  ctx.noOutline(mesh);
  root.add(mesh);
  const update = (h) => {
    const night = Math.min(1, Math.max(0, h > 12 ? (h - 17) / 1.6 : (6.2 - h) / 1.2));
    mesh.visible = night > 0;
    material.color.setScalar(1.5 * night);
  };
  update(hour);
  return { windows: list.length, lit, update };
}
