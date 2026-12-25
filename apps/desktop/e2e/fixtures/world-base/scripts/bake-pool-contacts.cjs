'use strict';

// Run with Node 24 after prepare.cjs. Pass --check to compare without writing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const url = file => pathToFileURL(path.join(root, file)).href;
const vendor = 'upstream/petalwake/vendor/three/';
const three = url(vendor + 'build/three.module.js');

const { crc32, deflateSync } = require('node:zlib');
const THREE = require(path.join(root, vendor, 'build/three.module.js'));
const size = 1024, stride = size * 3 + 1;
const pixels = Buffer.alloc(size * stride);
const dir = path.join(root, 'assets/station-foliage-2026-11-27/cascade-rocks');
const commit = require('../sources.json').petalwake.commit;
const assets = path.join(root, '.local', 'petalwake-' + commit, 'assets/terrain');
const meta = require(path.join(assets, 'meta.json'));
const { world, cell, n, hMin, hMax } = meta;
const bytes = fs.readFileSync(path.join(assets, 'height.u16'));
assert.equal(bytes.length, n * n * 2);
const heights = new Uint16Array(bytes.buffer, bytes.byteOffset, n * n);
const { gravelShelf } = require('../src/shore-water.js');
const shelf = new Map(gravelShelf(meta));
for (const [index, y] of shelf) {
  // No incident triangle may enter the walking strip.
  const x = (index % n + .5) * cell - world / 2;
  const z = (Math.floor(index / n) + .5) * cell - world / 2;
  assert.ok(Number.isInteger(index) && index >= 0 && index < n * n && y < 0);
  assert.ok(z + cell < -491 || x + cell < -216.5);
}
function heightAt(x, z) {
  x = (x + world / 2) / cell - 0.5;
  z = (z + world / 2) / cell - 0.5;
  const i = Math.floor(x) + Math.floor(z) * n;
  const h = k => shelf.get(k) ?? Math.fround(hMin + heights[k] * ((hMax - hMin) / 65535));
  const row = j => h(j) + (h(j + 1) - h(j)) * (x % 1);
  return row(i) * (1 - z % 1) + row(i + n) * (z % 1);
}

// Project each water-facing rock at three tide levels. A depth sample of
// the terrain alone misses the shelf overhangs. The first three normal
// layers have unused alpha and share the existing filtered GPU upload.
function bakePoolContacts(rocks, centre) {
  const width = size, height = size;
  const scale = width / 64;
  const radius = 1.25 * scale;
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  const p = a.clone(), q = a.clone();
  function segment(start, end, slice) {
    const dx = end.x - start.x, dz = end.z - start.z;
    const lengthSq = dx * dx + dz * dz;
    if (!lengthSq) return;
    const x0 = Math.max(0, Math.ceil(Math.min(start.x, end.x) - radius));
    const x1 = Math.min(width - 1, Math.floor(Math.max(start.x, end.x) + radius));
    const z0 = Math.max(0, Math.ceil(Math.min(start.z, end.z) - radius));
    const z1 = Math.min(height - 1, Math.floor(Math.max(start.z, end.z) + radius));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const px = x - start.x, pz = z - start.z;
      const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / lengthSq));
      const distance = Math.sqrt((px - dx * t) ** 2 + (pz - dz * t) ** 2);
      const index = z * stride + 1 + x * 3 + slice;
      if (distance < radius) pixels[index] = Math.max(pixels[index], Math.round(255 * (1 - distance / radius)));
    }
  }
  rocks.updateWorldMatrix(true, true);
  for (const rock of rocks.children) {
    const { index, attributes: { position } } = rock.geometry;
    const count = index ? index.count : position.count;
    const vertex = (v, i) => {
      v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(rock.matrixWorld);
      v.x = (v.x - centre.x + 32) * scale - .5;
      v.z = (v.z - centre.z + 32) * scale - .5;
    };
    if (!rock.geometry.boundingBox) rock.geometry.computeBoundingBox();
    const bounds = rock.geometry.boundingBox.clone().applyMatrix4(rock.matrixWorld);
    if (bounds.min.y > .32 || bounds.max.y < -.32) continue;
    for (let i = 0; i < count; i += 3) {
      vertex(a, i); vertex(b, i + 1); vertex(c, i + 2);
      const lo = Math.min(a.y, b.y, c.y), hi = Math.max(a.y, b.y, c.y);
      for (let slice = 0; slice < 3; slice++) {
        const h = (slice - 1) * .32;
        if (lo > h || hi <= h) continue;
        // One vertex lies on the opposite side of the slice from both others.
        const solo = (a.y > h) === (b.y > h) ? c : (a.y > h) === (c.y > h) ? b : a;
        const left = solo === a ? b : a, right = solo === c ? b : c;
        p.lerpVectors(solo, left, (h - solo.y) / (left.y - solo.y));
        q.lerpVectors(solo, right, (h - solo.y) / (right.y - solo.y));
        segment(p, q, slice);
      }
    }
  }
}

function chunk(name, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(name, 4);
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}

// Ground occlusion at the gravel bar. A 16 m square resolves a pebble
// separately from its neighbour. Project the actual exposed triangles,
// then integrate the local horizon over eight directions on the beach.
function bankShade(stones, floor) {
  const scale = size / 16, height = new Float32Array(size * size);
  const point = stones.geometry.getAttribute('position');
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
  const read = (v, i) => {
    v.fromBufferAttribute(point, i).applyMatrix4(stones.matrixWorld);
    v.x = (v.x + 219) * scale - .5;
    v.z = (v.z + 503) * scale - .5;
  };
  for (let i = 0; i < point.count; i += 3) {
    read(a, i); read(b, i + 1); read(c, i + 2);
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
    const x1 = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const z0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z)));
    const z1 = Math.min(size - 1, Math.floor(Math.max(a.z, b.z, c.z)));
    b.sub(a); c.sub(a);
    const det = b.x * c.z - b.z * c.x;
    if (Math.abs(det) < 1e-7) continue;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const u = ((x - a.x) * c.z - (z - a.z) * c.x) / det;
      const v = ((z - a.z) * b.x - (x - a.x) * b.z) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y = a.y + u * b.y + v * c.y - floor((x + .5) / scale - 219, (z + .5) / scale - 503);
      height[z * size + x] = Math.max(height[z * size + x], y * scale);
    }
  }
  const data = Buffer.alloc(size * (size + 1));
  const rays = [];
  for (let i = 0; i < 8; ++i) {
    const angle = i * Math.PI / 4;
    rays.push([1, 2, 3, 5, 8, 12, 17, 23].map(r => {
      const dx = Math.round(r * Math.cos(angle)), dz = Math.round(r * Math.sin(angle));
      return { offset: dx + dz * size, radius: Math.hypot(dx, dz) };
    }));
  }
  for (let z = 23; z < size - 23; z++) for (let x = 23; x < size - 23; x++) {
    const index = z * size + x;
    let sum = 0;
    for (const ray of rays) {
      let horizon = 0;
      for (const { offset, radius } of ray) {
        const h = height[index + offset];
        if (h > 0) horizon = Math.max(horizon, h * h / (h * h + radius * radius) * (1 - radius / 24));
      }
      sum += horizon;
    }
    data[z * (size + 1) + x + 1] = Math.round(255 * sum / rays.length);
  }
  return data;
}

async function main() {
  const hook = registerHooks({ resolve(specifier, ctx, next) {
    if (specifier === 'three') return { url: three, shortCircuit: true };
    if (specifier.startsWith('three/addons/')) return { url: url(vendor + 'examples/jsm/' + specifier.slice(13)), shortCircuit: true };
    return next(specifier, ctx);
  } });
  try {
    const { River } = await import(url('upstream/petalwake/src/world/river.js'));
    const { placeCascadeRocks } = await import(url('src/cascade-rocks.js'));
    const { GLTFLoader } = await import(url(vendor + 'examples/jsm/loaders/GLTFLoader.js'));
    const load = name => {
      const b = fs.readFileSync(path.join(dir, name + '.glb'));
      return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
    };
    const terrain = { heightAt, cell };
    const river = new River(terrain, meta, { cloudTex: new THREE.Texture() });
    const wall = await load('cascade-gorge'), gltf = await load('cascade-rocks');
    const gorge = wall.scene.getObjectByName('cascade-gorge');
    const { group } = placeCascadeRocks({ terrain, river }, gltf, gorge, null, null);
    bakePoolContacts(group, river.fall.impact);
    const { groundFor } = await import(url('src/island-ground.js'));
    save('bank-shade', bankShade(group.getObjectByName('cascade-bank-stones'), groundFor(heightAt, cell)), 0);
    save('pool-contacts', pixels, 2);
  } finally {
    hook.deregister();
  }
}

function save(name, rows, colourType) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = colourType;
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  const file = path.join(root, 'src', name + '.png');
  if (process.argv.includes('--check')) assert.ok(fs.readFileSync(file).equals(png), 'Outdated ' + name);
  else fs.writeFileSync(file, png);
  console.log(name, size, 'pixels per side,', png.length, 'bytes');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
