import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4181;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const state = JSON.parse(fs.readFileSync('scripts/tmp-r10.json', 'utf8'));
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e.message).slice(0, 120)));
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
await p.evaluate((s) => {
  localStorage.clear();
  localStorage.setItem('wd.game.v5', JSON.stringify(s));
}, state);
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(700);
const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await p.waitForTimeout(900);
}
await p.locator('.bact.act-ally').click();
await p.waitForTimeout(500);
await p.screenshot({ path: 'screens/v51/v51-r10-alliance.png' });
const label = await p.locator('.btn-danger').first().innerText().catch(() => 'none');
const note = await p.locator('.tiny-note').first().innerText().catch(() => '');
console.log('배신 버튼:', label.replace(/\n/g, ' '), '| 안내:', note.replace(/\n/g, ' '));
console.log('오류', errors.length, errors.slice(0, 3));
await browser.close();
server.close();
