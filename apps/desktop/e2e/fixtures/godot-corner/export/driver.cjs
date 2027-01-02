// Keeps one browser page on the lab scene and runs snippets sent to http://127.0.0.1:8799.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright');
const F = path.resolve(__dirname, '../../world-base'), OUT = path.join(__dirname, '../out'), EXP = __dirname;
const { createStaticServer } = require(F + '/scripts/baseline.cjs');
const server = createStaticServer(F);
const inner = server.listeners('request')[0]; server.removeAllListeners('request');
server.on('request', (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/__x/')) {
    const f = path.join(EXP, u.pathname.startsWith('/__x/out/') ? '../out/' + path.basename(u.pathname) : u.pathname.slice(5));
    if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
    fs.createReadStream(f).pipe(res); return;
  }
  if (u.pathname === '/__save' && req.method === 'POST') {
    const f = path.join(OUT, path.basename(u.searchParams.get('name')));
    const w = fs.createWriteStream(f); req.pipe(w); w.on('finish', () => res.end('ok')); return;
  }
  inner(req, res);
});
(async () => {
  await new Promise((r) => server.listen(8798, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => console.log('[page]', m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('http://127.0.0.1:8798/?lab=1', { timeout: 600000 });
  await page.waitForFunction(() => window.worldBase?.ready || window.worldBase?.errors.length, null, { timeout: 900000, polling: 2000 });
  console.log('READY', await page.evaluate(() => worldBase.errors));
  http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d));
    req.on('end', async () => {
      try {
        let out;
        if (req.url === '/shot') { await page.screenshot({ path: OUT + '/' + body.trim(), timeout: 900000 }); out = 'ok'; }
        else if (req.url === '/quit') { res.end('bye'); await browser.close(); process.exit(0); }
        else out = await page.evaluate(`(async()=>{${body}})()`);
        res.end(JSON.stringify(out, null, 1) ?? 'undefined');
      } catch (e) { res.end('ERR ' + e.message); }
    });
  }).listen(8799, '127.0.0.1');
  console.log('EVAL LISTENING');
})();
