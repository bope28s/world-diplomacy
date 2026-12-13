/**
 * 로컬 빌드 검증 — dist를 띄우고 모바일 화면·핵심 시트를 캡처한다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4173;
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
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const URL = `http://127.0.0.1:${PORT}/`;

const OUT = 'screens/v5';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const state = () => p.evaluate(() => {
  const raw = localStorage.getItem('wd.game.v5');
  return raw ? JSON.parse(raw) : null;
});
const closeSheet = async () => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
  }
};

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(600);
await shot('v5-00-home');

await p.locator('.home-cta .btn-primary').click();
await wait(700);
await shot('v5-01-goal');
await p.locator('.goal-card').first().click();
await wait(2200);
await shot('v5-02-board');

// 무역 시트 (추천 + 시장 탭)
await p.locator('.bact.act-trade').click();
await wait(500);
await shot('v5-03-trade');
await p.locator('.tabs button').nth(1).click();
await wait(300);
await shot('v5-04-market');
await closeSheet();

// 발전 시트
await p.locator('.bact.act-dev').click();
await wait(400);
await shot('v5-05-dev');
await closeSheet();

// 입찰 시트 (R1 예고)
await p.locator('.bd-contract').click();
await wait(400);
await shot('v5-06-bid-preview');
await closeSheet();

// 동맹 시트
await p.locator('.bact.act-ally').click();
await wait(400);
await shot('v5-07-alliance');
await closeSheet();

// 한 턴 진행 후 보드
const s0 = await state();
if (s0 && s0.activeId === s0.myId) {
  await p.locator('.bact.act-dev').click();
  await wait(200);
  await p.locator('.btn-primary', { hasText: '발전하기' }).click();
  await wait(1800);
  await shot('v5-08-after-dev');
}

console.log('\n상태', JSON.stringify(await state()).slice(0, 300));
console.log('오류', errors.length, errors.slice(0, 5));
await browser.close();
server.close();
