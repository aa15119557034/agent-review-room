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
// Stop at the first double ridge so a ray cannot bridge two headlands.
const cols = 152, rows = 112, stride = cols + 1, count = stride * (rows + 1);
const azimuth = i => -117 + 218 * (i + 16) / 168;
const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2);
const idx = [], shade = new Float32Array(count), colors = new Uint8Array(count * 4);
const side = angle => {
  const t = angle * Math.PI / 180;
  return [-dz * Math.sin(t) - dx * Math.cos(t), dx * Math.sin(t) - dz * Math.cos(t)];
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
];
let buried = 0;
for (let i = 0; i <= cols; ++i) {
  const a = azimuth(i);
  const [ux, uz] = side(a);
  let radius = 3;
  for (let j = 0; j <= rows; ++j) {
    const k = j * stride + i;
    const y = j - 0.1 + (hash(i + 16, j) - 0.5) * 0.34;
    const h = r => height(cx + ux * r, cz + uz * r);
    while (h(radius) < y && radius < 108) radius += 0.12;
    if (radius >= 108) throw Error('Missing wall at ' + a);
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
    const rim = ramp(0, 16, i) * ramp(0, 19, cols - i) * ramp(1.5, 7, j) * ramp(0, 10, rows - j);
    const stream = ramp(3.2, 13, Math.abs(a));
    let r = radius - lerp(-1.1, (face + reach) * lerp(0.36, 1, stream) * (1 - 0.96 * cut), rim);
    // Outer left jet of river.js, including room for its animation.
    const kFall = Math.sqrt((113.12 - y) / 114.27);
    const edge = -5.16 - 5.04 * kFall, forward = 44 - 28.4 * kFall;
    const margin = a - Math.atan2(edge, forward) * 180 / Math.PI;
    const opening = ramp(-8.5, -2.2, margin) * (1 - ramp(5.0, 11.0, margin));
    const safe = Math.min(radius + 0.22, Math.hypot(edge, forward) + 0.64);
    r = lerp(r, Math.max(safe, r), opening);
    const x = cx + ux * r, z = cz + uz * r;
    if (i === 0 || i === cols || j === 0 || j === rows) {
      if (height(x, z) >= y) buried++;
    }
    pos.set([x, y, z], k * 3);
    uv.set([i / cols, j / rows], k * 2);
    if (i && j) {
      const b = k - stride, c = k - 1, d = b - 1;
      if (hash(i + 16, j) > 0.5) idx.push(d, c, k, d, k, b);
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
    const radius = index => Math.hypot(source[index * 3] - cx, source[index * 3 + 2] - cz);
    const mean = (radius(k - stride) + radius(k + stride) + radius(k - 1) + radius(k + 1)) / 4;
    const r = lerp(radius(k), mean, 0.81 * taper * ramp(0, 3, i) * ramp(1.5, 4.5, j));
    const [ux, uz] = side(azimuth(i));
    pos[3 * k] = cx + ux * r;
    pos[3 * k + 2] = cz + uz * r;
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
  const warp = noise(x / 8, y / 11);
  const fleck = noise(x * 1.3, y * 1.8);
  const silt = noise(x / 3.1 + y * 0.17, y / 4.3);
  const mineral = noise(x * 0.7 + warp * 2, y * 0.071);
  const seam = noise(x * 0.15 + warp * 0.47, y * 0.24 + x * 0.056 + fleck * 0.04);
  const crack = (1 - ramp(0.005, 0.038, Math.abs(seam - 0.51))) * ramp(0.38, 0.66, silt);
  const flake = ramp(0.52, 0.66, fleck * 0.36 + silt * 0.43 + mineral * 0.21);
  const wash = 0.38 + 0.21 * flake + 0.23 * warp + 0.10 * fleck - 0.41 * crack;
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

// Static indexed mesh, with an occluded limestone vertex colour for offline viewing.
const buffers = [], bufferViews = [], accessors = [];
let total = 0;
function accessor(values, type, componentType, extra = {}) {
  const index = buffers.length;
  const buf = Buffer.from(values.buffer);
  bufferViews.push({ buffer: 0, byteOffset: total, byteLength: buf.length });
  accessors.push({ bufferView: index, componentType, count: type === 'SCALAR' ? values.length : count, type, ...extra });
  const padded = Buffer.alloc((buf.length + 3) & ~3);
  buf.copy(padded);
  buffers.push(padded);
  total += padded.length;
  return index;
}
geometry.computeBoundingBox();
const primitive = { attributes: {
  POSITION: accessor(pos, 'VEC3', 5126, { min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() }),
  NORMAL: accessor(normals, 'VEC3', 5126),
  TEXCOORD_0: accessor(uv, 'VEC2', 5126),
  COLOR_0: accessor(colors, 'VEC4', 5121, { normalized: true }),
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
console.log({ vertices: count, triangles: idx.length / 3, buried, boundary: 2 * (cols + rows),
  minAO: Math.min(...shade), modelBytes: glb.length, textureBytes: png.length });
