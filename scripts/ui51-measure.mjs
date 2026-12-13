import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4176;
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
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'ko-KR', serviceWorkers: 'block' });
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
  const out = [];
  const bd = document.querySelector('.bd');
  const add = (label, el) => {
    if (!el) return out.push([label, 'missing']);
    const r = el.getBoundingClientRect();
    out.push([label, Math.round(r.top), Math.round(r.height), Math.round(r.bottom)]);
  };
  add('viewport', document.documentElement);
  add('.bd', bd);
  for (const sel of ['.bd-top', '.bd-rank', '.bd-contract', '.bd-res', '.v51-stage', '.bd-map', '.bd-news', '.v51-deck', '.bd-advisor', '.bd-turn', '.bd-actions']) {
    add(sel, document.querySelector(sel));
  }
  return out;
});
console.log(info.map((r) => r.join('  ')).join('\n'));
await browser.close();
server.close();
