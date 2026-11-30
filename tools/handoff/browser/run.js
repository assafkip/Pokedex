const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => { const f = path.join(__dirname, decodeURIComponent(req.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(8790);
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  for (const q of ['']) { await p.goto('http://127.0.0.1:8790/index.html' + q); await p.waitForFunction(() => window.RESULT, null, { timeout: 1500000 }); console.log(JSON.stringify(await p.evaluate(() => window.RESULT))); }
  await b.close(); server.close(); })();
