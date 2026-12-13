/**
 * v6.1 홈 규칙(도움말) 창 — 동맹 +3 · 배신 8/4/4/3 문구 확인
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v61-help.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4193;
let base = LIVE;
if (!LIVE) {
  const ROOT = path.resolve('dist');
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
  };
  const server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}
const OUT = process.env.WD_OUT ?? 'screens/v61';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(600);
console.log('title', await p.title());
await p.locator('.btn-quiet', { hasText: '규칙' }).first().click();
await p.waitForTimeout(500);
const text = await p.locator('.overlay .rules-list').innerText();
const ally = text.split('\n').find((l) => l.includes('동맹·배신'));
console.log('규칙 동맹·배신 항목', JSON.stringify(ally));
console.log('후보 문구', JSON.stringify((await p.locator('.section-head .hint').first().innerText().catch(() => ''))));
await p.screenshot({ path: `${OUT}/v61-40-help.png` });
await p.locator('.overlay .rules-list li', { hasText: '동맹·배신' }).scrollIntoViewIfNeeded().catch(() => {});
await p.waitForTimeout(300);
await p.screenshot({ path: `${OUT}/v61-41-help-ally.png` });
await browser.close();
