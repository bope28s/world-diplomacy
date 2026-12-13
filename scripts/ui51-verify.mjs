/**
 * v5.1 UI 시안 캡처 — 390×844 모바일. 간소화 보드 / 국가 시트 / 타국 행동 배너.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4175);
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

const W = Number(process.env.W ?? 390);
const H = Number(process.env.H ?? 844);
const TAG = process.env.TAG ?? '';
const OUT = 'screens/v51';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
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
  const raw = localStorage.getItem('wd.game.v6');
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

// 새 게임 → 비밀 목표 → 보드
await p.locator('.home-cta .btn-primary').click();
await wait(700);
await p.locator('.goal-card').first().click();
await wait(2400);
await shot(`ui-draft${TAG}`);

// 국가 전황 시트 (4개국 스트립에서 두 번째 나라)
await p.locator('.bd-rank .bc').nth(1).click();
await wait(500);
await shot(`ui-draft-country${TAG}`);
await closeSheet();

// 배너: 한 턴 진행 직후 타국 행동이 뜨는 순간을 잡는다
let got = false;
for (let i = 0; i < 16 && !got; i += 1) {
  const pass = p.locator('.bt-pass');
  const dev = p.locator('.bact.act-dev:not([disabled])');
  if (await pass.count()) await pass.click();
  else if (await dev.count()) {
    await dev.click();
    await wait(200);
    const go = p.locator('.btn-primary', { hasText: '발전하기' });
    if (await go.count()) await go.click().catch(() => {});
  } else {
    await wait(400);
    continue;
  }
  await wait(180);
  if (await p.locator('.v51-banner').count()) {
    await shot(`ui-draft-banner${TAG}`);
    got = true;
  }
  await wait(300);
  await closeSheet();
}
const s = await state();
console.log('banner captured:', got, 'round:', s?.round, 'turn:', s?.turnIndex);

// 입찰 라운드(3R)까지 진행해 예고 배너 확인
for (let i = 0; i < 24; i += 1) {
  const st = await state();
  if (!st || st.phase !== 'play') break;
  if (st.round >= 3) break;
  const pass = p.locator('.bt-pass');
  if (await pass.count()) await pass.click();
  await wait(500);
  await closeSheet();
}
await shot(`ui-draft-r3${TAG}`);
console.log('round now:', (await state())?.round);

console.log('오류', errors.length, errors.slice(0, 6));
await browser.close();
server.close();
