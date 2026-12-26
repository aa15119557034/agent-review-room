// Run under Node with the pinned Petalwake assets. No browser or GPU required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.local');
const assets = process.argv[2] || path.join(cache, fs.readdirSync(cache).find(p => p.startsWith('petalwake-')), 'assets', 'town');
const upstream = p => pathToFileURL(path.join(root, 'upstream', 'petalwake', p)).href;
const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === 'three'
    ? { url: upstream('vendor/three/build/three.module.js'), shortCircuit: true }
    : next(specifier, context);
} });

async function run() {
  const T = await import('three');
  const { Town } = await import(upstream('src/world/town.js'));
  const { addHarbourFacades } = await import('../src/city-harbour.js');
  const town = new Town(null);
  town._material({ color: { image: { width: 1 } }, normal: {} }, { order: [] });
  for (const id of ['cairnwick', 'larkhaven']) {
    const meta = JSON.parse(fs.readFileSync(path.join(assets, id + '.json')));
    const bytes = fs.readFileSync(path.join(assets, id + '.bin'));
    town._add(meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  const [village, port] = town.towns;
  const original = village.casters.slice();
  const solids = town.solids.map(s => s.grid.slice());
  const spans = town.chunks.map(c => c.index.slice());
  const tris = town.tris;
  addHarbourFacades(town);
  town.group.updateMatrixWorld(true);
  assert.deepEqual(town.solids.map(s => s.grid), solids);
  assert.deepEqual(town.chunks.map(c => c.index), spans);
  const trim = village.group.getObjectByName('cairnwick-trim');
  const shutters = port.group.getObjectByName('port-shutters');
  assert.equal(trim.material, town.material);
  assert.equal(village.casters.length, original.length + 1);
  assert.equal(village.casters.at(-1), trim);
  assert.equal(port.casters.at(-1), shutters);
  assert.equal(town.tris - tris, (trim.geometry.index.count + shutters.geometry.index.count) / 3);
  assert(trim.geometry.attributes.aMw.array.every(m => m === 16));
  assert(shutters.geometry.attributes.aMw.array.every(m => m === 3));
  assert(town.material.fragmentShader.includes('float dif = saturate(ndl);'));
  assert(town.material.fragmentShader.includes('float patina ='));
  for (const attr of Object.values(trim.geometry.attributes)) {
    assert.equal(attr.count, trim.geometry.attributes.position.count);
    assert(attr.array.every(Number.isFinite));
  }
  // Dressed returns use the next UV tile above the packed town range.
  // Eave wood and slate stay in the original untextured trim branch.
  const uv = trim.geometry.attributes.aUv;
  let dressed = 0;
  for (let i = 0; i < uv.count; ++i) {
    const u = uv.getX(i) / 256, v = uv.getY(i) / 256;
    if (u < 128) continue;
    assert.ok(u < 129.1 && v > 0 && v < 1);
    dressed++;
  }
  assert.ok(dressed && dressed < uv.count);
  trim.geometry.computeBoundingBox();
  assert(village.box.containsBox(trim.geometry.boundingBox));
  const ray = (id, origin, direction) => {
    const building = town.buildings.find(b => b.id === id);
    const m = new T.Matrix4().makeRotationY(-T.MathUtils.degToRad(building.yaw)).setPosition(...building.pos);
    const local = ([x, y, z]) => new T.Vector3(-x, y, z);
    return new T.Raycaster(local(origin).applyMatrix4(m), local(direction).transformDirection(m), 0, 2);
  };
  const side = (y, z) => ray('v_inn', [7.2, y, z], [-1, 0, 0]);
  assert(!side(3.65, 5.2).intersectObject(trim).length, 'gable window obstructed');
  assert(!side(2.3, 3.1).intersectObject(trim).length, 'breast centre covered');
  const offsets = [];
  function compare(probe) {
    const base = probe.intersectObjects(original)[0], added = probe.intersectObject(trim)[0];
    assert(base && added, 'trim or surface missing');
    const offset = base.distance - added.distance;
    assert(offset > .01 && offset < .13, 'return depth ' + offset);
    offsets.push(Math.round(offset * 1000));
  }
  for (const y of [.67, 1.98, 3.30, 4.61]) compare(side(y, 4.1 - .037 * y));
  for (const y of [.79, 2.08, 3.37]) compare(side(y, 6.09 - .033 * y));
  for (const x of [.48, 2.63, 4.48]) {
    const probe = ray('v_longhouse_b', [x, 2.16, -1.1], [0, 0, 1]);
    assert(probe.intersectObject(trim).length, 'missing slate toe');
  }
  console.log('PASS Cairnwick', trim.geometry.index.count / 3, 'triangles in one town batch, relief mm',
    offsets.join(','), 'clear window and flue, unchanged collision grids and LOD spans');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => hook.deregister());
