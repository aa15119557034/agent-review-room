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

// X-51 Batch 5c: Harbour quay midground props along Larkhaven waterfront (Ref #1).
// All props are grounded on terrain.heightAt(x, z) and keep the central walkway open.
export function addHarbourQuayProps(town, terrain) {
  const port = town.towns.find(t => t.id === 'larkhaven');
  if (!port) return;
  const gb = new GB(), wood = { uuid: 'quay-props-5c', vertexColors: true };
  const gh = (x, z) => terrain.heightAt(x, z);
  // Town.heightAt reads axis-aligned solid grids. Use one constant-height
  // slab per footprint, leaving the span under the bunting open.
  function solid(x, y, z, width, depth, height) {
    const cell = .02, nx = Math.round(width / cell), nz = Math.round(depth / cell);
    town.solids.push({
      x0: x - width / 2, x1: x + width / 2, z0: z - depth / 2, z1: z + depth / 2,
      y0: y, cell, nx, nz, step: .01, grid: new Uint16Array(nx * nz).fill(Math.round(height * 100)),
    });
  }
  const uv = { world: 1 / 256 };

  const darkMetal = '#344152', steel = '#6b7a8c', timber = '#7b553b', timberLight = '#a87b56';
  const warnYel = '#f0be3c', warnBlk = '#252d3a', signWhite = '#f2ede0', signRed = '#c94538', signBlue = '#2c5d8a';
  const binBlue = '#366894', binGreen = '#437c5a', crateCol = '#9b6c45';
  const flagCols = ['#2e5e8c', '#f0be3c', '#d45142', '#f3ede0'];

  // 1) Waterfront warning sign near the sea railing (x = -34.2, z = 1124.8), clear of the crab pots
  {
    const x = -34.2, z = 1124.8, y = gh(x, z);
    solid(x, y, z, .28, .92, 1.6);
    const F = Frame.at(gb, x, y, z, -Math.PI / 2);
    // Concrete plinth + dual steel posts seated directly on pavement
    F.box(wood, '#8e9399', 0.92, 0.08, 0.28, 0, 0.04, 0, { uv });
    for (const sx of [-0.34, 0.34]) {
      F.box(wood, darkMetal, 0.06, 1.56, 0.06, sx, 0.82, 0, { uv });
    }
    // Sign frame + yellow/black hazard header + white body + red/blue warning bars
    F.box(wood, warnBlk, 0.90, 0.68, 0.06, 0, 1.24, 0, { uv });
    F.box(wood, signWhite, 0.80, 0.58, 0.075, 0, 1.24, 0, { uv });
    F.box(wood, warnYel, 0.80, 0.14, 0.082, 0, 1.46, 0, { uv });
    for (let s = -2; s <= 2; s++) {
      F.box(wood, warnBlk, 0.07, 0.14, 0.088, s * 0.15, 1.46, 0, { uv });
    }
    F.box(wood, signRed, 0.56, 0.10, 0.084, 0, 1.27, 0, { uv });
    F.box(wood, signBlue, 0.62, 0.08, 0.084, 0, 1.11, 0, { uv });
  }

  // 2) Dual-compartment harbour recycle / trash bin by the railing (x = -32.6, z = 1124.8), clear of the crab pots
  {
    const x = -32.6, z = 1124.8, y = gh(x, z);
    solid(x, y, z, .96, .46, .89);
    const F = Frame.at(gb, x, y, z, Math.PI);
    // Base frame seated on paving
    F.box(wood, darkMetal, 0.96, 0.08, 0.46, 0, 0.04, 0, { uv });
    // Left (blue) and right (green) bins with dark recessed slots & sloped hoods
    for (const [sx, col] of [[-0.23, binBlue], [0.23, binGreen]]) {
      F.box(wood, col, 0.44, 0.72, 0.42, sx, 0.44, 0, { uv });
      F.box(wood, steel, 0.46, 0.09, 0.44, sx, 0.84, 0, { uv });
      F.box(wood, signWhite, 0.28, 0.14, 0.02, sx, 0.48, 0.215, { uv });
      F.box(wood, warnBlk, 0.28, 0.11, 0.04, sx, 0.72, 0.205, { uv });
    }
  }

  // 3) Wooden waterfront picnic / work long table + two benches on left quay edge (x = -33.2, z = 1119.3)
  {
    const x = -33.2, z = 1119.3, y = gh(x, z);
    solid(x, y, z, 2.38, 1.96, 1.12);
    const F = Frame.at(gb, x, y, z, 0.06);
    // Table legs (grounded at y = 0) + crossbar + slatted tabletop
    for (const sx of [-0.95, 0.95]) {
      for (const sz of [-0.34, 0.34]) {
        F.box(wood, darkMetal, 0.08, 0.74, 0.08, sx, 0.37, sz, { uv });
      }
      F.box(wood, darkMetal, 0.06, 0.06, 0.74, sx, 0.18, 0, { uv });
    }
    F.box(wood, timber, 2.25, 0.08, 0.86, 0, 0.76, 0, { uv });
    F.box(wood, timberLight, 2.27, 0.025, 0.22, 0, 0.805, -0.26, { uv });
    F.box(wood, timberLight, 2.27, 0.025, 0.22, 0, 0.805, 0.0, { uv });
    F.box(wood, timberLight, 2.27, 0.025, 0.22, 0, 0.805, 0.26, { uv });
    // Two benches flanking the long table
    for (const bz of [-0.74, 0.74]) {
      for (const sx of [-0.82, 0.82]) {
        F.box(wood, darkMetal, 0.07, 0.42, 0.28, sx, 0.21, bz, { uv });
      }
      F.box(wood, timberLight, 2.05, 0.06, 0.34, 0, 0.44, bz, { uv });
    }
    // Small crate & bucket resting on the tabletop for harbour life
    F.box(wood, crateCol, 0.46, 0.26, 0.34, -0.58, 0.93, -0.08, { uv });
    F.box(wood, '#e08b36', 0.36, 0.10, 0.24, -0.58, 1.07, -0.08, { uv });
    F.cyl(wood, binBlue, 0.12, 0.24, 0.62, 0.92, 0.10, { seg: 8, rTop: 0.14 });
  }

  // 4) Vertical harbour pennant banner pole beside the table (x = -36.5, z = 1118.9)
  {
    const x = -36.5, z = 1118.9, y = gh(x, z);
    solid(x, y, z, .54, .54, 3.26);
    const F = Frame.at(gb, x, y, z, -0.22);
    // Heavy stone base + tall pole + top arm + two-tone banner
    F.box(wood, '#7e8690', 0.44, 0.20, 0.44, 0, 0.10, 0, { uv });
    F.cyl(wood, steel, 0.035, 3.15, 0, 1.68, 0, { seg: 6 });
    F.box(wood, steel, 0.74, 0.035, 0.035, 0.36, 3.16, 0, { uv });
    F.box(wood, signBlue, 0.66, 1.75, 0.024, 0.37, 2.24, 0, { uv });
    F.box(wood, signWhite, 0.46, 1.40, 0.030, 0.37, 2.24, 0, { uv });
    F.box(wood, signRed, 0.30, 0.24, 0.034, 0.37, 2.68, 0, { uv });
    F.box(wood, signBlue, 0.22, 0.72, 0.034, 0.37, 2.12, 0, { uv });
  }

  // 5) Waterfront bunting / pennant string stretched between two poles along the railing
  {
    const x0 = -31.2, z0 = 1124.6, y0 = gh(x0, z0);
    const x1 = -26.2, z1 = 1124.8, y1 = gh(x1, z1);
    for (const [px, pz, py] of [[x0, z0, y0], [x1, z1, y1]]) {
      solid(px, py, pz, .34, .34, 3.1);
      const F = Frame.at(gb, px, py, pz, 0);
      F.box(wood, '#7e8690', 0.34, 0.16, 0.34, 0, 0.08, 0, { uv });
      F.cyl(wood, timber, 0.045, 2.95, 0, 1.54, 0, { seg: 6 });
      F.box(wood, warnYel, 0.12, 0.12, 0.12, 0, 3.04, 0, { uv });
    }
    const W = Frame.at(gb, 0, 0, 0, 0);
    const steps = 9;
    let prev = [x0, y0 + 2.92, z0];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sag = Math.sin(t * Math.PI) * 0.36;
      const cur = [
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t + 2.92 - sag,
        z0 + (z1 - z0) * t,
      ];
      W.beam(wood, darkMetal, prev, cur, 0.018, 0.018);
      if (i < steps) {
        // Hanging colourful harbour pennant
        const fc = flagCols[i % flagCols.length];
        W.box(wood, fc, 0.32, 0.34, 0.022, cur[0], cur[1] - 0.19, cur[2], { uv });
      }
      prev = cur;
    }
  }

  mountFacade(town, port, gb, 'port-quay-props-5c', 3);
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
