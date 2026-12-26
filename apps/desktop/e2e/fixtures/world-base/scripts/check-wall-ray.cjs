'use strict';

// CPU only. Compare against the pre-batching vending-spill query on static walls.
// node scripts/check-wall-ray.cjs [world-base]
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = process.argv[2] || path.resolve(__dirname, '..');
  const url = relative => pathToFileURL(path.resolve(root, relative)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);
    const { makeWallRay } = await import(url('src/weathering-decals.js'));
    const firstHit = makeWallRay(), ray = new T.Raycaster();
    const front = new T.MeshStandardMaterial(), back = new T.MeshStandardMaterial({ side: T.BackSide });
    const grid = new T.PlaneGeometry(4, 4, 18, 18);
    const flat = grid.toNonIndexed();
    flat.setDrawRange(3, flat.attributes.position.count - 6);
    const grouped = grid.clone();
    grouped.addGroup(0, grouped.index.count, 1);

    let captured, splits = 0, samples = 0, hits = 0;
    function wall(geometry, material = front, z = 0, angle = 0) {
      const mesh = new T.Mesh(geometry, material);
      mesh.position.z = z;
      mesh.rotation.y = angle;
      mesh.scale.set(1.25, 0.75, 1.5);
      mesh.updateMatrixWorld();
      geometry.computeBoundingBox();
      // Observe the actual sorted accumulator while leaving Three's triangle tests intact.
      mesh.raycast = function (caster, list) {
        captured = list;
        if (geometry.drawRange.count <= 128 * 3) splits++;
        T.Mesh.prototype.raycast.call(this, caster, list);
      };
      return { mesh, box: geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld) };
    }
    const pane = wall(grid), twin = wall(flat), nearer = wall(grid, front, 0.25);
    const angled = wall(flat, front, -0.1, 0.53), reverse = wall(grid, back);
    const multi = wall(grouped, [front, back]);
    const down = new T.Vector3(0, 0, -1);
    function check(targets, x = 0, y = 0, far = 3, dir = down, z = 2) {
      const origin = new T.Vector3(x, y, z);
      const saved = targets.map(t => ({ ...t.mesh.geometry.drawRange }));
      ray.set(origin, dir);
      ray.far = far;
      const meshes = targets.filter(t => ray.ray.intersectsBox(t.box)).map(t => t.mesh);
      const expected = ray.intersectObjects(meshes, false);
      captured = [];
      const first = firstHit(targets, origin, dir, far);
      assert.equal(first, captured[0]);
      assert.equal(first?.object, expected[0]?.object);
      assert.deepEqual(captured, expected); // Includes face indices, distances, positions, normals, UV and tie order.
      assert.deepEqual(targets.map(t => t.mesh.geometry.drawRange), saved);
      samples++;
      hits += expected.length;
      return first;
    }

    // Central shared vertex spans several ranges. Equal-distance panes must keep input order.
    assert.equal(check([pane, twin]).object, pane.mesh);
    assert.equal(check([twin, pane]).object, twin.mesh);
    assert.equal(check([pane, nearer]).object, nearer.mesh);
    // Compare the actual transformed Three distance at and just below the inclusive bound.
    const distance = check([pane]).distance;
    assert.equal(check([pane], 0, 0, distance).distance, distance);
    assert.equal(check([pane], 0, 0, distance - distance * Number.EPSILON), undefined);
    assert.equal(check([reverse]), undefined);
    assert.equal(check([multi, reverse], 0, 0, 3, down.clone().negate(), -2).face.materialIndex, 1);
    for (const x of [-2.5, -2.48, 0, 0.03, 2.48, 2.5, 2.51]) {
      for (const y of [-1.5, -1.49, 0, 1.49, 1.5]) {
        check([twin, pane], x, y);
        check([angled, nearer], x, y, 2.55, new T.Vector3(-0.25, -0.09, -1).normalize());
      }
    }
    assert.ok(splits > 0, 'Did not exercise the range traversal');
    const saved = { ...flat.drawRange };
    const fail = wall(flat);
    fail.mesh.raycast = () => { throw Error('test interruption'); };
    assert.throws(() => firstHit([fail], new T.Vector3(0, 0, 2), down, 3), /test interruption/);
    assert.deepEqual(flat.drawRange, saved);
    check([twin, pane]);
    console.log('PASS wall rays:', samples, 'queries,', hits, 'ordered intersections, draw ranges restored');
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
