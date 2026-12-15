/**
 * v8.1 핵심 화면 캡처 — 라이브(v81-live)에서 확인한 항목을 한 장씩 남긴다.
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v81-shots.mjs
 */
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.WD_URL ?? 'http://127.0.0.1:4195/';
const OUT = process.env.OUT ?? 'screens/v81-live/key';
fs.mkdirSync(OUT, { recursive: true });
const DE = JSON.parse(fs.readFileSync('scripts/tmp-v81-de.json', 'utf8'));
const ZA = JSON.parse(fs.readFileSync('scripts/tmp-v81-za.json', 'utf8'));
const AIDOPEN = JSON.parse(fs.readFileSync('scripts/tmp-v81-aidopen.json', 'utf8'));
const LAST = JSON.parse(fs.readFileSync('scripts/tmp-v81-last.json', 'utf8'));

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const errors = [];
const ctx = await browser.newContext({
  viewport: { width: 360, height: 700 },
  deviceScaleFactor: 2,
  locale: 'ko-KR',
  hasTouch: true,
  serviceWorkers: 'block',
});
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 140)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 140)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const load = async (state) => {
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
  }, state);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(500);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(1200);
  }
  // 입찰 공고·속보 같은 확인 팝업을 닫고 화면을 받는다
  for (let i = 0; i < 4 && (await p.locator('.overlay').count()); i += 1) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
  }
};

/* 1) 독일 Lv.2 — 이번/다음 라운드 유지비 */
await load(DE);
await p.locator('.bd-stars').click();
await wait(500);
const row = p.locator('.sb-row', { hasText: '이번 라운드 유지비' }).first();
await row.scrollIntoViewIfNeeded();
await wait(300);
await row.screenshot({ path: `${OUT}/01-de-upkeep-row.png` });
await p.screenshot({ path: `${OUT}/02-de-star-sheet.png` });
await p.keyboard.press('Escape');
await wait(300);

/* 2) 남아공 Lv.3 경제 성장형 + ⚡/🔬 선택 */
await load(ZA);
await p.locator('.ord-dev').count().catch(() => 0);
await p.locator('.brs-dev').click();
await wait(500);
await p.locator('.seg button', { hasText: '기술 +1' }).first().click();
await wait(300);
await p.screenshot({ path: `${OUT}/03-za-branch-pick.png` });
const card = p.locator('.branch-pick').first();
if (await card.count()) await card.screenshot({ path: `${OUT}/04-za-branch-cards.png` });
await p.keyboard.press('Escape');
await wait(300);

/* 3) 원조 요청 — 상대 보유량 */
await load(AIDOPEN);
await p.locator('.bact.act-aid').click({ timeout: 5000 }).catch(() => {});
await wait(500);
const reqBtn = p.locator('.aid-seg button', { hasText: '원조 요청' }).first();
if (await reqBtn.count()) await reqBtn.click();
await wait(400);
const board = p.locator('.aid-board').first();
if (await board.count()) await board.screenshot({ path: `${OUT}/05-aid-request-board.png` });
await p.screenshot({ path: `${OUT}/06-aid-request.png` });
await p.keyboard.press('Escape');
await wait(300);

/* 4) 결과 — 미달성 */
await load(LAST);
await p.locator('.bt-pass').click({ timeout: 5000 }).catch(() => {});
await wait(600);
for (let i = 0; i < 6 && !(await p.locator('.result').count()); i += 1) {
  await p.keyboard.press('Escape').catch(() => {});
  await p.locator('.overlay .btn-primary').last().click({ timeout: 3000 }).catch(() => {});
  await wait(600);
}
await wait(2800);
await p.screenshot({ path: `${OUT}/07-result.png`, fullPage: true });
const goalBlock = p.locator('.goal-reveal').first();
if (await goalBlock.count()) await goalBlock.screenshot({ path: `${OUT}/08-result-goal-reveal.png` });

await browser.close();
console.log('캡처 완료:', OUT);
console.log(errors.length ? `콘솔 오류 ${errors.length}건: ${[...new Set(errors)].slice(0, 5).join(' / ')}` : '콘솔 오류 0건 ✔');
