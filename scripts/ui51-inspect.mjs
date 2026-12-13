import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4177;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(500);
await p.locator('.home-cta .btn-primary').click();
await p.waitForTimeout(600);
await p.locator('.goal-card').first().click();
await p.waitForTimeout(2200);
const info = await p.evaluate(() => {
  const b = document.querySelector('.bact');
  const tx = document.querySelector('.bact-tx');
  const cs = getComputedStyle(b);
  const cs2 = getComputedStyle(document.querySelector('.bd-actions'));
  return {
    display: cs.display,
    flexDirection: cs.flexDirection,
    height: cs.height,
    gridTemplate: cs.gridTemplateColumns,
    txDisplay: tx ? getComputedStyle(tx).display : 'none',
    rankCols: cs2.gridTemplateColumns,
    cardHeight: getComputedStyle(document.querySelector('.bc')).height,
  };
});
console.log(JSON.stringify(info, null, 1));
await p.locator('.bd-actions').screenshot({ path: 'screens/v51/_actions.png' });
await p.locator('.bd-rank').screenshot({ path: 'screens/v51/_rank.png' });
await browser.close();
server.close();
