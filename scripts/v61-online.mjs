/**
 * v6.1 온라인 화면 — 8개국 선택 칩 렌더 확인 (방 생성 전 단계까지)
 *   node scripts/v61-online.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4192;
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
const errors = [];
const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});
await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(700);
await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await p.waitForTimeout(400);
await p.locator('.home-cta .btn-primary').click();
await p.waitForTimeout(1400);
const chips = await p.locator('.rival b').allInnerTexts();
console.log('온라인 국가 칩', JSON.stringify(chips), 'count', chips.length);
await p.locator('.rival', { hasText: '호주' }).first().click();
await p.waitForTimeout(300);
await p.screenshot({ path: `${OUT}/v61-30-online-countries.png` });
const selected = await p.locator('.rival.is-on b').allInnerTexts();
console.log('선택', JSON.stringify(selected));
console.log('\n콘솔 오류', errors.length, errors.slice(0, 5));
await browser.close();
if (errors.length) process.exitCode = 1;
