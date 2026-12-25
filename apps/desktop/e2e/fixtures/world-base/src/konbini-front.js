import * as THREE from 'three';

// Lot space in shopsA/konbini.js. The three existing lamps stay exposed below
// the new soffit. The lower part of the atlas is a reusable millwork section.
const lamps = [0, 1, 2];
const soffit = (x, z) => [512 + (x - 1) * 260, 32 + (z + 2.6) * 260];
function paintTrim(g) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1024, 512);
  const panel = g.createLinearGradient(0, 18, 0, 346);
  for (const [at, color] of [[0, '#635c63'], [.15, '#c8ae91'], [.54, '#f1dab4'], [.86, '#d2b794'], [1, '#847065']]) {
    panel.addColorStop(at, color);
  }
  g.fillStyle = panel;
  g.fillRect(0, 0, 1024, 370);
  for (let i = -6; i <= 6; i++) {
    const x = 512 + (i + .5) * 260 / 3;
    g.fillStyle = '#836f63';
    g.fillRect(x - 2, 0, 3, 370);
    g.fillStyle = '#ffe6be';
    g.fillRect(x + 1, 0, 2, 370);
  }
  // Rear ventilation slots and folded seams in the canopy panels.
  for (let i = -5; i <= 5; i++) {
    const x = 512 + i * 260 / 3;
    for (let j = 0; j < 6; j++) {
      g.fillStyle = '#ffe5bd'; g.fillRect(x - 27, 62 + j * 6, 53, 3);
      g.fillStyle = '#786153'; g.fillRect(x - 27, 61 + j * 6, 53, 2);
    }
    g.fillStyle = '#a78671'; g.fillRect(x - 41, 293, 82, 3);
    g.fillStyle = '#ffe9c9'; g.fillRect(x - 41, 296, 82, 2);
  }
  for (const x of lamps) {
    const [u, v] = soffit(x, -1.98);
    const light = g.createRadialGradient(u, v, 19, u, v, 113);
    light.addColorStop(0, '#fffefa');
    light.addColorStop(.24, '#fff7d5');
    light.addColorStop(1, 'rgba(255,228,172,0)');
    g.fillStyle = light;
    g.fillRect(u - 114, v - 114, 228, 228);
  }
  // Folded return, gasket and highlight on the face of an aluminium extrusion.
  const rib = g.createLinearGradient(0, 400, 0, 496);
  for (const [t, color] of [[0, '#495165'], [.11, '#72798a'], [.14, '#eaeaf1'], [.2, '#ffffff'],
    [.27, '#c7ccd5'], [.76, '#e5e7ee'], [.8, '#fdfcfb'], [.86, '#a2aabd'], [.9, '#51596b'], [1, '#798092']]) {
    rib.addColorStop(t, color);
  }
  g.fillStyle = rib;
  g.fillRect(0, 384, 768, 128);
  // The long axis runs down each jamb and along the horizontal track.
  const sheen = g.createLinearGradient(224, 0, 544, 0);
  sheen.addColorStop(0, 'rgba(37,40,55,.23)');
  sheen.addColorStop(.16, 'rgba(255,248,231,.42)');
  sheen.addColorStop(.51, 'rgba(78,110,134,.18)');
  sheen.addColorStop(.8, 'rgba(255,246,220,.22)');
  sheen.addColorStop(1, 'rgba(48,41,45,.28)');
  g.fillStyle = sheen; g.fillRect(218, 420, 332, 53);
  for (const y of [425, 428, 460, 466, 469]) {
    g.fillStyle = y % 2 ? '#b0b8c4' : '#f6f5f0';
    g.fillRect(217, y, 334, 1.5);
  }
  for (const x of [237, 531]) {
    g.fillStyle = '#788594'; g.fillRect(x - 1, 441, 2, 15);
    g.fillStyle = '#f4f2e8'; g.fillRect(x - 1, 442, 1, 11);
  }
}

// Sweep folded profiles into one indexed mesh, retaining a crisp normal at
// each change of plane. UV coordinates here are pixels from the atlas top.
export function createKonbiniFront(ctx) {
  const positions = [], colors = [], uvs = [], indices = [];
  const color = new THREE.Color();
  function vertex([x, y, z], tint, [u, v] = [912, 448]) {
    color.set(tint);
    if (v < 370) color.multiplyScalar(1.48); // reflected light on the soffit
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    uvs.push(u / 1024, 1 - v / 512);
  }
  function quad(a, b, c, d, tint, milled = false) {
    const i = positions.length / 3;
    vertex(a, tint, milled ? [224, 496] : undefined);
    vertex(b, tint, milled ? [544, 496] : undefined);
    vertex(c, tint, milled ? [544, 400] : undefined);
    vertex(d, tint, milled ? [224, 400] : undefined);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const ink = '#38455b', silver = '#d1dce0', ice = '#f4fffa', jade = '#198d87', brass = '#ffcc65';
  // The new eave rolls continuously from one return to the other around
  // two 22 cm bends. Retain the original 3.4 m structural slab inside.
  const path = [[-.8, -2.7, -1, 0]];
  for (const s of [-1, 1]) for (let j = 0; j <= 8; j++) {
    const angle = (j + (s === -1 ? -8 : 0)) * Math.PI / 16;
    const nx = Math.sin(angle), nz = Math.cos(angle);
    path.push([1 + s * 1.58 + .22 * nx, -1.594 + .22 * nz, nx, nz]);
  }
  path.push([2.8, -2.7, 1, 0]);
  const profile = [
    [-.12, 2.695, ink], [-.12, 2.651, brass], [-.053, 2.651, ink],
    [-.032, 2.66, ink], [-.012, 2.682, brass], [-.005, 2.702, silver], [0, 2.711, jade],
    [0, 2.767, ice], [-.007, 2.785, silver], [-.013, 2.793, ink],
    [-.013, 2.806, ice], [-.003, 2.814, silver], [-.009, 2.831],
  ];
  const point = ([x, z, nx, nz], [r, y]) => [x + r * nx, y, z + r * nz];
  for (let j = 1; j < path.length; j++) {
    const a = path[j - 1], b = path[j];
    for (let k = 1; k < profile.length; k++) {
      const p = profile[k - 1], q = profile[k];
      quad(point(a, p), point(b, p), point(b, q), point(a, q), p[2]);
    }
    for (const top of [false, true]) {
      const p = top ? profile.at(-1) : profile[0], i = positions.length / 3;
      for (const [x, y, z] of [[1, p[1], -2.7], point(a, p), point(b, p)]) {
        vertex([x, y, z], top ? silver : '#ffffff', top ? undefined : soffit(x, z));
      }
      if (top) indices.push(i, i + 1, i + 2);
      else indices.push(i, i + 2, i + 1);
    }
  }
  // Reveal against the glazing and a short mounting channel for the sensor.
  quad([2.79, 2.695, -2.7], [-.79, 2.695, -2.7], [-.79, 2.831, -2.7], [2.79, 2.831, -2.7], ink);
  quad([.78, 2.645, -2.56], [1.22, 2.645, -2.56], [1.22, 2.695, -2.56], [.78, 2.695, -2.56], silver, true);
  quad([.78, 2.645, -2.7], [.78, 2.645, -2.56], [.78, 2.695, -2.56], [.78, 2.695, -2.7], ink);
  quad([1.22, 2.645, -2.56], [1.22, 2.645, -2.7], [1.22, 2.695, -2.7], [1.22, 2.695, -2.56], ink);
  quad([.78, 2.645, -2.7], [1.22, 2.645, -2.7], [1.22, 2.645, -2.56], [.78, 2.645, -2.56], ink);
  // Nested reflector cups with a dark reveal around the existing emissive cores.
  for (const x of lamps) {
    const cup = (angle, r, y) => [x + r * Math.cos(angle), y, -1.98 + r * Math.sin(angle)];
    for (let j = 0; j < 24; j++) {
      const a = j * Math.PI / 12, b = (j + 1) * Math.PI / 12;
      const rings = [[.069, 2.694, ice], [.088, 2.683, brass], [.098, 2.683, silver],
        [.105, 2.691, ink], [.116, 2.696]];
      for (let k = 1; k < rings.length; k++) {
        const p = rings[k - 1], q = rings[k];
        quad(cup(a, ...p), cup(a, ...q), cup(b, ...q), cup(b, ...p), p[2]);
      }
    }
  }

  // Front window caps and the deeper jambs of the sliding-door pocket.
  // Vertical profiles run left to right in the x,z section.
  for (const x of [-5.7, -3.83, -1.97, -.1, 2.1, 3.9, 5.7]) {
    const door = x === -.1 || x === 2.1;
    const w = door ? .068 : .048, front = door ? -2.553 : -2.614;
    const section = [[-w, -2.703, ink], [-w, front - .018, silver], [-w + .015, front, ice],
      [w - .015, front, silver], [w, front - .018, ink], [w, -2.703]];
    for (let k = 1; k < section.length; k++) {
      const [l, zl, tint] = section[k - 1], [r, zr] = section[k];
      const top = door ? 2.695 : 3.04;
      const a = [x + l, .30, zl], b = [x + r, .30, zr], c = [x + r, top, zr], d = [x + l, top, zl];
      quad(d, a, b, c, tint, k === 3);
    }
  }
  // Transom rail behind the sensor. Ends are buried in the jambs.
  const track = [[2.505, -2.674, ink], [2.505, -2.575, silver], [2.525, -2.566, ice],
    [2.585, -2.566, ink], [2.585, -2.648, ink], [2.58, -2.663]];
  for (let i = 1; i < track.length; i++) {
    const [y, z, tint] = track[i - 1], [h, d] = track[i];
    quad([-.05, y, z], [2.05, y, z], [2.05, h, d], [-.05, h, d], tint, i === 3);
  }

  // Return of the folded cladding into the side street. The vertical joints
  // are set into the original 30 cm wide corner piers, clear of the windows.
  for (const s of [-1, 1]) {
    const corner = [[5.76, -2.626], [5.76, -2.567], [5.795, -2.55], [5.81, -2.55],
      [5.81, -2.559], [5.83, -2.559], [5.83, -2.55]];
    for (let j = 0; j <= 8; j++) {
      const a = j * Math.PI / 16;
      corner.push([5.93 + .12 * Math.sin(a), -2.67 + .12 * Math.cos(a)]);
    }
    corner.push([6.05, -2.84], [5.99, -2.84]);
    if (s < 0) corner.reverse();
    for (let k = 1; k < corner.length; k++) {
      const [a, z] = corner[k - 1], [b, d] = corner[k];
      const band = (bottom, top, tint) => quad([s * a, bottom, z], [s * b, bottom, d], [s * b, top, d], [s * a, top, z], tint);
      band(.3, .51, ink);
      band(.51, .55, silver);
      band(.55, 3.125, Math.max(z, d) < -2.555 && a < 5.84 ? ink : '#e8e5d7');
      band(3.125, 3.2, ink);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const map = ctx.tex.draw(1024, 512, paintTrim, { key: 'w1-canopy', anisotropy: 8 });
  const material = new THREE.MeshToonMaterial({ map, gradientMap: ctx.mat.gradientMap, vertexColors: true });
  const front = new THREE.Mesh(geometry, material);
  front.name = 'w1-canopy-and-frames';
  front.receiveShadow = true;
  ctx.noOutline(front);
  return front;
}
