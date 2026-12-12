// Run from the fixture with Node 24 after scripts/prepare.cjs. No renderer or external packages.
const fs = require('node:fs');
const path = require('node:path');
const { deflateSync, crc32 } = require('node:zlib');
const THREE = require('../../../upstream/petalwake/vendor/three/build/three.module.js');
const commit = require('../../../sources.json').petalwake.commit;
const assets = path.resolve(__dirname, '../../../.local/petalwake-' + commit + '/assets/terrain');
const { world, cell, n, hMin, hMax } = require(path.join(assets, 'meta.json'));
const bytes = fs.readFileSync(path.join(assets, 'height.u16'));
if (bytes.length !== 2 * n * n) throw Error('Wrong terrain size');
const heights = new Uint16Array(bytes.buffer, bytes.byteOffset, n * n);
function height(x, z) {
  x = (x + world / 2) / cell - 0.5;
  z = (z + world / 2) / cell - 0.5;
  const i = Math.floor(x) + Math.floor(z) * n;
  const row = j => lerp(heights[j], heights[j + 1], x % 1);
  return hMin + (hMax - hMin) * lerp(row(i), row(i + n), z % 1) / 65535;
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = x => Math.min(1, Math.max(0, x));
const cubic = x => x * x * (3 - 2 * x);
const ramp = (a, b, x) => cubic(clamp((x - a) / (b - a)));
function hash(x, y) {
  let k = Math.imul(x, 134775813) ^ Math.imul(y, 374761393);
  k = Math.imul(k ^ k >>> 13, 1274126177);
  return ((k ^ k >>> 16) >>> 0) / 4294967296;
}
function noise(x, y) {
  const a = Math.floor(x), b = Math.floor(y), t = cubic(x - a);
  return lerp(lerp(hash(a, b), hash(a + 1, b), t), lerp(hash(a, b + 1), hash(a + 1, b + 1), t), cubic(y - b));
}

// Probe upstream from a point 19 m into the plunge pool, along the measured outlet axis.
const ox = -214.01296, oz = -492.52383, dx = -0.75586469, dz = -0.65472786;
const cx = ox + 19 * dx, cz = oz + 19 * dz;
// Beyond each shoulder, move the probe downstream in cross sections.
// This keeps the inside bend from cutting through a second, higher ridge.
const extension = 74, cols = 263, rows = 112, stride = cols + 1, count = stride * (rows + 1);
const azimuth = i => -117 + 218 * (i + 16 - extension) / 168;
const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2);
const idx = [], shade = new Float32Array(count), colors = new Uint8Array(count * 4);
const side = angle => {
  const t = Math.max(-90, Math.min(angle, 90)) * Math.PI / 180;
  const along = Math.max(0, Math.abs(angle) - 90) * 0.94;
  const bend = 24 * ramp(32, 85, along);
  return [cx + dx * along - dz * bend, cz + dz * along + dx * bend,
    -dz * Math.sin(t) - dx * Math.cos(t), dx * Math.sin(t) - dz * Math.cos(t)];
};
// Azimuth, top elevation, half span in degrees, run below the cap and outward reach.
// Each ridge rises from a broad base. Tilt its crest independently of its neighbours.
const ledges = [
  [-105, 59, 19, 66, 7], [-84, 22, 16, 34, 5], [-78, 87, 18, 47, 6],
  [-56, 48, 21, 57, 7], [-45, 16, 13, 23, 4], [-38, 72, 20, 59, 6.4],
  [-29, 31, 14, 38, 4.6], [-23, 98, 18, 57, 4.5], [-16, 9, 11, 14, 3],
  [14, 87, 15, 62, 5.4], [23, 14, 20, 19, 6], [30, 61, 16, 55, 6.7],
  [42, 99, 20, 46, 7], [46, 37, 22, 40, 7.2], [67, 66, 22, 68, 7.2],
  [74, 15, 14, 23, 4], [89, 42, 18, 52, 5], [88, 89, 21, 38, 6],
  [-179, 53, 23, 49, 6], [-163, 28, 14, 35, 5], [-159, 74, 12, 40, 7],
  [-140, 91, 21, 42, 6], [-144, 44, 23, 42, 5], [-122, 32, 14, 48, 7],
  [-110, 95, 17, 42, 6], [-119, 67, 10, 31, 6], [-99, 19, 15, 19, 4],
  [99, 61, 16, 46, 7], [106, 22, 18, 31, 6], [116, 97, 22, 47, 8],
  [126, 71, 15, 61, 6], [122, 40, 18, 44, 6], [139, 87, 12, 30, 4],
];
let buried = 0;
for (let i = 0; i <= cols; ++i) {
  const a = azimuth(i);
  const [x0, z0, ux, uz] = side(a);
  // End at the near watershed. Crossing either of these saddles would join
  // disconnected summits with a thin triangle suspended over the hollow.
  const saddle = 29 * (1 - ramp(6, 24, Math.abs(i - 32)))
    + 33 * ramp(218, 241, i) + 23 * ramp(237, 259, i);
  let radius = 3;
  for (let j = 0; j <= rows; ++j) {
    const k = j * stride + i;
    const y = j * (1 - saddle / rows) - 0.1 + (hash(i + 16 - extension, j) - 0.5) * 0.34;
    const h = r => height(x0 + ux * r, z0 + uz * r);
    while (h(radius) < y && radius < 185) radius += 0.12;
    if (radius >= 185) throw Error('Missing wall at ' + a);
    let reach = 0;
    for (const [theta, top, width, run, depth] of ledges) {
      const delta = a - theta;
      const under = top - y + delta * 0.136 * Math.sin(theta) + 1.55 * (noise(a / 9, top) - 0.5);
      const shoulder = Math.abs(delta + under * 0.11 * Math.cos(theta)) / width;
      reach += depth * (1 - ramp(0.23, 1, shoulder)) * ramp(-0.9, 0.74, under) * (1 - ramp(run * 0.39, run, under));
    }
    const fault = noise((a + y * 0.28) / 9, y / 15);
    const chip = noise((a - y * 0.19) / 4.7, (y + 0.07 * a) / 6);
    const face = 0.85 + 1.72 * fault + 0.61 * chip;
    // Keep the authored ledge and its planted footprint in the cliff.
    const cut = 1 - ramp(0.38, 1, Math.hypot((a - 17.4) / 9.2, (y - 55) / 10));
    const rim = ramp(0, 13, i) * ramp(0, 13, cols - i) * ramp(0.25, 5.25, j) * ramp(0, 4, rows - j);
    const stream = ramp(3.2, 13, Math.abs(a));
    let r = radius - lerp(-1.1, (face + reach) * lerp(0.36, 1, stream) * (1 - 0.96 * cut), rim);
    // Broken bedding planes and short stacks of offset, tilted blocks.
    // Run them across the flanks and taper them into the planted centre.
    const bedding = y + 0.16 * a + 3.1 * noise(a / 28, y / 22);
    const band = Math.floor(bedding / 6.7);
    const flank = ramp(48, 76, Math.abs(a)) * rim;
    const joint = a + 0.27 * y + 2.8 * noise(a * 0.125, y * 0.126);
    const bed = noise(joint / 9, band);
    const slab = ramp(0.32, 0.64, noise(joint / 13, bedding / 20));
    r -= flank * (0.39 + bed * 1.4 + slab * 2.3);
    // Outer left jet of river.js, including room for its animation.
    const kFall = Math.sqrt((113.12 - y) / 114.27);
    const edge = -5.16 - 5.04 * kFall, forward = 44 - 28.4 * kFall;
    const margin = a - Math.atan2(edge, forward) * 180 / Math.PI;
    const opening = ramp(-8.5, -2.2, margin) * (1 - ramp(5.0, 11.0, margin));
    const safe = Math.min(radius + 0.22, Math.hypot(edge, forward) + 0.64);
    r = lerp(r, Math.max(safe, r), opening);
    const boundary = i === 0 || i === cols || j === 0 || j === rows;
    if (boundary) {
      while (h(r) < y + 0.28 && r < 185) r += 0.16;
    }
    const x = x0 + ux * r, z = z0 + uz * r;
    if (boundary && height(x, z) >= y) buried++;
    pos.set([x, y, z], k * 3);
    uv.set([i / cols, j / rows], k * 2);
    if (i && j) {
      const b = k - stride, c = k - 1, d = b - 1;
      if (hash(i + 16 - extension, j) > 0.5) idx.push(d, c, k, d, k, b);
      else idx.push(d, c, b, c, k, b);
    }
  }
}
// Profiles at the outer headlands occasionally step from a foreground
// spur to a second wall. Resample the transition without smoothing the
// central overhangs, rock garden or the four buried perimeter edges.
for (let pass = 0; pass < 4; pass++) {
  const source = pos.slice();
  for (let j = 1; j < rows; j++) for (let i = 1; i < cols; i++) {
    const k = j * stride + i;
    const taper = Math.max(ramp(47, 70, Math.abs(azimuth(i))), 1 - ramp(0, 6, j));
    if (!taper) continue;
    const radius = index => {
      const [x0, z0] = side(azimuth(index % stride));
      return Math.hypot(source[index * 3] - x0, source[index * 3 + 2] - z0);
    };
    const mean = (radius(k - stride) + radius(k + stride) + radius(k - 1) + radius(k + 1)) / 4;
    // Preserve the small steps in the beds while rounding implausible bridges.
    const t = 0.36 + 0.54 * ramp(0.38, 2.0, Math.abs(mean - radius(k)));
    const r = lerp(radius(k), mean, t * taper * ramp(0, 3, i) * ramp(1.5, 4.5, j));
    const [x0, z0, ux, uz] = side(azimuth(i));
    pos[3 * k] = x0 + ux * r;
    pos[3 * k + 2] = z0 + uz * r;
  }
}
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
geometry.setIndex(idx);
geometry.computeVertexNormals();
const normals = geometry.attributes.normal.array;
// Integrate blocked sky over eight tangent directions, taking the peak horizon at each scale.
const p = new THREE.Vector3(), q = new THREE.Vector3(), nrm = new THREE.Vector3();
for (let k = 0; k < count; k++) {
  p.fromArray(pos, k * 3);
  nrm.fromArray(normals, k * 3);
  const i = k % stride, j = Math.floor(k / stride);
  let blocked = 0;
  for (let u = -1; u <= 1; ++u) for (let v = -1; v <= 1; ++v) {
    if (!u && !v) continue;
    let horizon = 0;
    for (const step of [1, 2, 4, 7, 12, 18]) {
      const a = i + u * step, b = j + v * step;
      if (a < 0 || b < 0 || a > cols || b > rows) break;
      q.fromArray(pos, 3 * (b * stride + a)).sub(p);
      horizon = Math.max(horizon, nrm.dot(q) / q.length() * (1 - ramp(9, 27, q.length())));
    }
    blocked += horizon;
  }
  shade[k] = clamp(1 - 1.55 * blocked / 8);
  const tone = (0.82 + 0.27 * noise(i / 13, j / 18)) * (0.48 + 0.52 * shade[k]);
  colors.set([Math.round(86 * tone), Math.round(72 * tone), Math.round(54 * tone), 255], 4 * k);
}

// R = mineral wash and fractures, G = horizon AO, B = moisture retained by the stone.
// UV row zero is the toe, matching GLTFLoader's unflipped UV convention.
const size = 1024, scan = size * 3 + 1;
const pixels = Buffer.alloc(size * scan);
for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
  const x = (i + 0.5) * cols / size, y = (j + 0.5) * rows / size;
  const warp = noise(x / 13, y / 24);
  const fleck = noise(x * 1.3, y * 1.8);
  const silt = noise(x / 3.1 + y * 0.17, y / 4.3);
  const mineral = noise(x * 0.7 + warp * 2, y * 0.071);
  // Cleavage along broken planes. Offset each bed at a cross fault,
  // retaining a light lip above a dark incision where stone has chipped.
  const u = x + y * 0.23 + 1.2 * silt + warp * 3.0 + fleck * 0.14;
  const v = y + x * 0.18 + warp * 5.0 + 0.37 * silt + fleck * 0.16;
  const joint = noise(u * 0.16, v * 0.059);
  const course = v * 0.29 + noise(u * 0.092, v * 0.13) * 1.1 + 0.43 * ramp(0.47, 0.55, joint);
  const layer = Math.floor(course);
  const edge = course - layer;
  const breakage = ramp(0.39, 0.62, noise(u / 4.2, layer) * 0.63 + silt * 0.37);
  const bedLine = (1 - ramp(0.016, 0.084, edge)) * breakage;
  const lip = ramp(0.87, 0.984, edge) * breakage;
  const crack = (1 - ramp(0.002, 0.018, Math.abs(joint - 0.52))) * ramp(0.41, 0.62, mineral * 0.43 + silt * 0.57);
  const flake = ramp(0.51, 0.63, fleck * 0.34 + silt * 0.37 + mineral * 0.29);
  const wash = 0.40 + 0.11 * flake + 0.14 * warp + 0.12 * fleck + 0.16 * noise(u / 8, layer)
    - 0.38 * crack - 0.37 * bedLine + 0.13 * lip;
  const m = Math.floor(x) + Math.floor(y) * stride;
  const top = lerp(shade[m], shade[m + 1], x % 1);
  const bottom = lerp(shade[m + stride], shade[m + stride + 1], x % 1);
  const ao = lerp(top, bottom, y % 1);
  const moisture = 0.47 * mineral + 0.29 * silt + 0.13 * fleck + 0.24 * (1 - ao);
  const at = j * scan + 1 + i * 3;
  pixels[at] = Math.round(clamp(wash) * 255);
  pixels[at + 1] = Math.round(ao * 255);
  pixels[at + 2] = Math.round(clamp(moisture) * 255);
}

function chunk(name, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(name, 4);
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8;
header[9] = 2;
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
  chunk('IDAT', deflateSync(pixels, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);

// Independent solid spurs break the rim, overlap the middle wall and step
// into the pool. Each X/Z pair is in metres across and down the outlet.
// Top, half-width, half-depth, yaw and crest shear follow. The bottom of
// every closed volume is seated in the original surveyed height field.
const spurs = [
  [46, -5, 124, 13, 10, -0.28, 2, -3], [34, -2, 106, 10, 9, 0.31, 3, -1],
  [48, 13, 91, 14, 10, -0.52, 3, 0], [38, 9, 68, 8.5, 9, 0.13, 3, -4],
  [39, 20, 38, 11, 8, -0.23, 4, -2], [32, 19, 19, 7, 6, -0.42, 3, -1],
  [63, 27, 119, 11, 16, 0.54, 4, 1], [59, 36, 73, 15, 9, 0.36, 7, -1],
  [54, 41, 46, 10, 12, 0.47, 4, -3], [44, 43, 13, 7, 7, -0.22, 2, -2],
  [-31, 1, 121, 10, 12, -0.62, -6, 1], [-21, 1, 86, 8, 6, 0.29, -3, 1],
  [-40, 21, 127, 12, 16, -0.42, -6, -2], [-34, 13, 72, 12, 10, -0.49, -2, 2],
  [-30, 24, 53, 9, 11, -0.32, -4, -3], [-29, 23, 4.2, 4, 5, -0.42, -0.6, -0.4],
  [-38, 43, 95, 14, 15, -0.23, -6, -2], [-33, 48, 58, 11, 9, 0.41, -3, 2],
  [-32, 38, 28, 8, 10, 0.52, -1, 1], [-41, 66, 70, 15, 9, 0.47, 1, -1],
  [-25, 61, 11, 7, 9, -0.53, -4, -1],
  // Detached scree, bank steps and the split at the head of the main flow.
  [-22, 13, 4.5, 4, 4, -0.56, -1, -1], [-23, 18, 2.1, 2.8, 3, 0.23, 0, 0],
  [28, 10, 7.1, 6, 5, 0.68, 0, -1], [26, 17, 3, 4, 4.1, -0.47, 1, 0],
  [24, 8, 1.7, 3.8, 3, 0.91, 0, 0], [14, 2, 1.8, 2.3, 1.8, 0.23, 0, -0.6],
  [-1.14, -23.8, 113.67, 0.59, 1.12, -0.20, 0, 0],
  [2.12, -24.5, 113.45, 0.42, 0.91, 0.19, 0, 0],
  // Overlapping crown slabs cover the coarse terrain cells beside the lip.
  [-6.4, -18.8, 114.05, 2.6, 1.85, -0.68, -0.35, 0.10],
  [-9.1, -16.3, 114.74, 2.48, 2.15, -0.56, -0.16, 0.29],
  [-12.7, -13.8, 115.38, 3.8, 2.21, -0.53, 0.32, -0.17],
  [-17.8, -10.35, 116.85, 3.16, 2.84, -0.59, -0.35, 0.36],
  [-21.1, -8.5, 117.25, 3.48, 1.93, -0.48, -0.6, -0.3],
  [7.0, -23.35, 114.1, 2.41, 1.36, 0.22, -0.08, 0.03],
  [10.8, -22.65, 115.0, 3.55, 2.17, 0.18, 0.61, 0.21],
  [15.4, -21.9, 115.72, 3.05, 1.7, 0.12, 0.37, 0.31],
];
// Back the tall overhangs with buttresses. Place the heads inside the
// existing masses, keep a recess under their broken front edges and let
// the lower courses recede into the surveyed cliff below each bench.
// [outlet cross/along, top, radii, yaw, crest shear, vertical run]
const roots = [
  [42, -4, 104, 8.3, 7.5, -0.41, -1, 1, 28],    // central crown
  [43, -4, 92, 9.8, 7.6, 0.26, -3, 1, 50],
  [58, 28, 101, 11.5, 11.2, 0.30, 7, 3, 62],      // upstream shoulder
  [-31, 5, 107, 7.8, 8, -0.58, -1, 0, 40],    // opposite bank
  [-42, 23, 111, 10.4, 12.4, -0.42, -1, 0, 53],
];
const verts = [...pos], coords = [...uv], paint = [...colors];
const outline = [[-0.98,-0.37],[-0.75,-0.82],[-0.33,-1],[0.54,-0.93],[0.87,-0.72],
  [1,-0.15],[0.92,0.44],[0.64,0.89],[-0.07,0.98],[-0.73,0.76],[-1.0,0.45]];
for (const [id, [a, d, top, width, depth, turn, da, dd, run]] of spurs.concat(roots).entries()) {
  const root = run !== undefined;
  const anchorX = ox - dz * a + dx * d, anchorZ = oz + dx * a + dz * d;
  const size = Math.min(width, depth);
  const bed = height(anchorX, anchorZ);
  const high = top > 11 && width >= 5;
  const crown = top > 110 && width > 1 && !high;
  const base = root ? top - run : high ? Math.max(-7, top - 1.55 * size - width * 1.28)
    : Math.min(top - (crown ? 11 : size), bed - size * 0.7);
  const rise = top - base;
  const bevel = Math.min(size * 0.32, rise * 0.21);
  const tilt = (hash(id, 448) - 0.5) * bevel * (root ? 1.72 : 2.56);
  // Roots follow a stepped bedding plane. Alternate rock that breaks back
  // sharply with longer slabs which fan out at the foot. The change of
  // course varies between stacks so the faults do not meet in a straight line.
  const fault = hash(id, 723) * 0.10;
  const sections = root ? [[0, 0.72], [0.13, 0.89], [0.24, 0.94], [0.34, 1.02],
    [0.39, 0.96], [0.426, 0.98], [0.45, 1.02], [0.49, 0.99],
    [0.56 + fault, 0.95], [0.59 + fault, 0.98], [0.64 + fault, 1.01],
    [0.68 + fault, 0.87], [0.825, 0.88], [0.927, 0.62], [1, 0.43]]
    : [[0, 0.80], [0.12, 1.18], [0.31, 1.24], [0.44, 1.05],
    [0.52, 1.04], [0.56, 0.87], [0.72, 0.94], [0.81, 0.85], [0.93, 0.68], [1, 0.39]];
  // Trace the actual backing slope at each course. Tuck the base well
  // inside it, bulge over a broken bench and taper back towards the crest.
  const anchorD = Math.max(17, d);
  const length = Math.hypot(a, d - anchorD);
  const along = a / length, across = (d - anchorD) / length;
  const contact = t => {
    if (root && t >= 0.56) return 0;
    if (crown) return 2.8 * size * (1 - ramp(0, 0.46, t));
    if (!high) return 0;
    const y = Math.min(108, base + t * rise);
    let r = 3;
    while (height(ox + dx * anchorD + (dx * across - dz * along) * r,
      oz + dz * anchorD + (dz * across + dx * along) * r) < y && r < 163) r += 0.2;
    const footprint = Math.hypot(width * along, depth * across);
    const setback = 1.43 * (1 - ramp(0, 0.34, t)) + 0.29 * ramp(0.42, 1, t);
    if (root) return Math.max(0, r - length + footprint * 1.75) * (1 - ramp(0.03, 0.51, t));
    return r - length + footprint * (setback - 0.46 + 0.11 * Math.sin(10 * t + id));
  };
  const offsets = new Map(sections.map(([t]) => [t, contact(t)]));
  const start = verts.length / 3;
  const ring = outline.length;
  const tile = 0.15 + 0.70 * hash(id, 192);
  const point = (u, v, y, t, light) => {
    // The first shoulder leans downstream, the other crosses beneath the
    // overhanging diagonal slab. Recess the underside to retain edge shade.
    const skew = root ? Math.sin(t * 7.3 + id * 2.83) * ramp(0.09, 0.45, t) * (1 - ramp(0.80, 1, t)) : 0;
    const lip = root && a < -40 ? ramp(0.54, 0.72, t) * (1 - ramp(0.75, 0.93, t)) : 0;
    const s = u * Math.cos(turn) - v * Math.sin(turn) + da * t * 0.63 + offsets.get(t) * along + skew * width * 0.21 + lip * 2.95;
    const r = u * Math.sin(turn) + v * Math.cos(turn) + dd * t * 0.63 + offsets.get(t) * across - skew * depth * 0.21 + lip * 0.85;
    const x = anchorX - dz * s + dx * r, z = anchorZ + dx * s + dz * r;
    verts.push(x, y, z);
    // Negative U selects a dry-face bake. Fold it back in the shader, so
    // these separate blocks never inherit the original wall's horizon AO.
    coords.push(-(tile + (u + 0.42 * v) / cols), clamp((y + 0.2 * v) / 151));
    const ao = ramp(-0.5, 3.5, y - height(x, z));
    const pigment = (0.74 + 0.26 * ao) * light * (0.90 + 0.17 * hash(id, 4));
    paint.push(Math.round(97 * pigment), Math.round(78 * pigment), Math.round(55 * pigment), 255);
  };
  for (const [level, [t, radius]] of sections.entries()) {
    for (const [j, [u, v]] of outline.entries()) {
      const notch = hash(j, id + 37) - 0.5;
      const offset = notch * 0.36 + (hash(j + id, level + 32) - 0.5) * (root ? 0.14 : 0.20)
        + (root ? 0.19 * Math.sin(u * 3.1 + id * 4.9 + t * 11.5 + 2.2 * v) : 0);
      const shear = Math.sin(t * 4.6 + id) * (0.12 + 0.27 * hash(id, 90));
      const y = base + t * rise + (u + v * 0.6) * tilt + notch * bevel * 0.91 + (hash(id + j, level) - 0.5) * bevel * (root ? 0.12 : 0.32);
      point(width * (u * (radius + offset) + shear), depth * v * (radius + offset), y, t,
        (0.68 + 0.32 * ramp(0.09, 0.93, t) + 0.09 * hash(j, id + 45)) *
          (root ? 0.72 + 0.14 * ramp(0.46, 0.58, t) - 0.19 * ramp(0.69, 0.94, t) : 1));
      if (level > 0) {
        const b = start + level * ring, l = b + j, r = b + (j + 1) % ring;
        idx.push(l - ring, r - ring, l, l, r - ring, r);
      }
    }
  }
  const middle = verts.length / 3, end = middle - ring;
  point(0, 0, top + bevel * 0.37, 1, 1.1);
  point(0, 0, base, 0, 0.65);
  for (let j = 0; j < ring; j++) {
    const k = (j + 1) % ring;
    idx.push(middle, end + j, end + k, middle + 1, start + k, start + j);
  }
}
const model = new THREE.BufferGeometry();
model.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
model.setIndex(idx);
model.computeVertexNormals();
model.computeBoundingBox();
const modelCount = verts.length / 3;
// Bake short-range sky occlusion from the adjacent rock faces, including
// overhangs. Keep the original shoreline lighting and atlas intact.
const blocks = [];
for (let i = count; i < modelCount; ++i) {
  if (verts[i * 3 + 1] < 42) continue;
  blocks.push(i);
}
const triangles = [], point = i => new THREE.Vector3().fromBufferAttribute(model.attributes.position, i);
for (let i = 0; i < idx.length; i += 3) {
  if (idx[i] < count) continue;
  const tri = new THREE.Triangle(point(idx[i]), point(idx[i + 1]), point(idx[i + 2]));
  if (Math.max(tri.a.y, tri.b.y, tri.c.y) >= 42) triangles.push(tri);
}
const ray = new THREE.Ray(), hit = new THREE.Vector3();
const dirs = Array.from({ length: 16 }, (_, j) => {
  const h = (j + 0.5) / 16, r = Math.sqrt(1 - h * h);
  return new THREE.Vector3(Math.sin(j * 2.4) * r, h, Math.cos(j * 2.4) * r);
});
for (const i of blocks) {
  const p = point(i), normal = new THREE.Vector3().fromBufferAttribute(model.attributes.normal, i);
  ray.origin.copy(p).addScaledVector(normal, 0.09);
  const candidates = triangles.filter(t => t.closestPointToPoint(p, hit).distanceToSquared(p) < 100);
  let shadow = 0;
  for (const dir of dirs) {
    ray.direction.copy(dir);
    let d = 10;
    for (const { a, b, c } of candidates) {
      if (ray.intersectTriangle(a, b, c, false, hit)) d = Math.min(d, hit.distanceTo(ray.origin));
    }
    shadow += 1 - ramp(0.03, 10, d);
  }
  const light = 1 - 0.44 * ramp(42, 64, p.y) * shadow / dirs.length;
  for (let channel = 0; channel < 3; ++channel) paint[i * 4 + channel] = Math.round(paint[i * 4 + channel] * light);
}
if (modelCount > 65535) throw Error('Gorge exceeds Uint16 vertex limit');

// Static indexed mesh, with an occluded limestone vertex colour for offline viewing.
const buffers = [], bufferViews = [], accessors = [];
let total = 0;
function accessor(values, type, componentType, extra = {}) {
  const index = buffers.length;
  const buf = Buffer.from(values.buffer);
  bufferViews.push({ buffer: 0, byteOffset: total, byteLength: buf.length });
  accessors.push({ bufferView: index, componentType, count: type === 'SCALAR' ? values.length : modelCount, type, ...extra });
  const padded = Buffer.alloc((buf.length + 3) & ~3);
  buf.copy(padded);
  buffers.push(padded);
  total += padded.length;
  return index;
}
const primitive = { attributes: {
  POSITION: accessor(model.attributes.position.array, 'VEC3', 5126, { min: model.boundingBox.min.toArray(), max: model.boundingBox.max.toArray() }),
  NORMAL: accessor(model.attributes.normal.array, 'VEC3', 5126),
  TEXCOORD_0: accessor(new Float32Array(coords), 'VEC2', 5126),
  COLOR_0: accessor(new Uint8Array(paint), 'VEC4', 5121, { normalized: true }),
}, indices: accessor(new Uint16Array(idx), 'SCALAR', 5123) };
const json = JSON.stringify({ asset: { version: '2.0', generator: 'X51 canyon erosion bake' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'cascade-gorge' }],
  meshes: [{ primitives: [primitive] }], buffers: [{ byteLength: total }], bufferViews, accessors });
const manifest = Buffer.from(json.padEnd((json.length + 3) & ~3));
const words = (...v) => Buffer.from(new Uint32Array(v).buffer);
const glb = Buffer.concat([words(0x46546c67, 2, total + manifest.length + 28, manifest.length, 0x4e4f534a),
  manifest, words(total, 0x004e4942), ...buffers]);
if (buried !== 2 * (cols + rows)) throw Error('Exposed perimeter on gorge');
for (const [name, data] of [['cascade-gorge.glb', glb], ['gorge-erosion.png', png]]) {
  const file = path.join(__dirname, name);
  if (process.argv.includes('--check')) {
    if (!fs.readFileSync(file).equals(data)) throw Error('Stale generated asset: ' + name);
  } else fs.writeFileSync(file, data);
}
console.log({ vertices: modelCount, spurs: spurs.length, roots: roots.length, triangles: idx.length / 3, buried, boundary: 2 * (cols + rows),
  minAO: Math.min(...shade), modelBytes: glb.length, textureBytes: png.length });
