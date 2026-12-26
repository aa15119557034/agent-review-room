// CPU-only regression for the station material cache, including its atlas hot path.
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const url = relative => pathToFileURL(path.resolve(__dirname, '..', relative)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);
    const { createMaterials } = await import(url('upstream/sakuragaoka/src/core/materials.js'));
    const library = createMaterials({});
    // Distinct textures may share an atlas and still use different UV transforms.
    // Any attempt to serialise one of them would reach the canvas encoder.
    const atlas = { width: 4096, height: 4096 };
    const textures = Array.from({ length: 4 }, () => new T.CanvasTexture(atlas));
    for (const texture of textures) texture.toJSON = () => assert.fail('Texture.toJSON reached during material lookup');
    const [map, alphaMap, normalMap, other] = textures;
    const options = Object.freeze({ map, alphaMap, normalMap, alphaTest: 0.43, paint: 0.1, opacity: 0.91 });
    const color = '#bb8833';
    for (const make of [
      opts => library.toon(color, opts),
      opts => library.decal(color, opts),
      opts => library.emissive(color, 1.4, opts),
      opts => library.foliage(color, opts.map, opts),
    ]) {
      const first = make(options);
      assert.equal(first.map, map);
      for (let i = 0; i < 48; i++) assert.equal(make({ ...options }), first);
      for (const channel of ['map', 'alphaMap', 'normalMap', 'emissiveMap', 'roughnessMap']) {
        const variant = { ...options, [channel]: other };
        assert.notEqual(make(variant), first, channel);
        assert.equal(make(variant), make({ ...variant }), channel);
      }
      assert.notEqual(make({ ...options, map: alphaMap, alphaMap: map }), first);
      assert.notEqual(make({ ...options, opacity: 0.92 }), first);
      assert.notEqual(make({ ...options, alphaTest: 0.44 }), first);
    }
    const soil = library.toon(color, options);
    assert.equal(soil.alphaMap, alphaMap);
    assert.equal(soil.alphaTest, 0.43);
    assert.equal(soil, library.toon(new T.Color(color), options));
    assert.notEqual(soil, library.toon('#bb8834', options));
    assert.notEqual(soil, library.toon(color, { ...options, paint: 0.12 }));
    assert.notEqual(library.emissive(color, 1, options), library.emissive(color, 2, options));
    assert.equal(library.glass({ tint: color }), library.glass({ tint: color }));
    assert.notEqual(library.glass({ tint: color }), library.glass({ tint: color, frost: true }));
    for (const texture of textures) texture.dispose();
    for (const material of library.cache.values()) material.dispose();
    library.gradientMap.dispose();
    console.log('PASS station material reuse, distinct texture channels, colors and options, no texture serialization');
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
