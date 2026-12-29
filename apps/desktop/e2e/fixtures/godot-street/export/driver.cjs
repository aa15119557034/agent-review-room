// Keeps one browser page on the lab scene and runs snippets sent to http://127.0.0.1:8799.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright');
const F = '/home/user/wt-lab/apps/desktop/e2e/fixtures/world-base', OUT = '/home/user/godot-corner/out-street', EXP = '/home/user/godot-corner/export-street', PAGE = process.env.PAGE || '/?lab=1&upscale=off&order=off&occlude=off&ask=off&spread=off&pace=off';
const { createStaticServer } = require(F + '/scripts/baseline.cjs');
const server = createStaticServer(F);
const inner = server.listeners('request')[0]; server.removeAllListeners('request');
server.on('request', (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/__x/')) {
    const f = path.join(EXP, u.pathname.startsWith('/__x/out/') ? path.join('../out-street', u.pathname.slice(9)) : u.pathname.slice(5));
    if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
    fs.createReadStream(f).pipe(res); return;
  }
  if (u.pathname === '/__save' && req.method === 'POST') {
    const f = path.join(OUT, path.normalize('/' + u.searchParams.get('name')));
    fs.mkdirSync(path.dirname(f), { recursive: true }); const w = fs.createWriteStream(f); req.pipe(w); w.on('finish', () => res.end('ok')); return;
  }
  // Provenance, patched in memory only: every vertex of a batched mesh remembers which source mesh it came from (aSrc → window.__src).
  if (u.pathname.endsWith('/core/batch2.js')) {
    let t = fs.readFileSync(path.join(F, u.pathname), 'utf8');
    const at = '      g.applyMatrix4(o.matrixWorld);\n';
    if (t.split(at).length !== 2) throw new Error('batch2.js changed');
    t = t.replace(at, at + `      { const S = (window.__src ??= []), way = []; for (let p = o; p && p !== root; p = p.parent) way.push((p.name || '') + '#' + (p.parent ? p.parent.children.indexOf(p) : 0));
        S.push(way.reverse().join('/')); g.setAttribute('aSrc', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(S.length - 1), 1)); }\n`);
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); res.end(t); return;
  }
  inner(req, res);
});
(async () => {
  await new Promise((r) => server.listen(8798, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => console.log('[page]', m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  if (process.env.VERIFY) await page.goto('about:blank'); else await page.goto('http://127.0.0.1:8798' + PAGE, { timeout: 600000 });
  if (!process.env.VERIFY) await page.waitForFunction(() => window.worldBase?.ready || window.worldBase?.errors.length, null, { timeout: 900000, polling: 2000 });
  console.log('READY', await page.evaluate(() => window.worldBase?.errors));
  http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d));
    req.on('end', async () => {
      try {
        let out;
        if (req.url === '/shot') { await page.screenshot({ path: OUT + '/' + body.trim(), timeout: 900000 }); out = 'ok'; }
        else if (req.url === '/quit') { res.end('bye'); await browser.close(); process.exit(0); }
        else if (req.url === '/verify') {   // body = view names; second tab with plain three.js, 960x540
          const v = await browser.newPage({ viewport: { width: 960, height: 540 } }); v.on('console', (m) => console.log('[verify]', m.text().slice(0, 300))); v.on('pageerror', (e) => console.log('[verify]', e.message));
          await v.goto('http://127.0.0.1:8798/__x/verify.html'); await v.waitForFunction(() => window.ready, null, { timeout: 560000 });
          out = [await v.evaluate(() => window.stats)];
          for (const n of body.trim().split(/[\s,]+/)) { await v.evaluate((n) => window.shot(n), n); await v.screenshot({ path: `${OUT}/verify-${n}.png`, timeout: 500000 }); }
          await v.close();
        }
        else out = await page.evaluate(`(async()=>{${body}})()`);
        res.end(JSON.stringify(out, null, 1) ?? 'undefined');
      } catch (e) { res.end('ERR ' + e.message); }
    });
  }).listen(8799, '127.0.0.1');
  console.log('EVAL LISTENING');
})();
