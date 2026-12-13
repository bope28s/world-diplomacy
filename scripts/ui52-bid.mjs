import fs from 'node:fs';
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? null;
const PREFIX = process.env.SHOT_PREFIX ?? 'v52';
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
fs.mkdirSync(`screens/${PREFIX}`, { recursive: true });

await p.goto(URL ?? 'http://127.0.0.1:4181/', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(400);
await p.locator('.home-cta .btn-primary').click();
await wait(500);
await p.locator('.goal-card').first().click();
await wait(2400);

let shown = false;
for (let i = 0; i < 60; i += 1) {
  if (await p.locator('.bid-win').count()) {
    await wait(400);
    await p.screenshot({ path: `screens/${PREFIX}/v52-bid-result.png` });
    await p.locator('.overlay .modal').last().screenshot({ path: `screens/${PREFIX}/v52-bid-modal-only.png` });
    console.log('bid result modal shown at iteration', i);
    console.log('modal text:', JSON.stringify(await p.locator('.overlay .modal').last().innerText().catch(() => '')));
    console.log('em styles:', JSON.stringify(await p.locator('.bid-result-list .bid-row em').first().evaluate((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { ws: cs.whiteSpace, w: cs.width, disp: cs.display, h: r.height, text: el.textContent };
    }).catch((e) => String(e))));
    shown = true;
    await p.locator('.overlay .btn-primary').last().click();
    await wait(500);
    console.log('modal closed:', (await p.locator('.bid-win').count()) === 0);
    await p.screenshot({ path: `screens/${PREFIX}/v52-after-bid-modal.png` });
    break;
  }
  const s = await state();
  if (!s || s.phase === 'finished') break;
  // 내 차례면 패스로 라운드를 넘긴다
  const isMine = await p.locator('.bd-turn.is-mine').count();
  if (isMine) {
    await p.locator('.bt-pass').click().catch(() => {});
  }
  await wait(700);
}
console.log('errors', errors.length, errors.slice(0, 4));
if (!shown) console.log('NO MODAL — check bids happened');
await browser.close();
