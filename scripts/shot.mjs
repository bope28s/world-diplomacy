import { chromium } from 'playwright-core';
const FONT = `@font-face{font-family:'EmojiMono';src:url('/emoji-mono.woff2') format('woff2');
    unicode-range: U+1F000-1FAFF, U+2600-27BF, U+2B00-2BFF, U+2190-21FF, U+FE0F, U+200D;}
  @font-face{font-family:'EmojiColor';src:url('/emoji.ttf') format('truetype');
    unicode-range: U+1F000-1FAFF, U+2600-27BF;}
  body, button, input, select { font-family:'Pretendard','Apple SD Gothic Neo','Noto Sans KR','Noto Sans CJK KR','Malgun Gothic','EmojiMono',system-ui,sans-serif !important; }
  .marker-flag, .hud-flag, .pflag, .dflag, .cc-flag { font-family:'EmojiColor','EmojiMono',sans-serif !important; }`;
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
await page.addStyleTag({ content: FONT });
await page.waitForTimeout(400);
await page.screenshot({ path: 'screens/01-home.png' });

await page.getByRole('button', { name: /로 시작$/ }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: 'screens/02-goal.png' });
await page.locator('.goal-card').first().click();
await page.waitForTimeout(700);
// 라운드 소개 닫기
const startBtn = page.getByRole('button', { name: '시작하기' });
if (await startBtn.count()) { await startBtn.click(); await page.waitForTimeout(500); }
await page.screenshot({ path: 'screens/03-play.png' });

await page.locator('.map-pill', { hasText: '외교 관계도' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: 'screens/04-board.png' });
await page.locator('.diplo .icon-btn').click();
await page.waitForTimeout(300);

await page.locator('.action-bar .btn-primary').click();
await page.waitForTimeout(400);
await page.locator('.pick').first().click();
await page.waitForTimeout(400);
await page.screenshot({ path: 'screens/05-country.png' });
await page.locator('.option', { hasText: '무역 협상' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: 'screens/06-trade.png' });
console.log('errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
