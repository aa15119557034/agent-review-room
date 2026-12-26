'use strict';

// Usage: <electron> scripts/check-landscape.cjs <fixture dir> <output dir> [evening,afternoon,night,walk,walk20,w1,lawn]
// Optional walk20 starts a new world and follows the street past the first visible island grass.
// Append prewarm-on or prewarm-off to a single walk20, w1 or lawn run to time cold entry.
// Run once per revision. Screenshots use the benchmark clock. Walking uses real frames.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const [fixture, destination, modes = 'evening,afternoon,night,walk', trial] = process.argv.slice(2);
if (trial && !['walk20', 'w1', 'lawn'].includes(modes)) throw Error('One cold route per fresh profile');
if (!fixture || !destination) throw Error('Expected a fixture directory and a new output directory');
const root = path.resolve(fixture), out = path.resolve(destination);
const { createStaticServer } = require(path.join(root, 'scripts/baseline.cjs'));
const extra = require('./landscape-views.json');
const save = (name, data) => fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n');
const presets = ['art-a-street', 'art-b-konbini', 'art-c-alley', 'art-d-laundry', 'sample-e-harbour',
  'sample-f-hillside', 'sample-g-rail', 'sample-h-north', 'shop-interior', 'cascade-overview', 'cascade-bank'];
const filters = {
  evening: /./,
  afternoon: /art-a|meadow|forest|edge|hill|cascade|rail|harbour|lawn|north|river|lip|basin|cart-/,
  night: /^art-|^cart-|shop|spawn-1|forest|ground-|cascade-bank/,
};
app.setPath('userData', path.join(out, 'profile'));
for (const flag of ['disable-gpu-vsync', 'disable-frame-rate-limit']) app.commandLine.appendSwitch(flag);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});

function prepare() {
  const { renderer, station, camera, weatheringDecals, scatter } = window.worldBase;
  renderer.setPixelRatio(1);
  renderer.setSize(1440, 900, false);
  const gl = renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  if (!gpu || /swiftshader|llvmpipe/i.test(gpu)) throw Error('Hardware rendering required');
  window.framesForReview = count => new Promise(resolve => {
    const step = () => --count ? requestAnimationFrame(step) : resolve();
    requestAnimationFrame(step);
  });

  // A second seed adds ordinary standing views outside the set used while editing.
  let seed = 1212463;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const fresh = [], { x0, x1, z0, z1 } = station.bounds, p = station.physics;
  for (let i = 0; i < 1400 && fresh.length < 5; i++) {
    const x = x0 + 2 + random() * (x1 - x0 - 4), z = z0 + 2 + random() * (z1 - z0 - 4);
    const yaw = random() * Math.PI * 2, y = p.groundHeight(x, z, p.heightAt(x, z));
    const feet = { x, z };
    p.resolve(feet, 0.3, y, 1.7);
    station.clampWalkable(feet, 0.3);
    if (Math.hypot(feet.x - x, feet.z - z) > 1e-5) continue;
    const a = camera.position.clone().set(x, y + 1.52, z);
    const b = a.clone().set(x - Math.sin(yaw) * 4, a.y, z - Math.cos(yaw) * 4);
    if (p.sweepSphere(a, b, 0.12) < 0.999) continue;
    fresh.push({ name: 'new-' + (fresh.length + 1), eye: station.toWorld(a).toArray(),
      target: station.toWorld(b).toArray(), fov: 58 });
  }
  if (fresh.length !== 5) throw Error('Could not sample five clear standing positions');
  const { grovePatches, sizeWarnings } = scatter.veg.summary;
  if (grovePatches === 0) throw Error('No forest floor clusters placed');
  const stats = weatheringDecals?.stats;
  return { gpu, fresh, decals: stats?.source, decalRays: stats?.rays, decalMs: stats?.planMs,
    warnings: sizeWarnings, grovePatches };
}

async function capture(view) {
  const { camera, renderer, setView } = window.worldBase;
  if (view.eye) {
    setView('station-street');
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
    camera.position.fromArray(view.eye);
    if (view.rotation) camera.quaternion.fromArray(view.rotation);
    else camera.lookAt(...view.target);
    camera.updateMatrixWorld();
  } else setView(view.name);
  await window.framesForReview(32);
  const { calls, triangles } = renderer.info.render;
  return { name: view.name, world: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray(),
    calls, triangles, png: renderer.domElement.toDataURL('image/png').split(',')[1] };
}

async function walk({ view, extended, measure }) {
  const { startWalking, walker, renderer } = window.worldBase;
  startWalking();
  walker.setView(view);
  await window.framesForReview(75);
  const start = walker.worldPosition.toArray(), intervals = [];
  const duration = extended ? 20000 : 4400;
  const programs = renderer.info.programs.length, firstUse = [];
  const northZ = [];
  let firstGrass = null;
  let previous = programs;
  let begin, last;
  const key = event => window.dispatchEvent(new KeyboardEvent(event, { code: 'KeyW' }));
  key('keydown');
  try {
    await new Promise(resolve => {
      function frame(now) {
        if (begin === undefined) begin = now;
        if (last !== undefined) intervals.push(now - last);
        if (measure) {
          northZ.push(walker.worldPosition.z);
          const blades = window.worldBase.island.meadow.stats.blades;
          if (!firstGrass && blades > 0) firstGrass = { frame: intervals.length, position: walker.worldPosition.toArray(), blades };
        }
        last = now;
        if (extended && renderer.info.programs.length !== previous) {
          previous = renderer.info.programs.length;
          firstUse.push({ frame: intervals.length, position: walker.worldPosition.toArray(), programs: previous });
        }
        if (now - begin < duration) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  } finally {
    key('keyup');
  }
  const sorted = [...intervals].sort((a, b) => a - b);
  const end = walker.worldPosition.toArray();
  if (extended && start[2] - end[2] < 52) throw Error('Walk did not reach the north grass boundary');
  if (Math.hypot(end[0] - start[0], end[2] - start[2]) < 10) throw Error('Walk did not advance 10 metres');
  return { view, start, end, ...(extended ? { programs, firstUse } : {}), fps: 1000 * sorted.length / (last - begin),
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1], max: sorted.at(-1), intervals,
    ...(measure ? { firstGrass, northZ } : {}) };
}

// Exercise a cold first turn towards the W1 shop or cross the lawn update
// boundaries. The timed pass never reads pixels, the second pass takes photos.
async function stationRoute({ shop, photos }) {
  const { station, walker, renderer, startWalking } = window.worldBase;
  const lawn = station.root.getObjectByName('station-lawn-short-grass');
  const start = station.spawn.clone().set(66.8, 0, 119.1);
  let a, b, center, yaw = -85;
  if (shop) {
    [a, b] = station.root.getObjectByName('w1-auto-door').children;
    const local = object => station.toLocal(object.getWorldPosition(station.spawn.clone()));
    center = local(a).lerp(local(b), 0.5);
    if (Math.abs(center.x + 7.58) > 0.01 || Math.abs(center.z - 8) > 0.01) throw Error('W1 moved');
    // From the road, pass the pole at (-3.45,8) on its north side.
    start.set(center.x + 6.4, center.y, center.z - 1.38);
    yaw = Math.atan2(start.x - center.x, start.z - center.z) * 180 / Math.PI;
  }
  start.y = station.physics.groundHeight(start.x, start.z, station.physics.heightAt(start.x, start.z));
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const samples = [], shots = [], events = [];
  const programs = renderer.info.programs.length;
  let begin, last, returning = false;
  startWalking();
  walker.setView('first');
  walker.setPose(station.toWorld(start), yaw, shop ? -5 : -9);
  key('KeyW', true);
  try {
    for (;;) {
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      begin ??= now;
      if (now - begin > 20000) throw Error('Station route stalled at ' + walker.position.toArray());
      const x = walker.position.x, dx = shop ? x - center.x : x - start.x;
      const gap = shop ? b.position.x - a.position.x - 1 : null;
      const row = { t: now - begin, dt: last === undefined ? null : now - last, dx, gap,
        local: walker.position.toArray(), programs: renderer.info.programs.length, count: lawn.count };
      samples.push(row);
      last = now;
      const mark = id => {
        events.push({ id, ...row });
        if (photos) shots.push({ id, png: renderer.domElement.toDataURL('image/png').split(',')[1] });
      };
      if (!shop) {
        if (dx >= events.length * 1.9) mark('grass-' + events.length);
        if (dx >= 16.2) break;
        continue;
      }
      if (Math.abs(dx) < 0.35 && (gap < 0.8 || Math.abs(walker.position.z - center.z) > 0.32)) {
        throw Error('Missed open W1 door');
      }
      if (!events.length) mark('outside');
      else if (events.length === 1 && dx <= 1.05) mark('opening');
      else if (events.length === 2 && dx <= 0) mark('inbound');
      else if (!returning && dx <= -1.65) {
        mark('interior');
        key('KeyW', false);
        key('KeyS', true);
        returning = true;
      } else if (events.length === 4 && dx >= 0) mark('outbound');
      else if (returning && dx >= 5.75) {
        if (events.length !== 5 || gap > 0.05 || events[0].gap > 0.05) throw Error('Unexpected W1 door state');
        mark('street');
        break;
      }
    }
  } finally {
    key('KeyW', false);
    key('KeyS', false);
  }
  if (photos) return shots;
  function metrics(rows) {
    const times = rows.map(r => r.dt).filter(t => t !== null).sort((x,y) => x - y);
    return { frames: times.length, fps: 1000 * times.length / times.reduce((x,y) => x + y, 0),
      p95: times[Math.ceil(times.length * 0.95) - 1], max: times.at(-1), over16_67: times.filter(t => t > 16.67).length };
  }
  return { all: metrics(samples), threshold: shop ? metrics(samples.filter(s => Math.abs(s.dx) < 1)) : null,
    programs, events, samples };
}

async function inspect(url, mode) {
  const route = mode === 'w1' || mode === 'lawn';
  const live = route || mode === 'walk' || mode === 'walk20';
  if (!live && !Object.hasOwn(filters, mode)) throw Error('Unknown mode ' + mode);
  const win = new BrowserWindow({
    width: 1440, height: 900, useContentSize: true, show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: false,
      preload: live ? undefined : path.join(__dirname, 'benchmark-freeze.cjs') },
  });
  const wc = win.webContents, errors = [];
  const call = (fn, arg = null) => wc.executeJavaScript('(' + fn.toString() + ')(' + JSON.stringify(arg) + ')');
  wc.on('console-message', ev => { if (ev.level === 'error') errors.push(ev.message); });
  const requests = wc.session.webRequest, filter = { urls: [url + '*'] };
  requests.onCompleted(filter, e => { if (e.statusCode >= 400) errors.push(e.statusCode + ' ' + e.url); });
  requests.onErrorOccurred(filter, e => errors.push(e.error + ' ' + e.url));
  async function check() {
    const state = await call(measure => ({
      ready: !!window.worldBase?.ready && (!measure || !!window.worldBase.entry?.interactiveMs),
      errors: window.worldBase?.errors ?? [],
      gl: window.worldBase?.renderer?.getContext().getError(),
    }), !!trial);
    if (state.gl || errors.length || state.errors.length) throw Error(JSON.stringify({ ...state, errors, world: state.errors }));
    return state.ready;
  }
  async function finish() {
    await call(() => {
      const world = window.worldBase, gl = world.renderer.getContext();
      gl.finish();
      if (gl.isContextLost()) throw Error('WebGL context lost during capture');
      world.dispose();
      gl.finish();
      if (gl.isContextLost()) throw Error('WebGL context lost during teardown');
    });
    await check();
  }
  try {
    const started = performance.now();
    await win.loadURL(url + '?time=' + (mode === 'lawn' ? 'afternoon' : live ? 'evening' : mode));
    for (let n = 0; !await check(); n++) {
      if (n > 950) throw Error('Scene load timed out');
      await delay(200);
    }
    // The static-capture preload freezes the page clock. Only real-time
    // walks report wall time, measured in Electron's main process.
    const readyMs = performance.now() - started;
    const meta = await call(prepare);
    if (trial) meta.entry = await call(() => window.worldBase.entry);
    if (live) {
      meta.readyMs = readyMs;
      meta.stages = await call(() => window.worldBase.stages);
      console.log(trial ? 'Navigation to observed input response:' : 'Navigation to first ready frame (200 ms polling):',
        readyMs, 'ms, decal rays:', meta.decalRays);
    }
    console.log(mode, meta.gpu, meta.decals);
    save(mode + '-meta', meta);
    if (route) {
      const shop = mode === 'w1';
      const trace = await call(stationRoute, { shop, photos: false });
      await check();
      save(mode + '-walk', trace);
      if (trial !== 'prewarm-off') {
        const photos = await call(stationRoute, { shop, photos: true });
        for (const { id, png } of photos) fs.writeFileSync(path.join(out, mode + '-' + id + '.png'), Buffer.from(png, 'base64'));
        console.log(mode, trace.all, photos.length, 'separately captured frames');
      }
      await finish();
      return;
    }
    const rows = [];
    if (live) {
      for (const view of trial === 'prewarm-off' ? ['first'] : ['first', 'third']) {
        const row = await call(walk, { view, extended: mode === 'walk20', measure: !!trial });
        await check();
        console.log(view, row.fps, row.p95, row.max);
        rows.push(row);
      }
    } else {
      const views = [...presets.map(name => ({ name })), ...extra, ...meta.fresh];
      for (const view of views.filter(v => filters[mode].test(v.name))) {
        const { png, ...record } = await call(capture, view);
        await check();
        fs.writeFileSync(path.join(out, mode + '-' + view.name + '.png'), Buffer.from(png, 'base64'));
        rows.push(record);
      }
    }
    save(live ? (mode === 'walk20' ? 'walking-20s' : 'walking') : mode + '-shots', rows);
    await finish();
    console.log(mode, rows.length, 'records, no renderer or asset errors');
  } finally {
    // A failed capture can already have destroyed the window and its page.
    if (!win.isDestroyed()) {
      const closed = [once(win, 'closed')];
      if (!wc.isDestroyed()) {
        wc.stopPainting();
        closed.push(once(wc, 'destroyed'));
      }
      win.close();
      await Promise.all(closed);
    }
  }
}

async function run() {
  await app.whenReady();
  const server = createStaticServer(root);
  if (trial) require('./measure-landscape-entry.cjs')(server, root, trial);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    for (const mode of modes.split(',')) await inspect('http://127.0.0.1:' + server.address().port + '/', mode);
  } finally {
    server.close();
  }
}
// Let Chromium close its offscreen GPU channel after the final window.
run().then(() => app.quit(), err => { console.error(err); app.exit(1); });
