import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas, lathe } from './shop-kit.js';

// 实验区（?lab=1）路边的小物件：老式圆筒邮筒和立式消防栓，换掉棱角很粗的旧模型。`?small=old` 保留原来的。

const at = (geometry, x = 0, y = 0, z = 0) => geometry.translate(x, y, z);
/** Merge pieces; they must agree on the index, so all lose it. */
const join = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }));

function postbox(toon) {
  const red = toon({ color: 0xd8322a }), dark = toon({ color: 0x34363c }), black = toon({ color: 0x17181b });
  const body = join([
    lathe([[0.235, 0.1], [0.235, 0.15], [0.212, 0.17], [0.205, 0.2], [0.205, 0.98], [0.212, 1.0], [0.226, 1.005], [0.226, 1.03], [0.212, 1.04], [0.206, 1.05], [0.206, 1.17],
      [0.232, 1.18], [0.262, 1.195], [0.266, 1.21], [0.262, 1.225], [0.236, 1.245], [0.19, 1.275], [0.12, 1.3], [0.045, 1.313], [0.03, 1.33], [0.02, 1.345], [0, 1.35]], 40),
    // Hood over the slot, the door's rim and its hinges.
    at(new THREE.CylinderGeometry(0.228, 0.228, 0.022, 24, 1, false, -0.55, 1.1), 0, 1.135, 0.006),
    at(new THREE.BoxGeometry(0.03, 0.05, 0.02), -0.12, 0.72, 0.172), at(new THREE.BoxGeometry(0.03, 0.05, 0.02), -0.12, 0.4, 0.172),
  ]);
  const foot = lathe([[0.25, 0], [0.25, 0.085], [0.238, 0.1], [0, 0.1]], 40);
  const slot = new THREE.CylinderGeometry(0.2075, 0.2075, 0.034, 20, 1, true, -0.42, 0.84).translate(0, 1.1, 0);
  const lines = join([0.28, 0.86].map((y) => new THREE.CylinderGeometry(0.2068, 0.2068, 0.008, 20, 1, true, -0.62, 1.24).translate(0, y, 0))
    .concat([-0.62, 0.62].map((a) => new THREE.CylinderGeometry(0.2068, 0.2068, 0.58, 1, 1, true, a - 0.018, 0.036).translate(0, 0.57, 0)))
    .concat([at(new THREE.SphereGeometry(0.014, 12, 8), 0.1, 0.6, 0.183)]));
  const plate = canvas(256, 320, (g, w, h) => {
    g.fillStyle = '#fbf8ef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8261f'; g.textAlign = 'center';
    g.fillRect(74, 34, 108, 14); g.fillRect(58, 66, 140, 14); g.fillRect(121, 66, 14, 66); // 〒
    g.fillStyle = '#33363c'; g.font = '600 30px "Noto Sans CJK JP", "Noto Sans JP", sans-serif'; g.fillText('取集時刻', w / 2, 180);
    g.font = '500 24px "Noto Sans CJK JP", "Noto Sans JP", sans-serif';
    ['平日  9:30  15:10', '土曜  9:30  14:00', '休日  10:20'].forEach((t, i) => g.fillText(t, w / 2, 222 + i * 32));
    g.strokeStyle = '#c8261f'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
  });
  const label = new THREE.CylinderGeometry(0.2085, 0.2085, 0.2, 14, 1, true, -0.39, 0.78).translate(0, 0.74, 0);
  return [[body, red], [foot, dark], [slot, black], [lines, toon({ color: 0x8f1c18 })], [label, toon({ map: plate })]];
}

function hydrant(toon) {
  const red = toon({ color: 0xcf2f2a }), metal = toon({ color: 0xb9bec2 }), dark = toon({ color: 0x3a3c40 });
  const cap = (turn) => join([
    at(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 20), 0, 0.13, 0), at(new THREE.CylinderGeometry(0.066, 0.066, 0.02, 20), 0, 0.095, 0),
  ]).rotateX(Math.PI / 2).rotateY(turn).translate(0, 0.56, 0);
  const lid = (turn) => join([at(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 20), 0, 0.192, 0), at(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 6), 0, 0.222, 0)])
    .rotateX(Math.PI / 2).rotateY(turn).translate(0, 0.56, 0);
  const bolts = Array.from({ length: 8 }, (_, i) => at(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6), Math.cos(i * Math.PI / 4) * 0.125, 0.07, Math.sin(i * Math.PI / 4) * 0.125));
  return [
    [join([lathe([[0.15, 0.02], [0.15, 0.055], [0.098, 0.065], [0.09, 0.09], [0.086, 0.4], [0.1, 0.43], [0.106, 0.47], [0.106, 0.65], [0.116, 0.66], [0.116, 0.685], [0.1, 0.695], [0.094, 0.73], [0.07, 0.77], [0.03, 0.79], [0, 0.793]], 32), cap(0.7), cap(-0.7)]), red],
    [join([lid(0.7), lid(-0.7), ...bolts, at(new THREE.CylinderGeometry(0.024, 0.028, 0.05, 5), 0, 0.81, 0), at(new THREE.CylinderGeometry(0.0885, 0.0885, 0.05, 32, 1, true), 0, 0.3, 0)]), metal],
    [lathe([[0.19, 0], [0.19, 0.016], [0.17, 0.022], [0, 0.022]], 32), dark],
  ];
}

export function installSmallThings({ scene, station, props }) {
  if (!props) return null;
  const { gradientMap } = station.ctx.mat, toon = (options) => new THREE.MeshToonMaterial({ gradientMap, ...options });
  const origin = station.root.position, root = new THREE.Group(), stats = {};
  root.name = 'lab-small';
  scene.add(root);
  const gone = new THREE.Matrix4().makeScale(0, 0, 0), one = new THREE.Matrix4(), turn = new THREE.Quaternion(), place = new THREE.Vector3(), size = new THREE.Vector3();
  for (const [kind, make] of [['postbox', postbox], ['hydrant', hydrant]]) {
    const old = props.root.getObjectByName(`street-props-${kind}`);
    if (!old?.isInstancedMesh) continue;
    const spots = [];
    for (let i = 0; i < old.count; i++) {
      old.getMatrixAt(i, one);
      one.decompose(place, turn, size);
      if (Math.abs(place.x - origin.x) > 24 || place.z - origin.z < -24 || place.z - origin.z > 62) continue;
      spots.push(new THREE.Matrix4().compose(place, turn, size.set(1, 1, 1)));
      old.setMatrixAt(i, gone);
    }
    old.instanceMatrix.needsUpdate = true;
    for (const [geometry, material] of make(toon)) {
      const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
      spots.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.name = 'lab-small'; mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
      root.add(mesh);
    }
    stats[kind] = spots.length;
  }
  return stats;
}
