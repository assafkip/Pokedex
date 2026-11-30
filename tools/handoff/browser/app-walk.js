const { chromium, devices } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const APP = '/home/user/Pokedex/frontend/dist-device', DATA = '/home/user/Pokedex/data/mobile', OUT = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  const f = u.startsWith('/data/') ? path.join(DATA, u.slice(6)) : path.join(APP, u);
  fs.stat(f, (e, st) => { if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size });
    req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res); });
}).listen(8791);
(async () => {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
  const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', ignoreHTTPSErrors: true });
  const page = await ctx.newPage(); const errors = [], apiCalls = new Set();
  page.on('pageerror', e => errors.push('pageerror ' + e.message.slice(0, 200)));
  page.on('request', r => { const h = new URL(r.url()).host; if (!h.startsWith('127.0.0.1')) apiCalls.add(h); if (r.url().includes('/api/')) errors.push('server call: ' + r.url()); });
  const shot = n => page.screenshot({ path: `${OUT}/device-${n}.png` });
  await page.goto('http://127.0.0.1:8791/');
  await page.getByRole('button', { name: 'Download' }).waitFor(); await shot('1-download');
  const t0 = Date.now(); await page.getByRole('button', { name: 'Download' }).click();
  await page.getByRole('link', { name: 'Photos' }).waitFor({ timeout: 180000 }); console.log('data ready in', Math.round((Date.now() - t0) / 1000), 's');
  await page.goto('http://127.0.0.1:8791/#upload');
  console.log('binder tab disabled:', await page.getByRole('tab', { name: 'Binder page' }).isDisabled());
  const photos = fs.readdirSync('/home/user/Pokedex/data/eval/real').filter(f => /^(sv|swsh|base)/.test(f)).slice(0, 40);
  let added = 0, tried = 0;
  for (const file of photos) {
    if (added >= 3) break; tried++;
    await page.locator('input[type=file]').nth(1).setInputFiles('/home/user/Pokedex/data/eval/real/' + file);
    const card = page.locator('article').first(); await card.waitFor({ timeout: 120000 });
    await page.getByText('Scanning…').waitFor({ state: 'detached', timeout: 120000 });
    const badge = await card.locator('header span:nth-child(2)').innerText(); const name = await card.locator('p.truncate').first().innerText().catch(() => '');
    console.log(file.split('__')[0], '->', badge, '|', name);
    if (badge !== 'Exact match') continue;
    for (const n of ['Non-holo', 'Holo', 'Unlimited']) { const b = card.getByRole('button', { name: n, exact: true }); if (await b.count() && !(await card.getByRole('button', { name: 'Add to collection' }).isEnabled())) await b.click(); }
    const sh = card.getByRole('button', { name: 'Shadow', exact: true }); if (await sh.count()) await sh.click();
    const add = card.getByRole('button', { name: 'Add to collection' });
    if (!(await add.isEnabled())) continue;
    await card.getByText('Estimated market value').waitFor({ timeout: 30000 });
    if (added === 0) { await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(800); await shot('2-result'); console.log('PRICING:', (await card.locator('.rounded-xl.border').first().innerText()).replace(/\n+/g, ' | ').slice(0, 330)); }
    await add.click(); await card.getByText('Added.').waitFor(); added++;
  }
  console.log('added', added, 'after', tried, 'photos');
  await page.goto('http://127.0.0.1:8791/#collection'); await page.getByText('Estimated collection value').waitFor(); await page.waitForTimeout(1500);
  console.log('SUMMARY:', (await page.locator('section').first().innerText()).replace(/\n+/g, ' | ').slice(0, 260)); await shot('3-collection');
  await page.reload(); await page.getByText('Estimated collection value').waitFor({ timeout: 120000 }); await page.waitForTimeout(800);
  console.log('after reload:', (await page.locator('header a').last().innerText()).trim());
  await page.goto('http://127.0.0.1:8791/#settings'); await page.getByText('No server is used').waitFor(); await shot('4-settings');
  console.log('outside hosts contacted:', [...apiCalls]); console.log('ERRORS', errors.slice(0, 5));
  await browser.close(); server.close();
})().catch(e => { console.error('FAILED', e.message.slice(0, 700)); process.exit(1); });
