const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const F = path.resolve(__dirname, '../../world-base'), OUT = path.join(__dirname, '../out');
const { createStaticServer } = require(F + '/scripts/baseline.cjs');
const server = createStaticServer(F); const inner = server.listeners('request')[0]; server.removeAllListeners('request');
server.on('request', (req, res) => {
  if (req.url.startsWith('/__x/')) {
    const p = req.url.startsWith('/__x/out/') ? path.join(OUT, path.basename(req.url)) : path.join(__dirname, path.basename(req.url));
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); fs.createReadStream(p).pipe(res); return;
  }
  inner(req, res);
});
server.listen(8798, '127.0.0.1', async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
    page.on('console', (m) => console.log(m.text().slice(0, 200))); page.on('pageerror', (e) => console.log(e.message));
    await page.goto('http://127.0.0.1:8798/__x/verify.html');
    await page.waitForFunction(() => window.ready, null, { timeout: 500000 });
    console.log(JSON.stringify(await page.evaluate(() => window.stats)));
    for (const v of (process.argv[2] || 'lab-wagashi,lab-shops').split(',')) { await page.evaluate((v) => window.shot(v), v); await page.screenshot({ path: `${OUT}/verify-${v}.png`, timeout: 500000 }); }
  } finally { await b.close(); server.close(); }
});
