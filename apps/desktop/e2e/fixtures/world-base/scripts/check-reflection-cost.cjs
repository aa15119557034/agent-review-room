'use strict';

// node scripts/check-reflection-cost.cjs <output> <world-base> <electron> [abbaba]
// Each letter launches W1 with prewarming and a fresh profile. a observes one
// cube, b verifies links and fences the same cube three times. Only the latter
// two passes use optional GPU timers. The barrier trial perturbs entry timing.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(file, 'utf8');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Serialized into the loopback response for street-zones.js. Only zone 0
// is instrumented. Events use the number of completed faces as their last field.
function meter(renderer, block) {
  const gl = renderer.getContext(), base = performance.now(), now = () => performance.now() - base;
  const originals = {}, programs = [], queries = [];
  const stats = window.xzones = { block, events: [], faces: [], runs: [], res: null, groups: {} };
  const methods = [
    'linkProgram', 'compileShader', 'getProgramInfoLog', 'getProgramParameter', 'getShaderInfoLog',
    'getShaderParameter', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation',
    'bufferData', 'texImage2D', 'texSubImage2D', 'useProgram', 'drawArrays', 'drawElements', 'drawElementsInstanced',
  ];
  for (const key of methods) {
    const original = originals[key] = gl[key];
    gl[key] = function (...args) {
      const start = now(), value = original.apply(gl, args), ms = now() - start;
      if (key === 'linkProgram') programs.push(args[0]);
      const name = key === 'getProgramParameter' && args[1] === gl.LINK_STATUS ? 'linkStatus' : key;
      const group = stats.groups[name] ??= { ms: 0, n: 0, peak: 0 };
      group.ms += ms;
      group.n++;
      group.peak = Math.max(ms, group.peak);
      if (ms > 0.75 || name === 'linkStatus') {
        stats.events.push([start, ms, name, programs.indexOf(args[0]), stats.faces.length]);
      }
      return value;
    };
  }

  const compile = renderer.compile;
  renderer.compile = function (...args) {
    stats.batchBegin = now();
    const result = compile.apply(this, args);
    stats.batchEnd = now();
    stats.submitted = programs.length;
    if (block) {
      for (const program of programs) {
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Program link failed');
      }
    }
    stats.confirmed = now();
    return result;
  };

  const timer = block && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  return {
    stats, now,
    start(rep) {
      if (!timer || !rep) return;
      const query = gl.createQuery();
      if (!query) throw Error('Could not allocate timer query');
      queries.push({ query, rep });
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    },
    async end(rep) {
      if (timer && rep) gl.endQuery(timer.TIME_ELAPSED_EXT);
      if (!block) return;
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      let result = gl.TIMEOUT_EXPIRED;
      for (let i = 0; i < 2000 && result === gl.TIMEOUT_EXPIRED; i++) {
        await new Promise(resolve => setTimeout(resolve, 1));
        result = gl.clientWaitSync(fence, 0, 0);
      }
      gl.deleteSync(fence);
      if (result !== gl.CONDITION_SATISFIED && result !== gl.ALREADY_SIGNALED) throw Error('Fence failed');
    },
    finish() {
      Object.assign(gl, originals);
      renderer.compile = compile;
      const valid = timer && !gl.getParameter(timer.GPU_DISJOINT_EXT);
      for (const { query, rep } of queries) {
        if (valid && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
          stats.runs[rep].elapsedGpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        }
        gl.deleteQuery(query);
      }
      stats.end = now();
      stats.programs = programs.length;
    },
  };
}

// Fail on source drift before launching any trials.
function patch(src, edits) {
  for (const [anchor, value] of edits) {
    assert.equal(src.split(anchor).length, 2, 'Expected exactly one occurrence of ' + anchor);
    src = src.replace(anchor, () => value);
  }
  return src;
}

function runnerSource(root) {
  const scene = read(path.join(root, 'scripts/check-landscape.cjs'));
  return patch(scene, [
    ["require('./landscape-views.json')", "require(path.join(root, 'scripts/landscape-views.json'))"],
    ["require('./measure-landscape-entry.cjs')", "require(path.join(root, 'scripts/measure-landscape-entry.cjs'))"],
    ['  server.listen(0,', `  const [serve] = server.listeners('request');
  if (server.listenerCount('request') !== 1) throw Error('Unexpected listener count');
  server.off('request', serve);
  server.on('request', (req, res) => {
    if (req.method !== 'GET' || req.url !== '/src/street-zones.js') return serve(req, res);
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(process.env.ZONES_PROBE, 'utf8'));
  });
  server.listen(0,`],
    ["    save(mode + '-meta', meta);", `    const measured = await call(() => window.xzones);
    if (!measured) throw Error('Missing zone probe');
    save('zones', measured);
    save(mode + '-meta', meta);`],
  ]);
}

function zoneSource(source, block) {
  const t0 = '  const t0 = Date.now();';
  const loop = '      for (let face = 0; face < 6; face++) {';
  const last = '        renderer.shadowMap.needsUpdate = false;';
  const progress = '      onProgress(zi + 1, n);';
  return patch(source, [
    [t0, t0 + '\n  const probe = (' + meter.toString() + ')(world.renderer, ' + block + ');'],
    [loop, `      const sample = zi === 0;
      for (let rep = 0; rep < (sample && probe.stats.block ? 3 : 1); rep++) {
        if (sample) {
          probe.stats.res = res;
          probe.start(rep);
        }
        if (rep) renderer.shadowMap.needsUpdate = true;
        const start = probe.now();
        for (let face = 0; face < 6; face++) {
          const tFace = probe.now(), calls = renderer.info.render.calls, tri = renderer.info.render.triangles;`],
    [last, last + `
          if (sample) probe.stats.faces.push({
            rep, face, start: tFace, cpu: probe.now() - tFace,
            calls: renderer.info.render.calls - calls, tri: renderer.info.render.triangles - tri,
          });
        }
        if (sample) {
          const end = probe.now();
          await probe.end(rep);
          probe.stats.runs.push({ rep, start, end, wall: end - start, drain: probe.now() - end });
        }`],
    [progress, '      if (zi === 0) probe.finish();\n' + progress],
  ]);
}

function summarize(n, kind, meta, probe, route, mainHash, reference) {
  const { entry, stages } = meta;
  assert.equal(entry.hash, mainHash);
  assert.equal(meta.decalRays, 0);
  assert.equal(meta.decals, 'baked');
  assert.match(meta.gpu, /RTX 3060/);
  assert.equal(probe.block, kind === 'barrier');
  assert.equal(probe.runs.length, probe.block ? 3 : 1);
  assert.equal(probe.faces.length, probe.runs.length * 6);
  assert.ok(probe.submitted > 0 && probe.confirmed >= probe.batchEnd, 'Missing compile batch');
  for (const [i, face] of probe.faces.entries()) {
    assert.equal(face.rep, Math.floor(i / 6));
    assert.equal(face.face, i % 6);
    for (const first of [probe, reference]) {
      if (!first) continue;
      assert.equal(face.calls, first.faces[face.face].calls);
      assert.equal(face.tri, first.faces[face.face].tri);
    }
  }
  const reflections = stages.filter(v => v.message.includes('湿路分区反射'));
  assert.ok(reflections.length >= 2, 'Missing reflection stages');
  const interior = route.events.find(v => v.id === 'interior').t;
  const street = route.samples.filter(s => s.t <= interior && Math.abs(s.dx) < 1);
  assert.ok(street.length, 'Missing W1 street samples');
  return {
    n, kind, zone: reflections[1].ms - reflections[0].ms, rest: reflections.at(-1).ms - reflections[1].ms,
    compile: probe.batchEnd - probe.batchBegin, barrier: probe.confirmed - probe.batchEnd,
    log: probe.groups.getProgramInfoLog.ms, finish: probe.runs[0].drain,
    warmq: probe.runs.slice(1).map(x => x.elapsedGpuMs ?? null),
    resources: entry.resources.lastResponseMs, warm: entry.warmEndMs - entry.warmStartMs,
    first: entry.firstRenderMs, play: entry.interactiveMs, p95: route.all.p95, max: route.all.max,
    w1: Math.max(...street.map(s => s.dt)),
  };
}

function main(output, fixture, electron, order = 'abbaba') {
  assert.ok(output && fixture && electron && /^[ab]+$/.test(order),
    'Expected <output> <world-base> <electron> [abbaba]');
  const out = path.resolve(output), root = path.resolve(fixture), binary = path.resolve(electron);
  const rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  const sourceFile = path.join(root, 'src/street-zones.js'), mainFile = path.join(root, 'src/main.js');
  const source = hash(sourceFile), mainHash = hash(mainFile);
  fs.mkdirSync(out, { recursive: true });
  function prepare(name, body) {
    const file = path.join(out, name);
    if (fs.existsSync(file)) assert.ok(read(file) === body, 'Changed probe, use a new output directory');
    else fs.writeFileSync(file, body, { flag: 'wx' });
    execFileSync(process.execPath, ['--check', file], { windowsHide: true });
    return file;
  }
  const script = prepare('reflection-scene.cjs', runnerSource(root));
  const probes = {
    observe: prepare('zones-observe.mjs', zoneSource(read(sourceFile), false)),
    barrier: prepare('zones-barrier.mjs', zoneSource(read(sourceFile), true)),
  };
  // A completed run can be resumed only with the same source, runner and order.
  const report = path.join(out, 'data.json');
  const previous = fs.existsSync(report) ? JSON.parse(read(report)) : [];
  assert.ok(previous.length <= order.length, 'Use a new output directory for a shorter series');
  const list = [];
  for (const [n, letter] of [...order].entries()) {
    const kind = letter === 'a' ? 'observe' : 'barrier';
    const base = path.join(out, n + '-' + kind), inject = hash(probes[kind]), runner = hash(script);
    const old = previous[n];
    if (old) {
      assert.ok(old.rev === rev && old.source === source && old.inject === inject && old.runner === runner &&
        old.summary.kind === kind, 'Changed trial, use a new output directory');
    } else {
      assert.ok(!fs.existsSync(base), 'Expected a fresh profile at ' + base);
      const env = { ...process.env, ZONES_PROBE: probes[kind] };
      delete env.ELECTRON_RUN_AS_NODE;
      console.log('begin', new Date().toISOString(), base);
      execFileSync(binary, [script, root, base, 'w1', 'prewarm-on'],
        { env, windowsHide: true, stdio: 'inherit', timeout: 185000 });
    }
    const json = name => JSON.parse(read(path.join(base, name + '.json')));
    const meta = json('w1-meta'), probe = json('zones'), route = json('w1-walk');
    const summary = summarize(n, kind, meta, probe, route, mainHash, list[0]?.probe);
    console.log('validated', JSON.stringify(summary));
    list.push({ rev, source, inject, runner, summary, entry: meta.entry, probe, stages: meta.stages, route, gpu: meta.gpu });
    if (!old) fs.writeFileSync(report, JSON.stringify(list));
  }
  console.log('trials complete');
}

if (require.main === module) main(...process.argv.slice(2));
