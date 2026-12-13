import { chromium } from 'playwright-core';
const URL = 'https://world-diplomacy.vercel.app';
const FONT = `@font-face{font-family:'EmojiMono';src:url('https://world-diplomacy.vercel.app/../emoji-mono.woff2') format('woff2');}`;

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('crash', () => errors.push('PAGE CRASHED'));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push('console: ' + m.text()); });

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
await page.waitForTimeout(800);
console.log('title:', await page.title());
await page.screenshot({ path: 'screens/live-01-home.png' });

console.log('step: start');
await page.getByRole('button', { name: /로 시작$/ }).click();
await page.waitForTimeout(500);
console.log('step: goal');
await page.locator('.goal-card').first().click();
await page.waitForTimeout(600);

const settle = async () => {
  for (let i = 0; i < 5; i += 1) {
    let acted = false;
    const prop = page.locator('[role="dialog"][aria-label="외교 제안"]');
    if (await prop.count()) {
      const reject = page.getByRole('button', { name: '거절' });
      if (await reject.count()) { await reject.first().click().catch(() => {}); acted = true; }
    }
    const freeVote = page.getByRole('button', { name: /자유무역/ });
    if (await freeVote.count()) {
      await freeVote.first().click().catch(() => {});
      acted = true;
      await page.waitForTimeout(400);
      const out = page.getByRole('button', { name: '회담장 나가기' });
      if (await out.count()) { await out.click().catch(() => {}); }
    }
    const approve = page.getByRole('button', { name: /찬성/ });
    if (await approve.count()) { await approve.first().click().catch(() => {}); acted = true; }
    const startBtn = page.getByRole('button', { name: '시작하기' });
    if (await startBtn.count()) { await startBtn.first().click().catch(() => {}); acted = true; }
    const goalCard = page.locator('.goal-card').first();
    if (await goalCard.count()) { await goalCard.click().catch(() => {}); acted = true; }
    await page.waitForTimeout(350);
    if (!acted) return;
  }
};

console.log('step: settle1');
await settle();
console.log('step: loop');

const log = [];
for (let round = 1; round <= 14; round += 1) {
  if (await page.locator('.result').count()) break;
  await settle();
  const apText = await page.locator('.ap').innerText().catch(() => '');
  log.push(`R${round} ap=${apText.replace(/\s+/g, ' ')}`);

  const investBtn = page.locator('.action-bar .btn').first();
  if (await investBtn.isEnabled().catch(() => false)) {
    await investBtn.click().catch(() => {});
    await page.waitForTimeout(300);
    const opt = page.locator('.sheet .option').first();
    if (await opt.isEnabled().catch(() => false)) { await opt.click().catch(() => {}); await page.waitForTimeout(300); }
    await page.locator('.sheet .icon-btn').first().click().catch(() => {});
    await page.waitForTimeout(200);
  }

  const dipBtn = page.locator('.action-bar .btn-primary');
  if (await dipBtn.isEnabled().catch(() => false)) {
    await dipBtn.click().catch(() => {});
    await page.waitForTimeout(300);
    const pick = page.locator('.pick').first();
    if (await pick.count()) {
      await pick.click().catch(() => {});
      await page.waitForTimeout(300);
      const trade = page.locator('.option', { hasText: '무역 협상' });
      if (await trade.count()) {
        await trade.click().catch(() => {});
        await page.waitForTimeout(300);
        const send = page.getByRole('button', { name: '제안 보내기' });
        if (await send.isEnabled().catch(() => false)) {
          await send.click().catch(() => {});
          await page.waitForTimeout(400);
          log.push(`R${round} trade`);
        } else {
          await page.locator('.sheet .btn-ghost').first().click().catch(() => {});
          await page.waitForTimeout(200);
        }
      }
      const close = page.locator('.sheet .icon-btn').first();
      if (await close.count()) { await close.click().catch(() => {}); await page.waitForTimeout(150); }
    }
  }

  await settle();
  const end = page.locator('.action-bar .btn-end');
  if (await end.isEnabled().catch(() => false)) {
    await end.click().catch(() => {});
    await page.waitForTimeout(650);
  }
}

await page.waitForTimeout(700);
await settle();
console.log('result screen:', hasResult);
if (hasResult) {
  const text = await page.locator('.result').innerText();
  console.log(text.split('\n').slice(0, 14).join(' | '));
  await page.screenshot({ path: 'screens/live-04-result.png' });
}
console.log('log:', log.join(' / '));
console.log('errors:', errors.length ? errors.slice(0, 5).join(' || ') : 'none');
await browser.close();
