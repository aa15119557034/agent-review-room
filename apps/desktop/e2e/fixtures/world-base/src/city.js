import * as THREE from 'three';
import { GB, Frame } from '../upstream/sakuragaoka/src/world/houses/gb.js';
import { buildFarTown } from '../upstream/sakuragaoka/src/world/houses/far.js';
import { PAL } from '../upstream/sakuragaoka/src/world/houses/lot.js';
import { backgroundContext, visibleBankHeight } from './skyline.js';
import { buildTownApartment, townApartmentBounds, townSortingBins } from './city-apartments.js';
import { addStationArt } from './station-art.js';
import { createTownPlants } from './town-plants.js';
import { createTownPaving, finishTownLanes } from './town-paving.js';
import { createApartmentSurfaces } from './apartment-surfaces.js';
import { finishLaundryAlley } from './alley-finish.js';
import { addLaundryRail, addLaundryCart, addDeliveryCorner } from './neighborhood-props.js';
import { makeBicycle, BIKE_COLORS } from '../upstream/sakuragaoka/src/world/vehicles/bike.js';
import { createNoticeSheet, addLaundryNotices, addStandingBoard, addBackAlley, addRearCorridor, addDoorsteps } from './art-r1-city.js';

const SITES = [
  // Staggered setbacks and three wall tones (sage / warm tile / pale blue) break the
  // uniform front row; white slabs and parapets stay shared.
  { name: 'town-apartment-3f', x: -17, z: -123.5, width: 11, depth: 9, floors: 3, accent: PAL.siding[1], tone: '#d5e2d8', shop: false },
  { name: 'town-apartment-4f', x: 2, z: -122, width: 12, depth: 9, floors: 4, accent: PAL.tile[0], tone: '#f0dcc8', shop: true },
  { name: 'town-apartment-5f', x: 22, z: -121, width: 12, depth: 10, floors: 5, accent: PAL.plaster[0], tone: '#d2dfe9', shop: false },
];
const LOW_HOUSES = [{ x: -37, z: -126.5, seed: 0 }, { x: -50, z: -127, seed: 1 }];
const FRONT_ROAD = { name: 'town-front-lane', minX: -56, maxX: 37, minZ: -118.5, maxZ: -115.8 };
const EAST_ROAD = { name: 'town-levee-lane', minX: 32, maxX: 37, minZ: -115.8, maxZ: -101 };
const overlaps = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
const laundryAtlasRegions = new WeakMap();

/** Original station kit, local coordinates. Own emitted geometry/material clones;
 * borrow every atlas, gradient and source prototype. Dispose before station. */
export async function createCity({ scene, station, island, skyline }) {
  const source = station.ctx.services.houses.buildContext;
  if (!source) throw new Error('Build station houses before the town edge');
  if (station.root.rotation.y !== 0 || station.root.scale.distanceTo(new THREE.Vector3(1, 1, 1)) > 1e-6) {
    throw new Error('Town sites require the surveyed unscaled, north-facing station');
  }
  const root = new THREE.Group(); root.name = 'station-city-background';
  root.position.copy(station.root.position); root.userData.walkable = false;
  const ownedMaterials = new Set(), ownedTextures = new Set(), geometries = new Set(), clones = new Map();
  const placements = [], vegetationClearAreas = [];
  const stats = { buildings: 0, apartments: 3, lowHouses: 0, modelTriangles: 0, modelPrimitives: 0,
    connections: { roads: [], stairs: [], walkable: false }, trees: [], poles: [] };
  const cacheSize = station.ctx.tex.cache.size, texturePixels = station.ctx.tex.pixels;
  const clone = material => {
    if (!clones.has(material)) {
      const copy = material.clone();
      copy.onBeforeCompile = material.onBeforeCompile;
      copy.customProgramCacheKey = material.customProgramCacheKey;
      copy.clippingPlanes = null; copy.clipIntersection = false; copy.clipShadows = false;
      clones.set(material, copy); ownedMaterials.add(copy);
    }
    return clones.get(material);
  };
  let suppressedPhysicsCalls = 0, disposed = false;
  const physics = Object.fromEntries(['addBox', 'addCylinder', 'addWalkBox', 'addWalkRamp'].map(key => [key, () => { suppressedPhysicsCalls++; }]));
  const ctx = { ...station.ctx, physics, add: object => root.add(object), addStatic: object => root.add(object) };
  const gb = new GB(ctx);
  const M = new Proxy(source.M, { get(target, key) { const value = target[key]; return value?.isMaterial ? clone(value) : value; } });
  const heightAt = (x, z) => {
    const value = island.heightAt(x + root.position.x, z + root.position.z) - root.position.y;
    if (!Number.isFinite(value)) throw new Error('Invalid town terrain height');
    return value;
  };
  const H = backgroundContext(source, ctx, gb, M, heightAt), frame = Frame.at(gb, 0, 0, 0);
  // Keep the store-specific uniforms and GPU lifetime local to this background.
  // The station's material cache is a source of prototypes, not a disposer.
  const houseGlass = M.glass, shopGlass = houseGlass.clone();
  shopGlass.onBeforeCompile = houseGlass.onBeforeCompile;
  shopGlass.customProgramCacheKey = houseGlass.customProgramCacheKey;
  shopGlass.uniforms.uTint.value.set('#e6eef0');
  shopGlass.uniforms.uOpacity.value = 0.08; // thinner veil: the shop interior keeps its colours behind the pane
  shopGlass.uniforms.uStreaks.value = 0;
  ownedMaterials.add(shopGlass);
  H.shopGlass = shopGlass;
  // Neutral light-box face for the laundromat sign (M.lamp reads orange after the grade).
  const signLight = M.lamp.clone();
  signLight.color.set('#f3f1e8').multiplyScalar(1.15);
  signLight.userData.wbSign = true; // round 19: light-box face takes the outline
  ownedMaterials.add(signLight);
  H.signLight = signLight;
  // Art round 2 (D): the fascia band and the side panel become teal light boxes, not painted boards.
  const signTeal = M.lamp.clone();
  signTeal.color.set('#3c9c97').multiplyScalar(0.78);
  signTeal.userData.wbSign = true;
  ownedMaterials.add(signTeal);
  H.signTeal = signTeal;
  // Close-up plants own their paint and cutout atlases; branches reuse station wood.
  const plants = createTownPlants({ root, frame, materials: M, gradientMap: ctx.mat.gradientMap });
  ownedMaterials.add(plants.material); ownedTextures.add(plants.texture);
  ownedMaterials.add(plants.canopyMaterial); ownedTextures.add(plants.canopyMap);
  const dispose = () => {
    if (disposed) return; disposed = true; root.removeFromParent();
    root.traverse(object => { if (object.isMesh) { geometries.add(object.geometry); if (object.isInstancedMesh) object.dispose(); if (object.userData.wbDoorGlow) ownedMaterials.add(object.material); if (object.customDepthMaterial) ownedMaterials.add(object.customDepthMaterial); } });
    for (const geometry of geometries) geometry.dispose();
    for (const material of ownedMaterials) material.dispose();
    H.apartmentSurfaces?.dispose();
    for (const texture of ownedTextures) texture.dispose();
  };
  const checkLot = (name, lot) => {
    if (lot.maxZ >= station.bounds.z0 || placements.some(p => overlaps(lot, p.footprint)) ||
      skyline.placements.some(p => overlaps(lot, p.footprint.localBounds))) throw new Error('Town lot overlaps an existing building: ' + name);
    const ground = terrainRange(island.terrain, lot, root.position);
    if (ground.relief > 1.6) throw new Error('Town lot exceeds its short-foundation budget: ' + name);
    return ground;
  };
  const foundation = (name, lot, ground) => {
    const top = ground.max + 0.05, bottom = ground.min - 0.05;
    // Warm stone plinth (matches the stair concrete) with a pale coping band, so the
    // exposed side reads as a finished retaining edge rather than a grey slab.
    const cx = (lot.minX + lot.maxX) / 2, cz = (lot.minZ + lot.maxZ) / 2;
    frame.boxB(M.concrete, '#cdc6b6', lot.maxX - lot.minX, top - bottom, lot.maxZ - lot.minZ,
      cx, bottom - root.position.y, cz, { uv: { world: 2 }, shadow: false, skip: 'td' });
    // The walkable top is textured paving in a mid warm grey; only a narrow pale
    // rim marks the edge. (A full pale slab read as one blank sheet in front of
    // the laundromat at eye height.)
    const sx = lot.maxX - lot.minX + 0.08, sz = lot.maxZ - lot.minZ + 0.08, y0 = top - 0.07 - root.position.y, rim = 0.2;
    // Paving sits 5 mm inside the rim so no side face is coplanar with a rim face.
    // The foundation top is inside the paving; its bottom is buried. The paving
    // underside is covered by the foundation and, at the overhang, the rim.
    frame.boxB(H.paving.bricks, '#e6e3dc', sx - 0.01, 0.09, sz - 0.01, cx, y0, cz,
      { uv: { world: 2, ou: cx, ov: -cz }, shadow: false, skip: 'd' });
    for (const side of [-1, 1]) {
      frame.boxB(M.plain, '#e6e1d4', sx, 0.095, rim, cx, y0, cz + side * (sz - rim) / 2, { shadow: false });
      frame.boxB(M.plain, '#e6e1d4', rim, 0.095, sz - 2 * rim, cx + side * (sx - rim) / 2, y0, cz, { shadow: false });
    }
    vegetationClearAreas.push({ name, ...lot });
    return { top, bottom, height: top - bottom };
  };
  station.root.updateWorldMatrix(true, false);
  const matrix = station.root.matrixWorld.clone(), inverse = matrix.clone().invert();
  const visibleGround = visibleBankHeight(station, island, matrix, inverse, heightAt);
  try {
    H.paving = createTownPaving(ctx, ownedMaterials);
    const rearCorridor = island.timeOfDay === 'evening' ? { bounds: new THREE.Box3(), lamps: [] } : null;
    H.apartmentSurfaces = await createApartmentSurfaces({ renderer: station.ctx.renderer, rearCorridor });
    stats.apartmentSurfaces = H.apartmentSurfaces.stats;
    const shops = station.ctx.services.shopsA.buildContext;
    const signs = getLaundrySigns(shops);
    H.laundrySigns = Object.fromEntries(Object.entries(signs.regions).map(([key, reg]) => [key, { ...reg, m: clone(reg.m) }]));
    // The enclosed fascia is a lit sign, not a glowing whole storefront. Borrow
    // the same atlas texture, but own this small unlit print material locally.
    const signPrint = new THREE.MeshBasicMaterial({ map: signs.regions.name.m.map, color: '#ffffff' });
    signPrint.name = 'city-laundry-fascia-print'; ownedMaterials.add(signPrint);
    H.laundrySigns.name.m = signPrint; H.laundrySigns.icon.m = signPrint;
    stats.laundrySignAtlas = { ...signs.audit, reusedRegions: signs.reused, newTextures: 0,
      text: ['さくら コインランドリー', '洗濯・乾燥', 'セルフサービス'], owner: 'station', pixelsUpdated: !signs.reused };
    // Art round 1 notices; round 3 also uses them for the rear-corridor rule on every apartment.
    const noticeSheet = createNoticeSheet(ctx, clone);
    ownedTextures.add(noticeSheet.map);
    stats.artRearCorridors = [];
    H.artRearCorridor = (R, o) => stats.artRearCorridors.push(addRearCorridor(R, H.M, H.A, noticeSheet, o));
    stats.artDoorsteps = [];
    H.artDoorsteps = (R, o) => stats.artDoorsteps.push(addDoorsteps(R, H.M, H.P, o));
    for (const site of SITES) {
      const shape = townApartmentBounds(site), b = shape.groundSupportBounds;
      const lot = { minX: site.x + b.minX - 0.15, maxX: site.x + b.maxX + 0.15,
        minZ: site.z + b.minZ - 0.15, maxZ: site.z + b.maxZ + 0.15 };
      const ground = checkLot(site.name, lot), base = foundation(site.name, lot, ground);
      const before = gb.tris;
      const metadata = buildTownApartment(H, Frame.at(gb, site.x, base.top - root.position.y, site.z), site);
      if (rearCorridor && site.shop) {
        // Ground-floor access, including the landing and the underside of the next slab.
        rearCorridor.bounds.min.set(root.position.x + site.x + b.minX - 0.26, base.top - 0.27,
          root.position.z + site.z + b.minZ - 0.48);
        rearCorridor.bounds.max.set(root.position.x + site.x + b.maxX + 0.38, base.top + 3.18,
          root.position.z + site.z - site.depth + 0.36);
        for (const { lamp, floorIndex } of metadata.lamps) {
          if (floorIndex === 0) rearCorridor.lamps.push(new THREE.Vector3().fromArray(lamp).add(root.position));
        }
      }
      if (metadata.shopRoom) (station.ctx.services.shopInteriors ||= []).push({ name: site.name, kind: 'laundry', frame: { x: site.x, y: base.top - root.position.y, z: site.z, rotY: 0 }, box: metadata.shopRoom, entrances: metadata.entrances });
      placements.push({ name: site.name, type: 'apartment', center: [site.x, site.z], frontage: [site.x, site.z],
        floors: site.floors, baseY: base.top - root.position.y, floorHeight: metadata.floorHeight, height: metadata.height, footprint: lot, ground, foundation: base, model: metadata, scale: 1,
        staticTriangles: gb.tris - before, worldOrigin: [site.x + root.position.x, base.top, site.z + root.position.z] });
    }
    // Reuse the already-created far facade textures. The upstream generator's
    // z<-82 exclusion requires a temporary positive-z lot; only its raw local
    // geometry is generated there, then the entire house is grounded here.
    for (const key of ['houses_farfacade1', 'houses_farfacade2', 'houses_farfacade3', 'houses_farapt']) {
      if (!station.ctx.tex.cache.has(key)) throw new Error('Missing shared far-town texture: ' + key);
    }
    for (const site of LOW_HOUSES) {
      const group = new THREE.Group(); group.name = 'town-house-' + site.seed;
      const farCtx = { ...ctx, rng: () => station.ctx.rng('city-edge-' + site.seed),
        mat: { ...ctx.mat, toon: (color, options) => clone(ctx.mat.toon(color, options)) },
        addStatic: mesh => group.add(mesh) };
      const far = buildFarTown({ ...H, ctx: farCtx, L: { ...H.L,
        FAR_TOWN: [{ x0: 0, x1: 12, z0: 0, z1: 12 }], heightAt: () => 0 } });
      group.traverse(object => { if (object.isMesh) geometries.add(object.geometry); });
      group.updateWorldMatrix(true, true);
      const bounds = new THREE.Box3().setFromObject(group), size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
      if (far.count !== 1 || size.x > 11 || size.z > 11) throw new Error('Far-house prototype changed: ' + site.seed);
      const lot = { minX: site.x - size.x / 2 - 0.15, maxX: site.x + size.x / 2 + 0.15,
        minZ: site.z - size.z / 2 - 0.15, maxZ: site.z + size.z / 2 + 0.15 };
      const ground = checkLot(group.name, lot), base = foundation(group.name, lot, ground);
      group.position.set(site.x - center.x, base.top - root.position.y - bounds.min.y, site.z - center.z);
      root.add(group);
      placements.push({ name: group.name, type: 'low-house', center: [site.x, site.z], floors: 2,
        footprint: lot, ground, foundation: base, sourceSize: size.toArray(), scale: 1 });
      stats.lowHouses++;
    }
    const connections = addConnections(H, frame, placements, visibleGround, root.position.y);
    stats.connections = connections.report;
    stats.paving = finishTownLanes(H, frame, placements, [FRONT_ROAD, EAST_ROAD], visibleGround);
    vegetationClearAreas.push(...connections.clearAreas);
    // Two small garden trees at the ends of the row, never a screen of foliage.
    H.lod = 1;
    for (const [x, z] of [[-57.5, -122.5], [30.5, -127]]) {
      const y = heightAt(x, z), name = 'town-tree-' + x;
      const footprint = { name, minX: x - .9, maxX: x + .9, minZ: z - .9, maxZ: z + .9 };
      const plant = plants.tree({ name, x, y, z, random: ctx.rng(name), footprint });
      stats.trees.push({ x, y, z, triangles: plant.triangles, bounds: plant.bounds });
      vegetationClearAreas.push(footprint);
    }
    addUtilityPoles(H, frame, visibleGround, stats);
    vegetationClearAreas.push(...addLotPlanting(plants, placements, heightAt, ctx, stats));
    const shop = placements.find(p => p.name === 'town-apartment-4f');
    laundryMasonry(root, H, shop, connections.report.stairs.find(s => s.name === shop.name + '-entry'), island.timeOfDay === 'evening');
    const stationArt = await addStationArt({ root, gb, concrete: M.concrete, heightAt, placements, vegetationClearAreas,
      skyline, connections, shop, materials: ownedMaterials, geometries });
    stats.stationArt = { buildings: stationArt.grounds.map(site => site.name), laundry: stationArt.portal.name };
    const supportY = shop.baseY + .02;
    const crateSource = station.texturedProps;
    const crateGroup = new THREE.Group(); crateGroup.name = 'city-textured-crate';
    crateGroup.position.set(5.55, supportY - crateSource.bounds.min[1], -122.58);
    const crate = crateSource.cratePrototype.clone(true), borrowedAssetTextures = new Set();
    crate.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.geometry = mesh.geometry.clone(); geometries.add(mesh.geometry);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clone) : clone(mesh.material);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        for (const value of Object.values(material)) if (value?.isTexture) borrowedAssetTextures.add(value);
    });
    crateGroup.add(crate); root.add(crateGroup);
    const signRoot = new THREE.Group(); signRoot.name = 'city-laundry-a-frame'; root.add(signRoot);
    const C = station.ctx.services.shopsA.buildContext;
    const aFrame = C.P.aFrame({ k: station.ctx.kit(signRoot) }, 4.55, supportY, -122.35, .35, H.laundrySigns.aframe, null, { w: .45, h: .68, frame: '#326e70' });
    // This new label plane is not a shared kit primitive. Own it directly rather
    // than cloning and losing the original allocation.
    aFrame.traverse(mesh => { if (mesh.isMesh && mesh.material === H.laundrySigns.aframe.m) geometries.add(mesh.geometry); });
    // Keep the central entrance and the existing crate/pot clear. The rack sits
    // against the right pane, while labelled sorting bins flank the left pane.
    const umbrellas = C.P.umbrellaStand({ k: station.ctx.kit(signRoot) }, 3.65, supportY, -123.0, 0,
      { color: '#87989b', umbrellas: ['#657f99', '#e5dfd2', '#ac7e76'] });
    umbrellas.name = 'town-laundry-umbrella-stand';
    // Kit primitives are station cache entries. Never release their originals
    // from the city; preserve shared textures but own these geometry copies.
    const propGeometry = new Map();
    signRoot.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (!geometries.has(mesh.geometry)) {
        if (!propGeometry.has(mesh.geometry)) propGeometry.set(mesh.geometry, mesh.geometry.clone());
        mesh.geometry = propGeometry.get(mesh.geometry); geometries.add(mesh.geometry);
      }
      const ownMaterial = material => ownedMaterials.has(material) ? material : clone(material);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(ownMaterial) : ownMaterial(mesh.material);
    });
    // Park parallel to the facade on the left wing, outside the stair
    // corridor. The original station bicycle builder borrows its existing atlas.
    const laundryBike = makeBicycle(station.ctx, { seed: 'town-laundry', lod: 0, color: BIKE_COLORS.yellow,
      basketColor: '#aeaea0', saddleColor: '#514841', steer: .07, stand: 'down', lean: .045 });
    laundryBike.name = 'town-laundry-bicycle';
    laundryBike.position.set(-1.28, supportY + .002, -122.31);
    laundryBike.rotation.y = Math.PI / 2;
    root.add(laundryBike);
    const potStart = gb.tris;
    let potCards = 0;
    for (const [name, x, z, radius, height, scale, body, rim] of [
      ['town-laundry-pot', 6.25, -122.7, .237, .39, .43, '#bd7953', '#d09a72'],
      ['town-laundry-left-pot', -2.53, -122.97, .213, .43, .40, '#929e85', '#aeb89e'],
    ]) {
      frame.cyl(M.plain, body, radius * .76, height, x, supportY + height / 2, z, { rTop: radius, seg: 10 });
      frame.cyl(M.plain, rim, radius + .014, .055, x, supportY + height - .026, z, { seg: 10, open: true });
      frame.cyl(M.soil, '#756649', radius - .008, .014, x, supportY + height - .016, z, { seg: 10 });
      const reach = radius + .12;
      const plant = plants.shrub({ name, x, y: supportY + height - .012, z, random: ctx.rng(name + '-leaves'),
        scale, flowers: true, footprint: { minX: x - reach, maxX: x + reach, minZ: z - reach, maxZ: z + reach } });
      potCards += plant.cards;
    }
    const potTriangles = gb.tris - potStart + potCards * 4;
    const drying = frame.sub(6.43, supportY + .98, -123.25);
    addLaundryRail(drying, M, 1.03, .31);
    H.laundry.line(drying, -.43, .46, .014, .31, ctx.rng('town-laundry-rack'), 'sheets');
    const densityStart = gb.tris;
    townSortingBins(H, frame, -.4, supportY, -122.93, 2);
    // Rear ground-floor housekeeping stays beside the rightmost door; it does
    // not occupy the central steel-stair landing or cross a door opening.
    const rear = Frame.at(gb, shop.center[0], shop.baseY + .14, -131, Math.PI);
    H.P.broom(rear, -5.2, 0, .14);
    H.P.dustpan(rear, -4.85, 0, .26);
    H.P.bucket(rear, -5.15, 0, .74, ctx.rng('town-rear-bucket'));
    H.P.elecMeter(rear, -3.15, 1.3);
    // Two labelled parcels on the first-floor corridor borrow the house atlas.
    // The lower box supports the smaller one, with room beside the door.
    const parcelUV = { uv: { rect: H.A.rects.cardboard, white: H.A.white } };
    rear.boxB(M.atlas, '#ffffff', .46, .27, .36, -5.15, 2.85, .37, parcelUV);
    rear.boxB(M.atlas, '#eee2cf', .34, .18, .30, -5.12, 3.12, .37, parcelUV);
    const neighborhoodLabels = clone(station.streetscape.detailLabels);
    let detailTris = gb.tris;
    const cart = frame.sub(4.88, supportY, -122.94, -0.10);
    addLaundryCart(cart, M, neighborhoodLabels);
    const cartTriangles = gb.tris - detailTris;
    detailTris = gb.tris;
    const delivery = rear.sub(-1.80, 0, 0.02);
    addDeliveryCorner(delivery, M, neighborhoodLabels);
    // Art round 1 (D): paper notices on the glass and wings, a second standing board.
    const artStart = gb.tris;
    const noticeFrame = Frame.at(gb, shop.center[0], shop.baseY, shop.frontage[1]);
    const noticeCount = addLaundryNotices(noticeFrame, noticeSheet, -1.25 + 0.025, -1.25);
    addStandingBoard(noticeFrame, M, noticeSheet, 'prices', -1.55, supportY - shop.baseY, -0.55, 0.3);
    const alley = addBackAlley({ root, ctx, own: clone, ownTexture: texture => ownedTextures.add(texture),
      frame, M: H.M, A: H.A, sheet: noticeSheet, yardY: shop.baseY + .025 });
    stats.artR1 = { notices: noticeCount, alley, standingBoards: 1, triangles: gb.tris - artStart, texturePixels: 1024 * 1024 };
    stats.neighborhoodProps = { laundryCart: { origin: cart.origin.toArray(), triangles: cartTriangles },
      laundryBicycle: { origin: laundryBike.position.toArray(), triangles: laundryBike.userData.tris },
      laundryDryingRail: { origin: drying.origin.toArray() },
      deliveryCorner: { origin: delivery.origin.toArray(), triangles: gb.tris - detailTris } };
    const density = {
      gbTriangles: gb.tris - densityStart, umbrellaTriangles: 0,
      laundry: { umbrellaStand: [3.65, supportY, -123], sortingBins: [-.4, supportY, -122.93], binCount: 2 },
      rear: { origin: rear.origin.toArray(), rotationY: Math.PI, broom: [-5.2, 0, .14],
        dustpan: [-4.85, 0, .26], bucket: [-5.15, 0, .74], meter: [-3.15, 1.3],
        parcels: [{ center: [-5.15, 2.85, .37], size: [.46, .27, .36] }, { center: [-5.12, 3.12, .37], size: [.34, .18, .30] }] },
      source: 'Pinned Sakuragaoka MIT builders and existing house atlas; no new textures', walkable: false,
    };
    umbrellas.traverse(mesh => { if (mesh.isMesh) density.umbrellaTriangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3; });
    density.totalTriangles = density.gbTriangles + density.umbrellaTriangles;
    stats.densityProps = density;
    stats.texturedProps = { crate: { position: crateGroup.position.toArray(), triangles: crateSource.stats.crateTriangles },
      sign: { position: [4.55, supportY, -122.35], rotationY: .35, size: [.45, .68], blank: false, text: 'さくら コインランドリー / 洗濯・乾燥 / セルフサービス' },
      pot: { position: [6.25, supportY, -122.7], triangles: potTriangles },
      view: { position: [8, supportY + 1.6, -122.1], target: [5.15, supportY + .36, -122.7] },
      walkable: false, borrowedAssetTextures: borrowedAssetTextures.size };
    const facades = placements.filter(p => p.type === 'apartment').map(p => ({ name: p.name,
      origin: [p.center[0], p.baseY, p.center[1]], ...p.model.facade }));
    const storefront = shop.model.storefront;
    const worldLabel = label => ({ ...label, position: [shop.center[0] + label.position[0], shop.baseY + label.position[1], shop.frontage[1] + label.position[2]] });
    stats.laundryStorefront = { ...storefront, origin: [shop.center[0], shop.baseY, shop.frontage[1]],
      scope: 'Local storefront composition; three existing atlas regions repainted, no new atlas page or image. Entry, machines and freestanding props retained.' };
    const signTriangles = storefront.labelTriangles + storefront.labelBackingTriangles + 2; // A-frame print quad
    stats.facadeLife = { buildings: facades, signTriangles,
      signs: { horizontal: worldLabel(storefront.name),
        glass: storefront.glass.map(worldLabel), servicePanel: worldLabel(storefront.servicePanel),
        aFrame: stats.texturedProps.sign },
      totalTriangles: facades.reduce((n, f) => n + f.totalTriangles, signTriangles), walkable: false };
    stats.plants = plants.finish();
    const townMeshes = gb.flush(root, 'town-edge-kit');
    const finish = finishLaundryAlley(townMeshes, H.apartmentSurfaces.materials.plaster, rear);
    ownedTextures.add(finish);
    const finishPixels = finish.image.width * finish.image.height;
    const laundry = H.laundry.build();
    if (laundry) { ownedMaterials.add(laundry.material); ownedMaterials.add(laundry.customDepthMaterial); }
    // Surface owner disposes its own four materials / nine maps; union only for
    // statistics, never add them to the city disposal sets a second time.
    const allOwnedTextures = new Set([...ownedTextures, ...H.apartmentSurfaces.textures]);
    const allOwnedMaterials = new Set([...ownedMaterials, ...Object.values(H.apartmentSurfaces.materials)]);
    const borrowedTextures = new Set();
    root.traverse(object => {
      if (!object.isMesh) return;
      geometries.add(object.geometry); object.userData.walkable = false;
      // Shadow flags stay as the builders set them (gb bins, far houses, laundry):
      // town meshes cast/receive by default, while lamps, the light-box sign and
      // shop glass are built with shadow:false and must not cast.
      const instances = object.isInstancedMesh ? object.count : 1;
      stats.modelTriangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * instances;
      stats.modelPrimitives += object.geometry.groups.length || 1;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        for (const value of Object.values(material)) if (value?.isTexture && !allOwnedTextures.has(value)) borrowedTextures.add(value);
      }
    });
    // #254 C19 removes the old total-triangle gate; keep measured engineering cost.
    if (!Number.isFinite(stats.modelTriangles)) throw new Error('Invalid town triangle count');
    if (station.ctx.tex.cache.size !== cacheSize || station.ctx.tex.pixels !== texturePixels) throw new Error('Town unexpectedly generated textures');
    stats.buildings = placements.length; stats.totalTriangles = stats.modelTriangles;
    stats.materials = allOwnedMaterials.size; stats.geometries = geometries.size; stats.borrowedTextures = borrowedTextures.size;
    stats.uniqueTextures = borrowedTextures.size + allOwnedTextures.size; stats.ownedTextures = allOwnedTextures.size;
    stats.newTexturePixels = stats.plants.newTexturePixels + H.apartmentSurfaces.stats.sourcePixels + finishPixels;
    stats.ownedTextureRGBA8WithMipsEstimateBytes = stats.plants.textureRGBA8WithMipsEstimateBytes + H.apartmentSurfaces.stats.estimatedRGBA8MipBytes + Math.ceil(finishPixels * 16 / 3); stats.textureCacheEntriesAdded = 0;
    stats.laundryItems = H.laundry.count; stats.suppressedPhysicsCalls = suppressedPhysicsCalls;
    stats.ownership = 'City owns geometry, far/leaf instances, material clones, sprig atlas and hedge paint. Apartment surfaces own their maps. Borrow station atlases, far facade textures and gradient maps. Dispose before station.';
    stats.limitation = 'Background only: no new physics or navigable interiors. Foundations and stairs are CPU checked; camera composition and visible CDLOD contacts need GPU acceptance.';
    scene.add(root); root.updateWorldMatrix(true, true);
    return { root, placements, vegetationClearAreas, laundryPortal: stationArt.portal, stats, dispose };
  } catch (error) { dispose(); throw error; }
}

function getLaundrySigns(C) {
  const atlas = C.A.lit, cached = laundryAtlasRegions.get(atlas);
  if (cached) return { ...cached, reused: true };
  const requests = [['name', 512, 96], ['function', 256, 96], ['aframe', 192, 192]];
  const page = atlas.pages.at(-1), before = { pages: atlas.pages.length, x: page.x, y: page.y, rowH: page.rowH };
  let { x, y, rowH } = page;
  // Same pad/row rule as the pinned Atlas.region. Reject before painting if any
  // requested label would allocate another page; the station owns this texture.
  for (const [, w, h] of requests) {
    if (x + w + 8 > atlas.size) { x = 0; y += rowH; rowH = 0; }
    if (y + h + 8 > atlas.size) throw new Error('Existing shop atlas has no room for the laundry labels');
    x += w + 8; rowH = Math.max(rowH, h + 8);
  }
  const regions = {};
  for (const [key, w, h] of requests) regions[key] = atlas.region(w, h, (g, W, H) => {
    const teal = '#326e70', cream = '#eee9d9', ink = '#274e54', brass = '#c8ac79';
    const fill = (color, x, y, width, height) => { g.fillStyle = color; g.fillRect(x, y, width, height); };
    const text = (s, x, y, size, color, maxW) => C.U.text(g, s, x, y, size, C.F.sans, color, { maxW, weight: 700 });
    fill(teal, 0, 0, W, H);
    if (key === 'name') {
      fill(brass, 0, H - 5, W, 2);
      // This long physical fascia is wider than its packed atlas rectangle.
      // Taller lettering in the bitmap counters that mapping, without a new page.
      g.save(); g.translate(W / 2, 40); g.scale(1, 1.35);
      text('さくら コインランドリー', 0, 0, 38, cream, W - 24); g.restore();
      text('SAKURA LAUNDRY', W / 2, 79, 13, cream, W - 24);
    } else if (key === 'function') {
      fill(cream, 0, 42, W, H - 42); fill(brass, 0, 41, W, 3);
      text('洗濯・乾燥', W / 2, 22, 29, cream, W - 18);
      text('セルフサービス', W / 2, 70, 27, ink, W - 18);
    } else {
      // Original washer pictogram; its 48px square is also the fascia badge.
      fill(cream, 12, 12, 48, 48); fill(ink, 16, 16, 40, 7);
      g.fillStyle = teal; g.beginPath(); g.arc(36, 41, 14, 0, Math.PI * 2); g.fill();
      g.strokeStyle = cream; g.lineWidth = 2; g.beginPath(); g.arc(36, 41, 9, .2, Math.PI - .2); g.stroke();
      text('さくら', 127, 29, 26, cream, 106);
      text('LAUNDRY', 127, 52, 12, cream, 108);
      fill(cream, 8, 76, W - 16, H - 84); fill(brass, 8, 76, W - 16, 3);
      text('コインランドリー', W / 2, 95, 21, ink, W - 24);
      text('洗濯・乾燥', W / 2, 126, 27, ink, W - 24);
      text('セルフサービス', W / 2, 159, 20, ink, W - 24);
    }
  }, { bg: '#326e70' });
  // Crop inside the already allocated A-frame region, with Canvas Y inverted
  // into atlas V. This does not consume a fourth region or another texture.
  const r = regions.aframe, du = r.u1 - r.u0, dv = r.v1 - r.v0;
  regions.icon = { ...r, w: 48, h: 48, u0: r.u0 + du * 12 / 192, u1: r.u0 + du * 60 / 192,
    v0: r.v1 - dv * 60 / 192, v1: r.v1 - dv * 12 / 192 };
  page.t.needsUpdate = true;
  const result = { regions, audit: { page: before.pages - 1, before,
    after: { pages: atlas.pages.length, x: page.x, y: page.y, rowH: page.rowH },
    regions: requests.map(([key, w, h]) => ({ key, w, h, uv: [regions[key].u0, regions[key].v0, regions[key].u1, regions[key].v1] })) } };
  laundryAtlasRegions.set(atlas, result);
  return { ...result, reused: false };
}

// Follow the surveyed stair pitch. The retaining wall is set back from
// the first riser, with a projecting coping over the two planted beds.
function laundryMasonry(root, H, shop, stair, evening) {
  const gb = new GB(H.ctx), F = Frame.at(gb, stair.x, stair.top, stair.highZ);
  const { width, rise, tread, steps } = stair;
  function stone(color, w, h, d, x, y, z, contact) {
    F.box(H.M.plain, color, w, h, d, x, y, z, { shadow: false, skip: 'bd', contact });
  }
  for (let k = 0; k < steps; k++) {
    const z = (k + 1) * tread, y = -k * rise;
    const cuts = k % 2 ? [0, .17, .50, .83, 1] : [0, .33, .67, 1];
    for (let j = 1; j < cuts.length; j++) {
      const x = (cuts[j] + cuts[j - 1] - 1) * width / 2;
      const span = (cuts[j] - cuts[j - 1]) * width - .009;
      stone('#b4a296', span, rise - .032, .014,
        x, y - rise / 2 - .013, z + .005, [1, .83, .44]);
      stone('#dfc59b', span, .031, tread - .009,
        x, y - .012, z - tread / 2 + .014, [2, .58, 1.12]);
      stone('#576668', span - .016, .006, .032, x, y + .004, z - .039);
      stone('#eac787', span, .009, .012, x, y - .006, z + .02);
    }
  }

  const wall = shop.footprint.maxZ - stair.highZ;
  const cap = shop.baseY + .025 - stair.top;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = side * (width / 2 + (i + .5) * .61);
      stone('#dcc5a3', .602, .073, .207, x, cap - .033, wall - .046, [1, .69, 1]);
      stone('#514b52', .607, .034, .05, x, cap - .086, wall + .021);
      for (let j = 0; j < 5; j++) {
        stone(['#a57659', '#bc8e70', '#936859'][(i + j) % 3], .598, .139, .038,
          x, cap - .181 - j * .15, wall + .016, [1, .72, j ? .94 : .51]);
      }
    }
    // Hooded path lamp recessed beneath the coping, with a brass grille.
    const x = side * (width / 2 + .305);
    stone('#344c52', .324, .129, .074, x, cap - .178, wall + .047);
    F.box(H.signLight, null, .268, .058, .012, x, cap - .19, wall + .085, { shadow: false });
    stone('#cb985e', .353, .026, .111, x, cap - .137, wall + .064);
    for (const dx of [-.092, .092]) stone('#997355', .011, .076, .014, x + dx, cap - .19, wall + .095);
  }
  for (const mesh of gb.flush(root, 'laundry-masonry')) {
    mesh.userData.noDecal = true;
    if (mesh.material !== H.M.plain) continue;
    // Bake the shop spill and the two short pools under the lamp hoods
    // into the stone vertices, so light continues across grout lines.
    const { position, color } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = Math.abs(position.getX(i) - stair.x);
      const z = position.getZ(i) - stair.highZ;
      const dy = stair.top + cap - .18 - position.getY(i);
      const spill = evening ? Math.exp(-.48 * x * x - .21 * z * z) : Math.exp(-x * x - .42 * z * z);
      const lamp = Math.exp(-5 * (x - width / 2 - .305) ** 2 - 8 * dy * dy - 2 * (z - wall) ** 2);
      const light = evening ? 4.2 * spill + 3.4 * lamp : 1.6 * spill + 2.5 * lamp;
      color.setXYZ(i, color.getX(i) * (1 + light), color.getY(i) * (1 + .61 * light), color.getZ(i) * (1 + .24 * light));
    }
  }
}

function addConnections(H, frame, placements, ground, worldY) {
  const clearAreas = [], report = { roads: [], stairs: [], walkable: false };
  for (const road of [FRONT_ROAD, EAST_ROAD]) {
    const nx = Math.ceil(road.maxX - road.minX), nz = Math.ceil(road.maxZ - road.minZ);
    const P = [], N = [], U = [], I = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = road.minX + (road.maxX - road.minX) * i / nx, z = road.minZ + (road.maxZ - road.minZ) * j / nz;
      P.push(x, ground(x, z) + 0.06, z); N.push(0, 1, 0); U.push(x / 4, -z / 4);
      if (i < nx && j < nz) { const a = j * (nx + 1) + i, c = a + nx + 1; I.push(a, c, a + 1, a + 1, c, c + 1); }
    }
    H.gb.mesh(H.paving.asphalt, '#d1cdc4', P, N, U, I, frame.M(0, 0, 0), { shadow: false });
    clearAreas.push(road); report.roads.push({ ...road, triangles: I.length / 3, groundOffset: 0.06 });
  }
  const stairs = (name, x, width, highZ, lowZ, top) => {
    const low = Math.max(...[-0.5, 0, 0.5].map(side => ground(x + side * width, lowZ))) + 0.065;
    const drop = top - low, count = Math.ceil(drop / 0.18), run = Math.abs(lowZ - highZ);
    if (!(drop > 0 && run / count >= 0.25)) throw new Error('Town entrance cannot fit stairs: ' + name);
    const uphillFace = highZ < lowZ ? 'b' : 'f';
    let minClearance = Infinity;
    for (let k = 0; k < count; k++) {
      const za = highZ + (lowZ - highZ) * k / count, zb = highZ + (lowZ - highZ) * (k + 1) / count, level = top - drop * k / count;
      const nx = Math.ceil(width / 0.1), nz = Math.ceil(Math.abs(zb - za) / 0.1);
      let min = Infinity, max = -Infinity;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const y = ground(x - width / 2 + width * i / nx, za + (zb - za) * j / nz); min = Math.min(min, y); max = Math.max(max, y);
      }
      if (level < max + 0.005) throw new Error('Town stair intersects visible terrain: ' + name);
      minClearance = Math.min(minClearance, level - max);
      const bottom = min - 0.05;
      // Bottoms are buried. Each later uphill face is covered by the preceding
      // taller step above ground; keep the first face and every downhill riser.
      const skip = 'd' + (k ? uphillFace : ''), depth = Math.abs(zb - za), z = (za + zb) / 2;
      if (name === 'town-apartment-4f-entry') {
        // Use the existing concrete grain and identical faces. Separate the
        // tread, exposed sides and riser through their baked stone colours.
        frame.boxB(H.M.concrete, '#a8a198', width, level - bottom, depth, x, bottom, z, { uv: { world: 2 }, shadow: false, skip: 'tdfb' });
        frame.boxB(H.M.concrete, '#e4caa4', width, level - bottom, depth, x, bottom, z, { uv: { world: 2 }, shadow: false, skip: 'rldfb' });
        frame.boxB(H.M.concrete, '#bcb1a5', width, level - bottom, depth, x, bottom, z, { uv: { world: 2 }, shadow: false, skip: 'rlt' + skip });
      } else {
        frame.boxB(H.M.concrete, '#a9adb3', width, level - bottom, depth, x, bottom, z, { uv: { world: 2 }, shadow: false, skip });
      }
    }
    const area = { name, minX: x - width / 2, maxX: x + width / 2, minZ: Math.min(highZ, lowZ), maxZ: Math.max(highZ, lowZ) };
    clearAreas.push(area);
    report.stairs.push({ name, x, width, highZ, lowZ, steps: count, rise: drop / count, tread: run / count, top, bottom: low, minClearance });
    return area;
  };
  for (const placement of placements) {
    const doorway = placement.type === 'apartment' ? placement.model.entrances[0] : { x: 0, y: 0 };
    stairs(placement.name + '-entry', placement.center[0] + doorway.x, 2.2, placement.type === 'apartment' ? placement.frontage[1] : placement.footprint.maxZ,
      FRONT_ROAD.minZ - 0.01, placement.foundation.top - worldY + doorway.y);
  }
  const r5 = H.L.ROADS.R5;
  stairs('town-levee-stairs', 34.5, 5, r5.z - r5.halfW - 0.03, EAST_ROAD.maxZ, r5.y + 0.03);
  return { clearAreas, report, stairs };
}

// Low hedges between each lot and the lane (gap at the entry stairs) and a
// couple of shrubs at the rear corners soften the plinth / meadow boundary.
function addLotPlanting(plants, placements, ground, ctx, stats) {
  stats.planting = [];
  const clearAreas = [];
  for (const p of placements) {
    const r = ctx.rng('town-planting-' + p.name), lot = p.footprint;
    const z = Math.min(lot.maxZ + .55, FRONT_ROAD.minZ - .45), gap = 1.5, door = p.center[0];
    let triangles = 0;
    for (const [x0, x1] of [[lot.minX + .2, door - gap], [door + gap, lot.maxX - .2]]) {
      if (x1 - x0 > 1) {
        const name = p.name + '-hedge-' + x0;
        const footprint = { name, minX: x0 - .2, maxX: x1 + .2, minZ: z - .5, maxZ: z + .5 };
        const canopyRandom = p.model?.features?.shop ? ctx.rng(name + '-clipped-canopy') : undefined;
        triangles += plants.hedge({ name, x0, x1, z, ground, random: r, footprint, canopyRandom }).triangles;
        clearAreas.push(footprint);
      }
    }
    for (const x of [lot.minX + .3, lot.maxX - .3]) {
      const zb = lot.minZ - .6, name = p.name + '-bush-' + x;
      const footprint = { name, minX: x - 1.3, maxX: x + 1.3, minZ: zb - 1.3, maxZ: zb + 1.3 };
      triangles += plants.shrub({ name, x, y: ground(x, zb), z: zb, random: r, footprint }).triangles;
      clearAreas.push(footprint);
    }
    stats.planting.push({ name: p.name, hedgeZ: z, triangles });
  }
  return clearAreas;
}

function addUtilityPoles(H, frame, ground, stats) {
  const positions = [[-28, -116.2], [30.4, -116.2]];
  const tops = [];
  for (const [x, z] of positions) {
    const y = ground(x, z), h = 7.4;
    frame.cyl(H.M.concrete, '#9eaaa8', 0.13, h, x, y + h / 2, z, { rTop: 0.08, seg: 8, shadow: false });
    frame.box(H.M.plain, '#677573', 2.0, 0.12, 0.12, x, y + h - 0.45, z, { shadow: false });
    for (const dx of [-0.7, 0.7]) frame.cyl(H.M.plain, '#cbc9be', 0.06, 0.17, x + dx, y + h - 0.3, z, { seg: 6, shadow: false });
    stats.poles.push({ x, z, height: h }); tops.push([x, y + h - 0.2, z]);
  }
  for (const dx of [-0.7, 0.7]) for (let i = 0; i < 16; i++) {
    const point = t => [THREE.MathUtils.lerp(tops[0][0], tops[1][0], t) + dx,
      THREE.MathUtils.lerp(tops[0][1], tops[1][1], t) - 4 * 0.6 * t * (1 - t), tops[0][2]];
    frame.beam(H.M.plain, '#545d60', point(i / 16), point((i + 1) / 16), 0.025, 0.025, { shadow: false });
  }
}

// Bilinear heightAt reaches its extrema at grid/boundary intersections. Include
// those exactly rather than guessing from a few footprint corners.
function terrainRange(terrain, lot, offset) {
  const half = terrain.meta.world / 2, cell = terrain.cell;
  const axis = (min, max) => {
    const points = [min, max];
    for (let i = Math.ceil((min + half) / cell - 0.5); ; i++) {
      const value = (i + 0.5) * cell - half;
      if (value >= max) break;
      if (value > min) points.push(value);
    }
    return points;
  };
  const xs = axis(lot.minX + offset.x, lot.maxX + offset.x);
  const zs = axis(lot.minZ + offset.z, lot.maxZ + offset.z);
  let min = Infinity, max = -Infinity;
  for (const x of xs) for (const z of zs) {
    const height = terrain.heightAt(x, z);
    if (!Number.isFinite(height)) throw new Error('Invalid city foundation terrain');
    min = Math.min(min, height); max = Math.max(max, height);
  }
  return { min, max, relief: max - min, samples: xs.length * zs.length, method: 'All bilinear grid and footprint boundary intersections' };
}

