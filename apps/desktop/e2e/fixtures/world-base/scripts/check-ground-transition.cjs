const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = path.resolve(__dirname, '..');
  const url = relative => pathToFileURL(path.join(root, relative)).href;
  const threeUrl = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: threeUrl, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const THREE = await import(threeUrl);
    const { Terrain } = await import(url('upstream/petalwake/src/world/terrain.js'));
    const { U, World } = await import(url('upstream/petalwake/src/core/ctx.js'));
    const { createGroundTransition, blendStationGround, stationGroundGrassWeight } = await import(url('src/transition.js'));
    // Build the real island material without image loading or a WebGL context.
    const terrain = Object.create(Terrain.prototype);
    terrain._buildMesh({ color: new THREE.DataArrayTexture(), normal: new THREE.DataArrayTexture(), mean: [] });
    const rect = { minX: 188, maxX: 372, minZ: 803, maxZ: 1028 };
    terrain.material.uniforms.uStationCutout.value.set(188, 803, 372, 1028);
    const stationHeight = (x, z) => 8 + x * 0.001 + z * 0.002;
    const islandHeight = (x, z) => 7 + x * 0.002 + z * 0.001;
    const mesh = createGroundTransition({ rect, stationHeight, islandHeight, terrainMaterial: terrain.material });
    assert.equal(mesh.material.fragmentShader, terrain.material.fragmentShader);
    for (const [name, uniform] of Object.entries(terrain.material.uniforms)) {
      if (name !== 'uStationCutout') assert.equal(mesh.material.uniforms[name], uniform, `Shared uniform: ${name}`);
    }
    assert.notEqual(mesh.material.uniforms.uStationCutout, terrain.material.uniforms.uStationCutout);
    assert.deepEqual(mesh.material.uniforms.uStationCutout.value.toArray(), [0, 0, 0, 0]);
    assert.deepEqual(terrain.material.uniforms.uStationCutout.value.toArray(), [188, 803, 372, 1028]);
    assert.equal(mesh.geometry.index.count / 3, 1636);
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), z = positions.getZ(i);
      const expected = i % 2 ? islandHeight(x, z) : stationHeight(x, z);
      assert.ok(Math.abs(positions.getY(i) - expected) < 1e-5, 'Original inner/outer seam heights');
    }
    console.log('PASS real terrain shader/uniform reuse, isolated cutout, unchanged 1,636-triangle seam');

    const stationRoot = new THREE.Group(), base = new THREE.Group(); base.name = 'env-terrain'; stationRoot.add(base);
    stationRoot.position.set(280, 8, 900); stationRoot.rotation.y = 0.2;
    const groundGeometry = new THREE.BufferGeometry();
    groundGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -91, 0, 0, -90, 0, 0, -90, 0, 1, // inner boundary band
      0, 0, 0, 1, 0, 0, 0, 0, 1, // centre: unchanged
      150, 0, 0, 151, 0, 0, 150, 0, 1, // outside the district: not submitted
    ], 3));
    groundGeometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const originalGroundMaterial = new THREE.MeshToonMaterial();
    const ground = new THREE.Mesh(groundGeometry, originalGroundMaterial); ground.name = 'env-terrain-ground'; base.add(ground);
    const roadMaterial = new THREE.MeshToonMaterial();
    const road = new THREE.Mesh(groundGeometry, roadMaterial); road.name = 'street-road'; stationRoot.add(road);
    const result = blendStationGround({ root: stationRoot, terrainMaterial: mesh.material,
      bounds: { x0: -92, x1: 92, z0: -97, z1: 128 } });
    assert.equal(result.meshes.length, 1); assert.equal(result.triangles, 1);
    const edge = result.meshes[0];
    assert.equal(edge.geometry.attributes.position, groundGeometry.attributes.position);
    assert.deepEqual(Array.from(edge.geometry.index.array), [0, 1, 2]);
    assert.equal(ground.material, originalGroundMaterial); assert.equal(ground.geometry, groundGeometry);
    assert.equal(road.material, roadMaterial); assert.equal(road.userData.noBatch, undefined);
    assert.equal(edge.material.depthFunc, THREE.EqualDepth);
    assert.equal(edge.material.depthWrite, false); assert.equal(edge.material.transparent, true);
    assert.equal(edge.material.uniforms.uMatC, terrain.material.uniforms.uMatC);
    const fragment = edge.material.fragmentShader;
    const clipping = fragment.indexOf('#include <clipping_planes_fragment>');
    assert.ok(fragment.includes('#include <clipping_planes_pars_fragment>'));
    assert.ok(clipping > fragment.lastIndexOf('dFdx(') && clipping > fragment.lastIndexOf('dFdy('));
    assert.ok(clipping > fragment.lastIndexOf('texture('));
    assert.ok(!fragment.includes('if (edgeAlpha <= 0.0) discard'));
    assert.ok(clipping < fragment.indexOf('gl_FragColor = vec4(col, edgeAlpha)'));
    stationRoot.updateWorldMatrix(true, true);
    assert.deepEqual(edge.matrixWorld.elements, ground.matrixWorld.elements);
    console.log('PASS only base-soil edge triangles blend; centre/road/height untouched; shared attributes and EqualDepth');
    console.log('PASS edge alpha does not discard; clipping follows terrain sampling and derivatives');

    // Build Sakuragaoka's actual vertex-coloured ground. The parking surface is
    // part of this mesh, not a raised parking plane, so test its real vertices.
    const { buildTerrain } = await import(url('upstream/sakuragaoka/src/world/environment/terrain.js'));
    const actualRoot = new THREE.Group();
    const actual = buildTerrain({ THREE,
      mat: { toon: () => new THREE.MeshToonMaterial() },
      noBatch: object => { object.userData.noBatch = true; },
      addStatic: object => actualRoot.add(object),
    }, {}, new THREE.MeshBasicMaterial());
    const bounds = { x0: -92, x1: 92, z0: -97, z1: 128 };
    const { patchGroundShader } = await import(url('src/island-ground.js'));
    const { addStationLawn } = await import(url('src/transition.js'));
    const groundParams = JSON.parse(fs.readFileSync(path.join(root, 'src/island-ground.json'), 'utf8'));
    patchGroundShader(mesh.material, groundParams, 'transition', groundParams.swardPaint);
    const actualBlend = blendStationGround({ root: actualRoot, terrainMaterial: mesh.material, bounds });
    const actualEdge = actualBlend.meshes.find(object => object.name === 'env-terrain-ground-island-blend');
    const p = actualEdge.geometry.attributes.position, weights = actualEdge.geometry.attributes.stationGrass;
    let parkingVertices = 0, openGrassVertices = 0, fieldEdge = 0;
    for (const i of new Set(actualEdge.geometry.index.array)) {
      const x = p.getX(i), z = p.getZ(i);
      if (x >= -92 && x <= -78 && z >= -13 && z <= -7) {
        assert.equal(weights.getX(i), 0, `Original parking stays gravel at ${x},${z}`);
        parkingVertices++;
      }
      // The east field ends at x=91. Its planting setback used to switch off
      // the colour blend on the entire seam one metre farther east.
      if (x === bounds.x1 && z >= 10 && z <= 42) {
        assert.equal(weights.getX(i), 1, 'field verge meets island');
        assert.equal(stationGroundGrassWeight('env-terrain-ground', x, z), 0, 'keep the planting setback');
        fieldEdge++;
      }
      if (x === 91 && z >= 12 && z <= 40) assert.ok(weights.getX(i) > 0 && weights.getX(i) < 1);
      if (x === 90 && z === 20) assert.equal(weights.getX(i), 0, 'keep flower soil under the rows');
      if (x === -90 && z === -20) { assert.equal(weights.getX(i), 1); openGrassVertices++; }
    }
    assert.equal(fieldEdge, 33);
    assert.ok(parkingVertices >= 70 && openGrassVertices > 0);
    for (const [name, x, z] of [
      ['ground', -90, 50], ['ground', 90, 20], ['ground', -90, -45],
      ['ground', -78, 128], ['levee', -90, -93], ['bank', -90, -100],
    ]) assert.equal(stationGroundGrassWeight(`env-terrain-${name}`, x, z), 0);
    assert.equal(stationGroundGrassWeight('env-terrain-levee', -90, -96), 1);
    assert.ok(!actualBlend.meshes.some(object => object.name.includes('bank')));
    assert.ok(!actual.group.children.find(object => object.name === 'env-terrain-ground').geometry.hasAttribute('stationGrass'));
    console.log(`PASS ${parkingVertices} real parking vertices remain gravel; paths, fields, corridor and masonry excluded; nearby grass still blends`);

    // The transition copies the terrain shader. The lawn must reuse the
    // inherited texture rather than allocating a seventeenth fragment unit.
    const material = mesh.material, samplerCount = m => (m.fragmentShader.match(/uniform\s+sampler/g) || []).length;
    const count = samplerCount(actualEdge.material);
    const brush = new THREE.Texture();
    const lawn = addStationLawn({
      brush,
      time: { value: 0 },
      station: { root: actualRoot, bounds, groundBlend: actualBlend, ctx: { mat: { toon: () => new THREE.MeshToonMaterial() } } },
      // Include the east verge in the plinth UVs without moving the station bounds.
      footings: [{ x: 11, z: -6, c: 0, s: 1, w: 6, d: 2 },
        { x: 112, z: 37, c: 1, s: 0, w: 14, d: 20 }],
      groundMaterials: [material], paintAt: () => 0.5, shadeAt: () => 0.5,
      canGrow: () => true, random: () => 0.5, heightAt: () => 0,
    });
    assert.equal(samplerCount(actualEdge.material), count);
    const soil = actualEdge.material;
    const levee = actualBlend.meshes.find(object => object.name === 'env-terrain-levee-island-blend').material;
    assert.notEqual(soil, levee);
    assert.notEqual(soil.uniforms.uStationObject, levee.uniforms.uStationObject);
    assert.equal(soil.vertexShader, levee.vertexShader);
    assert.equal(soil.fragmentShader, levee.fragmentShader);
    assert.deepEqual(soil.defines, levee.defines);
    assert.equal(soil.customProgramCacheKey(), levee.customProgramCacheKey());
    assert.equal(soil.uniforms.uLawnEdge.value, true);
    assert.equal(levee.uniforms.uLawnEdge.value, false);
    assert.equal(levee.uniforms.uWbStationSwardField, soil.uniforms.uWbStationSwardField);
    assert.equal(levee.depthFunc, THREE.EqualDepth);
    assert.ok(levee.transparent && !levee.depthWrite);
    assert.match(soil.fragmentShader, /uniform bool uLawnEdge;/);
    assert.match(soil.fragmentShader, /if \(uLawnEdge\) edgeAlpha \*= 1\.0 - readLawn\(vStationGround\.xz\)\.x;\s*gl_FragColor = vec4\(col, edgeAlpha\);/);
    assert.equal(levee.fragmentShader.match(/readLawn\(/g).length, 2, 'One declaration and one guarded call');
    console.log('PASS identical edge shaders, separate transforms, soil-only lawn alpha and unchanged levee mask');
    const groundShader = { ...THREE.ShaderLib.toon, uniforms: {} };
    actualRoot.getObjectByName('env-terrain-ground').material.onBeforeCompile(groundShader);
    const edgeShader = { vertexShader: '#include <clipping_planes_pars_vertex>\n' + soil.vertexShader,
      fragmentShader: soil.fragmentShader, uniforms: {} };
    soil.onBeforeCompile(edgeShader);
    for (const shader of [groundShader, edgeShader]) {
      assert.match(shader.vertexShader, /centroid varying vec3 vClipPosition;/);
      assert.match(shader.fragmentShader, /centroid varying vec3 vClipPosition;/);
    }
    assert.ok(!roadMaterial.customProgramCacheKey().includes('clip-ground-samples'));
    console.log('PASS MSAA clipping samples inside station ground and blend triangles only');
    assert.equal(groundShader.uniforms.uLawnBrush.value, brush);
    assert.match(groundShader.fragmentShader, /texture2D\(uLawnBrush, brushUV\)/);
    assert.equal(brush.wrapS, THREE.RepeatWrapping);
    assert.equal(brush.wrapT, THREE.RepeatWrapping);
    assert.ok(!soil.uniforms.uLawnBrush && !levee.uniforms.uLawnBrush);
    console.log('PASS repeating brush on station soil, no extra samplers on edge blend');
    const grassMap = material.uniforms.uWbStationSwardField.value;
    assert.equal(actualEdge.material.uniforms.uWbStationSwardField.value, grassMap);
    const { data, width, height } = grassMap.image;
    const box = material.uniforms.uWbPlinthRect.value;
    const plinthPixel = (x, z) => 4 * (Math.floor((z - box.y) / box.w * height) * width
      + Math.floor((x - box.x) / box.z * width));
    const foot = (x, z) => data[plinthPixel(x, z) + 2];
    assert.equal(foot(11, -6), 255);
    assert.ok(foot(11, -1) > foot(16, -6), 'Plinth contact follows the rotated long edge');
    assert.ok(foot(14, -6) > foot(17, -6) && foot(17, -6) > foot(20, -6));
    assert.equal(foot(22.5, -6), 0);
    const grassAt = (x, z) => data[4 * (Math.floor((z - bounds.z0) * height / (bounds.z1 - bounds.z0)) * width
      + Math.floor((x - bounds.x0) * width / (bounds.x1 - bounds.x0)))];
    assert.equal(grassAt(-71, 17), 255);
    assert.equal(grassAt(75, 110), 255);
    assert.ok(grassAt(78, 108) > 0 && grassAt(78, 108) < 255, 'Path verge is feathered');
    assert.equal(grassAt(-83, -10), 0);
    assert.equal(grassAt(78, 22), 0);
    assert.equal(grassAt(-80, 54), 0);
    console.log('PASS east and west lawns share the terrain sampler; parking and fields excluded');

    // Matrices are still in station space after compaction. Move within the
    // four metre halo and across it, including a long-distance teleport.
    const blades = actualRoot.getObjectByName('station-lawn-short-grass');
    const { position: vertices, bladeLength } = blades.geometry.attributes;
    assert.equal(vertices.count, bladeLength.count);
    assert.equal(vertices.count, blades.geometry.attributes.bladeRidge.count);
    for (let i = 0; i < vertices.count; i++) {
      const t = bladeLength.getX(i);
      assert(t >= 0 && t <= 1);
      assert.equal(t === 0, vertices.getY(i) === 0, 'wind must leave both root corners anchored');
    }
    const index = blades.geometry.index;
    const triangle = new THREE.Triangle();
    for (let i = 0; i < index.count; i += 3) {
      triangle.a.fromBufferAttribute(vertices, index.getX(i));
      triangle.b.fromBufferAttribute(vertices, index.getX(i + 1));
      triangle.c.fromBufferAttribute(vertices, index.getX(i + 2));
      assert(triangle.getArea() > 1e-6, 'degenerate blade span');
    }
    console.log('PASS anchored grass blades and nondegenerate strips', index.count / 3);
    const points = () => {
      const m = blades.instanceMatrix.array;
      return Array.from({ length: blades.count }, (_, i) => [m[16*i+12], m[16*i+14]]);
    };
    const all = points();
    const east = all.filter(([x]) => x > bounds.x1);
    const contact = (x, z) => data[plinthPixel(x, z) + 3];
    assert.ok(east.length > 0 && east.every(([x, z]) => contact(x, z) > 0),
      'Each east tuft has root contact in the plinth alpha channel');
    assert.equal(contact(11, -6), 0, 'The rotated plinth alone casts no tuft contact');
    console.log('PASS east root contact uses plinth UVs and stays separate from building distance');
    assert.ok(lawn.short > 0 && all.length === lawn.patches);
    actualRoot.position.set(310, 8, 920);
    actualRoot.rotation.y = 0.47;
    for (const [x, z] of [[-71,17], [-67.1,17], [-66.9,17], [75,110], [75,106.1], [600,-90], [-71,17]]) {
      lawn.update(actualRoot.localToWorld(new THREE.Vector3(x, 1.6, z)));
      const visible = new Set(points().map(point => point.join(',')));
      const inRange = all.filter(([px,pz]) => Math.hypot(x-px,z-pz) <= 25);
      assert.ok(inRange.every(point => visible.has(point.join(','))));
      assert.ok(blades.count < all.length);
      if (x === 600) assert.equal(blades.count, 0);
      else assert.ok(inRange.length > 0);
    }
    console.log('PASS every tuft within 25 m kept through turns, block boundaries and teleport');

    // Execute the production mask function and its constants verbatim. It is
    // module-private; extracting this pinned section avoids loading browser apps.
    const source = fs.readFileSync(path.join(root, 'src/island.js'), 'utf8');
    const constants = source.slice(source.indexOf('const stationRect ='), source.indexOf('async function json('));
    const mask = source.slice(source.indexOf('function clearStationVegetation('), source.indexOf('export function clearVegetationAreas('));
    assert.ok(constants && mask.includes('terrain.splatTex = texture'));
    const S = 1024, pixels = new Uint8Array(S * S * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([200, 77, 123, 220], i);
    let disposed = false;
    const field = { splatN: S, splat: pixels, splatTex: { dispose() { disposed = true; } } };
    vm.runInNewContext(`${constants}\n${mask}\nclearStationVegetation(terrain);`, { THREE, World, U, terrain: field });
    assert.ok(disposed);
    assert.equal(field.splatTex.image.data, pixels);
    assert.equal(U.uSplatTex.value, field.splatTex);
    assert.equal(mesh.material.uniforms.uSplatTex.value, field.splatTex);
    const cell = World.size / S;
    const sample = (x, z, channel) => {
      const fx = (x + World.half) / cell - 0.5, fz = (z + World.half) / cell - 0.5;
      const ix = Math.floor(fx), iz = Math.floor(fz), a = fx - ix, b = fz - iz;
      const at = (dx, dz) => pixels[((iz + dz) * S + ix + dx) * 4 + channel];
      return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
    };
    for (let z = rect.minZ; z <= rect.maxZ; z += 0.5) for (const x of [rect.minX, 280, rect.maxX]) {
      assert.equal(sample(x, z, 0), 0, 'No flower interpolation into core');
      assert.equal(sample(x, z, 3), 0, 'No grass interpolation into core');
    }
    for (const channel of [0, 3]) {
      const profile = [0, 3, 6, 9, 12, 18, 24].map(distance => sample(rect.maxX + distance, 900, channel));
      assert.ok(profile.every((value, i) => i === 0 || value >= profile[i - 1]));
      assert.ok(profile.some(value => value > 0 && value < (channel === 0 ? 200 : 220)));
      assert.equal(profile.at(-1), channel === 0 ? 200 : 220);
      console.log(`PASS boundary channel ${channel} smooth profile:`, profile.map(value => +value.toFixed(2)));
    }
    for (let i = 0; i < pixels.length; i += 4) { assert.equal(pixels[i + 1], 77); assert.equal(pixels[i + 2], 123); }
    console.log('PASS zero bilinear core, unchanged species/wetness, shared replacement GPU texture');
  } finally { hook.deregister(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
