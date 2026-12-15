import * as THREE from 'three';
import { addCairnwickFacades } from './cairnwick-facades.js';
import { GB, Frame } from '../upstream/sakuragaoka/src/world/houses/gb.js';

// Surveyed unobstructed plaster returns in the pinned Larkhaven meshes.
// Each span is relative to the model's front-centre pivot. Signed distance
// across the frontage selects the side, then distance back along that wall.
const RETURNS = {
  l_narrow_e: [2.4, 7.7, '#387b79'],
  k_cottage_b: [-2.6, 7.1, '#915346'],
  k_bathhouse: [-3.8, 8.56, '#395d76'],
  l_corner_c: [3.24, 7.5, '#796d42'],
  l_corner_a: [3.45, 7.7, '#4a7175'],
};

export function addHarbourFacades(town) {
  const port = town.towns.find(t => t.id === 'larkhaven');
  const gb = new GB(), wood = { uuid: 'timber', vertexColors: true };
  const frame = '#614337', ivory = '#ffe0af';
  for (const { id, town: district, yaw, pos } of town.buildings) {
    if (district !== port.id || !RETURNS[id]) continue;
    const [edge, depth, paint] = RETURNS[id], sign = Math.sign(edge);
    const B = Frame.at(gb, ...pos, -THREE.MathUtils.degToRad(yaw));
    const W = B.sub(-edge, 0, depth / 2, -sign * Math.PI / 2);
    const board = (w, h, d, x, y, z, col, angle = 0) =>
      W.box(wood, col, w, h, d, x, y, z, { uv: { world: 1 / 256 }, rx: angle });
    const span = depth - 0.56;
    board(span, 0.15, 0.16, 0, 3.06, 0.039, frame);
    board(span, 0.045, 0.18, 0, 3.144, 0.04, '#ba8861');
    for (const s of [-1, 1]) {
      const x = s * (span / 2 - 0.13);
      board(0.135, 2.64, 0.18, x, 1.71, 0.045, frame);
      W.beam(wood, frame, [x, 2.14, 0.06], [x - s * 0.73, 3.05, 0.06], 0.1, 0.12);
    }
    // The projecting hoods and sill brackets cast into the town's baked shadow.
    for (const offset of [-1, 1]) {
      const x = offset * (depth * 0.209), h = 1.73;
      board(1.31, 1.46, 0.135, x, h, 0.05, frame);
      board(1.15, 1.31, 0.03, x, h, 0.125, '#344357');
      for (const side of [-1, 1]) {
        const sx = x + side * 0.91;
        board(0.52, 1.42, 0.11, sx, h, 0.055, paint);
        for (const dy of [-0.51, 0.51]) board(0.54, 0.068, 0.06, sx, h + dy, 0.134, frame);
        for (let i = -2; i <= 2; ++i) board(0.48, 0.1, 0.05, sx, h + i * 0.173, 0.13, paint, 0.28);
        board(0.072, 1.36, 0.066, x + side * 0.54, h, 0.15, ivory);
        board(0.095, 0.23, 0.29, x + side * 0.45, 0.81, 0.1, frame);
        W.beam(wood, frame, [x + side * 0.68, 2.23, 0.04], [x + side * 0.68, 2.56, 0.45], 0.066, 0.074);
      }
      board(0.052, 1.36, 0.05, x, h, 0.157, ivory);
      for (const dy of [-0.62, 0.15, 0.62]) board(1.14, 0.054, 0.063, x, h + dy, 0.158, ivory);
      board(1.55, 0.105, 0.42, x, 0.96, 0.15, '#ad7958');
      board(1.81, 0.092, 0.67, x, 2.635, 0.24, paint, 0.27);
      board(1.85, 0.083, 0.065, x, 2.55, 0.56, frame);
      if (offset === sign) {
        board(1.21, 0.22, 0.22, x, 1.13, 0.247, '#9b5637');
        board(1.24, 0.047, 0.24, x, 1.238, 0.25, '#d39463');
        for (let i = 0; i < 9; i++) {
          const a = x + 0.128 * (i - 4), y = 1.3 + 0.062 * Math.sin(i * 2);
          W.cyl(wood, i % 2 ? '#73934a' : '#4b7438', 0.103, 0.16, a, y, 0.28, { seg: 5, rTop: 0.072 });
          W.cyl(wood, i % 3 ? '#ffb8a5' : '#ffe291', 0.049, 0.063, a, y + 0.089, 0.3, { seg: 5, rz: i });
        }
      }
    }
  }
  // Feed the town's timber texture and lighting with the same packed attributes
  // as its Blender chunks. This mesh is already world-space and never rotates.
  mountFacade(town, port, gb, 'port-shutters', 3);
  addCairnwickFacades(town, mountFacade);
}

function mountFacade(town, district, gb, name, layer) {
  const [{ p, c, n, u, i }] = gb.bins.values();
  const count = p.length / 3, tint = new Uint8Array(count * 4);
  for (let k = 0; k < count; k++) {
    for (let j = 0; j < 3; j++) tint[k * 4 + j] = Math.round(255 * c[k * 3 + j] ** (1 / 2.2));
    tint[k * 4 + 3] = 255;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(u, 2));
  g.setAttribute('aCol', new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute('aMw', new THREE.Uint8BufferAttribute(new Uint8Array(count).fill(layer), 1));
  g.setAttribute('aAo', new THREE.Float32BufferAttribute(new Float32Array(count).fill(0.88), 1));
  g.setIndex(i);
  const mesh = new THREE.Mesh(g, town.material);
  mesh.name = name;
  mesh.renderOrder = 290;
  district.group.add(mesh);
  district.casters.push(mesh);
  town.tris += gb.tris;
}
