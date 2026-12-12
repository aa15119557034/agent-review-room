'use strict';

// Instrument only the response from the loopback test server. Neither trial
// changes the checkout or a public query parameter of the interactive world.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function initialFrame(world, entry) {
  const { walker, startWalking } = world;
  entry.firstRenderMs = performance.now();
  entry.programs = world.renderer.info.programs.length;
  const resources = performance.getEntriesByType('resource').sort((a, b) => a.startTime - b.startTime);
  const assets = resources.filter(r => /\.(glb|gltf|bin|png|webp|jpe?g|json|ktx2)$/i.test(new URL(r.name).pathname));
  // Integrate the union of request intervals, not the sum of concurrent requests.
  let end = 0, busy = 0;
  for (const r of assets) {
    busy += Math.max(0, r.responseEnd - Math.max(end, r.startTime));
    end = Math.max(end, r.responseEnd);
  }
  entry.resources = {
    total: resources.length, assets: assets.length, firstAssetMs: assets[0].startTime,
    lastAssetMs: end, assetRequestUnionMs: busy,
    lastResponseMs: Math.max(...resources.map(r => r.responseEnd)),
    assetBytes: assets.reduce((n, r) => n + r.encodedBodySize, 0),
  };
  // Test the real controls at spawn. Wait for horizontal movement after
  // rendering, so a hidden loading overlay alone cannot count as playable.
  const key = type => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyW' }));
  queueMicrotask(() => {
    startWalking();
    walker.setView('first');
    const { x, z } = walker.position;
    entry.keyDownMs = performance.now();
    key('keydown');
    requestAnimationFrame(function moved() {
      const metres = Math.hypot(walker.position.x - x, walker.position.z - z);
      if (metres > 0.001) {
        key('keyup');
        entry.metres = metres;
        entry.interactiveMs = performance.now();
        return;
      }
      if (performance.now() - entry.keyDownMs > 10000) {
        key('keyup');
        throw Error('No horizontal response to W at spawn');
      }
      requestAnimationFrame(moved);
    });
  });
}

module.exports = function instrumentEntry(server, root, trial) {
  assert.ok(['prewarm-on', 'prewarm-off'].includes(trial));
  const src = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const hash = createHash('sha256').update(src).digest('hex');
  const first = src.indexOf('  if (island.meadow.sward) {');
  const last = src.indexOf("  stage('场景已就绪');", first);
  const ready = '      worldBase.ready = true;';
  assert.ok(first > 0 && last > first && src.split(ready).length === 2);
  const warmup = src.slice(first, last);
  assert.match(warmup, /renderer\.compileAsync/);
  const probe = 'const entry = worldBase.entry = ' + JSON.stringify({ hash, trial }) + ';\n';
  const body = 'performance.setResourceTimingBufferSize(8192);\n' + src.slice(0, first) +
    probe + 'entry.warmStartMs = performance.now();\n' +
    (trial === 'prewarm-on' ? warmup : '') + 'entry.warmEndMs = performance.now();\n' +
    src.slice(last).replace(ready, '      if (!worldBase.ready) (' + initialFrame.toString() + ')(worldBase, entry);\n' + ready);
  const [serve] = server.listeners('request');
  assert.equal(server.listenerCount('request'), 1);
  server.off('request', serve);
  server.on('request', (req, res) => {
    if (req.method !== 'GET' || req.url !== '/src/main.js') return serve(req, res);
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    res.end(body);
  });
};
