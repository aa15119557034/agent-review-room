// Run with Node, no renderer: node scripts/check-station-trees.cjs [fixture-root]
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = process.argv[2] ?? path.resolve(__dirname, '..');
  const url = p => pathToFileURL(path.resolve(root, p)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier.startsWith('three/addons/')) return {
      url: url('upstream/petalwake/vendor/three/examples/jsm/' + specifier.slice(13)), shortCircuit: true,
    };
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);
    const source = file => import(url('upstream/sakuragaoka/src/' + file));
    const { createContext } = await source('core/ctx.js');
    const { buildPark } = await source('world/environment/park.js');
    const { bakeColors, terrainH } = await source('world/environment/common.js');
    const { GB, Frame } = await source('world/houses/gb.js');
    const { makeProps } = await source('world/houses/props.js');
    const { foliageMaterial } = await source('world/lib/foliage.js');
    const { refineStationTrees } = await import(url('src/station-trees.js'));
    const ctx = createContext({ scene: new T.Scene(), sunDir: new T.Vector3(0, 1, 0) });
    // No canvas needed for the allotment signs or soil.
    ctx.tex.draw = ctx.tex.sign = () => new T.Texture();
    buildPark(ctx, { fields: { veg: new T.Texture() } });
    const park = ctx.staticRoot.getObjectByName('env-park');
    const stem = park.children.find(o => o.geometry?.parameters?.radiusBottom === .15 &&
      o.position.distanceToSquared(new T.Vector3(91, 1.1, -9.2)) < 1e-8);
    assert.equal(stem?.geometry.parameters.radialSegments, 7);
    bakeColors(ctx, park);
    assert.equal(stem.geometry.type, 'BufferGeometry');
    assert.equal(stem.geometry.index.count, 84);
    const collider = ctx.physics.items.find(o => o.type === 'cyl' && o.cx === 91 && o.cz === -9.2);
    assert.equal(collider?.r, .2);

    // Replay the SEBB-7 garden prop at the RNG position and frame recorded
    // at buildLot -> P.tree. Do not require unrelated home atlas generation.
    const houses = ctx.addStatic(new T.Group());
    houses.name = 'houses';
    const gb = new GB(ctx);
    const M = { plain: ctx.mat.toon('#ffffff', { vertexColors: true, paint: .05 }), foliage: foliageMaterial(ctx) };
    const H = { ctx, M, lod: 1 };
    ctx.services.houses = { buildContext: H };
    const x = 48.05073942758609, z = 81.69684777143411;
    const frame = Frame.at(gb, x, ctx.L.heightAt(x, z), z, -Math.PI / 2);
    const r = ctx.rng('lot-SEBB-7');
    for (let i = 0; i < 324; i++) r();
    makeProps(H).tree(frame, 0, 0, 0, 1.310732503887266, r, 'olive');
    gb.flush(houses, 'houses');
    const oliveStem = houses.children.find(o => o.material === M.plain);
    assert.equal(oliveStem.geometry.index.count, 72);

    const crown = (group, x, z, count) => {
      const parts = group.children.filter(o => o.material === M.foliage &&
        (group === houses || Math.hypot(o.position.x - x, o.position.z - z) < 1.4));
      assert.equal(parts.length, count);
      const box = new T.Box3();
      for (const part of parts) box.expandByObject(part, true);
      return { parts, box };
    };
    const olive = crown(houses, x, z, 1);
    const maple = crown(park, 91, -9.2, 9);
    refineStationTrees(ctx);
    assert.equal(stem.parent, null, 'original baked maple stem remains');
    assert.equal(oliveStem.geometry.index.count, 0, 'original olive stem remains');
    assert.ok(ctx.physics.items.includes(collider) && collider.r === .2);
    ctx.staticRoot.updateMatrixWorld(true);

    function check(kind, original, x, z, ground) {
      const tree = ctx.staticRoot.getObjectByName('station-' + kind + '-branches');
      assert.ok(tree?.castShadow && tree.receiveShadow, kind + ' missing shadow flags');
      const contact = new Set();
      const leaves = new T.Box3();
      const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
      let faces = 0;
      for (const mesh of [tree, ...original.parts]) {
        assert.ok(mesh.parent && mesh.visible, kind + ' missing tree part');
        const { attributes, index } = mesh.geometry;
        const { position, color } = attributes;
        for (const attr of Object.values(attributes)) {
          assert.equal(attr.count, position.count);
          assert.ok(attr.array.every(Number.isFinite), kind + ' invalid attribute');
        }
        assert.ok(index.count > 0 && index.count % 3 === 0);
        for (let i = 0; i < index.count; i += 3) {
          a.fromBufferAttribute(position, index.getX(i));
          b.fromBufferAttribute(position, index.getX(i + 1));
          c.fromBufferAttribute(position, index.getX(i + 2));
          const area = b.sub(a).cross(c.sub(a)).lengthSq();
          assert.ok(area > 0 && Number.isFinite(area), kind + ' degenerate triangle ' + i / 3);
        }
        faces += index.count / 3;
        for (let i = 0; i < position.count; i++) {
          a.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
          // Folded leaves are green; the bark in the same buffer is warm brown.
          if (mesh !== tree || color.getY(i) > color.getX(i)) leaves.expandByPoint(a);
          else if (a.y <= ground(a.x, a.z) + .0001) {
            assert.ok(Math.hypot(a.x - x, a.z - z) <= .2, kind + ' root outside foot');
            contact.add((a.x > x ? 1 : 0) + (a.z > z ? 2 : 0));
          }
        }
      }
      assert.equal(contact.size, 4, kind + ' root does not meet terrain on all sides');
      assert.ok(original.box.containsBox(leaves), kind + ' foliage outside original crown');
      console.log(kind + ': ' + faces + ' triangles, root grounded, crown contained');
    }
    check('olive', olive, x, z, ctx.L.heightAt);
    check('maple', maple, 91, -9.2, terrainH);
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
