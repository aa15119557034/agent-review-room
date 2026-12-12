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

async function checkModels(T) {
  const { GLTFLoader } = await import(url(vendor + 'examples/jsm/loaders/GLTFLoader.js'));
  const loader = new GLTFLoader();
  const files = ['harbour-cart/citrus.glb', 'cascade-rocks/cascade-gorge.glb'];
  for (const tree of ['a', 'b']) for (const lod of ['', '-far']) files.push(`canopy-grove/canopy-${tree}${lod}.glb`);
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
      assert.equal(uv.count, position.count, file);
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
    if (file.includes('-far')) assert.ok(triangles <= 304);
    console.log('PASS', file, triangles, 'triangles');
  }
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

async function main() {
  const hook = registerHooks({ resolve(specifier, ctx, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, ctx);
  } });
  try {
    const T = await import(three);
    await checkModels(T);
    await checkHarbourLod(T);
    await checkDecals(T);
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
