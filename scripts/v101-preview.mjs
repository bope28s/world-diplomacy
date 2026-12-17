/**
 * v10.1 배포 전 사용자 확인용 모바일(360×700) 시안 스크린샷.
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v101-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = 4201;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const OUT = path.resolve('screens/v101-preview');
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v101-states/${name}.json`, 'utf8'));

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const page = await ctx.newPage();
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });

const tidy = async () => {
  for (let i = 0; i < 4; i += 1) {
    if (await page.locator('.brief-card').count()) {
      await page.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await page.waitForTimeout(250);
      continue;
    }
    if (await page.locator('.overlay').count()) {
      const rej = page.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
      if (await rej.count()) { await rej.first().click().catch(() => {}); await page.waitForTimeout(250); continue; }
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(200);
      continue;
    }
    break;
  }
};
const loadState = async (st) => {
  await page.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
  }, st);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(450);
  const resume = page.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await page.waitForTimeout(800);
  await tidy();
  await page.waitForTimeout(450);
  await tidy();
};

/* ① 메인 보드 — R3(입찰 배너 강조 · 분기 건물 · 동맹·황금 항로 · 6버튼 2줄 · 자원바 2단) */
await loadState(ST('state-r3'));
await page.screenshot({ path: path.join(OUT, '01-main-board.png') });

/* ② 나라/건물 클릭 확대 팝업 — 상대국 이름표 클릭 */
await page.locator('.mnode:not(.is-me) .mn-card').first().click();
await page.waitForTimeout(420);
await page.screenshot({ path: path.join(OUT, '02-popup.png') });
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(200);

/* ③ [국가무역 | 국제시장] 새 1종 시장 UI */
await page.evaluate(() => document.querySelector('.worldmap-stage')?.click());
await page.waitForTimeout(250);
await page.locator('.v10-dock .act-trade').click();
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(OUT, '03-trade-tabs.png') });
await page.locator('.tabs.v101-tabs button', { hasText: '국제시장' }).click();
await page.waitForTimeout(400);
await page.locator('.v101-mres-btn', { hasText: '에너지' }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(OUT, '04-market.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);

/* 참고 ④ R5 세계 정세 배너 */
await loadState(ST('state-r5'));
await page.screenshot({ path: path.join(OUT, '05-r5-event-banner.png') });

/* 참고 ⑤ R10 자원바(+0 · −유지비 · 주의/부족)와 유지비 경고 */
{
  const st10 = ST('state-mid');
  st10.round = 10;
  st10.event = null;
  st10.contract = { ...st10.contract, resolved: true, round: 9, submitted: [], bids: {} };
  await loadState(st10);
  await page.screenshot({ path: path.join(OUT, '06-r10-resbar.png') });
}

console.log('preview screenshots →', OUT, fs.readdirSync(OUT).join(', '));
await browser.close();
server.close();
