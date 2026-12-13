import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4179;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const errors = [];
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
const wait = (ms) => p.waitForTimeout(ms);

await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(500);
await p.locator('.home-cta .btn-primary').click();
await wait(600);
await p.locator('.goal-card').first().click();
await wait(2200);

// 자원 칸 → 내 나라 전황 시트
await p.locator('.bd-res .brs').first().click();
await wait(400);
const mySheet = await p.locator('.sheet-head h3').first().innerText();
const econStat = await p.locator('.cs-stat.is-econ').innerText().catch(() => 'none');
await p.screenshot({ path: 'screens/v51/v51-my-country.png' });
await p.keyboard.press('Escape');
await wait(300);
console.log('my country sheet:', mySheet.replace(/\n/g, ' | '), '| econ:', econStat.replace(/\n/g, ' '));

// Lv 칸 → 발전 시트
await p.locator('.bd-res .brs-dev').click();
await wait(400);
console.log('dev sheet from Lv:', (await p.locator('h3').first().innerText()).replace(/\n/g, ' '));
await p.screenshot({ path: 'screens/v51/v51-dev-from-lv.png' });
await p.keyboard.press('Escape');
await wait(300);

// 별 시트 — 경제력 행
await p.locator('.bd-stars').click();
await wait(400);
const sbRows = await p.locator('.sb-row').count();
console.log('star sheet rows:', sbRows, '| econ row:', (await p.locator('.sb-row').nth(4).innerText()).replace(/\n/g, ' '));
await p.screenshot({ path: 'screens/v51/v51-star.png' });
await p.keyboard.press('Escape');
await wait(300);

// 나라 카드 → 전황 시트 → 무역 시트
await p.locator('.bd-rank .bc').nth(1).click();
await wait(400);
const sheetTitle = await p.locator('.sheet-head h3').first().innerText();
await p.locator('.sheet .btn-primary', { hasText: '무역' }).click();
await wait(400);
const tradeTitle = await p.locator('.sheet-head h3').first().innerText();
const target = await p.locator('.sheet .seg button.is-on, .sheet .who b').first().innerText().catch(() => 'n/a');
console.log('country sheet:', sheetTitle.replace(/\n/g, ' | '));
console.log('trade sheet:', tradeTitle.replace(/\n/g, ' | '), '| target:', target);
await p.keyboard.press('Escape');
await wait(300);

// 속보 모달
await p.locator('.bd-news').click();
await wait(400);
console.log('news modal:', (await p.locator('.sheet-head h3').first().innerText()).replace(/\n/g, ' '), 'rows:', await p.locator('.news-row').count());
await p.keyboard.press('Escape');
await wait(300);

// 별 시트
await p.locator('.bd-stars').click();
await wait(400);
console.log('star sheet:', (await p.locator('.sheet-head h3').first().innerText()).replace(/\n/g, ' '));
await p.keyboard.press('Escape');
await wait(300);

// 입찰 타일은 R1에 비활성 (예고만) — 활성 여부 확인
console.log('bid tile disabled:', await p.locator('.bact.act-contract').isDisabled());

// 동맹 시트
await p.locator('.bact.act-ally').click();
await wait(400);
console.log('alliance sheet:', (await p.locator('.sheet-head h3').first().innerText()).replace(/\n/g, ' '));
await p.keyboard.press('Escape');
await wait(300);

// 발전 실행 → 다음 라운드 진행 확인
await p.locator('.bact.act-dev').click();
await wait(400);
await p.locator('.btn-primary', { hasText: '발전하기' }).click();
await wait(1500);
const st = await p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v6') ?? '{}'));
console.log('after dev:', { round: st.round, dev: st.players?.find((x) => x.id === st.myId)?.dev, turnIndex: st.turnIndex });

// 배너 큐 동작: 1.5초 후 사라지는지
const hasBanner = await p.locator('.v51-banner').count();
await wait(1800);
const stillBanner = await p.locator('.v51-banner').count();
console.log('banner shown:', hasBanner, '→ after 1.8s:', stillBanner);

console.log('오류', errors.length, errors.slice(0, 5));
await browser.close();
server.close();
