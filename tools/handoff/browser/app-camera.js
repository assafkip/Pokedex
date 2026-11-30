const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const APP = '/home/user/Pokedex/frontend/dist-device', DATA = '/home/user/Pokedex/data/mobile', OUT = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = u.startsWith('/data/') ? path.join(DATA, u.slice(6)) : path.join(APP, u);
  fs.stat(f, (e, st) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size }); req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res); }); }).listen(8791);
(async () => {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + OUT + '/card.mjpeg'], ...(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {}) });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'], serviceWorkers: 'block', ignoreHTTPSErrors: true });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message.slice(0, 200))); page.on('request', r => { if (r.url().includes('/api/')) errors.push('server call ' + r.url()); });
  await page.goto('http://127.0.0.1:8791/#scan');
  await page.locator('video').waitFor({ timeout: 120000 });
  const t0 = Date.now();
  const sheet = page.getByRole('dialog'); await sheet.waitFor({ timeout: 120000 });
  console.log('card recognised from the live camera after', ((Date.now() - t0) / 1000).toFixed(1), 's');
  console.log('SHEET:', (await sheet.innerText()).replace(/\s+/g, ' ').slice(0, 260));
  await page.waitForTimeout(800); await page.screenshot({ path: OUT + '/device-8-camera.png' });
  for (const n of ['Non-holo', 'Holo']) { const b = sheet.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.click(); break; } }
  const save = sheet.getByRole('button', { name: 'Save card' }); await save.waitFor({ timeout: 15000 }); await save.click();
  await page.waitForTimeout(1500);
  console.log('header count after save:', (await page.locator('header a').last().innerText()).trim());
  console.log('ERRORS', errors.slice(0, 4)); await browser.close(); server.close();
})().catch(e => { console.error('FAILED', e.message.slice(0, 600)); process.exit(1); });
