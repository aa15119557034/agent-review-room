'use strict';

// Usage: <electron> scripts/check-landscape.cjs <fixture dir> <output dir> [evening,afternoon,night,walk,walk20]
// Optional walk20 starts a new world and follows the street past the first visible island grass.
// Run once per revision. Screenshots use the benchmark clock. Walking uses real frames.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const [fixture, destination, modes = 'evening,afternoon,night,walk'] = process.argv.slice(2);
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
  return { gpu, fresh, decals: weatheringDecals?.stats?.source, warnings: sizeWarnings, grovePatches };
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

async function walk({ view, extended }) {
  const { startWalking, walker, renderer } = window.worldBase;
  startWalking();
  walker.setView(view);
  await window.framesForReview(75);
  const start = walker.worldPosition.toArray(), intervals = [];
  const duration = extended ? 20000 : 4400;
  const programs = renderer.info.programs.length, firstUse = [];
  let previous = programs;
  let begin, last;
  const key = event => window.dispatchEvent(new KeyboardEvent(event, { code: 'KeyW' }));
  key('keydown');
  try {
    await new Promise(resolve => {
      function frame(now) {
        if (begin === undefined) begin = now;
        if (last !== undefined) intervals.push(now - last);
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
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1], max: sorted.at(-1), intervals };
}

async function inspect(url, mode) {
  const live = mode === 'walk' || mode === 'walk20';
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
    const state = await call(() => ({
      ready: !!window.worldBase?.ready, errors: window.worldBase?.errors ?? [],
      gl: window.worldBase?.renderer?.getContext().getError(),
    }));
    if (state.gl || errors.length || state.errors.length) throw Error(JSON.stringify({ ...state, errors, world: state.errors }));
    return state.ready;
  }
  try {
    await win.loadURL(url + '?time=' + (live ? 'evening' : mode));
    for (let n = 0; !await check(); n++) {
      if (n > 950) throw Error('Scene load timed out');
      await delay(200);
    }
    const meta = await call(prepare);
    console.log(mode, meta.gpu, meta.decals);
    save(mode + '-meta', meta);
    const rows = [];
    if (live) {
      for (const view of ['first', 'third']) {
        const row = await call(walk, { view, extended: mode === 'walk20' });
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
    console.log(mode, rows.length, 'records, no renderer or asset errors');
  } finally {
    win.destroy();
  }
}

async function run() {
  await app.whenReady();
  const server = createStaticServer(root);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    for (const mode of modes.split(',')) await inspect('http://127.0.0.1:' + server.address().port + '/', mode);
  } finally {
    server.close();
  }
}
run().then(() => app.exit(0), err => { console.error(err); app.exit(1); });
