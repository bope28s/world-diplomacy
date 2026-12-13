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
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`); });
const wait = (ms) => p.waitForTimeout(ms);
const state = () => p.evaluate(() => { const raw = localStorage.getItem('wd.game.v5'); return raw ? JSON.parse(raw) : null; });
const shot = async (name, opts = {}) => { await p.screenshot({ path: `screens/v52/${name}.png`, ...opts }); console.log('shot', name); };

fs.mkdirSync('screens/v52', { recursive: true });
await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(500);
await shot('v52-home');
await p.locator('.home-cta .btn-primary').click();
await wait(600);
await p.locator('.goal-card').first().click();
await wait(2600);
await shot('v52-play');

// 내 발전 1회 → AI 연쇄 행동 뒤 카드에 '직전 행동'이 남는지
await p.locator('.bact.act-dev').click();
await wait(500);
await p.locator('.sheet-cta .btn-primary').click();
await wait(3200);
console.log('banner count:', await p.locator('.v51-banner').count());
const cards = await p.locator('.bc').allInnerTexts();
console.log('cards:', JSON.stringify(cards));
await shot('v52-board-lastaction');

// 범례가 지도 안이 아니라 바깥 아래인지
const legendBox = await p.locator('.bd-legend').boundingBox();
const mapBox = await p.locator('.bd-map').boundingBox();
console.log('legend', JSON.stringify(legendBox), 'map', JSON.stringify(mapBox));
console.log('legend below map:', legendBox && mapBox ? legendBox.y >= mapBox.y + mapBox.height - 1 : 'n/a');

// 시장 탭 — 사기 / 팔기
await p.locator('.bact.act-trade').click();
await wait(500);
await p.locator('.tabs button').nth(1).click();
await wait(400);
await shot('v52-market-buy');
await p.locator('.market-grid.buy .mg-row').first().locator('.stp button').last().click();
await wait(250);
await p.locator('.seg.market-seg button').nth(1).click();
await wait(300);
await shot('v52-market-sell');
await p.locator('.market-grid.sell .mg-row').first().locator('.stp button').last().click();
await wait(250);
await shot('v52-market-sell-picked');
// 사기로 다시 전환하면 팔기 수량이 0인지
await p.locator('.seg.market-seg button').nth(0).click();
await wait(250);
const buyVals = await p.locator('.market-grid .stp b').allInnerTexts();
console.log('buy steppers after switching back:', buyVals);
await shot('v52-market-buy-again');
await p.keyboard.press('Escape');
await wait(300);

// 발전 시트 — Lv.5 보상 표시
await p.locator('.bact.act-dev').click();
await wait(400);
await shot('v52-dev');
await p.keyboard.press('Escape');
await wait(300);

console.log('errors', errors.length, errors.slice(0, 4));
await browser.close();
server.close();
