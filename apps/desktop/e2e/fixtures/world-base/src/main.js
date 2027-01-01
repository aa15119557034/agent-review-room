import { createWeather, prepareWeatherMaterials } from './weather.js';
import { createIslandAudio } from './island-audio.js';
import { createTrailWalker, createShoreWalker } from './trail-walk.js';
import * as THREE from 'three';
import { createIsland, clearVegetationAreas } from './island.js';
import { loadShadowTint, shadowTintEnabled, installLitShadowTint, patchIslandShadowTint, shadowTintUniforms, shopInteriorBoxes } from './shadow-tint.js';
import { toonLitUniforms, loadToon, toonEnabled, gradeEnabled, applyForm, installLitToon, installToonHook, toonLineUniforms, maskGlassAlpha, signLinesEnabled, markSignMaterials, installFlatColour, toonFlatUniforms } from './toon.js';
import { installGrazingBias } from './shadow-graze.js';
import { addShopSpill, loadShopSpill, shopFrontsFromRooms, groundSpillFronts } from './shop-spill.js';
import { addDoorGlow, loadDoorGlow, resolveDoorLamps } from './door-glow.js';
import { setSunBounce, tintSunBounce, labEnabled, labUniforms, installLitLightLab, bakeLightLab } from './light-lab.js';
import { installFx, installLitFx, fxUniforms } from './fx-lab.js';
import { createGarden, LOT as GARDEN_LOT } from './garden.js';
import { createLabShops } from './lab-shops.js';
import { createLabWagashi } from './lab-wagashi.js';
import { createBeams } from './light-beams.js';
import { createShotQueue, PARTS } from './cube-shot.js';
import { createLabVans } from './lab-van.js';
import { createHomeLights } from './lab-homes.js';
import { createLabStreetEnd } from './lab-street-end.js';
import { createLabUpper } from './lab-upper.js';
import { createLiveReflections } from './light-reflect.js';
import { createLampSwitch } from './light-switch.js';
import { createLabWeather } from './light-weather.js';
import { gustAt, LAB_BEND } from './light-gust.js';
import { installLabWind } from './light-wind.js';
import { coverMap, createLabRain } from './light-rain.js';
import { createLabSnow } from './light-snow.js';
import { createLabAir } from './light-air.js';
import { installStreetScans, loadScans, scansEnabled } from './light-textures.js';
import { installMaterialTable } from './light-materials.js';
import { installClearColour } from './light-colour.js';
import { createLabSky } from './light-sky.js';
import { createClock, installLabControls } from './light-clock.js';
import { applyEveningGlow, applyEveningSakura, fadeDistantCrossingHalos } from './evening-glow.js';
import { upgradeSakuraCanopy } from './sakura-canopy-5c.js';
import { installLeaves } from './lab-leaves.js';
import { createLabDressing } from './lab-dressing.js';
import { createLabMountain } from './lab-mountain.js';
import { installLabRoad } from './lab-road.js';
import { installSmallThings } from './lab-small.js';
import { applyNightRidge, applyStationNightArt } from './station-night-art.js';
import * as layoutModule from '../upstream/sakuragaoka/src/world/layout.js';
import { createStation } from './station.js';
import { installStationGroundShadows } from './transition.js';
import { reflEnabled, bakeStreetZones, createReflControl } from './street-zones.js';
import { createLook } from './look.js';
import { LEVELS } from './upscale.js';
import { installPace } from './frame-pace.js';
import { installQuality } from './quality.js';
import { createFrameCap } from './quality-options.js';
import { installOcclusion, splitWide } from './occlude.js';
import { installDrawOrder } from './draw-order.js';
import { spreadShadow, spreadWanted } from './spread.js';
import { createSkyline } from './skyline.js';
import { createCity } from './city.js';
import { massingEnabled, loadMassing, createMassing } from './massing.js';
import { blocksEnabled, applyBlocksParams, createFacadeBlocks } from './facade-blocks.js';
import { towersEnabled, createTowerBlocks } from './tower-blocks.js';
import { makeShared } from './block-common.js';
import { midbandEnabled, layoutMidband } from './midband-blocks.js';
import { applyWeathering, loadWeatheringParams } from './weathering.js';
import { addWeatheringDecals, loadBakedDecals } from './weathering-decals.js';
import { groundEnabled, loadGround, applyFlowerDrifts, patchGroundShader, patchPetals, applyHarbourEvening } from './island-ground.js';
import { getMats as getVehicleMats } from '../upstream/sakuragaoka/src/world/vehicles/atlas.js';
import { paintSurfaces } from './surface-paint.js';

// What leaves the lit shops for the street at night (light-lab.js).
const SHOP_LIGHT = { warm: [1.7, 1.05, 0.5], cool: [1.25, 1.45, 1.6] };
const canvas = document.querySelector('#world');
const loadMessage = document.querySelector('#load-message');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.2, 16000);
camera.layers.enableAll();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true;
// r187 replaces the old soft mode on the first shadow pass. Use the final
// mode from the start so precompiled programs have the same cache key.
renderer.shadowMap.type = THREE.PCFShadowMap;
{ const q = new URLSearchParams(location.search); if (q.get('lab') === '1' && q.get('graze') !== 'old') installGrazingBias(); }
renderer.info.autoReset = false;

const worldBase = window.worldBase = {
  ready: false, renderer, camera, scene, errors: [], stages: [], views: [],
  revision: THREE.REVISION, cameraMode: 'third', currentView: 'station-street',
};
// Keep the original stage names in the timing log, including station module IDs.
const progressText = {
  environment: '正在铺设车站周边地形…', street: '正在铺设街道…',
  poles: '正在架设电线杆…', railway: '正在铺设轨道…',
  station: '正在搭建车站…', plaza: '正在布置站前广场…',
  shopsA: '正在布置便利店和花店…', shopsB: '正在布置商店街的老铺…',
  houses: '正在搭建住宅…', sakura: '正在栽种樱花树…',
  trains: '正在准备列车…', crossing: '正在布置铁路道口…',
  props: '正在布置街边小物…', vehicles: '正在安放车辆…',
  'textured-props': '正在补充店铺细节…',
  '正在安放车站、店铺与碰撞体…': '正在准备车站街区…',
  '正在装立面与高楼模块…': '正在装饰楼房外墙…',
  '正在铺放街道道具与植被…': '正在布置街景与绿植…',
  '正在烘焙湿路分区反射…': '正在绘制路面倒影…',
};
function stage(message, label = progressText[message] ?? message) {
  loadMessage.textContent = label;
  worldBase.stages.push({ message, ms: performance.now() });
  console.info('[world-base]', message);
}
function fail(error) {
  const message = error?.stack || String(error);
  worldBase.errors.push(message);
  console.error(message);
  loadMessage.textContent = `加载失败：${error?.message || error}`;
  document.querySelector('#loading').hidden = false;
}
window.addEventListener('error', event => fail(event.error || event.message));
window.addEventListener('unhandledrejection', event => fail(event.reason));

if (toonEnabled()) installToonHook(); // round 28: before any material exists
const look = createLook(renderer, camera);
worldBase.look = look;
worldBase.styleState = { toon: true, flightEffects: false };
let audio, walkArea;
let island, station, stationWalker, walker, cascadeMist;
function leaveWalk() {
  if (walker !== stationWalker) walker.dispose();
  else walker.setEnabled(false);
  worldBase.walker = walker = stationWalker;
  worldBase.cameraMode = stationWalker.view;
}
let skyFill;
let originalFillColor, toonFillColor;
const toWorld = (values) => station.toWorld(new THREE.Vector3(...values)).toArray();
const labels = { 'station-street': '车站区街道', 'station-port': '车站望向港镇', 'island-aerial': '全岛俯视', 'shop-interior': '便利店室内', 'service-corner': '车站服务角', 'laundry-details': '洗衣店前细节' };
function setView(name) {
  const view = worldBase.views.find(item => item.name === name);
  if (!view) throw new Error(`Unknown fixed camera: ${name}`);
  leaveWalk();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  camera.position.fromArray(view.position);
  camera.lookAt(new THREE.Vector3(...view.target));
  camera.updateMatrixWorld();
  worldBase.currentView = name;
  look.pipeline.hasPrev = false;
  document.querySelector('#mode').textContent = view.label ?? labels[name];
  document.querySelectorAll('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === name));
  document.querySelector('#walk span').textContent = '进入步行';
}
worldBase.setView = setView;
function startWalking(area = 'station') {
  walkArea = area;
  leaveWalk();
  if (area === 'trail') {
    walker = createTrailWalker(island, camera, canvas, worldBase.vegetation?.trailObstacles ?? []);
  }
  if (area === 'shore') walker = createShoreWalker(island, camera, canvas);
  worldBase.walker = walker;
  look.pipeline.hasPrev = false;
  camera.fov = 58;
  camera.updateProjectionMatrix();
  if (walker === stationWalker) walker.setPose(station.spawn, 4, -8);
  walker.setEnabled(true);
  if (walker === stationWalker) walker.setView(worldBase.cameraMode);
  worldBase.currentView = 'walking';
  document.querySelector('#mode').textContent = '步行 · ' + ({ station: '车站区', trail: '林缘望瀑', shore: '浅滩踏水' })[area];
  document.querySelector('#walk span').textContent = '回到街道';
  document.querySelectorAll('[data-view]').forEach(button => button.classList.remove('active'));
  canvas.focus();
}
worldBase.startWalking = startWalking;
worldBase.setToon = value => {
  look.setToon(value);
  if (toonFillColor) skyFill.color.copy(value ? toonFillColor : originalFillColor);
  worldBase.styleState.toon = !!value;
  document.querySelector('#toon').checked = !!value;
};
worldBase.setFlightEffects = value => { look.setFlightEffects(value); worldBase.styleState.flightEffects = !!value; document.querySelector('#effects').checked = !!value; };

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  // The renderer floors CSS pixels times DPR, while the pipeline rounds.
  // Use the actual drawing buffer so the final pass stays pixel-aligned.
  look.setSize(canvas.width, canvas.height, 1);
}
addEventListener('resize', resize);
resize();

async function init() {
  stage('正在读取岛屿地形、港镇和云层…');
  // These effects are independent of the island. Start the driver work
  // while the terrain, clouds and town assets are still in flight.
  const p = look.pipeline;
  const savedTarget = renderer.getRenderTarget(), savedQuad = p.quad.material;
  try {
    renderer.setRenderTarget(p.compRT);
    renderer.compile(p.overlay, camera);
    for (const [mat, target] of [[p.downMat, p.bloom[0]], [p.upMat, p.bloomUp[0]]]) {
      p.quad.material = mat;
      renderer.setRenderTarget(target);
      renderer.compile(p.quadScene, p.quadCam);
    }
  } finally {
    p.quad.material = savedQuad;
    renderer.setRenderTarget(savedTarget);
  }
  // ?time=afternoon keeps Petalwake's original light for before/after comparison.
  const timeOfDay = new URLSearchParams(location.search).get('time') ?? 'evening';
  // 默认每 30 帧刷新站区阴影。整块投影在视野外时延迟到重新入镜。
  //   ?shadow=dynamic  回到旧行为（每帧重渲）
  //   ?shadow=static   只在前三帧绘制
  //   ?shadowEvery=N   显式指定固定间隔，不与 static 或 dynamic 同用
  const shadowQuery = new URLSearchParams(location.search);
  const shadowMode = shadowQuery.get('shadow') ?? 'every30';
  const shadowStatic = shadowMode === 'static';
  const deferOffscreen = !shadowQuery.has('shadow') && !shadowQuery.has('shadowEvery');
  const shadowEvery = (shadowStatic || shadowMode === 'dynamic')
    ? 0
    : Math.max(1, Number(shadowQuery.get('shadowEvery') ?? 30) | 0);
  // Round 24: blue-violet shade. The lit-material chunk is patched before any program compiles.
  const shadowTintParams = shadowTintEnabled() ? await loadShadowTint() : null;
  const shadowTint = shadowTintParams ? shadowTintParams[timeOfDay === 'afternoon' ? 'afternoon' : 'evening'] : null;
  island = await createIsland({ scene, renderer, camera, timeOfDay });
  worldBase.island = island;
  const night = timeOfDay === 'night', evening = timeOfDay !== 'afternoon';
  const scatterQuery = new URLSearchParams(location.search);
  const propsOn = scatterQuery.get('props') !== 'off', vegOn = scatterQuery.get('veg') !== 'off';
  const vendingGlow = propsOn && evening && scatterQuery.get('vendlight') !== 'off' ? timeOfDay : null;
  // Art round 2: island-wide ground (flower drifts, pastel petals, painted sward and rock). ?ground=off skips it.
  const groundParams = groundEnabled() ? await loadGround(island.terrain.tintTex) : null;
  const islandSward = vegOn ? groundParams?.swardPaint : null;
  if (groundParams) {
    worldBase.ground = { drifts: applyFlowerDrifts(island.terrain, island.terrain.meta.world ?? 6144, groundParams.drift), islandSward };
    island.meadow.wbPetals = (vertexShader) => patchPetals(vertexShader, groundParams, Boolean(islandSward));
  }
  const cascadeRocks = await (await import('./cascade-rocks.js')).addCascadeRocks(island);
  cascadeMist = (await import('./cascade-mist.js')).addCascadeMist(island);
  worldBase.cascadeRocks = cascadeRocks;
  look.applyIsland(island);
  if (groundParams) for (const [material, label] of [[island.terrain.material, 'terrain'], [island.transition.material, 'transition']]) {
    patchGroundShader(material, groundParams, label, islandSward, night ? 0.35 : 1);
  }
  if (shadowTint) worldBase.shadowTint = { island: patchIslandShadowTint(island, shadowTint) };
  if (timeOfDay === 'evening') applyHarbourEvening(island, look.pipeline.finalMat, camera);
  const sun = night ? new THREE.DirectionalLight(0x9abaff, 0.38)
    : new THREE.DirectionalLight(evening ? 0xffb367 : 0xffe4c4, evening ? 4.45 : 2.1);
  sun.target.position.set(...island.stationPlacement.position);
  // Let the street key clear the roofline while keeping the azimuth of
  // the baked sunset. Leave the terrain, sky and cloud uniforms untouched.
  sun.position.copy(island.U.uSunDir.value);
  if (timeOfDay === 'evening') {
    sun.position.y = Math.hypot(sun.position.x, sun.position.z) * Math.tan(THREE.MathUtils.degToRad(19));
    sun.position.normalize();
  }
  sun.position.multiplyScalar(160).add(sun.target.position);
  sun.castShadow = true;
  // One cascade covers the station and the town edge behind it (local z≈-140);
  // 4096 over ±150 m keeps the street at ~7 cm/texel (was ~10 cm at 2048/±105).
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.layers.enableAll();
  Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 1, far: 400 });
  sun.shadow.bias = -0.0002;
  // At grazing incidence the W-beam folds shadow each other within the
  // PCF footprint. Offset evening receivers by one shadow texel. The lab goes through all hours, so always there.
  sun.shadow.normalBias = timeOfDay === 'evening' || new URLSearchParams(location.search).get('lab') === '1' ? (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x : 0.035;
  skyFill = night ? new THREE.HemisphereLight(0x789bdf, 0x3b405c, 0.62)
    : evening ? new THREE.HemisphereLight(0xa6b4e8, 0x80758e, 1.42) : new THREE.HemisphereLight(0xcfe0ff, 0xa89c94, 1.05);
  scene.add(sun, sun.target, skyFill);
  stage('正在安放车站、店铺与碰撞体…');
  // Art round 22: zoned street cubes + vertical neon streaks on the wet road. toon.json "refl" (absent / on:0 = off);
  // ?refl=old or ?toon=off keeps round 21 pixel for pixel (nothing is installed or baked).
  const reflParams = toonEnabled() && reflEnabled() ? (await loadToon())[timeOfDay === 'afternoon' ? 'afternoon' : 'evening'].refl : null;
  const refl = reflParams && reflParams.on ? reflParams : null;
  station = await createStation({
    scene, renderer, camera, offset: island.stationPlacement.position,
    rotationY: island.stationPlacement.rotationY, sunDir: island.U.uSunDir.value, evening,
    groundMaterial: island.transition.material, refl, replaceStreetProps: propsOn, vendingGlow,
    streetSunlight: timeOfDay === 'evening',
    onProgress: stage,
  });
  installStationGroundShadows([island.terrain.mainView.mesh, island.transition, ...station.groundBlend.meshes]);
  worldBase.station = station;
  const cascadeMaterials = look.prepareCascadeMaterials(island, cascadeRocks);
  if (night) applyNightRidge(island.terrain.material);
  const materials = prepareWeatherMaterials({ island, station, scene, cascadeMaterials, bend: labEnabled() ? LAB_BEND : null });
  // The first frame uses the final island programs. Their directional
  // shadows are in place, and station lots have yet to load.
  {
    const saved = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(look.pipeline.sceneRT);
      for (const mesh of [island.terrain.mainView.mesh, island.transition, island.water.mesh,
        island.sky.mesh, island.river.mesh, island.river.fallMesh]) {
        renderer.compile(mesh, camera, scene);
      }
    } finally {
      renderer.setRenderTarget(saved);
    }
  }
  // Interpolate the existing ramp values for softer boundaries between tones.
  const ramp = station.ctx.mat.gradientMap;
  ramp.magFilter = ramp.minFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  worldBase.skyline = createSkyline({ scene, station, island });
  worldBase.skyline.vegetationClear = clearVegetationAreas(island.terrain,
    worldBase.skyline.vegetationClearAreas, station.root.matrixWorld);
  stage('正在安放站后建筑…');
  worldBase.city = await createCity({ scene, station, island, skyline: worldBase.skyline });
  // #254：店铺室内可进入——附加可走区 + 室内碰撞，全部由 shopInteriors 推导
  {
      const { walkExtrasFromRooms, addShopGround, addRoomCollision, clearBoundaryWalls, makeCameraClamp, addLotShopSolid, makeIndoorCamera } = await import('./shop-entry.js');
      const extras = walkExtrasFromRooms(station, worldBase.city, layoutModule);
      station.walkExtra.push(...extras.areas);
      const trim = clearBoundaryWalls(station, extras.areas);
      const ground = addShopGround(station, island, extras.plans);
      const rooms = addRoomCollision(station);
      const lotSolid = addLotShopSolid(station, extras.lotPlans);
      station.clampCamera = makeCameraClamp(station, station.ctx.services.shopInteriors || [], extras.lotPlans);
      station.indoorCamera = makeIndoorCamera(station, station.ctx.services.shopInteriors || [], extras.lotPlans);
      worldBase.shopEntry = {
        walkExtra: extras.areas, skippedExtras: extras.skipped,
        walls: rooms.added.length, skippedRooms: rooms.skipped,
        ground, trim
      };
      if (extras.areas.length) console.log('[world-base] 店铺附加可走区 ' + extras.areas.length + ' 块（其中 lot 店 ' + extras.lotPlans.length + ' 家），台阶 ' + ground.steps + ' 级，墙 ' + (rooms.added.length + lotSolid.walls) + ' 面');
  }
  worldBase.city.vegetationClear = clearVegetationAreas(island.terrain,
    worldBase.city.vegetationClearAreas, station.root.matrixWorld, { flowers: 8, jitter: 2.5 });
  // Art round 23: placeholder massing (far skyline towers + facade infill outside the walkable rects). Built before the
  // weathering, glow and street-zone bake so reflections and outlines see it. ?massing=off installs nothing.
  if (massingEnabled()) {
    stage('正在安放远景楼群…');
    // Art round 24: the real facade modules replace the facade placeholders (wide 10 m deep lots, rows of modules). ?blocks=off keeps r23c.
    const blocksOn = blocksEnabled(), massingParams = blocksOn ? applyBlocksParams(await loadMassing()) : await loadMassing();
    worldBase.massing = await createMassing({ scene, station, island, city: worldBase.city, skyline: worldBase.skyline, params: massingParams, timeOfDay: island.timeOfDay });
    // Art round 24 / 25: real facade rows (?blocks=off keeps r23c) and real towers (?towers=off keeps r24); both share the sign atlas and the
    // camera-distance fog patch.
    const towersOn = towersEnabled();
    if ((blocksOn || towersOn) && massingParams.blocks) {
      stage('正在装立面与高楼模块…');
      const common = { scene, station, island, massing: worldBase.massing, params: massingParams, timeOfDay: island.timeOfDay };
      // Art round 26: the mid-height transition band, the landmark towers and the larger rooftop panels. ?midband=off = the r25 page.
      const midbandOn = midbandEnabled() && !!massingParams.blocks.midband;
      worldBase.massingParams = massingParams;
      worldBase.blockShared = makeShared({ island, params: massingParams, timeOfDay: island.timeOfDay, midband: midbandOn });
      if (blocksOn) worldBase.blocks = await createFacadeBlocks({ ...common, shared: worldBase.blockShared });
      // The ring of mid-rise lots comes from the layout rules; the tower pipeline builds them (and the landmark GLBs) with the r25 towers.
      if (midbandOn) worldBase.midband = layoutMidband({ massing: worldBase.massing, station, params: massingParams });
      if (towersOn) worldBase.towers = await createTowerBlocks({ ...common, shared: worldBase.blockShared, midband: midbandOn ? massingParams.blocks.midband : null, extraSlots: worldBase.midband?.slots, kit: labEnabled() && new URLSearchParams(location.search).get('skyline') !== 'old' });
      if (midbandOn) worldBase.massing.vegetationClearAreas.push(...worldBase.midband.areas);
    }
    worldBase.massing.vegetationClear = clearVegetationAreas(island.terrain,
      worldBase.massing.vegetationClearAreas, station.root.matrixWorld, { flowers: 5, jitter: 2 });
  }
  // X-51 (2026-11-21): island-wide street props (poles, wires, signs, vending machines, post boxes, hydrants, guardrails) and vegetation (trees, bushes,
  // hedges, grass). Rules in src/street-props.js / src/vegetation-scatter.js; they run after every vegetation clear and building slot is known.
  // ?props=off / ?veg=off import nothing, and the page is the one without them.
  {
    if (propsOn || vegOn) stage('正在铺放街道道具与植被…');
    if (propsOn) worldBase.streetProps = await (await import('./street-props.js')).createStreetProps({ scene, worldBase, island, station, vendingGlow });
    if (vegOn) {
      worldBase.vegetation = await (await import('./vegetation-scatter.js')).createVegetation({ scene, worldBase, island, station, flowerBeds: groundParams?.flowerBeds });
      worldBase.cascadeFoliage = await (await import('./cascade-foliage.js')).addCascadeFoliage(island, {
        gradientMap: station.ctx.mat.gradientMap, shelves: cascadeRocks.group,
      });
    }
  }
  // ?lab=1：清出一块宅基做水景园。要在店内盒子和光照烘焙之前。
  if (labEnabled()) {
    worldBase.garden = await createGarden({ scene, station, island, city: worldBase.city });
    worldBase.wagashi = await createLabWagashi({ scene, station, island });
    worldBase.shops = await createLabShops({ scene, station, island });
    worldBase.labVans = await createLabVans({ scene, station });
    worldBase.labUpper = await createLabUpper({ scene, station, garden: GARDEN_LOT, hour: () => worldBase.lab?.hour ?? 14 });
    worldBase.labStreetEnd = await createLabStreetEnd({ scene, station });
    if (new URLSearchParams(location.search).get('dressing') !== 'old') worldBase.labDressing = await createLabDressing({ scene, station });
    if (worldBase.blockShared && new URLSearchParams(location.search).get('mountain') === 'new') worldBase.labMountain = await createLabMountain({ scene, island, shared: worldBase.blockShared });
    worldBase.labDressing?.update(worldBase.lab?.hour ?? 14);
    worldBase.towers?.update?.(worldBase.lab?.hour ?? 14);
    if (station.homePanes) worldBase.labHomes = createHomeLights({ station, hour: worldBase.lab?.hour ?? 14 });
  }
  // Round 11: the shop-room boxes are installed after the town edge is built (the laundromat registers its room there). No program
  // using the lit chunks has compiled yet: the first render is after init.
  if (shadowTint) {
    // No program using the lit chunk has compiled yet (first render is after init), so the box can be known here.
    const indoorLamp = shadowTintParams.indoorLamp;
    const lamps = night ? { ...indoorLamp, rooms: { ...indoorLamp.rooms, W1: { strength: 0.18, upper: 0.085 } } } : indoorLamp;
    const boxes = shopInteriorBoxes(layoutModule, station, shadowTintParams.indoorPad, lamps);
    installLitShadowTint(shadowTint, boxes);
    look.setShadowTint(shadowTintUniforms(shadowTint), boxes, shadowTintParams.indoorFade);
    worldBase.shadowTint.indoorBox = boxes;
  }
  // Round 27: outlines + cel bands (?toon=off keeps round 26). Same shop-room boxes as the shadow tint.
  if (toonEnabled()) {
    const toonAll = await loadToon();
    const toonP = applyForm(toonAll[timeOfDay === 'afternoon' ? 'afternoon' : 'evening']);
    if (night) toonP.rim = toonAll.nightRim;
    originalFillColor = skyFill.color.clone();
    toonFillColor = night ? originalFillColor.clone() : new THREE.Color(toonP.skyFill);
    if (worldBase.styleState.toon) skyFill.color.copy(toonFillColor);
    const toonBoxes = worldBase.shadowTint?.indoorBox || shopInteriorBoxes(layoutModule, station, 0.05);
    installLitToon(toonP, toonBoxes);
    installFlatColour(toonP); // round 20: ?form=r19 installs nothing
    worldBase.toonFlat = toonFlatUniforms;
    look.setToonLines(toonLineUniforms(toonP));
    worldBase.toon27 = { params: toonP };
  }
  if (labEnabled()) {
    if (!toonEnabled()) throw new Error('?lab=1 needs the toon hook');
    installLitLightLab(toonLitUniforms);
    installLitFx(toonLitUniforms);
    worldBase.lab = { uniforms: labUniforms };
  }
  // Round 12: fixed global grade (dark floor, highlight shoulder, vibrance). ?grade=off restores round 11.
  if (gradeEnabled()) {
    const gradeP = (await loadToon())[timeOfDay === 'afternoon' ? 'afternoon' : 'evening'].grade;
    look.setGrade(gradeP);
    worldBase.grade = { params: gradeP };
  }
  island.meadow._buildCoverGrid(); // Refresh the density cache before its first update.
  {
    // Town greenery covers the lots, their connections and planting (station frame, no rotation).
    const areas = worldBase.city.vegetationClearAreas, o = station.root.position;
    const rect = [Infinity, Infinity, -Infinity, -Infinity];
    for (const a of areas) { rect[0] = Math.min(rect[0], a.minX); rect[1] = Math.min(rect[1], a.minZ); rect[2] = Math.max(rect[2], a.maxX); rect[3] = Math.max(rect[3], a.maxZ); }
    if (island.stationPlacement.rotationY !== 0 || !areas.length) throw new Error('Town greenery expects an unrotated, non-empty town');
    worldBase.townGreenRect = [rect[0] + o.x, rect[1] + o.z, rect[2] + o.x, rect[3] + o.z];
    look.setTownGreenery(worldBase.townGreenRect);
  }
  stationWalker = walker = station.createWalker(canvas);
  worldBase.walker = walker;
  worldBase.views = [
    { name: 'station-street', fov: 58, position: toWorld([-1.2, 2.4, 36]), target: toWorld([0, 2.0, -25]) },
    { name: 'station-port', fov: 58, position: toWorld([-65, 15, -28]), target: [-45, 21, 1036] },
    { name: 'island-aerial', fov: 58, position: [2100, 2350, 2450], target: [-150, 70, -150] },
    { name: 'shop-interior', fov: 58, position: toWorld([-8.3, 1.9134, 8]), target: toWorld([-12.8, 1.7134, 8]) },
    { name: 'service-corner', fov: 55, position: toWorld(station.texturedProps.stats.view.position), target: toWorld(station.texturedProps.stats.view.target) },
    { name: 'laundry-details', fov: 55, position: toWorld(worldBase.city.stats.texturedProps.view.position), target: toWorld(worldBase.city.stats.texturedProps.view.target) },
    // Ground-level art references for #252. Positions and targets are in the station frame.
    {
      name: 'art-a-street', label: 'A · 01 站前主街', fov: 35.63777782904556, // 35 mm on a 36 mm wide frame at 16:10.
      position: toWorld([-1.2, 2.488, 36]), target: toWorld([0, 2.088, -25]),
    },
    {
      name: 'art-b-konbini', label: 'B · 21 便利店正面', fov: 58,
      position: toWorld([-0.9, 1.8184, 12.8]), target: toWorld([-7.52, 2.0534, 10.6]),
    },
    {
      name: 'art-c-alley', label: 'C · 20 公寓后巷', fov: 45,
      position: toWorld([7.65, 6.384808464050293, -132.68]), target: toWorld([-1.6, 6.55, -129.94]),
    },
    {
      name: 'art-d-laundry', label: 'D · 24 洗衣店', fov: 48,
      position: toWorld([3.5, 4.520055181715234, -116.2]), target: toWorld([2.5, 6.25, -122.6]),
    },
    // Seed 252 samples live at standing height on the quay, a hillside, the railway lane and the northern village street.
    // Keep their world-space poses fixed so an environment change can be compared at the same eye position.
    { name: 'lab-garden', label: '实验区 · 水景园', fov: 52, position: toWorld([-0.2, 4.6, 34.2]), target: toWorld([11.4, 0.9, 25.8]) },
    { name: 'lab-sky', label: '实验区 · 天空', fov: 62, position: toWorld([1.5, 3.2, 40]), target: toWorld([3, 14, 0]) },
    { name: 'lab-beams', label: '实验区 · 光束', fov: 52, position: toWorld([3.2, 1.7, 20]), target: toWorld([-12, 7.4, 26]) },
    { name: 'lab-beams-side', label: '实验区 · 光束侧面', fov: 58, position: toWorld([1.2, 1.7, 37]), target: toWorld([-3.2, 4.2, 22]) },
    { name: 'lab-shops', label: '实验区 · 店门口', fov: 50, position: toWorld([0.8, 1.7, 19]), target: toWorld([4.2, 1.6, 14]) },
    { name: 'lab-van', label: '实验区 · 小货车', fov: 50, position: toWorld([0.1, 1.55, 17.2]), target: toWorld([2.2, 0.95, 12.6]) },
    { name: 'lab-van-back', label: '实验区 · 小货车背面', fov: 50, position: toWorld([0.2, 1.55, 8.2]), target: toWorld([2.2, 0.95, 12.4]) },
    { name: 'lab-upper', label: '实验区 · 二楼窗台', fov: 40, position: toWorld([-1.6, 2.6, 10.6]), target: toWorld([5.0, 4.4, 8.3]) },
    { name: 'lab-upper-west', label: '实验区 · 西侧二楼', fov: 48, position: toWorld([3.2, 2.4, 22.4]), target: toWorld([-5.6, 4.1, 18.8]) },
    { name: 'lab-upper-south', label: '实验区 · 拉面店二楼', fov: 50, position: toWorld([-2.6, 2.6, 49.2]), target: toWorld([5.6, 4.4, 43.4]) },
    { name: 'lab-street-end', label: '实验区 · 街尾', fov: 46, position: toWorld([1.2, 3.05, 56]), target: toWorld([5, 3.6, 90]) },
    { name: 'lab-street-houses', label: '实验区 · 街尾住宅', fov: 52, position: toWorld([0.4, 3.6, 76.5]), target: toWorld([10, 4.4, 87]) },
    { name: 'lab-street-back', label: '实验区 · 从街尾往回看', fov: 42, position: toWorld([5.6, 4.2, 98]), target: toWorld([1.6, 3.0, 60]) },
    { name: 'lab-street-crest', label: '实验区 · 街的尽头', fov: 50, position: toWorld([6.4, 4.9, 112]), target: toWorld([8.5, 5.6, 140]) },
    { name: 'lab-street-sea', label: '实验区 · 海边长椅', fov: 52, position: toWorld([9.4, 5.2, 126.6]), target: toWorld([10.2, 4.9, 137]) },
    { name: 'lab-vending', label: '实验区 · 贩卖机', fov: 46, position: toWorld([-1.9, 1.5, 15.6]), target: toWorld([-5.3, 0.95, 13.6]) },
    { name: 'lab-wagashi', label: '实验区 · 桜月堂正面', fov: 56, position: toWorld([-0.6, 1.75, 17.4]), target: toWorld([5.6, 1.75, 17.9]) },
    { name: 'lab-wagashi-near', label: '实验区 · 桜月堂陈列台', fov: 50, position: toWorld([3.75, 1.6, 16.2]), target: toWorld([5.45, 0.95, 15.92]) },
    { name: 'lab-cafe', label: '实验区 · 喫茶はるいろ正面', fov: 60, position: toWorld([-1.4, 1.75, 8.9]), target: toWorld([5.6, 1.75, 8.5]) },
    { name: 'lab-florist', label: '实验区 · 花店正面', fov: 56, position: toWorld([0.6, 1.75, 19.4]), target: toWorld([-5.6, 1.75, 19]) },
    { name: 'lab-books', label: '实验区 · 书店正面', fov: 58, position: toWorld([1.2, 1.95, 36.2]), target: toWorld([-5.6, 1.9, 35.8]) },
    { name: 'lab-ramen', label: '实验区 · 拉面店正面', fov: 58, position: toWorld([-1.4, 2.05, 43.7]), target: toWorld([5.6, 2, 43.3]) },
    { name: 'lab-bicycle', label: '实验区 · 自行车店正面', fov: 58, position: toWorld([1.2, 2.2, 54]), target: toWorld([-5.6, 2.1, 53.5]) },
    { name: 'lab-florist-near', label: '实验区 · 花店花架', fov: 52, position: toWorld([-3.6, 1.65, 20.4]), target: toWorld([-6.0, 0.95, 21.2]) },
    { name: 'lab-ramen-near', label: '实验区 · 拉面店食品柜', fov: 40, position: toWorld([4.4, 2.35, 45.0]), target: toWorld([6.4, 1.85, 45.2]) },
    { name: 'lab-cafe-near', label: '实验区 · 咖啡店露台', fov: 52, position: toWorld([4.0, 1.65, 8.6]), target: toWorld([7.2, 1.05, 9.6]) },
    { name: 'lab-books-near', label: '实验区 · 书店杂志架', fov: 52, position: toWorld([-3.7, 2.2, 34.4]), target: toWorld([-6.6, 1.55, 33.6]) },
    { name: 'lab-back', label: '实验区 · 园子北侧', fov: 52, position: toWorld([12.7, 2.5, 30.2]), target: toWorld([10.2, 1.5, 22.6]) },
    { name: 'sample-e-harbour', label: 'E · 拉克港码头', fov: 57, position: [-49.3148, 6.0969, 1121.5], target: [-24, 7.2, 1123.5] },
    { name: 'sample-f-hillside', label: 'F · 东部山麓草坡', fov: 57, position: [1040.6682, 61.5086, 591.5865], target: [1062, 102.7783, 490] },
    { name: 'sample-g-rail', label: 'G · 铁路北侧小路', fov: 57, position: [337.8563, 9.6, 844.5], target: [268, 10.55, 857] },
    { name: 'sample-h-north', label: 'H · 北端村道', fov: 57, position: [181.0601, 136.1623, -1212.8685], target: [180, 141.45, -1238] },
    { name: 'cascade-overview', label: '峡谷瀑布', fov: 56, position: [-262.654, 151.125, -587.576], target: [-216.281, 51.125, -494.488] },
    { name: 'cascade-bank', label: '瀑布岩岸', fov: 59, position: [-226.416, 23.125, -527.081], target: [-220.060, 0.125, -497.762] },
  ];
  audio = createIslandAudio(camera, island.river.fall.impact);
  setView('station-street');
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  document.querySelectorAll('[data-walk]').forEach(button => button.addEventListener('click', () => startWalking(button.dataset.walk)));
  document.querySelector('#walk').addEventListener('click', () => walker.enabled ? setView('station-street') : startWalking());
  document.querySelector('#camera').addEventListener('click', () => {
    worldBase.cameraMode = walker.view === 'third' ? 'first' : 'third';
    walker.setView(worldBase.cameraMode);
  });
  // Use the existing high-DPI path on standard-density displays, too.
  // HTML controls keep their CSS size and stay out of the scene buffers.
  const fine = document.querySelector('#fine-sampling');
  const normalRatio = renderer.getPixelRatio();
  fine.checked = fine.disabled = normalRatio >= 1.5;
  fine.addEventListener('change', () => {
    renderer.setPixelRatio(fine.checked ? 1.5 : normalRatio);
    resize();
  });
  document.querySelector('#toon').addEventListener('change', event => worldBase.setToon(event.target.checked));
  document.querySelector('#effects').addEventListener('change', event => worldBase.setFlightEffects(event.target.checked));
  addEventListener('keydown', event => {
    if (event.code === 'KeyH' && !event.repeat) document.body.classList.toggle('hide-ui');
    if (!/^[1-6]$/.test(event.key)) return;
    const view = worldBase.views[Number(event.key) - 1];
    if (view) setView(view.name);
  });
  worldBase.sakuraCanopy5c = upgradeSakuraCanopy(station, labEnabled());
  if (labEnabled() && new URLSearchParams(location.search).get('leaves') !== 'old') worldBase.labLeaves = installLeaves(scene, station);
  if (labEnabled() && new URLSearchParams(location.search).get('small') !== 'old') worldBase.labSmall = installSmallThings({ scene, station, props: worldBase.streetProps });
  if (evening) {
    worldBase.eveningGlow = applyEveningGlow(scene, look);
    if (night) worldBase.stationNightArt = applyStationNightArt(scene);
    else worldBase.eveningSakura = applyEveningSakura(scene);
    worldBase.crossingHalos = fadeDistantCrossingHalos(scene);
  }
  // Round 22: wall weathering + posters. After the evening glow, so emissive materials are already known.
  {
    const weatheringStart = performance.now();
    const params = await loadWeatheringParams();
    worldBase.weathering = applyWeathering({ scene, station, island, city: worldBase.city, skyline: worldBase.skyline, params, timeOfDay: island.timeOfDay });
    worldBase.weatheringDecals = addWeatheringDecals({ scene, station, wallMaterials: worldBase.weathering.wallMaterials, vehicleBoxes: worldBase.weathering.vehicleBoxes,
      roots: [station.root, worldBase.city.root, worldBase.skyline.root], gradientMap: station.ctx.mat.gradientMap, explicit: params.decals.explicit,
      baked: await loadBakedDecals(station.ctx.services.weatheringBakes),
      forcePlan: new URLSearchParams(location.search).get('decals') === 'plan' });
    worldBase.weatheringMs = +(performance.now() - weatheringStart).toFixed(1);
    // ?weathering=off keeps the previous look for before/after captures.
    if (new URLSearchParams(location.search).get('weathering') === 'off') { worldBase.weathering.setEnabled(false); worldBase.weatheringDecals.setEnabled(false); }
  }
  // Art round 9: warm fake light pools under the apartment corridor lamps.
  if (evening && new URLSearchParams(location.search).get('doorglow') !== 'off') {
    const params = await loadDoorGlow(night);
    // Apartment corridor lamps (city-apartments.js) plus the upstream generators' registrations (house porch lamps, shop back doors, station lanterns).
    const lamps = resolveDoorLamps(worldBase.city.root, [...worldBase.city.placements.filter(p => p.type === 'apartment').flatMap(p => p.model.lamps ?? []),
      ...(station.ctx.services.doorLamps ?? [])]);
    if (params && lamps.length) worldBase.doorGlow = addDoorGlow({ parent: worldBase.city.root, lamps, params });
  }
  // Art round 10: indoor light spilling onto the paving in front of lit shops.
  if (evening && new URLSearchParams(location.search).get('shopspill') !== 'off') {
    const params = await loadShopSpill();
    if (params) {
      const rooms = station.ctx.services.shopInteriors ?? [];
      const raw = shopFrontsFromRooms(layoutModule, rooms, params, night);
      worldBase.city.root.updateWorldMatrix(true, true);
      const t0 = performance.now();
      const fronts = groundSpillFronts(raw, [station.root, worldBase.city.root], params, worldBase.city.root.position);
      worldBase.shopSpill = addShopSpill({ parent: worldBase.city.root, fronts, params });
      worldBase.shopSpill.buildMs = +(performance.now() - t0).toFixed(1);
    }
  }
  // The vehicles' shared glass material is unnamed and its meshes carry no 'glass' name, so the
  // name filter in maskGlassAlpha skipped it and outlines showed through the van windows.
  getVehicleMats(station.ctx).glass.name ||= 'vehicle-glass';
  if (toonEnabled()) maskGlassAlpha(scene);
  // Round 19: printed signs / light boxes take the outline (?form=r18 leaves them masked out as before).
  if (toonEnabled() && signLinesEnabled(worldBase.toon27?.params)) worldBase.toonSigns = markSignMaterials(scene);
  // Stone tones, brush patches and joints per material; before the cubes so they see them too.
  worldBase.surfacePaint = paintSurfaces(scene);
  if (labEnabled() && new URLSearchParams(location.search).get('road') !== 'old') worldBase.labRoad = installLabRoad(station);
  // Round 22: render the zone cubes last, once the whole world (glows, signs, weathering, toon chunks) is final and before the
  // first frame, so every screenshot after worldBase.ready sees the same cubes.
  const prepareCascade = look.installCascadeLook(scene, island, cascadeRocks, cascadeMist, worldBase.cascadeFoliage?.group, cascadeMaterials);
  const weather = worldBase.weather = createWeather({
    island, station, scene, worldBase, materials,
    rooms: shopInteriorBoxes(layoutModule, station, .08), gustAt: labEnabled() ? gustAt : null,
  });
  // The final resolve now includes the atmosphere. Queue it against the
  // display, not the HDR scene target, before submitting the street passes.
  const pipeline = look.pipeline;
  const previousQuad = pipeline.quad.material;
  try {
    // The final pass draws into the edge-smoothing buffer, which then draws to the screen.
    const screen = renderer.getRenderTarget();
    renderer.setRenderTarget(look.upscale?.target ?? look.antialias.target);
    pipeline.quad.material = pipeline.finalMat;
    renderer.compile(pipeline.quadScene, pipeline.quadCam);
    for (const [material, target] of look.upscale?.materials ?? [[look.antialias.material, () => screen]]) {
      renderer.setRenderTarget(target());
      pipeline.quad.material = material;
      renderer.compile(pipeline.quadScene, pipeline.quadCam);
    }
    renderer.setRenderTarget(screen);
  } finally {
    pipeline.quad.material = previousQuad;
  }
  const beforePass = scene.onBeforeRender;
  let submittedCube = false;
  scene.onBeforeRender = function (r, activeScene, view, target) {
    beforePass.call(this, r, activeScene, view, target);
    const main = target === look.pipeline.sceneRT;
    const cube = refl && target?.isWebGLCubeRenderTarget;
    if (!main && (!cube || submittedCube)) return;
    if (main) scene.onBeforeRender = beforePass;
    else submittedCube = true;

    // All six directions are drawn for the street cubes. The main camera
    // needs only its first frustum, including objects exempt from culling.
    const frustum = main && new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
      r.coordinateSystem, view.reversedDepth);
    const selected = [];
    activeScene.traverseVisible(object => {
      if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite)) return;
      if (!object.layers.test(view.layers)) return;
      const m = object.material;
      if (Array.isArray(m) ? !m.some(part => part.visible) : !m.visible) return;
      if (frustum && object.frustumCulled &&
          !(object.isSprite ? frustum.intersectsSprite(object) : frustum.intersectsObject(object))) return;
      selected.push(object);
    });
    // The source group supplies only renderables, without reparenting them.
    // Lights come once from the target scene, including its current shadows.
    const batch = new THREE.Group();
    batch.traverse = visit => selected.forEach(visit);
    r.compile(batch, view, activeScene);
  };
  if (refl) {
    stage('正在烘焙湿路分区反射…');
    const zonesBake = await bakeStreetZones({ world: worldBase, layout: layoutModule, params: refl, uniforms: station.zones.uniforms,
      onProgress: (done, total) => stage(`正在烘焙湿路分区反射 ${done}/${total}…`, `正在绘制路面倒影 ${done}/${total}…`) });
    station.streetZones = zonesBake;
    worldBase.refl = { params: refl, uniforms: station.zones.uniforms, bakeMs: zonesBake.ms, zones: zonesBake.zones, res: zonesBake.res,
      ...createReflControl(station.zones.uniforms) };
    console.info(`[world-base] street zone cubes: ${zonesBake.zones.length} zones x 6 faces @ ${zonesBake.res}px baked in ${zonesBake.ms} ms`);
  }
  // Let the rain, snow, dust and spray link in parallel with grass.
  // Queue once on the same HDR target used for their first real draw.
  stage('正在预编译天气与瀑布着色器…');
  // Link completion alone leaves reflection and driver diagnostics on
  // Three's first draw. Keep the exact programs from the HDR compile.
  const pendingPrograms = new Set();
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  function remember(batch) {
    if (!parallel) return;
    for (const material of batch) {
      const program = renderer.properties.get(material).currentProgram;
      if (program) pendingPrograms.add(program);
    }
  }
  const saved = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(pipeline.sceneRT);
    weather.prepareParticles(renderer, camera, remember);
    prepareCascade(renderer, camera, remember);
  } finally {
    renderer.setRenderTarget(saved);
  }
  // Neither grass program is visible at spawn. The island shells share a
  // program, while the hillside uses instancing. Even a distance-culled batch
  // can select its program before the renderer checks its instance count.
  if (island.meadow.sward) {
    stage('正在预编译草地与植被着色器…');
    const grass = island.meadow.shells.find(shell => shell.kind === 'grass');
    const batches = [grass.mesh(0)];
    if (worldBase.vegetation?.hillsideBatch) batches.push(worldBase.vegetation.hillsideBatch);
    const target = renderer.getRenderTarget();
    let compiled;
    try {
      renderer.setRenderTarget(look.pipeline.sceneRT);
      compiled = batches.map(mesh => renderer.compileAsync(mesh, camera, scene));
    } finally {
      renderer.setRenderTarget(target);
    }
    await Promise.all(compiled);
    // Linking finishes here, but the first grass draw would still pay for
    // the driver's diagnostics and uniform/attribute location queries.
    remember(batches.map(mesh => mesh.material));
  }
  loadMessage.textContent = '正在绘制港湾岛…';
  let last = performance.now(), sampleStart, samples = 0;
  // The sun and its orthographic projection are fixed. Test the entire
  // receiver volume in light space, including the normal and depth biases.
  const light = sun.shadow.camera;
  const receivers = new THREE.Box3(
    new THREE.Vector3(light.left, light.bottom, -light.far),
    new THREE.Vector3(light.right, light.top, -light.near),
  ).expandByScalar(sun.shadow.normalBias + Math.abs(sun.shadow.bias) * (light.far - light.near));
  const clipFromLight = new THREE.Matrix4(), view = new THREE.Frustum();
  function canSeeSunShadow() {
    camera.updateMatrixWorld();
    clipFromLight.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(light.matrixWorld);
    return view.setFromProjectionMatrix(clipFromLight).intersectsBox(receivers);
  }
  let shadowFrames = 0, shadowDue = false;
  let pendingFrame;
  let programDrainFrames = 0;
  const MAX_PROGRAM_DRAIN_FRAMES = 120;
  const MAX_PROGRAMS_PER_FRAME = 2;
  // Prime locations gradually for finished links across frames so slow drivers
  // do not lose unfinished programs on frame 1 or stall a single frame.
  function drainPendingPrograms() {
    if (!pendingPrograms.size) return;
    let drained = 0;
    for (const program of pendingPrograms) {
      if (!program.isReady()) continue;
      program.getUniforms();
      pendingPrograms.delete(program);
      if (++drained >= MAX_PROGRAMS_PER_FRAME) break;
    }
    if (++programDrainFrames >= MAX_PROGRAM_DRAIN_FRAMES) pendingPrograms.clear();
  }
  // The offscreen review ends while the world is still drawing. Stop the
  // page-owned frame loop before releasing materials and render targets.
  worldBase.dispose = () => {
    pendingPrograms.clear();
    if (!worldBase.ready) return;
    worldBase.ready = false;
    cancelAnimationFrame(pendingFrame);
    removeEventListener('resize', resize);
    worldBase.weatheringDecals.dispose();
    worldBase.weathering.dispose();
    leaveWalk();
    weather.dispose();
    audio.dispose();
    station.dispose();
    look.pipeline.dispose();
    renderer.dispose();
  };
  const frameCap = createFrameCap();
  function frame(now) {
    if (!frameCap.pass(now)) { pendingFrame = requestAnimationFrame(frame); return; }
    const pace = worldBase.pace, dt = pace && worldBase.ready ? pace.smooth((now - last) / 1000) : Math.min((now - last) / 1000, 0.05);
    last = now;
    try {
      renderer.info.reset();
      worldBase.drawOrder?.next();
      pace?.begin();
      station.update(dt, now / 1000, walker.worldPosition);
      weather.wind(dt);
      walker.update(dt, now / 1000);
      island.update(dt, now / 1000);
      weather.update(dt, walker);
      worldBase.lab?.weather?.update();
      audio.update(walker, walkArea, weather.state);
      worldBase.vegetation?.update?.(camera); // X-51: near / far tree LOD (only when ?veg is on)
      // Use the new pose, including jumps and turns. Retain a missed update
      // until the first frame that can sample it, even between regular ticks.
      // In the lab a refresh waits for a round of reflections to end, and for clouds that hide the sun to open again.
      const lab = worldBase.lab, wait = lab && worldBase.ready && (lab.shots.busy || lab.sky.sun < 0.15);
      const spread = worldBase.ready && lab?.spread;
      if (shadowDue && !wait && canSeeSunShadow()) {
        if (spread) spread.start();
        else renderer.shadowMap.needsUpdate = true;
        shadowDue = false;
      }
      // One part of the shadow map every other frame, never together with a reflection.
      if (spread && spread.busy && !lab.shots.drew && (shadowFrames & 1)) spread.step();
      if (!worldBase.ready && worldBase.lab) {
        // Draw the rain and the snow once behind the loading screen: their programs and buffers are then ready when the weather turns.
        const { rain, snow } = worldBase.lab, first = [...(rain?.meshes ?? []), ...(snow ? [snow.group, ...snow.group.children] : [])];
        const before = first.map((o) => [o.visible, o.frustumCulled]);
        for (const o of first) { o.visible = true; o.frustumCulled = false; }
        look.render(scene, dt, timeOfDay === 'evening' ? sun : null);
        first.forEach((o, i) => { [o.visible, o.frustumCulled] = before[i]; });
      }
      pace?.drawing();
      look.render(scene, dt, timeOfDay === 'evening' ? sun : null);
      pace?.end();
      drainPendingPrograms();
      if (!worldBase.ready) {
        stage('场景已就绪');
        document.querySelector('#loading').hidden = true;
        worldBase.ready = true;
      } else if (sampleStart === undefined) {
        // Start at the first timestamp after the loading screen goes away.
        sampleStart = now;
      } else {
        samples++;
      }
      worldBase.cameraMode = walker.view;
      const label = `${walker.view === 'first' ? '第一' : '第三'}人称 · V`, button = document.querySelector('#camera');
      if (button.textContent !== label) button.textContent = label; // an unchanged label must not redraw the glass
      if (samples && now - sampleStart >= 700) {
        const fps = 1000 * samples / (now - sampleStart);
        worldBase.frameStats = { fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
        document.querySelector('#performance').textContent = `${fps.toFixed(0)} FPS · ${(renderer.info.render.triangles / 1e6).toFixed(2)} M tris`;
        sampleStart = now; samples = 0;
      }
      // Keep the original warmup and periodic schedule.
      if (shadowStatic || shadowEvery > 0) {
        shadowFrames++;
        if (shadowFrames === 3) renderer.shadowMap.autoUpdate = false;
        else if (shadowFrames > 3 && shadowEvery > 0 && shadowFrames % (worldBase.lab && deferOffscreen ? worldBase.quality?.shadowEvery ?? 2 * shadowEvery : shadowEvery) === 0) {
          if (deferOffscreen) shadowDue = true;
          else renderer.shadowMap.needsUpdate = true;
        }
      }
      pendingFrame = requestAnimationFrame(frame);
    } catch (error) { fail(error); }
  }
  if (labEnabled()) {
    // Finer marks in worldBase.stages; the loading text stays.
    const mark = (message) => worldBase.stages.push({ message, ms: performance.now() });
    stage('正在烘焙实验区光照…');
    // The lamps have to burn while the bake looks for what gives light; the clock turns them down again.
    for (const name of ['shrineKit', 'houseKit', 'plazaKit', 'carKit']) station.ctx.services[name]?.update(21);
    const baking = bakeLightLab(scene, station.root, renderer,
      shopFrontsFromRooms(layoutModule, station.ctx.services.shopInteriors ?? [], {}, true).map((f) => ({ ...f, color: SHOP_LIGHT[/^(konbini|laundry)$/.test(f.kind) ? 'cool' : 'warm'] })));
    mark('lab:scans');
    if (scansEnabled()) {
      await loadScans();
      worldBase.lab.scannedMaterials = installStreetScans(scene);
    }
    worldBase.lab.materialTable = installMaterialTable(scene);
    const clearColour = new URLSearchParams(location.search).get('color') !== 'old';
    if (clearColour) worldBase.lab.colour = await installClearColour(look, scene);
    mark('lab:sky');
    const labSky = worldBase.lab.sky = await createLabSky({ renderer, scene, island, worldBase, weather, sun, fill: skyFill });
    island.rebakeClouds = () => {}; // the painted sky follows the sun by itself
    const setClock = await createClock({ renderer, sun, skyFill, island });
    mark('lab:bake-wait');
    worldBase.lab.stats = await baking;
    mark('lab:reflections');
    const live = createLiveReflections({ renderer, scene, station, hidden: [worldBase.garden.water] });
    worldBase.lab.glassPanes = live?.panes ?? 0;
    const faces = [0, 1, 2, 3, 4, 5].flatMap((face) => Array.from({ length: PARTS }, (_, part) => [face, part])), shoot = worldBase.garden.water.userData.shoot;
    const shots = createShotQueue({
      street: live ? faces.map((shot) => () => live.capture(...shot)) : [],
      pond: shoot ? faces.map((shot) => () => shoot(renderer, scene, camera, ...shot)) : [],
    });
    worldBase.lab.shots = shots;
    const lamps = createLampSwitch({ scene, sun, skyFill, island });
    lamps.set(new URLSearchParams(location.search).get('lamps') !== '0');
    worldBase.lab.hour = 17.3;
    worldBase.lab.lamps = lamps;
    worldBase.lab.setHour = (hour) => {
      worldBase.lab.hour = hour;
      worldBase.lab.spread?.cancel();
      let state;
      weather.rebaseSky(() => {
        state = setClock(hour);
        lamps.afterClock(state.hour);
        labSky.setHour(state);
      }, hour >= 19 || hour < 6 ? 'night' : hour >= 16.5 || hour < 8 ? 'evening' : 'afternoon');
      weather.update(0, worldBase.walker);
      setSunBounce(state.hour);
      worldBase.labHomes?.update(state.hour);
      worldBase.labDressing?.update(state.hour);
      station.ctx.services.shrineKit?.update(state.hour);
      station.ctx.services.houseKit?.update(state.hour);
      station.ctx.services.plazaKit?.update(state.hour);
      station.ctx.services.carKit?.update(state.hour);
      worldBase.towers?.update?.(state.hour);
      tintSunBounce(sun.color, sun.intensity);
      shots.start();
      return state;
    };
    // For still pictures: finish what is normally spread over the next frames.
    worldBase.lab.settle = () => { labSky.volume?.finish(); weather.update(0, worldBase.walker); shots.start(); shots.finish(); };
    worldBase.lab.weather = createLabWeather({ station, worldBase, weather, shots, sun });
    addEventListener('keydown', (event) => {
      if (event.code !== 'KeyL' || event.repeat) return;
      lamps.set(!lamps.on);
      // Re-run the current hour so lamp strength, fill and reflections follow the switch.
      worldBase.lab.go();
    });
    installLabControls(worldBase.lab);
    worldBase.lab.beams = createBeams({ look, camera, sun });
    installFx({ look, camera, island, sun, floorY: station.root.position.y });
    worldBase.lab.fx = fxUniforms;
    mark('lab:weather');
    worldBase.lab.wind = installLabWind({ scene, garden: worldBase.garden, weather, station });
    const cover = coverMap({ renderer, scene, boxes: shopInteriorBoxes(layoutModule, station, .08), floor: station.root.position.y });
    fxUniforms.uFxCover.value = cover.texture;
    fxUniforms.uFxCoverBox.value.set(cover.x0, cover.z0, 1 / (cover.cell * 1024), cover.floor);
    worldBase.lab.air = createLabAir({ scene, camera, look, station, weather, colour: () => ({ horizon: island.U.uSkyHorizon.value, sun: sun.color, direction: island.U.uSunDir.value }) });
    worldBase.lab.cover = cover;
    worldBase.lab.snow = createLabSnow({ scene, station, weather, cover, ramp: station.ctx.mat.gradientMap });
    worldBase.lab.rain = createLabRain({ camera, scene, look, station, weather, cover,
      colour: () => ({ horizon: island.U.uSkyHorizon.value, night: labSky.period.night }) });
    if (spreadWanted()) worldBase.lab.spread = spreadShadow({ renderer, scene, light: sun });
    mark('lab:draw-order');
    // Before the occlusion test, which keeps a list of what there is.
    const parts = [];
    scene.traverse((o) => { if (/^(lab-shop|lab-wagashi|garden)$/.test(o.name) && o.isGroup) parts.push(o); });
    if (look.upscale) {
      look.upscale.animateNoise();
      if (!look.upscale.fixed) look.upscale.warm(LEVELS, renderer);
      splitWide(scene, /^vegetation-bush/);
      look.upscale.watch(scene.getObjectByName('art-r1-nobori-flags'), camera);
      worldBase.drawOrder = installDrawOrder({ renderer, scene, roots: [...parts.map((o) => [o]), [station.root.getObjectByName('static'), 48], [scene.getObjectByName('station-city-background'), 48]], still: [station.root.getObjectByName('static'), scene.getObjectByName('vegetation-scatter')] });
      worldBase.occlusion = installOcclusion({ renderer, scene, camera, pipeline: look.pipeline });
    }
    mark('lab:pace');
    worldBase.pace = installPace({ gl: renderer.getContext(), upscale: look.upscale, levels: LEVELS });
    worldBase.quality = installQuality({ worldBase, look, sun, renderer, frameCap });
  }
  pendingFrame = requestAnimationFrame(frame);
}
init().catch(fail);
