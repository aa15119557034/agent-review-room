import { GeoBuilder } from '../upstream/sakuragaoka/src/world/sakura/util.js';
import * as THREE from 'three';
import { createContext } from '../upstream/sakuragaoka/src/core/ctx.js';
import { batchStatic } from '../upstream/sakuragaoka/src/core/batch2.js';
import * as layout from '../upstream/sakuragaoka/src/world/layout.js';
import { createStationWalker } from './station-view.js';
import { createStationDetailLod } from './station-detail-lod.js';
import { blendStationGround } from './transition.js';
import { addStreetscape } from './streetscape.js';
import { applyWetRoad } from './wet-road.js';
import { createStreetReflections } from './street-reflections.js';
import { createZoneUniforms } from './street-zones.js';
import { addStationTexturedProps } from './textured-props.js';
import { addArtR1Station } from './art-r1.js';
import { loadMatureSakura } from './mature-sakura.js';
import { loadSakuraKit } from './lab-sakura.js';
import { loadGreens, mute } from './lab-greens.js';
import { loadShrine } from './lab-shrine.js';
import { loadPlaza, loadShrineWood, loadCars, loadYard } from './lab-fixtures.js';
import { loadHouseKit, DECK, PORCH_DEPTH } from './lab-house-kit.js';
import { loadKonbiniFixtures, shadeKonbiniFloor, softenKonbiniGlazing } from './konbini-fixtures.js';
import { addRailLeafSprays } from './rail-leaf-sprays.js';
import { refineStationTrees } from './station-trees.js';
import { takeOldVans } from './lab-van.js';
import { createFittings } from './lab-upper.js';
import { createHomePanes } from './lab-homes.js';
import { addLaneDetails } from './city-lanes.js';

// Keep the upstream dependency order. Characters and camera-centred petal shaders
// are deliberately omitted; the shared island supplies its own petal field.
export const STATION_MODULES = [
  'environment', 'street', 'poles', 'railway', 'station', 'plaza',
  'shopsA', 'shopsB', 'houses', 'sakura', 'trains', 'crossing', 'props', 'vehicles',
];

function trimOutside(root, bounds) {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const remove = [];
  root.traverse(object => {
    if (!object.isMesh) return;
    // The second train waits beyond the boundary and drives in later. The clipping planes cut it there.
    for (let o = object; o && o !== root; o = o.parent) if (/^train-/.test(o.name)) return;
    box.setFromObject(object);
    if (box.max.x < bounds.x0 || box.min.x > bounds.x1 || box.max.z < bounds.z0 || box.min.z > bounds.z1) remove.push(object);
  });
  for (const object of remove) object.removeFromParent();
  return remove.length;
}

function clipMaterials(root, bounds) {
  const planes = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -bounds.x0),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), bounds.x1),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -bounds.z0),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), bounds.z1),
  ].map(plane => plane.applyMatrix4(root.matrixWorld));
  const materials = new Set();
  root.traverse(object => {
    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) materials.add(material);
    if (object.customDepthMaterial) materials.add(object.customDepthMaterial);
  });
  for (const material of materials) {
    material.clippingPlanes = planes;
    material.clipShadows = true;
    if (material.isShaderMaterial) {
      material.clipping = true;
      // Upstream custom shaders predate the district boundary. Use Three's
      // regular clipping uniforms so colour and built-in materials agree.
      if (!material.vertexShader.includes('clipping_planes_pars_vertex')) {
        let code = material.vertexShader;
        const close = code.lastIndexOf('}');
        const position = /\bvec4\s+mvPosition\b/.test(code) ? '' : 'vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);\n';
        code = code.slice(0, close) + '\n' + position + '#include <clipping_planes_vertex>\n' + code.slice(close);
        material.vertexShader = '#include <clipping_planes_pars_vertex>\n' + code;
      }
      if (!material.fragmentShader.includes('clipping_planes_pars_fragment')) {
        material.fragmentShader = '#include <clipping_planes_pars_fragment>\n' + material.fragmentShader.replace(/void\s+main\s*\(\s*\)\s*\{/, 'void main() {\n#include <clipping_planes_fragment>\n');
      }
    }
    material.needsUpdate = true;
  }
}

function paintDrivePlaster(material, stationFromWorld, finish) {
  const previous = material.onBeforeCompile, previousKey = material.customProgramCacheKey;
  const limewash = new THREE.Color('#f3efe9');
  // E2's outer rear face and SEBA0-1's south-facing wall share the limewash,
  // but their batches retain different plaster textures and wall footprints.
  const wagashi = finish === 'wagashi-plaster';
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.uDrivePlaster = { value: limewash };
    shader.uniforms.uDriveStationFromWorld = { value: stationFromWorld };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        #define STATION_DRIVE_PLASTER
        uniform vec3 uDrivePlaster;
        uniform mat4 uDriveStationFromWorld;`)
      .replace('#include <color_fragment>', /* glsl */`
        vec3 driveWall = (uDriveStationFromWorld * vec4( vPWorld, 1.0 )).xyz;
        ${wagashi ? /* glsl */`
        vec3 rearNormal = mat3(uDriveStationFromWorld) * inverseTransformDirection( normalize( vNormal ), viewMatrix );
        float driveWallPaint = step( abs( driveWall.x - 15.2 ), 0.008 )
          * step( 0.99, rearNormal.x )
          * step( 14.89, driveWall.z ) * step( driveWall.z, 21.61 )
          * step( 0.588, driveWall.y ) * step( driveWall.y, 6.060 );
        ` : /* glsl */`
        float driveWallPaint = step( abs( driveWall.z - 22.3984 ), 0.025 )
          * step( 24.89, driveWall.x ) * step( driveWall.x, 33.12 )
          * smoothstep( 0.92, 1.30, driveWall.y ) * step( driveWall.y, 6.66 );
        `}
        if (driveWallPaint > 0.0) {
          float dryBrush = pn_noise( vec3( driveWall.${wagashi ? 'z' : 'x'} * 1.2, driveWall.y * 0.36, 3.4 ) );
          float coat = 0.947 + 0.036 * smoothstep( 0.36, 0.49, dryBrush )
            + 0.021 * smoothstep( 0.60, 0.68, dryBrush );
          diffuseColor.rgb = mix( diffuseColor.rgb, uDrivePlaster * coat, driveWallPaint * 0.94 );
        }
        #include <color_fragment>
      `);
  };
  material.customProgramCacheKey = () => `${previousKey.call(material)}|residential-drive-${finish}`;
  material.needsUpdate = true;
}

// In SEBA0-2 GroundRect writes station-local (x, -z) to the existing map UVs.
function paintResidentialDrive(root, { concrete, gravel, plaster }, stationFromWorld, wagashiPlaster) {
  const finishes = new Map([[concrete.map, 'concrete'], [gravel.map, 'gravel'], [plaster.map, 'plaster'],
    [wagashiPlaster, 'wagashi-plaster']]);
  const painted = new Set();
  root.traverse(object => {
    if (!object.isMesh) return;
    for (const material of [].concat(object.material)) {
      const finish = material.map && finishes.get(material.map);
      if (!finish || painted.has(material)) continue;
      painted.add(material);
      if (finish === 'plaster' || finish === 'wagashi-plaster') {
        paintDrivePlaster(material, stationFromWorld, finish);
        continue;
      }
      const previous = material.onBeforeCompile, previousKey = material.customProgramCacheKey;
      const isConcrete = finish === 'concrete';
      const color = new THREE.Color(isConcrete ? '#eeede8' : '#d7d4cb');
      material.onBeforeCompile = function (shader, renderer) {
        previous.call(this, shader, renderer);
        shader.uniforms.uDriveBase = { value: color };
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform vec3 uDriveBase;\n${isConcrete ? '#define STATION_DRIVE_CONCRETE' : ''}`)
          .replace('#include <color_fragment>', /* glsl */`
            vec2 driveXZ = vMapUv * vec2( ${isConcrete ? '2.0, -2.0' : '1.5, -1.5'} );
            vec2 driveIn = smoothstep( vec2( 22.20, 23.52 ), vec2( 22.45, 23.75 ), driveXZ );
            vec2 driveOut = 1.0 - smoothstep( vec2( 28.95, 26.98 ), vec2( 29.35, 27.22 ), driveXZ );
            float drivePaint = driveIn.x * driveIn.y * driveOut.x * driveOut.y;
            ${isConcrete ? /* glsl */`
            vec2 driveJointDist = abs( fract( vMapUv ) - 0.5 );
            vec2 driveJointAA = clamp( fwidth( vMapUv ) * 0.62, 0.0008, 0.016 );
            vec2 driveJoints = 1.0 - smoothstep( vec2( 0.0013 ), vec2( 0.0040 ) + driveJointAA, driveJointDist );
            if (drivePaint > 0.0) {
              float slabTint = pn_hash( vec3( floor( vMapUv - 0.5 ), 0.0 ) );
              float driveJoint = max( driveJoints.x, driveJoints.y );
              vec3 driveFinish = uDriveBase * (0.977 + 0.036 * slabTint) * (1.0 - 0.13 * driveJoint);
              diffuseColor.rgb = mix( diffuseColor.rgb, driveFinish, drivePaint * 0.98 );
            }
            ` : /* glsl */`
            float gravelAA = clamp( max( fwidth( driveXZ.x ), fwidth( driveXZ.y ) ) * 11.0, 0.018, 0.20 );
            if (drivePaint > 0.0) {
              vec2 grit = driveXZ * 20.0;
              vec2 gritCell = floor( grit );
              float gritSeed = pn_hash( vec3( gritCell, 7.0 ) );
              vec2 gritShift = vec2( fract( 7.12 * gritSeed ), fract( 29.35 * gritSeed ) ) * 0.38 - 0.19;
              vec2 chip = abs( fract( grit ) - 0.5 - gritShift );
              float chipDist = max( max( chip.x * 0.85, chip.y ), dot( chip, vec2( 0.66, 0.75 ) ) );
              float chipSize = 0.12 + 0.14 * gritSeed;
              float chipPaint = 1.0 - smoothstep( chipSize - gravelAA, chipSize + gravelAA, chipDist );
              chipPaint *= step( 0.46, gritSeed ) * (1.0 - smoothstep( 0.10, 0.20, gravelAA ));
              float bedTone = mix( 0.925, 1.032, smoothstep( 0.29, 0.68, pn_noise( vec3( driveXZ * 3.2, 4.6 ) ) ) );
              float chipTone = gritSeed > 0.80 ? 1.095 : 0.82;
              vec3 driveFinish = uDriveBase * mix( bedTone, chipTone, chipPaint * 0.75 );
              diffuseColor.rgb = mix( diffuseColor.rgb, driveFinish, drivePaint );
            }
            `}
            #include <color_fragment>
          `);
      };
      material.customProgramCacheKey = () => `${previousKey.call(material)}|residential-drive-${finish}`;
      material.needsUpdate = true;
    }
  });
}

// Keep the original panel UVs and posts. One repeatable diamond cell gives
// the fence its own mip chain without resampling the shared facade decals.
function finishStationSurfaces(ctx) {
  const { M, tex } = ctx.services.houses.buildContext;
  const [u0, v0, u1, v1] = tex.decal.rects.mesh;
  const anisotropy = THREE.MathUtils.clamp(ctx.renderer.capabilities.getMaxAnisotropy(), 1, 8);
  const repeat = [11 / (u1 - u0), 11 / (v1 - v0)];
  const wire = ctx.tex.draw(32, 32, (g, width) => {
    // Filter the two diagonal strands separately before compositing their
    // crossing. The symmetric shoulders preserve the original covered area.
    const image = g.createImageData(width, width);
    const strand = t => .55 * (1 - THREE.MathUtils.smoothstep(Math.abs(t - Math.round(t)), .020, .185));
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
      const a = strand((x - y) / width);
      const b = strand((x + y + 1) / width);
      const i = 4 * (y * width + x);
      image.data.set([70, 80, 78, 255 * (a + b - a * b)], i);
    }
    g.putImageData(image, 0, 0);
  }, { key: 'station-yard-wire', repeat, anisotropy });
  wire.offset.set(-u0 * repeat[0], -v0 * repeat[1]);
  M.meshFence.map = wire;

  // Only repeating residential, shop and street surfaces. Keep the higher
  // settings already used by the asphalt and street markings.
  for (const [key, map] of ctx.tex.cache) {
    if (map.wrapS !== THREE.RepeatWrapping || !/^(houses_|sb-|st-)/.test(key)) continue;
    map.anisotropy = Math.max(map.anisotropy, anisotropy);
  }
}

export async function createStation({ scene, renderer, camera, offset = [280, 8, 900], rotationY = 0,
  sunDir = new THREE.Vector3(...layout.SUN_DIR).normalize(), evening = false, groundMaterial, refl = null, replaceStreetProps = false,
  vendingGlow = null, streetSunlight = false, onProgress = () => {} }) {
  const root = new THREE.Group();
  root.name = 'Sakuragaoka';
  const localCamera = new THREE.PerspectiveCamera();
  const ctx = createContext({ scene: root, renderer, camera: localCamera, audio: null,
    quality: { name: 'medium', petals: 0, pixelRatio: 1 }, sunDir });
  ctx.people = false;
  if (replaceStreetProps) {
    ctx.services.streetPropReplacements = [];
    ctx.services.stationVending = [];
    ctx.services.shopFittings = createFittings();
    ctx.services.modelledTrellis = new URLSearchParams(location.search).get('dressing') !== 'old';
    if (new URLSearchParams(location.search).get('homes') !== 'old') ctx.services.homePanes = createHomePanes();
    (ctx.services.weatheringBakes ??= []).push(new URL('./weathering-decals-vending.json', import.meta.url));
  }
  const moduleStats = {};
  let matureResources;
  {
    const query = new URLSearchParams(location.search);
    if (query.get('lab') === '1' && query.get('greens') !== 'old') ctx.services.greens = Object.assign(await loadGreens(ctx), { mute });
    if (query.get('lab') === '1' && query.get('shrine') !== 'old') ctx.services.shrineKit = Object.assign(await loadShrine(ctx), { mute });
    if (query.get('lab') === '1' && query.get('shrine') !== 'old') ctx.services.shrineWood = await loadShrineWood(ctx);
    if (query.get('lab') === '1' && query.get('plaza') !== 'old') ctx.services.plazaKit = await loadPlaza(ctx);
    if (query.get('lab') === '1' && query.get('cars') !== 'old') ctx.services.carKit = await loadCars(ctx);
    if (query.get('lab') === '1' && query.get('yards') !== 'old') ctx.services.yardKit = await loadYard(ctx);
    if (query.get('lab') === '1' && query.get('porches') !== 'old') ctx.services.houseKit = Object.assign(await loadHouseKit(ctx), { DECK, PORCH_DEPTH });
  }
  for (const name of STATION_MODULES) {
    onProgress(name);
    const start = performance.now();
    const module = await import(`../upstream/sakuragaoka/src/world/${name}.js`);
    if (name === 'sakura') {
      const { variants, resources } = await loadMatureSakura(ctx);
      matureResources = resources;
      const query = new URLSearchParams(location.search), kit = query.get('lab') === '1' && query.get('sakura') !== 'old' ? await loadSakuraKit(ctx) : null;
      ctx.services.sakuraKit = kit;
      await module.build(ctx, variants, kit);
      if (!kit) { stationBlossoms(ctx.staticRoot); stationCherryTips(ctx); }
    } else if (name === 'shopsA') {
      const fixtures = await loadKonbiniFixtures(ctx);
      await module.build(ctx, { konbiniFixtures: fixtures });
      shadeKonbiniFloor(ctx.staticRoot.getObjectByName('shopsA-goods-tile-W1'), fixtures);
    } else if (name === 'houses') {
      ctx.services.homeAtlas = await new THREE.ImageLoader().loadAsync(new URL('./home-atlas.png', import.meta.url).href);
      // All upstream horizon lots start outside WORLD.play. Clipping them
      // left a sliver of roof at the SE corner. The island has its own skyline.
      await module.build(ctx, { farLots: [] });
    } else await module.build(ctx);
    moduleStats[name] = Math.round(performance.now() - start);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  ctx.services.greens?.finish(ctx.staticRoot);
  ctx.services.shrineKit?.finish(ctx.staticRoot);
  ctx.services.houseKit?.finish(ctx.staticRoot);
  ctx.services.shrineWood?.finish(ctx.staticRoot);
  ctx.services.plazaKit?.finish(ctx.staticRoot);
  // Station yard gravel (#254 C15): the yards map 1.6 m onto a tile drawn as 1.5 m,
  // so at eye height the stones read as 6-8 cm cobbles. Halve the stone size.
  const gravel = ctx.tex.cache.get('st-gravel');
  if (!gravel) throw new Error('Station gravel texture missing');
  gravel.wrapS = gravel.wrapT = THREE.RepeatWrapping;
  gravel.repeat.set(1.9, 1.9);
  finishStationSurfaces(ctx);
  const streetscape = addStreetscape({ ctx, root });
  await addRailLeafSprays(ctx);
  refineStationTrees(ctx);
  const artR1 = addArtR1Station({ ctx });
  const vans = takeOldVans(root);
  onProgress('textured-props');
  const texturedProps = await addStationTexturedProps({ ctx, root });
  // Facade drops and batching bake matrixWorld. Finish while the detached root
  // is identity, then attach/translate exactly once.
  const wires = ctx.wires.build();
  if (wires) {
    wires.material.vertexShader = wires.material.vertexShader.replaceAll('viewMatrix * vec4(', 'modelViewMatrix * vec4(');
    root.add(wires);
  }
  const clipStart = performance.now();
  const removedMeshes = trimOutside(root, layout.WORLD.play);
  const groundBlend = blendStationGround({ root, terrainMaterial: groundMaterial, bounds: layout.WORLD.play });
  const streetReflections = await createStreetReflections(root, layout, evening);
  // Art r22: zoned street cubes for the wet road (params from toon.json, baked later by main.js). refl = null keeps r21.
  const zones = refl ? { count: refl.zones.length, params: refl, uniforms: createZoneUniforms(refl) } : null;
  const wetRoad = applyWetRoad({ root, ctx, reflections: streetReflections, zones, streetSunlight });
  // These textures belong to the island; the station owns only the blend mesh
  // and material. Disposing the district must not invalidate island rendering.
  const islandTextures = new Set(Object.values(groundMaterial.uniforms).map(uniform => uniform.value).filter(value => value?.isTexture));
  const trimMs = Math.round(performance.now() - clipStart);
  const batchStart = performance.now();
  // Tint the already-packed emissive atlas per display, then let static batching
  // bake the tint into vertex colours. The original artwork stays shared.
  const displayMaterials = new Map();
  const displayTint = vendingGlow ? new THREE.Color('#fffaf1').multiplyScalar(vendingGlow === 'night' ? 0.51 : 0.58) : null;
  for (const display of ctx.services.stationVending ?? []) {
    if (displayTint) for (const mesh of display.meshes) {
      const source = mesh.material;
      if (!displayMaterials.has(source)) {
        const tinted = source.clone();
        tinted.color.multiply(displayTint);
        displayMaterials.set(source, tinted);
      }
      mesh.material = displayMaterials.get(source);
    }
    display.meshCount = display.meshes.length;
    delete display.meshes;
  }
  const batch = batchStatic(ctx.staticRoot, { mat: ctx.mat });
  streetscape.lanes = addLaneDetails(ctx, root);
  ctx.services.yardKit?.finish(ctx.staticRoot); // the lanes add their own meters and air conditioners
  for (const material of displayMaterials.values()) material.dispose();
  const batchMs = Math.round(performance.now() - batchStart);
  root.position.fromArray(offset);
  root.rotation.y = rotationY;
  scene.add(root);
  root.updateWorldMatrix(true, true);
  if (ctx.services.konbiniGlazing) softenKonbiniGlazing(ctx.services.konbiniGlazing);
  streetReflections.setTransform(root.matrixWorld);
  clipMaterials(root, layout.WORLD.play);
  const detailLod = createStationDetailLod({ root: ctx.staticRoot });
  const inverse = root.matrixWorld.clone().invert();
  paintResidentialDrive(ctx.staticRoot, ctx.services.houses.buildContext.M, inverse, ctx.tex.cache.get('sb-plaster'));
  const rotation = root.getWorldQuaternion(new THREE.Quaternion());
  const scratch = new THREE.Vector3();
  const bufferSize = new THREE.Vector2();
  const bounds = layout.WORLD.play;
  // 附加可走区（#254：主矩形之外的店铺室内等），由 shop-entry 在场景建好后填充。
  // clipMaterials / 网格剔除仍只用主矩形 bounds，不受影响。
  const walkExtra = [];
  let disposed = false;
  const walkers = new Set();
  const station = {
    root, ctx, physics: ctx.physics, camera, localCamera, bounds, walkExtra, moduleStats, batch, detailLod,
    timings: { trimMs, batchMs }, removedMeshes, artR1, vans, fittings: ctx.services.shopFittings, homePanes: ctx.services.homePanes, groundBlend, streetscape, wetRoad, streetReflections, texturedProps, zones, streetZones: null,
    toLocal(position, target = new THREE.Vector3()) { return target.copy(position).applyMatrix4(inverse); },
    toWorld(position, target = new THREE.Vector3()) { return target.copy(position).applyMatrix4(root.matrixWorld); },
    cameraToWorld(position, quaternion) {
      station.toWorld(position, camera.position);
      camera.quaternion.copy(rotation).multiply(quaternion);
      camera.updateMatrixWorld();
    },
    /** 主矩形 + 附加可走区的并集；都不在时夹到最近的一块 */
    clampWalkable(position, radius) {
      const inside = (a) => position.x >= a.x0 + radius && position.x <= a.x1 - radius
        && position.z >= a.z0 + radius && position.z <= a.z1 - radius;
      if (inside(bounds)) return position;
      for (const a of walkExtra) if (inside(a)) return position;
      let bx = position.x, bz = position.z, bestD = Infinity;
      for (const a of [bounds, ...walkExtra]) {
        const cx = THREE.MathUtils.clamp(position.x, a.x0 + radius, a.x1 - radius);
        const cz = THREE.MathUtils.clamp(position.z, a.z0 + radius, a.z1 - radius);
        const d = (cx - position.x) ** 2 + (cz - position.z) ** 2;
        if (d < bestD) { bestD = d; bx = cx; bz = cz; }
      }
      position.x = bx; position.z = bz;
      return position;
    },
    contains(position) {
      station.toLocal(position, scratch);
      return scratch.x >= bounds.x0 && scratch.x <= bounds.x1 && scratch.z >= bounds.z0 && scratch.z <= bounds.z1;
    },
    groundHeight(position) {
      station.toLocal(position, scratch);
      return ctx.physics.groundHeight(scratch.x, scratch.z, scratch.y) + root.position.y;
    },
    update(dt, time, worldFeet) {
      if (disposed) return;
      localCamera.position.copy(camera.position).applyMatrix4(inverse);
      // Trains compare the local position; shop steam uses a world quaternion
      // against its parent's getWorldQuaternion() to face the shared camera.
      localCamera.quaternion.copy(camera.quaternion);
      if (worldFeet) station.toLocal(worldFeet, ctx.player.position);
      ctx.time = time;
      ctx.shared.uTime.value = time;
      const breeze = 0.5 + 0.28 * Math.sin(time * 0.37) + 0.14 * Math.sin(time * 1.13 + 1.7) + 0.08 * Math.sin(time * 2.9 + 0.4);
      ctx.shared.uGust.value = ctx.weatherGust?.(breeze) ?? breeze; // set by the lab (light-wind.js)
      for (const update of ctx._updates) update(dt, time);
      ctx.physics.refreshDynamic();
      renderer.getDrawingBufferSize(bufferSize);
      ctx.wires.setResolution(bufferSize.x, bufferSize.y);
      detailLod.update(camera, bufferSize.x, bufferSize.y);
    },
    createWalker(dom) {
      const walker = createStationWalker(station, dom);
      walkers.add(walker);
      return walker;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const walker of walkers) walker.dispose();
      detailLod.dispose();
      wetRoad.dispose();
      station.streetZones?.dispose();
      streetReflections.dispose();
      root.removeFromParent();
      const { geometries, materials } = matureResources;
      const textures = new Set(matureResources.textures);
      for (const texture of texturedProps.textures) textures.add(texture);
      root.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.customDepthMaterial) materials.add(object.customDepthMaterial);
        for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) materials.add(material);
      });
      for (const material of materials) {
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
        for (const uniform of Object.values(material.uniforms || {})) if (uniform.value?.isTexture) textures.add(uniform.value);
        material.dispose();
      }
      for (const geometry of geometries) geometry.dispose();
      for (const texture of textures) if (!islandTextures.has(texture)) texture.dispose();
      for (const texture of matureResources.textures) texture.source.data?.close?.();
    },
  };
  station.spawn = station.toWorld(new THREE.Vector3(layout.HERO.x, ctx.physics.groundHeight(layout.HERO.x, layout.HERO.z), layout.HERO.z));
  ctx.player.position.set(layout.HERO.x, ctx.physics.groundHeight(layout.HERO.x, layout.HERO.z), layout.HERO.z);
  station.update(0, 14);
  return station;
}


function stationBlossoms(root) {
  const crown = root.getObjectByName('sakura').children.find(o => o.material?.name === 'sakura:blob');
  const m = crown.material, compile = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + '|station-blossom-relief';
  m.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    const end = 'diffuseColor.rgb = mix( cherryBody, cherryLeafFace, leaf );';
    if (!shader.fragmentShader.includes(end)) throw new Error('Station cherry material changed');
    shader.fragmentShader = shader.fragmentShader.replace(end, `
          // A second scale reads across the plaza. Its projection faces the street
          // and the underside of the canopy. Never scale world UVs with distance.
          float blossomD = distance( cameraPosition, vPWorld );
          vec2 bunch = (vPWorld.xy + vPWorld.z * vec2(.21, .74)) * .31
            + .095 * sin( vPWorld.yz * 1.46 + vPWorld.zx * .83 );
          vec2 sx = dFdx( bunch ), sy = dFdy( bunch );
          float foot = max( dot(sx, sx), dot(sy, sy) );
          float cover = (1. - smoothstep(49., 76., blossomD)) * (1. - smoothstep(.00032, .0017, foot));
          if (cover > 0.) {
            vec4 bud = textureGrad( uCherryBlossom, fract(bunch), sx, sy );
            float open = smoothstep(.25, .82, bud.a);
            // The atlas paints dark twigs under the umbels. Keep these in
            // shadow and let the smaller sprays break up the lobe margins.
            float twig = open * (1. - smoothstep(.18, .54, bud.r));
            float cluster = mix(open * bud.g, sprays.y, .21 + .32 * nearPink);
            float gap = (1. - open) * (1. - sprays.x);
            float hollow = 1. - smoothstep(.14, .66, tone + .14 * top);
            float fold = smoothstep(.06, .34, bud.a) * (1. - open);
            vec3 tips = mix(middle, sunlit, .22 + .78 * side) * vec3(1.06, 1.26, 1.16);
            vec3 base = cherryBody * (1. - vec3(.24, .32, .20) * fold);
            base *= 1. - vec3(.40, .48, .30) * gap * (.24 + .76 * hollow);
            base = mix(base, shaded * .34, .65 * twig);
            cherryBody = mix(cherryBody, mix(base, tips, .66 * cluster * (1. - twig)), cover);
          }
          ${end}`);
  };
}

function stationCherryTips(ctx) {
  const root = ctx.staticRoot.getObjectByName('sakura');
  const trees = ctx.services.sakura.trees.filter(t => t.id === 'plaza' || t.id === 'w3');
  const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(1, 0, 0), p = up.clone(), n = up.clone();
  for (const mesh of root.children) {
    if (mesh.material?.name !== 'sakura:blob') continue;
    const g = mesh.geometry;
    const candidates = trees.filter(t => g.boundingBox.distanceToPoint(p.set(t.x, t.y, t.z)) < t.r);
    if (!candidates.length) continue;
    const { position, color, uv, normal } = g.attributes;
    const random = ctx.rng('cherry-tips-' + mesh.name);
    const tips = new GeoBuilder(), anchors = [];
    for (let i = 0; i < position.count; i++) {
      if (color.getY(i) > 1.5 || random() > .017) continue;
      p.fromBufferAttribute(position, i);
      const tree = candidates.find(t => p.y > t.bottom + .56 && p.y < t.ground + t.h + .2 &&
        (p.x - t.x) ** 2 + (p.z - t.z) ** 2 < t.r * t.r);
      if (!tree) continue;
      // Keep the station eaves and W3 garden's neighbouring houses clear.
      if (tree.id === 'plaza' ? p.z < layout.STATION.z1 + 1.4 :
        p.x < -9.8 || (p.x < -4.8 && (p.z < 22.85 || p.z > 31.15))) continue;
      n.set(uv.getX(i), color.getZ(i), uv.getY(i)).normalize();
      const envelope = new THREE.Vector3().fromBufferAttribute(normal, i);
      if (n.dot(envelope) < .56 || anchors.some(a => a.distanceToSquared(p) < .46)) continue;
      anchors.push(p.clone());
      const tangent = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > .9 ? right : up);
      tangent.normalize().applyAxisAngle(n, random() * Math.PI * 2);
      const start = p.clone().addScaledVector(n, -.095);
      const length = .30 + .17 * random();
      for (const turn of [0, 2.35, -1.84]) {
        const side = tangent.clone().applyAxisAngle(n, turn);
        const axis = n.clone().addScaledVector(side, turn ? .88 : .42).addScaledVector(up, -.24).normalize();
        const width = turn ? .26 : .32;
        const span = turn ? length * (.66 + .23 * random()) : length;
        const base = tips.count;
        const vertex = (v, dir, tone) => tips.v(v.x, v.y, v.z, envelope.x, envelope.y, envelope.z,
          dir.x, dir.z, tone, color.getY(i), dir.y);
        vertex(start, n, .25);
        const across = new THREE.Vector3().crossVectors(axis, side).normalize();
        for (const ring of [0, 1]) {
          for (let k = 0; k < 5; k++) {
            const radial = across.clone().applyAxisAngle(axis, 1.256637 * k + ring * .29);
            const r = width * span * (ring ? .96 : .76) * (.87 + .22 * random());
            const v = start.clone().addScaledVector(axis, span * ((ring ? .73 : .33) + .07 * random()))
              .addScaledVector(radial, r);
            const dir = n.clone().addScaledVector(radial, .61).addScaledVector(up, .15).normalize();
            vertex(v, dir, .36 + .27 * ring + .07 * radial.y);
          }
        }
        vertex(start.clone().addScaledVector(axis, span), axis, .81);
        for (let k = 0; k < 5; k++) {
          const a = base + k + 1, b = base + (k + 1) % 5 + 1;
          tips.t(base, b, a); tips.t(a, b, a + 5);
          tips.t(b, b + 5, a + 5); tips.t(base + 11, a + 5, b + 5);
        }
      }
    }
    if (!tips.count) continue;
    const extra = tips.build();
    mesh.geometry = ctx.geo.mergeGeometries([g, extra], false);
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
    g.dispose();
    extra.dispose();
  }
}
