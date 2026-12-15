// Run under Node without a renderer. Verify the actual alley registration path.
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const url = p => pathToFileURL(path.resolve(__dirname, '..', p)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier.startsWith('three/addons/')) return {
      url: url('upstream/petalwake/vendor/three/examples/jsm/' + specifier.slice(13)), shortCircuit: true,
    };
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);
    const { GB, Frame } = await import(url('upstream/sakuragaoka/src/world/houses/gb.js'));
    const { addBackAlley, addDoorsteps } = await import(url('src/art-r1-city.js'));
    const { mulberry32 } = await import(url('upstream/sakuragaoka/src/core/ctx.js'));
    const { makeProps } = await import(url('upstream/sakuragaoka/src/world/houses/props.js'));
    const { createMaterials } = await import(url('upstream/sakuragaoka/src/core/materials.js'));
    const handling = [];
    const brush = {
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, clearRect() {},
      fillRect() {}, strokeRect() {}, fillText(text, ...args) {
        if (text === 'ワレモノ注意') handling.push(args);
      }, createLinearGradient: () => ({ addColorStop() {} }),
    };
    global.document = { createElement: () => ({ getContext: () => brush }) };
    const ctx = { mat: createMaterials({}), noOutline() {} };
    const root = new T.Group(), textures = [], base = 4.64;
    const m = new T.MeshToonMaterial({ vertexColors: true });
    const stats = addBackAlley({
      root, ctx, own: material => material.clone(), ownTexture: t => textures.push(t),
      frame: Frame.at(new GB(ctx), 0, 0, 0), M: { metal: m, concrete: m, plain: m, atlas: m },
      A: { rects: { cardboard: [0, 0, 1, 1] }, white: [.5, .5] }, sheet: { material: m }, yardY: base + .025,
    });
    const fittings = root.children.filter(o => o.name === 'alley-door-fittings');
    assert.equal(fittings.length, 1);
    const shade = root.getObjectByName('alley-pot-contact');
    assert.equal(shade.geometry.index.count / 3, stats.contactTriangles);
    assert(shade.geometry.attributes.normal.array.every((v, i) => i % 3 !== 1 || v > .99));
    const M = { plain: m, foliage: m.clone(), soil: m.clone() };
    function doorPots(centerX) {
      const batch = new GB(ctx), rng = mulberry32('art-r8-door-4-0');
      const corridor = Frame.at(batch, centerX, base, -131, Math.PI);
      const counts = addDoorsteps(corridor, M, makeProps({ M, lod: 2 }), {
        unit: 4, ground: true, floorY: .14, rng, avoid: [[-5.5, -4.5]],
      });
      const meshes = batch.flush(new T.Group());
      const leaves = meshes.find(o => o.material === M.foliage).geometry.attributes.position;
      const points = [];
      for (let i = 0; i < leaves.count; i++) {
        if (leaves.getX(i) < centerX - 2) points.push(leaves.getY(i));
      }
      return { counts, triangles: batch.tris, rng: rng(), top: Math.max(...points) };
    }
    const baseline = doorPots(3), current = doorPots(2);
    assert.equal(current.counts.pots, 3);
    assert.deepEqual(current.counts, baseline.counts);
    assert.equal(current.rng, baseline.rng);
    assert.equal(current.triangles, baseline.triangles);
    assert(current.top < baseline.top - .08, 'original spherical shrub remains in the rear bay');
    const mesh = fittings[0], { attributes: { position, uv, color, normal }, index } = mesh.geometry;
    assert.equal(index.count / 3, stats.fittingTriangles);
    assert(textures.includes(mesh.material.map));
    assert.equal(mesh.material.map.image.width * mesh.material.map.image.height, stats.fittingTexturePixels);
    assert.deepEqual(handling, [[787, 232, 150]]);
    assert(mesh.userData.noDecal && !mesh.castShadow);
    assert(uv.array.every(v => v >= 0 && v <= 1));
    for (const attr of [position, color, normal, uv]) assert(attr.array.every(Number.isFinite));
    const passage = new T.Box3(new T.Vector3(-3.9, base + .14, -132.07), new T.Vector3(7.9, base + 2.24, -131.26));
    // The existing pots were allocated a 50 cm wall strip. Only allow this
    // additional depth in their two actual low-level planting areas.
    const planting = [[2.97, 3.47], [-1.03, -.23]].map(([a, b]) =>
      new T.Box3(new T.Vector3(a, base + .139, -131.50), new T.Vector3(b, base + .62, -131)));
    const tri = new T.Triangle();
    for (let i = 0; i < index.count; i += 3) {
      tri.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      assert(tri.getArea() > 1e-10, 'degenerate fitting');
      if (passage.intersectsTriangle(tri)) {
        assert(planting.some(box => [tri.a, tri.b, tri.c].every(p => box.containsPoint(p))), 'new geometry intrudes on walkway');
      }
    }
    for (const x of [-2, 2, 6]) {
      const probe = (dx, y) => new T.Raycaster(new T.Vector3(x + dx, base + y, -132), new T.Vector3(0, 0, 1)).intersectObject(mesh);
      assert(probe(-.75, 2.42).every(hit => hit.point.z > -131.085), 'obscured light');
      assert(probe(0, 1.604)[0].point.z > -131, 'spyhole must be inside recess');
      assert(probe(0, 2.279)[0].point.z < -131, 'plate must project from lintel');
    }
    for (const x of [4.961, 5.189]) {
      const eye = new T.Vector3(5.7, 6.3, -132.05);
      const direction = new T.Vector3(x, base + 1.45, -131.228).sub(eye).normalize();
      const hit = new T.Raycaster(eye, direction).intersectObject(mesh)[0];
      assert(Math.abs(hit.point.z + 131.228) < .001, 'meter display hidden');
      assert(hit.uv.x > .41 && hit.uv.x < .5 && hit.uv.y < .3, 'meter face misses display tile');
    }
    for (const [x, radius, height] of [[3.22, .1041, .1205], [-.78, .1151, .1297], [-.48, .0848, .1105]]) {
      const probe = new T.Raycaster(new T.Vector3(x, base + .14 + height - .02, -131.75), new T.Vector3(0, 0, 1));
      const rim = probe.intersectObject(mesh).find(hit => Math.abs(hit.point.z + 131.245 + radius * 1.115) < .002);
      assert(rim, 'missing rolled pot rim at ' + x);
    }
    const shipping = new T.Raycaster(new T.Vector3(6, base + .35, -132.55), new T.Vector3(-1, 0, 0));
    assert(shipping.intersectObject(mesh).some(hit => hit.uv.x > .5), 'carton has no wall finish');
    // The top parcel is rotated in both the source geometry and the added
    // trim. Ray-test its lid and the printed side in the parcel's own basis.
    const parcel = Frame.at(new GB(ctx), 4.98, 4.78 + .42 + .34, -132.55, .3);
    for (const [u, v] of [[6 / 96, 56 / 64], [66 / 96, 56 / 64], [22 / 96, 19 / 64]]) {
      const x = (u - .5) * .337, y = .002 + (1 - v) * .196;
      const side = new T.Raycaster(parcel.w(x, y, .24), new T.Vector3(0, 0, -1).transformDirection(parcel.m));
      const { uv } = side.intersectObject(mesh)[0];
      assert(Math.abs(uv.x * 1024 - (772 + u * 240)) < .1, 'printed face U');
      assert(Math.abs((1 - uv.y) * 512 - (8 + v * 256)) < .1, 'printed face V');
    }
    const lid = new T.Raycaster(parcel.w(0, .35, 0), new T.Vector3(0, -1, 0));
    assert(lid.intersectObject(mesh)[0].uv.y < .12, 'top seam misses tape tile');
    console.log('PASS alley', stats.fittingTriangles, 'fitting triangles,', stats.contactTriangles,
      'contact triangles, seeded door pots, clear lamps and corridor');
  } finally {
    delete global.document;
    hook.deregister();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
