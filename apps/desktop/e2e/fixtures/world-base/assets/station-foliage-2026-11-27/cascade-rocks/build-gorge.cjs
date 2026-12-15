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
const idx = [], colors = new Uint8Array(count * 4);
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
  const notch = 29 * (1 - ramp(6, 24, Math.abs(i - 32)));
  // Downstream the near ridge is continuous again by column 40. Raise
  // the upper courses to meet it without moving the lower pool shelves.
  const recovery = notch * ramp(32, 40, i);
  const saddle = notch
    + 33 * ramp(218, 241, i) + 23 * ramp(237, 259, i);
  let radius = 3;
  for (let j = 0; j <= rows; ++j) {
    const k = j * stride + i;
    const y = j * (1 - saddle / rows) + recovery * ramp(91, rows, j) - 0.1 + (hash(i + 16 - extension, j) - 0.5) * 0.34;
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
    // Retain the soft transition at the boundary with the surveyed terrain.
    uv.set([0.79 + 0.21 * rim, 0], k * 2);
    const tone = 0.84 + 0.24 * noise(i / 13, j / 18);
    colors.set([Math.round(86 * tone), Math.round(72 * tone), Math.round(54 * tone), 255], 4 * k);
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
// One seamless 36 m field, projected along the three rock planes. R carries
// broken bedding and the pale chipped side of each parting, G its recess
// shade, B retained moisture. Warp the joints before cutting the stone, so
// the marks end at a fault instead of running continuously round a cliff.
function tile(u, v, w, h) {
  const x = u * w, y = v * h, a = Math.floor(x), b = Math.floor(y);
  const corner = (i, j) => hash((a + i + w) % w, (b + j + h) % h);
  const s = cubic(x - a);
  return lerp(lerp(corner(0, 0), corner(1, 0), s),
    lerp(corner(0, 1), corner(1, 1), s), cubic(y - b));
}
const size = 1024, scan = size * 3 + 1;
const pixels = Buffer.alloc(size * scan);
for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
  const x = (i + 0.5) / size, y = (j + 0.5) / size;
  const broad = tile(x, y, 5, 4), chip = tile(x, y, 62, 71);
  const grain = tile(x, y, 206, 267) - 0.5;
  const u = x + 0.022 * broad + 0.008 * tile(x, y, 23, 18) + 0.0027 * chip + 0.0016 * grain;
  const v = y + 0.025 * tile(x, y, 4, 3) + 0.0031 * tile(x, y, 29, 16) + 0.0023 * chip + 0.0016 * grain;
  // A shear fracture tapers to a point and may kick sideways at a
  // cross joint. Keep the adjacent plane unbroken to catch the sunlight.
  const cellX = Math.floor(u * 8), cellY = Math.floor(v * 6);
  const key = (cellY % 6) * 8 + cellX % 8;
  const s = u * 8 - cellX - 0.5, t = v * 6 - cellY - 0.5;
  const dip = 0.64 * (hash(key, 21) - 0.5);
  const snap = (hash(key, 83) - 0.5) * 0.46;
  const joint = s + 0.26 * (hash(key, 135) - 0.5) + dip * t
    + snap * Math.max(0, t - 0.06) + 0.013 * (chip - 0.5);
  const taper = (1 - ramp(0.03, 0.43, Math.abs(t))) * ramp(0.32, 0.62, hash(key, 32));
  const seam = (1 - ramp(0.002, 0.006 + 0.027 * taper, Math.abs(joint))) * taper;
  const edge = (1 - ramp(0.005, 0.033, Math.abs(joint - 0.029))) * taper;
  const bed = v * 11 + 1.18 * tile(u, v, 5, 4) + 0.12 * ramp(-0.017, 0.013, joint) * taper * (1 - ramp(0.23, 0.42, Math.abs(s)));
  const rise = bed - Math.round(bed);
  const split = ramp(0.44, 0.70, tile(u, v, 14, 12) * 0.74 + tile(u, v, 23, 15) * 0.26 + 0.24 * (chip - 0.5));
  const groove = (1 - ramp(0.004, 0.015 + 0.025 * split, Math.abs(rise))) * split;
  const lip = (1 - ramp(0.009, 0.048, Math.abs(rise - 0.049))) * split;

  const wash = tile(u, v, 12, 34), drips = tile(u, v, 54, 9);
  const mineral = 0.43 + 0.12 * broad + 0.13 * ramp(0.44, 0.53, 0.75 * wash + 0.25 * chip)
    + 0.09 * ramp(0.55, 0.59, drips * 0.52 + wash * 0.48) + 0.04 * grain;
  const at = j * scan + 1 + i * 3;
  pixels[at] = Math.round(255 * clamp(mineral + 0.26 * edge + 0.24 * lip - 0.35 * seam - 0.30 * groove));
  pixels[at + 1] = Math.round(255 * clamp(1 - 0.46 * seam - 0.39 * groove - 0.14 * split * (1 - ramp(0, 0.23, Math.abs(rise + 0.035)))));
  pixels[at + 2] = Math.round(255 * clamp(0.34 * broad + 0.38 * drips + 0.21 * chip + 0.11 * grain + 0.19 * seam));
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
  [15.4, -22.29, 116.09, 3.05, 1.7, 0.12, 0.37, 0.31],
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
// Surveyed continuation of the lip. The terrain steepens almost
// vertically here, just beyond the existing ledges on either bank.
const shoulders = [
  [18.97, -22.58, 116.08, 3.44, 1.77, 0.29, -0.16, 0.03],
  [22.05, -22.72, 117.32, 2.74, 1.38, 0.15, 0.38, -0.29],
  [24.57, -22.40, 118.42, 2.04, 1.53, 0.21, -0.18, -0.33],
  // Upper bank, then the shelf below the last strip of grass.
  [-24.1, -7.71, 118.55, 3.3, 1.95, -0.32, -0.06, 0.12],
  [-28.4, -5.42, 119.4, 3.5, 2.16, -0.48, -0.19, 0.27],
  // Opposite skyline and the two benches in the lower bend.
  [29.9, -20.3, 117.4, 4.69, 2.13, 0.33, 0.12, 0.42],
  [36.4, -15.3, 116.6, 4.58, 2.94, 0.49, -0.12, 0.31],
  [-58.7, 35.8, 116.2, 4.65, 2.33, -1.24, -0.21, -0.11],
  [-59.31, 41.6, 115.5, 4.18, 2.4, -1.34, 0.15, -0.07],
  [-58.25, 60.1, 114.56, 4.11, 2.12, -1.29, -0.04, 0.23],
  [-58.36, 65.5, 114.18, 4.40, 1.82, -1.41, 0.15, -0.42],
  // Short abutments on the outside of the upper channel. Their toes
  // lean downstream, exposing the receding water behind the caps.
  [-4.51, -19.23, 113.51, 2.09, 0.98, -0.52, 0.35, -1.87, 3.15],
  [-5.98, -18.72, 114.14, 1.74, 0.94, -0.62, 0.18, -2.14, 3.15],

  [-9.03, -15.24, 110.65, 1.62, 1.03, -0.76, 0.05, 0.13],
  [5.13, -23.82, 113.69, 0.82, 0.38, -0.22, -0.04, -0.07],

];


// Graded shelves on the upper crowns. World X/Z, elevation and
// radius follow the planted ledges on the two sides of the gorge.
const benches = new Map([
  [0, [-186.4, -520.9, 122.3, 3.8]],
  [16, [-276.9, -485.6, 93.8, 4.1]],
  [17, [-279.5, -499.2, 55.3, 4.4]],
  [23, [-201.6, -522.0, 6.7, 1.7]],
]);

// Cut back the long edges, rounding just the shoulders of the control
// cage. Use the shorter adjacent span to keep thin steps from folding.
function bevelPoint(a, b, c) {
  const ab = a.distanceTo(b), bc = b.distanceTo(c);
  const radius = Math.min(ab, bc) * 0.155;
  return b.clone().lerp(a, radius / ab).addScaledVector(c.clone().sub(b), radius / bc);
}
function refine(points, closed, density) {
  const out = [], n = points.length;
  const stop = closed ? n : n - 1;
  for (let i = 0; i < stop; i++) {
    const a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n];
    out.push(i || closed ? bevelPoint(a, b, c) : b);
    for (let k = 1; k < density; k++) {
      out.push(b.clone().lerp(c, k / density));
    }
  }
  if (!closed) out.push(points.at(-1));
  return out;
}


const verts = [...pos], coords = [...uv], paint = [...colors];
const outline = [[-0.98,-0.37],[-0.75,-0.82],[-0.33,-1],[0.54,-0.93],[0.87,-0.72],
  [1,-0.15],[0.92,0.44],[0.64,0.89],[-0.07,0.98],[-0.73,0.76],[-1.0,0.45]];
for (const [id, [a, d, top, width, depth, turn, da, dd, run]] of spurs.concat(roots, shoulders).entries()) {
  const anchorX = ox - dz * a + dx * d, anchorZ = oz + dx * a + dz * d;
  const size = Math.min(width, depth);
  const bed = height(anchorX, anchorZ);
  const high = top > 11 && width >= 5;
  const root = run !== undefined && high;
  const nose = run !== undefined && !high;
  const crown = top > 110 && width > 1 && !high && !nose;
  const base = run !== undefined ? top - run : high ? Math.max(-7, top - 1.55 * size - width * 1.28)
    : Math.min(top - (crown ? 11 : size), bed - size * 0.7);
  const rise = top - base;
  const bevel = Math.min(size * 0.32, rise * 0.21);
  // Keep the original receding edge on the stones nearest the outer jets.
  const ledge = crown && Math.abs(a) > 7.5;
  const tilt = (hash(id, 448) - 0.5) * bevel * (ledge ? 0.72 : root ? 1.72 : 2.56);
  // Roots follow a stepped bedding plane. Alternate rock that breaks back
  // sharply with longer slabs which fan out at the foot. The change of
  // course varies between stacks so the faults do not meet in a straight line.
  const fault = hash(id, 723) * 0.10;
  const sections = nose ? [[0, 0.44], [0.24, 0.84], [0.53, 0.87], [0.73, 1.02], [0.91, 0.84], [1, 0.53]]
    : ledge ? [[0, 0.96], [0.24, 1.03], [0.49, 1.19], [0.63, 1.12],
    [0.67, 1.02], [0.715, 1.11], [0.83, 1.09], [0.936, 0.94], [0.98, 0.86], [1, 0.62]]
    : root ? [[0, 0.72], [0.13, 0.89], [0.24, 0.94], [0.34, 1.02],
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
  // Build a cage first. Keep its original contacts, crossfall and crest
  // shear, then cut the faces around the wall instead of drawing a
  // different flat triangle from each corner.
  const cage = sections.map(([t, radius], level) => {
    const skew = root ? Math.sin(t * 7.3 + id * 2.83) * ramp(0.09, 0.45, t) * (1 - ramp(0.80, 1, t)) : 0;
    const lip = root && a < -40 ? ramp(0.54, 0.72, t) * (1 - ramp(0.75, 0.93, t)) : 0;
    // Recess the underside of the upstream shoulder above the pool garden.
    const shift = contact(t) + (id === 2 ? 1.85 * ramp(0.03, 0.26, t) * (1 - ramp(0.39, 0.73, t)) : 0);
    const shear = nose ? 0 : Math.sin(t * 4.6 + id) * (ledge ? 0.09 : 0.12 + 0.27 * hash(id, 90));
    const project = (u, v, y) => {
      const s = u * Math.cos(turn) - v * Math.sin(turn) + da * t * 0.63 + shift * along + skew * width * 0.21 + lip * 2.95;
      const r = u * Math.sin(turn) + v * Math.cos(turn) + dd * t * 0.63 + shift * across - skew * depth * 0.21 + lip * 0.85;
      return new THREE.Vector3(anchorX - dz * s + dx * r, y, anchorZ + dx * s + dz * r);
    };
    const centre = project(width * shear, 0, base + t * rise);
    const rim = outline.map(([u, v], j) => {
      const notch = hash(j, id + 37) - 0.5;
      const offset = notch * 0.36 + (hash(j + id, level + 32) - 0.5) * (root ? 0.14 : 0.20)
        + (root ? 0.19 * Math.sin(u * 3.1 + id * 4.9 + t * 11.5 + 2.2 * v) : 0);
      const y = base + t * rise + (u + v * 0.6) * tilt + notch * bevel * 0.91 + (hash(id + j, level) - 0.5) * bevel * (root ? 0.12 : 0.32);
      return project(width * (u * (radius + offset) + shear), depth * v * (radius + offset), y);
    });
    return { centre, rim };
  });
  const bench = benches.get(id);
  const start = verts.length / 3;
  const density = high || ledge ? 4 : 3;
  const ring = outline.length * density;
  const courses = cage.map(c => refine(c.rim, true, density));
  const ribs = courses[0].map((_, j) => refine(courses.map(row => row[j]), false, density));
  const spine = refine(cage.map(c => c.centre), false, density);
  // Broad planes run uninterrupted between steep fissures. Let the main
  // joint slip sideways at a bed, and chamfer the upper edge of the cut.
  const append = (p, ao, cleft) => {
    verts.push(p.x, p.y, p.z);
    coords.push(ao, cleft);
    const tone = (0.91 + 0.16 * hash(id, 4)) * (root ? 0.91 : 1);
    paint.push(Math.round(97 * tone), Math.round(78 * tone), Math.round(56 * tone), 255);
  };
  for (const [level, centre] of spine.entries()) {
    const t = level / (spine.length - 1);
    const scale = Math.min(size, 13) * ramp(0, 0.27, t) * (1 - ramp(0.79, 1, t));
    for (const [j, rib] of ribs.entries()) {
      const p = rib[level], radial = p.clone().sub(centre).setY(0).normalize();
      const bed = p.y + 0.11 * p.x - 0.17 * p.z;
      const u = j * 11 / ring;
      // Cartesian sampling keeps the crease continuous through the ring seam.
      const s = Math.cos(u * 2 * Math.PI / 11), h = Math.sin(u * 2 * Math.PI / 11);
      const rift = noise(s * 2.8 + id * 17 + 0.033 * bed, h * 2.8 - 0.028 * bed);
      const fold = noise(s * 1.62 + id * 13, h * 1.62 + bed * 0.076);
      const sheet = bed / (5.4 + 1.7 * hash(id, 42)) + 0.59 * fold;
      const rise = sheet - Math.round(sheet);
      const groove = (1 - ramp(0.02, 0.18, Math.abs(rise))) * ramp(0.29, 0.62, fold);
      const cut = (1 - ramp(0.013, 0.099, Math.abs(rift - 0.47))) * ramp(0.15, 0.47, fold);
      const step = ramp(-0.08, 0.045, rise) - (rise + 0.5);
      const depth = scale * (0.22 * (fold - 0.5) + 0.16 * (rift - 0.5) - 0.109 * cut - 0.068 * groove + 0.083 * step);
      p.addScaledVector(radial, depth);
      // Two slipped beds below the south crown. Recess only the outer
      // shoulder; leave the rim, buried back and planted foot in place.
      let parting = 0;
      if (id === 12 && t > .55 && t < .97) {
        const shoulder = ramp(5.3, 6.25, u) * (1 - ramp(8.8, 9.75, u));
        const seam = u - 8.13 - .34 * (t - .7);
        const slip = ramp(-.24, .26, seam);
        const lower = t - .684 - .036 * slip + .009 * (u - 7.5);
        const upper = t - .841 + .049 * slip - .012 * (u - 7.5);
        const shelf = ramp(-.102, -.018, lower) * (1 - ramp(-.012, .023, lower));
        const cap = ramp(-.022, .014, upper) * (1 - ramp(.039, .113, upper));
        const joint = (1 - ramp(.033, .31, Math.abs(seam))) * ramp(.59, .68, t) * (1 - ramp(.82, .93, t));
        const setback = shoulder * ((1.65 - .88 * slip) * shelf + (1.28 + .24 * slip) * cap + .57 * joint);
        p.addScaledVector(radial, -setback);
        parting = shoulder * (.54 * shelf + .30 * cap + .47 * joint);
      }
      if (bench) {
        const [x, z, y, radius] = bench;
        const edge = Math.hypot(x - p.x, z - p.z);
        const weight = (1 - ramp(0.21 * radius, radius, edge)) * (1 - ramp(0.54 * radius, radius, Math.abs(y - p.y)));
        p.y = lerp(p.y, y, 0.82 * weight);
      }
      const cleft = clamp((0.65 * cut + 0.45 * groove) * scale / size + parting);
      const foot = ramp(-0.5, 3.5, p.y - height(p.x, p.z));
      append(p, (0.76 + 0.24 * foot) * (0.80 + 0.20 * ramp(0.09, 0.9, t)), cleft);
      if (!level) continue;
      const l = start + level * ring + j, r = start + level * ring + (j + 1) % ring;
      idx.push(l - ring, r - ring, l, l, r - ring, r);
    }
  }
  const middle = verts.length / 3, end = middle - ring;
  append(spine.at(-1).clone().setY(top + bevel * (ledge ? 0.09 : 0.37)), 1, 0);
  append(spine[0], 0.65, 0);
  for (let j = 0; j < ring; j++) {
    const k = (j + 1) % ring;
    idx.push(middle, end + j, end + k, middle + 1, start + k, start + j);
  }
}

// The walking lip is a short row of exposed plates in the near terrain.
// Match the finest CDLOD triangles (terrain.js), including the texel-centre
// offset and alternating diagonals. The collision heightfield stays intact.
function rimHeight(x, z) {
  const i = Math.floor(x / cell - 0.5), j = Math.floor(z / cell - 0.5);
  const x0 = (i + 0.5) * cell, z0 = (j + 0.5) * cell;
  let u = (x - x0) / cell;
  const v = (z - z0) / cell;
  let a = height(x0, z0), b = height(x0 + cell, z0);
  let c = height(x0, z0 + cell), d = height(x0 + cell, z0 + cell);
  if ((i + j) & 1) {
    [a, b, c, d] = [b, a, d, c];
    u = 1 - u;
  }
  return u > v ? a + u * (b - a) + v * (d - b) : a + v * (c - a) + u * (d - c);
}

// Centres follow the surveyed break in slope. Width is measured across
// the slope. Stagger crests, leave soil between clusters and tuck the
// thin edge of each block into the grass.
const plateBases = [], bladeBases = [], rimIndices = idx.length;
const plates = [
  [-314.63, -510.84, 0.21, 0.37, 0.067, 0.58],
  [-314.27, -510.48, 0.34, 0.41, 0.107, 0.16],
  [-314.02, -510.03, 0.31, 0.43, 0.129, 0.27],
  [-314.49, -510.05, 0.12, 0.23, 0.047, 0.73],
  [-314.20, -509.79, 0.18, 0.19, 0.075, 0.53],
  [-313.86, -509.47, 0.37, 0.31, 0.151, 0.55],
  [-314.17, -509.31, 0.16, 0.24, 0.047, 0.73],
  [-313.90, -508.99, 0.24, 0.29, 0.087, 0.87],
  [-313.61, -508.57, 0.42, 0.47, 0.181, -0.16],
  [-313.27, -508.08, 0.29, 0.43, 0.121, 0.57],
  [-313.59, -507.84, 0.13, 0.25, 0.072, 0.33],
  [-313.14, -507.30, 0.32, 0.48, 0.102, 0.21],
  [-312.88, -506.67, 0.49, 0.51, 0.157, 0.59],
  [-313.34, -506.52, 0.18, 0.20, 0.087, 0.73],
  [-312.76, -506.02, 0.32, 0.25, 0.077, 0.08],
  [-312.52, -505.71, 0.25, 0.22, 0.066, 0.32],
  [-313.35, -509.14, 0.27, 0.38, 0.117, 0.22],
  [-313.47, -509.64, 0.23, 0.27, 0.107, 0.81],
];
// Split across the bedding. Shallow angular troughs collect soil where
// the crown meets the lip. Bake that mask in vertex alpha (full coverage
// on the older cliff), alongside the contact shade and mineral colour.
const profile = [
  [0.76,-1.3], [1.03,-0.28], [1,0.14], [0.96,0.51], [0.86,0.84],
  [0.75,0.94], [0.58,0.98], [0.41,1], [0.24,1.03], [0.11,1.04],
];
const ring = outline.length * 4;
for (const [id, [x, z, width, depth, lift, turn]] of plates.entries()) {
  const start = verts.length / 3;
  plateBases.push(start);
  const value = 0.54 + 0.43 * hash(id, 572);
  const warmth = 2 * hash(id, 182) - 1;
  const split = 0.33 + 0.41 * hash(270, id), dip = hash(id, 660) - 0.5;
  const lean = 0.18 + 0.16 * hash(839, id), tilt = 0.49 * (hash(id, 5) - 0.5);
  const pocket = 0.46 * (hash(id, 805) - 0.5);
  const point = (s, t, h, radius) => {
    const u = width * (s + 0.10 * h), v = depth * t;
    const X = x + u * Math.cos(turn) + v * Math.sin(turn);
    const Z = z - u * Math.sin(turn) + v * Math.cos(turn);
    const bed = t + 0.34 * s * dip + 0.12 * Math.abs(s - 0.11);
    const crack = Math.abs(bed - split);
    const seam = (1 - ramp(0, 0.13, crack)) * ramp(-0.42, -0.14, h);
    const chip = (1 - ramp(0, 0.17, Math.abs(s - 0.39 + 0.26 * t))) * ramp(0.33, 1, radius);
    const rise = h + lean * s + tilt * t - 0.41 * seam - 0.26 * chip;
    const contact = ramp(-0.08, 0.54, rise);
    const edge = ramp(0.02, 0.11, crack) * (1 - ramp(0.11, 0.2, crack));
    const hue = value * (0.70 + 0.30 * contact + 0.18 * edge - 0.17 * chip - 0.18 * seam);
    const ochre = warmth + 0.19 * s - 0.14 * t;
    const soil = (1 - ramp(0.10, 0.52, Math.abs(s + dip * t + pocket + 0.43))) * ramp(-0.36, 0.26, t);
    const stain = ramp(0.08, 0.38, s - 0.36 * t + pocket) * (1 - ramp(0.04, 0.46, Math.abs(t + dip + 0.22)));
    const moss = clamp(0.18 + 0.78 * soil + 0.54 * stain + 0.46 * seam + 0.40 * chip + 0.19 * (1 - contact));
    verts.push(X, rimHeight(X, Z) + lift * rise, Z);
    coords.push(0.20 + 0.80 * contact, 0.88 * seam + 0.12 * chip);
    paint.push(Math.round((82 + 11 * ochre) * hue), Math.round(70 * hue),
      Math.round((55 - 10 * ochre) * hue), Math.round(255 * moss));
  };
  for (const [row, [radius, h]] of profile.entries()) {
    for (let j = 0; j < ring; j++) {
      const k = Math.floor(j / 4), next = (k + 1) % outline.length;
      const corner = n => 0.79 + 0.40 * hash(n + 49, id);
      const a = corner(k) * (1 - j % 4 / 4), b = corner(next) * (j % 4 / 4);
      const r = radius * (1 + 0.06 * (hash(id, j) - 0.5));
      point(r * (a * outline[k][0] + b * outline[next][0]),
        r * (a * outline[k][1] + b * outline[next][1]), h, radius);
      if (!row) continue;
      const l = start + row * ring + j, right = start + row * ring + (j + 1) % ring;
      idx.push(l - ring, l, right - ring, l, right, right - ring);
    }
  }
  const centre = verts.length / 3;
  point(0, 0, 1.06, 0);
  point(0, 0, -1.55, 0);
  for (let j = 0; j < ring; j++) {
    const k = (j + 1) % ring;
    idx.push(centre, centre - ring + k, centre - ring + j, centre + 1, start + j, start + k);
  }
}


// Compact rosettes root in the narrow soil pockets between the plates.
// A triangular section on each folded blade catches the side light.
const pockets = [
  [-314.51, -510.29, 0.08],  [-314.16, -510.16, 0.12],
  [-314.37, -509.72, 0.08],  [-314.24, -508.96, 0.09],
  [-313.48, -508.23, 0.12],  [-313.67, -508.03, 0.19],
  [-313.38, -506.89, 0.12],  [-312.74, -506.16, 0.19],
  [-312.98, -505.9, 0.15],  [-313.8, -509.86, 0.12],
  [-314.72, -510.52, 0.12],  [-314.75, -510.62, 0.08],
  [-314.39, -509.77, 0.14],  [-313.99, -509.04, 0.18],
  [-313.95, -508.56, 0.12],  [-313.85, -508.33, 0.1],
  [-313.38, -507.67, 0.15],  [-313.12, -507.69, 0.09],
  [-313.39, -507.18, 0.12],  [-313.45, -506.64, 0.09],
];
for (const [i, [x, z, length]] of pockets.entries()) {
  for (let j = 0; j < 8 + i % 5; j++) {
    const start = verts.length / 3;
    bladeBases.push(start);
    const angle = 2.4 * j + i, u = Math.cos(angle), v = Math.sin(angle);
    const blade = length * (0.64 + 0.68 * hash(j, i + 248));
    const reach = blade * (0.14 + 0.62 * hash(i + 82, j));
    const width = length * (0.054 + 0.049 * hash(i, j + 385));
    const X = x + u * length * 0.46, Z = z + v * length * 0.46;
    const base = rimHeight(X, Z);
    const leaf = (along, sideways, h, rgb) => {
      const a = X + u * reach * along - v * width * sideways;
      const b = Z + v * reach * along + u * width * sideways;
      verts.push(a, base + h * blade, b);
      coords.push(1, 0);
      paint.push(...rgb, 0);
    };
    leaf(0, 0, -0.24, [11, 24, 7]);
    leaf(0.21, -1, 0.38, [47, 78, 14]);
    leaf(0.21, 1, 0.38, [39, 64, 11]);
    leaf(0.30, 0, 0.39, [29, 54, 11]);
    leaf(1, 0.18, 1, [74, 115, 23]);
    for (let k = 0; k < 3; k++) {
      const a = start + 1 + k, b = start + 1 + (k + 1) % 3;
      idx.push(start, b, a, start + 4, a, b);
    }
  }
}

const model = new THREE.BufferGeometry();
model.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
model.setIndex(idx);
model.computeVertexNormals();
model.computeBoundingBox();
const modelCount = verts.length / 3;
const nrm = new THREE.Vector3();
// Bake cast occlusion between the new overlapping blocks and the wall.
// A local AABB tree bounds this offline ray pass; no runtime BVH or AO pass.
const points = Array.from({ length: modelCount }, (_, i) =>
  new THREE.Vector3().fromBufferAttribute(model.attributes.position, i));
if (process.argv.includes('--check')) {
  // Check the Float32 positions that are exported, against the terrain
  // triangles seen at walking distance, including the edges of each root.
  const lift = ({ x, y, z }) => y - rimHeight(x, z);
  let plateDepth = Infinity, bladeDepth = Infinity, clearance = Infinity, high = 0;
  for (const base of plateBases) {
    for (let j = 0; j < ring; j++) plateDepth = Math.min(plateDepth, -lift(points[base + j]));
  }
  for (const base of bladeBases) bladeDepth = Math.min(bladeDepth, -lift(points[base]));
  if (!(plateDepth > 0 && bladeDepth > 0)) throw Error('Exposed rim plate or grass root');

  // The woodland walk runs east on z = -510 and ends at x = -315.25.
  // As long as all new faces lie beyond it, the closest pair must be
  // the endpoint and one of their projected edges.
  const end = new THREE.Vector3(-315.25, 0, -510);
  const edge = new THREE.Line3(), nearest = new THREE.Vector3();
  for (let i = rimIndices; i < idx.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = idx[i + j], b = idx[i + (j + 1) % 3];
      if (!(points[a].x > end.x)) throw Error('Rim geometry enters the walk');
      if (a < bladeBases[0]) high = Math.max(high, lift(points[a]));
      edge.set(points[a], points[b]);
      edge.start.y = edge.end.y = 0;
      edge.closestPointToPoint(end, true, nearest);
      clearance = Math.min(clearance, nearest.distanceTo(end));
    }
  }
  if (!(clearance >= 0.60 && high > 0 && high <= 0.22)) throw Error('Rim clearance or crest changed');
  console.log('Rim check (m)', { plates: plateBases.length, blades: bladeBases.length,
    plateDepth, bladeDepth, clearance, high });
}

const triangles = [];
const runs = new Uint32Array(idx.length);
for (let i = 0; i < idx.length; i += 3) {
  const a = points[idx[i]], b = points[idx[i + 1]], c = points[idx[i + 2]];
  triangles.push({ a, b, c, offset: i, mid: a.clone().add(b).add(c).multiplyScalar(1 / 3) });
}
// Keep each 64-face shelfRaycast run spatially local. Write it in
// original strip order for vertex reuse. Reordering the output indices
// after computing normals leaves the bake and all triangles untouched.
function partition(list, first = 0) {
  if (list.length <= 64 && first !== null) {
    let k = first * 3;
    for (const { offset } of list.sort((a, b) => a.offset - b.offset)) {
      runs[k++] = idx[offset];
      runs[k++] = idx[offset + 1];
      runs[k++] = idx[offset + 2];
    }
    first = null;
  }
  const box = new THREE.Box3();
  for (const { a, b, c } of list) box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
  if (list.length <= 12) return { box, list };
  const e = box.getSize(new THREE.Vector3());
  const axis = e.x > e.y && e.x > e.z ? 'x' : e.y > e.z ? 'y' : 'z';
  list.sort((a, b) => a.mid[axis] - b.mid[axis]);
  const half = first === null ? list.length >> 1 : 64 * Math.ceil(list.length / 128);
  return { box, left: partition(list.slice(0, half), first), right: partition(list.slice(half), first === null ? null : first + half) };
}
const tree = partition(triangles);
const ray = new THREE.Ray(), hit = new THREE.Vector3();
function nearest(node, d) {
  if (!node.box.containsPoint(ray.origin) &&
      (!ray.intersectBox(node.box, hit) || hit.distanceToSquared(ray.origin) >= d * d)) return d;
  if (!node.list) return nearest(node.right, nearest(node.left, d));
  for (const { a, b, c } of node.list) {
    if (ray.intersectTriangle(a, b, c, false, hit)) d = Math.min(d, hit.distanceTo(ray.origin));
  }
  return d;
}
const directions = Array.from({ length: 40 }, (_, j) => {
  const y = (j + 0.5) / 20 - 1, r = Math.sqrt(1 - y * y);
  return new THREE.Vector3(Math.sin(j * 2.4) * r, y, Math.cos(j * 2.4) * r);
});
for (const [i, p] of points.entries()) {
  nrm.fromBufferAttribute(model.attributes.normal, i);
  ray.origin.copy(p).addScaledVector(nrm, 0.045);
  let blocked = 0, sum = 0;
  for (const dir of directions) {
    const weight = nrm.dot(dir) * (1 + dir.y * 0.53);
    if (weight <= 0) continue;
    ray.direction.copy(dir);
    blocked += weight * (1 - ramp(0.02, 9, nearest(tree, 9)));
    sum += weight;
  }
  // The weather coordinates carry open sky and crevice depth. Tint all
  // faces here, so the broad cast shadows are also visible in the GLB.
  const cleft = coords[i * 2 + 1], occlusion = blocked / sum;
  const light = coords[i * 2] * (1 - 0.55 * occlusion) * (1 - 0.38 * cleft);
  coords[i * 2] = 1 - occlusion;
  for (let channel = 0; channel < 3; channel++) {
    paint[i * 4 + channel] = Math.round(paint[i * 4 + channel] * light);
  }
}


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
  TEXCOORD_0: accessor(Uint16Array.from(coords, v => Math.round(65535 * v)), 'VEC2', 5123, { normalized: true }),
  COLOR_0: accessor(new Uint8Array(paint), 'VEC4', 5121, { normalized: true }),
}, indices: accessor(runs, 'SCALAR', 5125) };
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
console.log({ vertices: modelCount, spurs: spurs.length + shoulders.length, roots: roots.length, triangles: idx.length / 3, buried, boundary: 2 * (cols + rows),
  modelBytes: glb.length, textureBytes: png.length });
