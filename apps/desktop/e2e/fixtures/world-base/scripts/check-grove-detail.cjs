'use strict';

// CPU only. node scripts/check-grove-detail.cjs [world-base]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

function forest(rng) {
  const ctx = {
    groundY: (x, z) => 20 + .033 * x + .01 * z, slope: () => .125,
    terrain: { cell: 1.5 }, island: { town: { nameAt: () => false } }, isWater: () => false,
    cover: () => 1, inStation: () => false, obstacle: () => false,
    roadDist: x => ({ over: Math.abs(x) - 4 }),
  };
  const trees = [], bushes = [];
  for (let i = -12; i <= 12; ++i) for (let j = -12; j <= 12; ++j) {
    const x = (i + rng()) * 9, z = (j + rng()) * 9, sx = 1 + rng() * .85;
    if (rng() > .55 || Math.abs(x) < 11) continue;
    trees.push({ x, z, y: ctx.groundY(x, z) - .2, sx, sy: sx * (.73 + .54 * rng()), sz: sx,
      yaw: rng() * 6.28, kind: 'broadleaf' + 'ABCD'[Math.floor(rng() * 4)] });
    if (rng() < .7) bushes.push({ x: x + 1, z: z + .7, r: .6 });
  }
  return { ctx, trees, bushes, seed: 2112, params: { forestScale: 230, forestLo: .25, treeline: [170, 300] } };
}

// Check the stored normals, including every use of shared blade vertices.
function checkGeometry({ geometry, name }, V) {
  const { position, normal } = geometry.attributes, index = geometry.index;
  for (const attr of Object.values(geometry.attributes)) {
    assert.equal(attr.count, position.count, name);
    assert(attr.array.every(Number.isFinite), name + ' non-finite attribute');
  }
  if (index) assert(index.array.every(i => Number.isInteger(i) && i >= 0 && i < position.count), name + ' bad index');
  const count = index ? index.count : position.count;
  assert(count > 0 && count % 3 === 0, name);
  assert(normal || name === 'vegetation-grove-contact', name + ' missing normals');
  const a = new V(), b = new V(), c = new V(), n = new V();
  const id = i => index ? index.getX(i) : i;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, id(i));
    b.fromBufferAttribute(position, id(i + 1));
    c.fromBufferAttribute(position, id(i + 2));
    const cross = b.sub(a).cross(c.sub(a));
    assert(cross.lengthSq() > 1e-20, name + ' degenerate face ' + i / 3);
    if (normal) for (let j = i; j < i + 3; ++j) {
      n.fromBufferAttribute(normal, id(j));
      assert(Math.abs(n.length() - 1) < 1e-5 && n.dot(cross) > 0, name + ' bad normal at corner ' + j);
    }
  }
  return count / 3;
}

// Orthographic, double sided. Both levels share the same origin and 40 px/m grid.
function mask(geometry, yaw, pitch) {
  const p = geometry.attributes.position, index = geometry.index;
  const size = 384, pixels = new Uint8Array(size * size);
  const a = Math.cos(yaw), b = Math.sin(yaw), u = Math.cos(pitch), v = Math.sin(pitch);
  const points = Array.from({ length: p.count }, (_, i) => {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    return [(a * x + b * z) * 40 + size / 2, (u * y + v * (a * z - b * x)) * 40 + size / 2];
  });
  const corner = i => points[index ? index.getX(i) : i];
  const edge = (x, y, s, t) => (x - s[0]) * (t[1] - s[1]) - (y - s[1]) * (t[0] - s[0]);
  for (let i = 0; i < (index?.count ?? p.count); i += 3) {
    const A = corner(i), B = corner(i + 1), C = corner(i + 2);
    const x0 = Math.ceil(Math.min(A[0], B[0], C[0])), x1 = Math.floor(Math.max(A[0], B[0], C[0]));
    const y0 = Math.ceil(Math.min(A[1], B[1], C[1])), y1 = Math.floor(Math.max(A[1], B[1], C[1]));
    assert(x0 >= 0 && y0 >= 0 && x1 < size && y1 < size, 'projection outside grid');
    for (let y = y0; y <= y1; ++y) for (let x = x0; x <= x1; ++x) {
      const ab = edge(x, y, A, B), bc = edge(x, y, B, C), ca = edge(x, y, C, A);
      if ((ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0)) pixels[x + y * size] = 1;
    }
  }
  return pixels;
}

function compareMasks(far, near, pitch) {
  const scores = [];
  let farArea = 0, nearArea = 0;
  for (let i = 0; i < 8; ++i) {
    const yaw = Math.PI * i / 8;
    const a = mask(far, yaw, pitch), b = mask(near, yaw, pitch);
    let both = 0, either = 0;
    for (let j = 0; j < a.length; ++j) {
      both += a[j] & b[j]; either += a[j] | b[j];
      farArea += a[j]; nearArea += b[j];
    }
    assert(either > 0, 'empty projection');
    scores.push(both / either);
  }
  const mean = scores.reduce((sum, x) => sum + x, 0) / scores.length;
  return { scores, mean, areaRatio: nearArea / farArea };
}

function checkOverlap(group, kind, pitch, previous) {
  const name = 'vegetation-grove-' + kind, far = group.getObjectByName(name), near = group.getObjectByName(name + '-near');
  assert(far && near, name + ' missing detail level');
  const { scores, mean } = compareMasks(far.geometry, near.geometry, pitch);
  const stats = [Math.min(...scores), mean, Math.max(...scores)].map(x => x.toFixed(3)).join('/');
  console.log(kind, '8-view IoU min/mean/max', stats, 'previous max', previous);
  assert(mean > previous, name + ' mean overlap did not improve');
}

// Compare the opaque crown only. Filling the alpha-cut sprig rectangles
// as solid leaves would overstate the change across the 60 m boundary.
async function checkCanopyLod(root, T) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  async function crown(id) {
    const file = path.join(root, 'assets/station-foliage-2026-11-27/canopy-grove', 'canopy-' + id + '.glb');
    const data = fs.readFileSync(file);
    const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
    const g = scene.getObjectByName('Foliage').geometry;
    const solid = [];
    for (let i = 0; i < g.index.count; i += 3) {
      const first = g.index.getX(i);
      if (g.attributes.uv.getX(first) < 0) solid.push(first, g.index.getX(i + 1), g.index.getX(i + 2));
    }
    g.setIndex(solid);
    checkGeometry({ geometry: g, name: 'canopy-' + id }, T.Vector3);
    return g.translate(0, -5, 0);
  }
  for (const id of 'abcd') {
    const near = await crown(id), far = await crown(id + '-far');
    const views = [0, .35, 1.3].map(pitch => compareMasks(far, near, pitch));
    console.log('canopy-' + id, 'side/oblique/overhead IoU, near/far area',
      views.map(v => [v.mean, v.areaRatio].map(x => x.toFixed(3)).join(',')).join(' / '));
    for (const { mean, areaRatio } of views) {
      assert(mean > .86 && Math.abs(areaRatio - 1) < .07, 'canopy-' + id + ' visible LOD mismatch');
    }
  }
}

// Exercise the actual keyboard path in both camera modes, including the
// tangent of the low west crown and cleanup of the shared wake uniforms.
async function checkWalk(url, T, U, obstacles) {
  const { groundFor } = await import(url('src/island-ground.js'));
  const { createTrailWalker, createShoreWalker } = await import(url('src/trail-walk.js'));
  const heights = groundFor((x, z) => x * z, 2);
  // At a cell centre the even diagonal connects (1,1) to (3,3).
  assert.equal(heights(2, 2), 5);
  assert.equal(heights(4, 2), 7);
  assert.equal(heights(-2, -2), 5);
  const dom = new EventTarget(), camera = new T.PerspectiveCamera(58, 1.6, .2, 16000);
  const island = { heightAt: (x, z) => 20 + .033 * x + .01 * z, terrain: { cell: 1.5 }, U };
  globalThis.window = new EventTarget();
  globalThis.document = {};
  const move = down => window.dispatchEvent(Object.assign(new Event(down ? 'keydown' : 'keyup'), { code: 'KeyW' }));
  try {
    const trail = createTrailWalker(island, camera, dom, obstacles);
    trail.setEnabled(true);
    trail.setView('third');
    move(true);
    let last = 0;
    const eye = new T.Vector3();
    for (let i = 0; i < 800; ++i) {
      const feet = trail.update(1 / 60);
      eye.copy(feet);
      eye.y += 1.52;
      const boom = eye.distanceTo(camera.position);
      if (i) assert(Math.abs(last - boom) < .25, 'sudden change in third-person distance');
      last = boom;
    }
    move(false);
    assert(trail.position.x >= -315.26 && trail.position.x < -315);
    assert.equal(trail.position.z, -510);
    trail.setView('first');
    assert(camera.position.distanceTo(eye) < 1e-5);
    trail.dispose();

    const field = U.uWake.value, map = U.uWakeTex.value;
    // A submerged floor guarantees contact even at a trough.
    const { Water } = await import(url('upstream/petalwake/src/world/water.js'));
    const { shingleHeight } = await import(url('src/shore-water.js'));
    const water = new Water({});
    const { uWaveA, uWaveB, uSea } = water.material.uniforms;
    // Forward-displace known vertices and recover their elevation at the
    // displaced XZ. The little three-wave beach roll is evaluated separately.
    for (let i = 0; i < 180; i++) {
      const px = -216.5 + i % 12 * .57, pz = -491 + Math.floor(i / 12) * .29, t = i * .41;
      let x = px, z = pz, y = 0;
      uWaveA.value.forEach((a, k) => {
        const b = uWaveB.value[k], phase = a.z * (a.x * px + a.y * pz) - b.x * t + b.z;
        const radius = uSea.value * .3 * a.w;
        x += a.x * radius * Math.cos(phase);
        z += a.y * radius * Math.cos(phase);
        y += radius * Math.sin(phase);
      });
      const u = x + 213.5, v = z + 489;
      const roll = Math.sin(6.6*u + 4.3*v - 2.2*t) + .47*Math.sin(11.2*u - 6.8*v - 3.3*t)
        + .26*Math.sin(16.7*u + 11.1*v + 2.4*t);
      y += .026 * roll * (1 - T.MathUtils.smoothstep(Math.hypot(u, v), 4, 7));
      assert(Math.abs(shingleHeight(water.material.uniforms, x, z, t) - y) < .0001);
    }
    const shore = createShoreWalker({ ...island, water, heightAt: () => -.42 }, camera, dom);
    shore.setEnabled(true);
    move(true);
    for (let i = 0; i < 25; ++i) shore.update(1 / 60, i / 60);
    assert.notEqual(U.uWakeTex.value, map);
    assert(U.uWakeTex.value.image.data.some(v => v > 0));
    move(false);
    for (let i = 0; i < 115; ++i) shore.update(1 / 60, (25 + i) / 60);
    assert.equal(U.uWakeTex.value, map);
    move(true);
    for (let i = 0; i < 25; ++i) shore.update(1 / 60, (140 + i) / 60);
    assert.notEqual(U.uWakeTex.value, map);
    shore.dispose();
    assert.equal(U.uWakeTex.value, map);
    assert.equal(U.uWake.value, field);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
}

async function main() {
  const root = process.argv[2] || path.resolve(__dirname, '..');
  const url = relative => pathToFileURL(path.resolve(root, relative)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(id, context, next) {
    if (id === 'three') return { url: three, shortCircuit: true };
    if (id.startsWith('three/addons/')) return { url: new URL('../examples/jsm/' + id.slice(13), three).href, shortCircuit: true };
    return next(id, context);
  } });
  try {
    const T = await import(three);
    await checkCanopyLod(root, T);
    const { U } = await import(url('upstream/petalwake/src/core/ctx.js'));
    const { rngFrom } = await import(url('src/scatter-common.js'));
    const { createGroveFloor } = await import(url('src/grove-floor.js'));
    const group = new T.Group();
    const stand = forest(rngFrom(43433));
    const { groundY } = stand.ctx;
    const grove = createGroveFloor({ ...stand, root: group, gradientMap: null, aerial: { island: { U } } });
    await checkWalk(url, T, U, grove.obstacles);
    assert.equal(group.children.length, grove.drawCalls);
    let faces = 0;
    for (const mesh of group.children) faces += checkGeometry(mesh, T.Vector3);
    // Check both runs of rock on the sloping test ground. Their open
    // bottom edges must stay buried, even at the downhill corners.
    const ledge = group.getObjectByName('vegetation-grove-ledge');
    const point = new T.Vector3(), matrix = new T.Matrix4();
    const { position } = ledge.geometry.attributes;
    grove.update(new T.Vector3(57, 65, 117));
    assert.equal(ledge.count, 7);
    for (let k = 0; k < ledge.count; k++) {
      ledge.getMatrixAt(k, matrix);
      let buried = 0;
      for (let i = 0; i < position.count; i++) {
        if (position.getY(i) >= -.295) continue;
        point.fromBufferAttribute(position, i).applyMatrix4(matrix);
        assert(point.y < groundY(point.x, point.z), 'exposed bottom edge');
        ++buried;
      }
      assert(buried > 0);
    }
    grove.update(new T.Vector3(57, 65, 225));
    assert.equal(ledge.count, 0);
    // Keep the new understory above the bank, clear of the western walking line.
    grove.update(new T.Vector3(-347, groundY(-347, -510) + 1.65, -510));
    for (const name of ['vegetation-grove-bank', 'vegetation-west-sapling']) {
      const mesh = group.getObjectByName(name);
      assert(mesh && mesh.count > 0, name);
      const vertices = mesh.geometry.attributes.position;
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, matrix);
        for (let i = 0; i < vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(matrix);
          const height = point.y - groundY(point.x, point.z);
          if (name === 'vegetation-grove-bank' && vertices.getY(i) < -.295) {
            assert(height < 0, 'exposed bank base');
          }
          if (height > 0 && height < 2.2) assert(Math.abs(point.z + 510) > 1.25, name + ' in walking line');
        }
      }
    }
    // Coarse leaf tips and rims must be actual fine-mesh corners. Compare against the best of eight views in 67946cda.
    for (const [kind, previous] of [['fern', .421], ['shrub', .805], ['rock', .986]]) {
      const name = 'vegetation-grove-' + kind;
      function anchors(suffix) {
        const { attributes: { position, color }, index } = group.getObjectByName(name + suffix).geometry;
        const corners = new Set(), faces = new Set(), blades = new Set();
        for (let i = 0; i < (index?.count ?? position.count); i += 3) {
          const tri = [i, i + 1, i + 2].map(j => {
            const k = index ? index.getX(j) : j;
            return [position, color].flatMap(a => [a.getX(k), a.getY(k), a.getZ(k)]).join(',');
          });
          for (const v of tri) corners.add(v);
          if (kind !== 'rock') continue;
          const first = tri.indexOf([...tri].sort()[0]); // Only the moss blades have a reverse face.
          const [a, b, c] = tri.slice(first).concat(tri.slice(0, first));
          if (faces.has([a, c, b].join(';'))) blades.add(tri.sort().join(';'));
          faces.add([a, b, c].join(';'));
        }
        return { corners, blades };
      }
      const far = anchors(''), near = anchors('-near');
      assert(far.corners.size < near.corners.size && far.corners.isSubsetOf(near.corners), name + ' displaced or recoloured anchors');
      if (kind === 'rock') assert(far.blades.size && far.blades.isSubsetOf(near.blades), 'missing or displaced moss blades');
      checkOverlap(group, kind, .18, previous);
    }
    // In 222d1a7a, even the best of the eight views reached only .750
    // and .650. The former solid crowns must fail this comparison.
    checkOverlap(group, 'side', .18, .750);
    checkOverlap(group, 'sapling', -.035, .650);
    console.log('PASS grove detail', grove.patches, 'patches,', group.children.length, 'meshes,', faces, 'source triangles');
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
