'use strict';

// CPU-only checks, using the fixture's real Three implementation and committed assets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const url = file => pathToFileURL(path.join(root, file)).href;
const vendor = 'upstream/petalwake/vendor/three/';
const three = url(vendor + 'build/three.module.js');

// Compare oriented triangles after normalising their starting corner. The
// middle model must reuse the actual painted near sprays, including their
// bend, not just the same number of opaque or differently lit cards.
function paintedSprays({ attributes, index }) {
  const points = Array.from({ length: attributes.position.count }, (_, i) =>
    ['position', 'normal', 'color', 'uv'].map(key => {
      const { array, itemSize } = attributes[key];
      return array.subarray(i * itemSize, (i + 1) * itemSize).join(',');
    }).join('/'));
  const masks = new Set();
  for (let i = 0; i < index.count; i += 3) {
    if (attributes.uv.getX(index.getX(i)) <= .5) continue;
    const face = [0, 1, 2].map(k => points[index.getX(i + k)]);
    const start = face.indexOf([...face].sort()[0]);
    masks.add([...face.slice(start), ...face.slice(0, start)].join(';'));
  }
  return masks;
}

async function checkModels(T) {
  const { GLTFLoader } = await import(url(vendor + 'examples/jsm/loaders/GLTFLoader.js'));
  const loader = new GLTFLoader();
  const { crownVolumes } = await import(url('src/sward-shadows.js'));
  const { mergeGeometries } = await import(url(vendor + 'examples/jsm/utils/BufferGeometryUtils.js'));
  const volumes = [];
  const files = ['harbour-cart/citrus.glb', 'cascade-rocks/cascade-gorge.glb'];
  files.push('river-sedge/river-sedge-a.glb', 'river-sedge/river-sedge-b.glb');
  const sprays = new Map();
  for (const tree of ['a', 'b', 'c', 'd']) for (const lod of ['', '-far', '-mid']) files.push(`canopy-grove/canopy-${tree}${lod}.glb`);
  const a = new T.Vector3(), b = a.clone(), c = a.clone();
  for (const file of files) {
    const data = fs.readFileSync(path.join(root, 'assets/station-foliage-2026-11-27', file));
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const { scene } = await loader.parseAsync(buffer, '');
    let triangles = 0;
    scene.traverse(o => {
      if (!o.isMesh) return;
      const { attributes, index } = o.geometry;
      const { position, normal, uv } = attributes;
      assert.equal(normal.count, position.count, file);
      if (file.startsWith('river-sedge/')) {
        // The clumps are vertex painted. Both sides must survive the
        // front-face-only batching step, with a separate normal per side.
        assert.equal(attributes.color.count, position.count, file);
        const faces = new Map();
        for (let i = 0; i < index.count; i += 3) {
          const corners = [0, 1, 2].map(n => index.getX(i + n));
          const coords = corners.map(k => a.fromBufferAttribute(position, k).toArray().join(','));
          const directed = coords.map((key, n) => key + '>' + coords[(n + 1) % 3]);
          const key = coords.sort().join('|');
          if (faces.has(key)) {
            const prior = faces.get(key);
            for (const edge of directed) assert.ok(!prior.includes(edge), file + ' repeated front');
            faces.delete(key);
          } else faces.set(key, directed);
        }
        assert.equal(faces.size, 0, file + ' missing back');
      } else assert.equal(uv.count, position.count, file);
      for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite), file);
      for (let i = 0; i < normal.count; i++) {
        assert.ok(Math.abs(a.fromBufferAttribute(normal, i).length() - 1) < 0.03, file + ' normal');
      }
      const vertex = (out, i) => out.fromBufferAttribute(position, index ? index.getX(i) : i);
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        vertex(a, i); vertex(b, i + 1); vertex(c, i + 2);
        assert.ok(b.sub(a).cross(c.sub(a)).lengthSq() > 1e-20, file + ' bad triangle');
        ++triangles;
      }
    });
    assert.ok(triangles > 0);
    const bounds = new T.Box3().setFromObject(scene);
    if (!file.startsWith('cascade-')) assert.ok(Math.abs(bounds.min.y) < 0.01, file + ' root height');
    if (/canopy-[a-d]\.glb$/.test(file)) sprays.set(file, paintedSprays(scene.getObjectByName('Foliage').geometry));
    if (file.includes('-mid')) {
      const g = scene.getObjectByName('Foliage').geometry;
      const lobes = volumes.at(-1), retained = paintedSprays(g);
      const near = sprays.get(file.replace('-mid', ''));
      assert.ok(retained.size > 0 && retained.size <= 32 * lobes);
      for (const triangle of retained) assert.ok(near.has(triangle), file + ' changed a painted near spray');
      assert.equal(g.index.count / 3 - retained.size, 40 * lobes, file + ' middle shell budget');
      // Seven five-sided stem segments and two tapered limbs at each fork.
      assert.ok(triangles - g.index.count / 3 <= 70 + 18 * ((lobes - 1) / 2));
    }
    if (file.includes('-far')) {
      assert.ok(triangles <= 304);
      // Keep the wood in the merged geometry, with the same crown mask as scatter-common.
      const parts = [];
      scene.traverse(o => {
        if (!o.isMesh) return;
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
        const mask = new Uint8Array(g.attributes.position.count).fill(o.userData.stationCrown === true ? 1 : 0);
        g.setAttribute('stationCrown', new T.BufferAttribute(mask, 1));
        parts.push(g);
      });
      volumes.push(crownVolumes(mergeGeometries(parts, false)).length);
    }
    console.log('PASS', file, triangles, 'triangles');
  }
  console.log('Crown shadow volumes', volumes);
  assert.deepEqual(volumes, [13, 13, 11, 11], 'One shadow volume per far canopy lobe (A–D), across UV seams');
}

async function checkHarbourLod(T) {
  const { Town } = await import(url('upstream/petalwake/src/world/town.js'));
  const box = new T.Box3(new T.Vector3(), new T.Vector3(1, 1, 1));
  const chunks = [[3, 6, 9], [0, 3, 0], [0, 0, 6]].map(index => ({
    box, mesh: new T.Mesh(new T.BufferGeometry()), index, level: 2,
  }));
  for (const [x, expected] of [[380, [6, 3, 0]], [900, [3, 0, 0]], [1, [9, 0, 6]], [380, [6, 3, 0]]]) {
    Town.prototype.update.call({ chunks, floaters: [], spinners: [] }, 0, 0, { position: new T.Vector3(x, 0, 0) });
    assert.deepEqual(chunks.map(c => c.mesh.geometry.drawRange.count), expected);
    assert.deepEqual(chunks.map(c => c.mesh.visible), expected.map(n => n > 0));
  }
  console.log('PASS empty town LODs hidden before material selection, restored on return');
}

async function checkDecals(T) {
  const { planWeatheringDecals } = await import(url('src/weathering-decals.js'));
  for (const indexed of [true, false]) {
    const plane = new T.PlaneGeometry(18, 6, 40, 20);
    const geometry = indexed ? plane : plane.toNonIndexed();
    const n = geometry.index?.count ?? geometry.attributes.position.count;
    geometry.addGroup(0, n, 0);
    geometry.setDrawRange(3, n - 6);
    const paint = new T.MeshBasicMaterial();
    const wall = new T.Mesh(geometry, paint);
    wall.position.set(0, 2, -4);
    wall.scale.set(0.85, 1.2, 1);
    wall.rotation.y = 0.18;
    const normal = [Math.sin(0.18), 0, Math.cos(0.18)];
    const input = { station: { root: new T.Group() }, roots: [wall], wallMaterials: new Set([paint]),
      explicit: [{ area: 'test', pos: [0, 2, -4], normal, width: 0.55, cell: 0 }] };
    const sliced = planWeatheringDecals(input);
    assert.equal(sliced.items.filter(it => it.area === 'test').length, 1);
    assert.deepEqual(geometry.drawRange, { start: 3, count: n - 6 });
    // Material groups always take the unsliced Three raycast path.
    wall.material = [paint];
    assert.deepEqual(planWeatheringDecals(input), sliced);
    console.log('PASS decal hit order and draw range, indexed =', indexed);
  }
}

async function checkStreetPropClearance() {
  const { indexStreetProps } = await import(url('src/vegetation-scatter.js'));
  const items = Object.freeze([
    { kind: 'wire', x: 0, z: 0, r: 20 },
    { kind: 'postbox', x: 5, z: 0, r: .25 },
    { kind: 'poleA', x: -3, z: 8, r: .25 },
    { kind: 'guardrail', x: -3, z: 0, r: .5 },
  ]);
  const near = indexStreetProps(items);
  assert.equal(near(0, 0, .5), false, 'wires do not block planting');
  assert.equal(near(-4, 0, .5), false, 'touching the combined radius is allowed');
  assert.equal(near(-3.99, 0, .5), true, 'include the prop radius and all equal-x entries');
  assert.equal(near(5.74, 0, .5), true, 'include props left of the query');
  assert.equal(near(5.6, .6, .5), false, 'use circular clearance, not just the x range');
  console.log('PASS street prop clearance');
}

async function checkRiverMask(T) {
  const { riverMask } = await import(url('src/vegetation-scatter.js'));
  const terrain = { cell: 1.5, heightAt: (x, z) => 10 + .2 * x + .1 * z };
  // Both surfaces cross the soil, with opposite windings. The water runs
  // out on the right, while the stone has its buried toe on the left.
  const face = (x, y, indices) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([
      x, y, 0, x + 5, y + (x > 0 ? 2 : 0), 0, x, y + .5, 5,
    ], 3));
    g.setIndex(indices);
    return g;
  };
  const { uBankMask, uBankRect } = riverMask(face(-3, 10, [0, 2, 1]), face(5, 10.6, [0, 1, 2]), terrain);
  const { width, height, data } = uBankMask.value.image, rect = uBankRect.value;
  const mask = (x, z) => data[Math.floor((z - rect.y) * height / rect.w) * width
    + Math.floor((x - rect.x) * width / rect.z)];
  assert.equal(mask(-1, 1), 255, 'underwater grass');
  assert.equal(mask(1, .4), 0, 'dry bank erased');
  assert.equal(mask(5.5, 1), 0, 'buried rock erased turf');
  assert.equal(mask(8, 1), 255, 'exposed stone grew grass');
  assert.equal(mask(8, 4), 0, 'bounding rectangle erased turf beyond triangle');
  console.log('PASS river mask, dry bank, submerged roots and exposed rock');
}

async function checkCascade(T) {
  const { River } = await import(url('upstream/petalwake/src/world/river.js'));
  const terrain = { heightAt: (_x, z) => z <= 40 ? 112.57 : -3 };
  const river = new River(terrain, { river: [[0, 0, 4.6], [0, 50, 4.6]] }, { cloudTex: new T.Texture() });
  const { attributes, index } = river.fallMesh.geometry;
  const { position, aFall, aFilament } = attributes;
  for (const attr of Object.values(attributes)) {
    assert.equal(attr.count, position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  assert.ok(index.array.every(n => n < position.count));
  const seams = new Map(), curtain = new Map(), foot = [];
  for (let i = 0; i < position.count; ++i) {
    if (aFall.getZ(i) === 1) {
      assert.ok(position.getY(i) < 0, 'jet ends below the water surface');
      foot.push(position.getZ(i));
    }
    if (Math.abs(aFilament.getX(i)) !== 1) continue;
    if (aFilament.getY(i) === -1) {
      const key = [attributes.aBank.getX(i), aFall.getZ(i)].join('/');
      if (!curtain.has(key)) curtain.set(key, []);
      curtain.get(key).push(i);
    }
    const key = [aFall.getW(i), aFall.getX(i), aFall.getZ(i)].join('/');
    if (!seams.has(key)) seams.set(key, []);
    seams.get(key).push(i);
  }
  const at = i => new T.Vector3().fromBufferAttribute(position, i);
  let joined = 0, split = 0;
  for (const pair of seams.values()) {
    if (pair.length < 2) continue;
    const [a, b] = pair;
    if (aFall.getZ(a) <= 0.54) {
      assert.equal(aFilament.getY(a) + aFilament.getY(b), 0);
      assert.ok(at(a).distanceTo(at(b)) < 1e-5, 'no daylight between lobes above separation');
      joined++;
    }
    if (aFall.getZ(a) === 1 && at(a).distanceTo(at(b)) > 0.06) split++;
  }
  assert.ok(joined > 0 && split >= 5);
  let closed = 0;
  for (const [a, b] of curtain.values()) {
    if (b === undefined) continue;
    assert.ok(at(a).distanceTo(at(b)) < 1e-5, 'central stream must be watertight');
    closed++;
  }
  assert.ok(closed > 0, 'connected lower curtain');
  console.log('PASS joined central curtain samples', closed);
  // A rounded free jet pairs its front and back at equal flow coordinates.
  // The central folds stay single-sided. Rim vertices are shared.
  const fronts = new Map(), sections = new Set();
  for (let i = 0; i < position.count; i++) {
    const k = aFall.getZ(i), q = aFilament.getX(i);
    if (k < .8 || k > .94 || Math.abs(q) === 1 || aFilament.getY(i) < 0) continue;
    const jet = aFilament.getZ(i), key = [jet, k, q].join('/');
    if (!fronts.has(key)) {
      fronts.set(key, i);
      continue;
    }
    const j = fronts.get(key);
    assert.equal(position.getY(i), position.getY(j));
    assert.equal(attributes.aBank.getX(i), attributes.aBank.getX(j));
    assert.ok(at(i).distanceTo(at(j)) > .06, 'bank jet has a rounded cross-section');
    sections.add(jet);
    fronts.delete(key);
  }
  assert.equal(fronts.size, 0);
  assert.equal(sections.size, 8);
  console.log('PASS rounded bank jets', sections.size);
  assert.ok(Math.max(...foot) - Math.min(...foot) > 2, 'stagger the landing depths');
  console.log('PASS cascade, joined seam samples', joined, 'split tips', split, 'triangles', index.count / 3);
}

async function checkShopSpill(T) {
  const { groundSpillFronts } = await import(url('src/shop-spill.js'));
  const root = new T.Group();
  root.position.set(-92, 7, 114);
  // The raised landing ends just short of the x = 0 sample and its bucket.
  // The original barycentric tolerance still includes this point.
  const paving = new T.Mesh(new T.PlaneGeometry(12, 6).rotateX(-Math.PI / 2));
  const step = new T.Mesh(new T.PlaneGeometry(2, 4).toNonIndexed().rotateX(-Math.PI / 2));
  step.position.set(-1.00005, .16, 0);
  root.add(step, paving);
  const fronts = [0, 3, 20].map(x => ({ center: [x, 0, 0], width: 2, normal: [0, 0, 1] }));
  const [door, next, empty] = groundSpillFronts(fronts, [root],
    { depth: 1.5, cell: .5, rayLift: .35 }, root.position);
  const ys = f => f.positions.filter((_, i) => i % 3 === 1);
  const close = (a, b) => Math.abs(a - b) < 1e-6;
  assert.ok(ys(door).every((y, i) => close(y, door.positions[i * 3] <= 0 ? .18 : .02)));
  assert.ok(ys(next).every(y => close(y, .02)));
  assert.equal(next.index.length, 4 * 3 * 6);
  assert.equal(door.index.length, 3 * 3 * 6, 'exclude quads that bridge the step');
  assert.equal(empty.index.length, 0);
  console.log('PASS spill grid, shared mesh, translated step, tolerant bucket boundary and empty front');
}

async function main() {
  const hook = registerHooks({ resolve(specifier, ctx, next) {
    if (specifier.startsWith('three/addons/')) {
      return { url: url(vendor + 'examples/jsm/' + specifier.slice(13)), shortCircuit: true };
    }
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, ctx);
  } });
  try {
    const T = await import(three);
    await checkModels(T);
    await checkCascade(T);
    await checkStreetPropClearance();
    await checkRiverMask(T);
    await checkHarbourLod(T);
    await checkDecals(T);
    await checkShopSpill(T);
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
