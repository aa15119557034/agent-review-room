// CPU only. W1 lot coordinates, in metres.
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const url = p => pathToFileURL(path.resolve(__dirname, '..', p)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);
    const { createKonbiniFront } = await import(url('src/konbini-front.js'));
    const mesh = createKonbiniFront({
      mat: { gradientMap: null }, noOutline() {},
      tex: { draw: (width, height) => new T.CanvasTexture({ width, height }) },
    });
    const { attributes: { position, normal, uv }, index } = mesh.geometry;
    assert(uv.array.every(x => x >= 0 && x <= 1));
    assert(position.array.every(Number.isFinite));
    assert(normal.array.every(Number.isFinite));
    // Check triangle areas and the entire swept volume of the sliding leaves,
    // including the portion hidden behind each stationary pane when open.
    const leaves = new T.Box3(new T.Vector3(-.95, .3, -2.805), new T.Vector3(2.95, 2.5, -2.755));
    const passage = new T.Box3(new T.Vector3(.05, .3, -2.8), new T.Vector3(1.95, 2.49, 0));
    const tri = new T.Triangle();
    for (let i = 0; i < index.count; i += 3) {
      tri.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      assert(tri.getArea() > 1e-9, 'collapsed trim triangle');
      assert(!leaves.intersectsTriangle(tri), 'trim overlaps moving panels');
      assert(!passage.intersectsTriangle(tri), 'trim obstructs entrance');
    }
    const ceiling = (x, z) => new T.Raycaster(new T.Vector3(x, 2.6, z), new T.Vector3(0, 1, 0))
      .intersectObject(mesh)[0].point.y;
    for (const x of [0, 1, 2]) {
      assert(ceiling(x, -1.98) > 2.69, 'obscured lamp');
      assert(ceiling(x + .094, -1.98) < 2.685, 'missing lamp collar');
      // Inspect the actual shallow sightline from the oblique street view.
      const eye = new T.Vector3(-2.2, 1.81, .2);
      const ray = new T.Vector3(x, 2.69, -1.98).sub(eye);
      const camera = new T.Raycaster(eye, ray.clone().normalize(), 0, ray.length());
      assert.equal(camera.intersectObject(mesh).length, 0, 'trim hides lamp center from street');
    }
    assert(ceiling(1, -1.46) < 2.68, 'unsealed front lip');
    console.log('PASS W1', index.count / 3, 'triangles, clear sliding leaves, 1.9 m passage and three lamp cups');
    // The stepped display uses one shared bottle skin, including its cap.
    const { createStock, createPackDisplay, createFrozenDisplay } = await import(url('src/art-stock.js'));
    const displayContext = {
      mat: { toon: (color, { map = null, vertexColors = false }) => new T.MeshToonMaterial({ color, map, vertexColors }) },
      tex: { draw: (width, height) => new T.CanvasTexture({ width, height }) },
    };
    const stock = createStock(displayContext, 'w1-zones');
    for (let i = -4; i <= 4; i++) stock.bottle(i * .0825, 0, 0, .07, .20, '#ffffff');
    const group = new T.Group();
    const [bottles] = stock.finish(group);
    assert.equal(group.children.length, 1);
    assert.equal(bottles.count, 9);
    const body = bottles.geometry;
    const skin = body.attributes;
    assert(skin.uv.array.every(x => x >= 0 && x <= 1));
    assert.equal(stock.triangles, body.index.count / 3 * bottles.count);
    for (let i = 0; i < body.index.count; i += 3) {
      tri.setFromAttributeAndIndices(skin.position, body.index.getX(i), body.index.getX(i + 1), body.index.getX(i + 2));
      assert(tri.getArea() > 1e-9, 'collapsed bottle triangle');
    }
    bottles.computeBoundingBox();
    assert.equal(bottles.boundingBox.min.y, 0, 'bottle not resting on shelf');
    assert(Math.abs(bottles.boundingBox.max.y - .184) < 1e-6);
    assert(bottles.boundingBox.max.x < .382 && bottles.boundingBox.min.x > -.382, 'bottle overlaps shelf bevel');
    console.log('PASS W1 bottle wrap,', body.index.count / 3, 'triangles each, nine bottles in one draw');
    const frozen = createFrozenDisplay(displayContext);
    frozen.box(0, .689, 0, .091, .04, .091, '#ffffff');
    const [tubs] = frozen.finish(new T.Group());
    tubs.computeBoundingBox();
    assert(Math.abs(tubs.boundingBox.min.y - .689) < 1e-6, 'cup off tray');
    assert(tubs.boundingBox.max.y < .748, 'cup clips lid');
    const tub = tubs.geometry;
    assert(tub.attributes.uv.array.every(x => x >= 0 && x <= 1));
    for (let i = 0; i < tub.index.count; i += 3) {
      tri.setFromAttributeAndIndices(tub.attributes.position, tub.index.getX(i), tub.index.getX(i + 1), tub.index.getX(i + 2));
      assert(tri.getArea() > 1e-9, 'collapsed tub triangle');
    }
    console.log('PASS W1 ice cream,', tub.index.count / 3, 'triangles, clear lid and seated base');
    const display = createPackDisplay(displayContext);
    for (let i = 0; i < 6; i++) display.box((i - 2.5) * .13, 0, 0, .11, .12, .09, '#ffffff');
    const packGroup = new T.Group();
    const [packs] = display.finish(packGroup);
    assert.equal(packGroup.children.length, 1);
    assert.equal(packs.count, 6);
    packs.computeBoundingBox();
    assert.equal(packs.boundingBox.min.y, 0);
    assert(packs.boundingBox.max.x < .382 && packs.boundingBox.min.x > -.382);
    const pouch = packs.geometry;
    assert(pouch.attributes.uv.array.every(x => x >= 0 && x <= 1));
    for (let i = 0; i < pouch.index.count; i += 3) {
      tri.setFromAttributeAndIndices(pouch.attributes.position, pouch.index.getX(i), pouch.index.getX(i + 1), pouch.index.getX(i + 2));
      assert(tri.getArea() > 1e-9, 'collapsed pouch triangle');
    }
    console.log('PASS W1 printed packs,', pouch.index.count / 3, 'triangles each, six packs in one draw');
  } finally {
    hook.deregister();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
