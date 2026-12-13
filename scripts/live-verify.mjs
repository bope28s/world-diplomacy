/**
 * 라이브 검증 — 모바일 세로로 10라운드(또는 ⭐20 조기 종료) 완주
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = 'screens/live';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 140)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 140)}`);
});

const state = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v4');
    return raw ? JSON.parse(raw) : null;
  });
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const closeSheet = async () => {
  const open = await p.locator('.overlay').count();
  if (open) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
  }
};

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(700);
await shot('live-00-home');

await p.locator('.home-cta .btn-primary').click();
await wait(600);
await p.locator('.goal-card').first().click();
await wait(2400);
await shot('live-01-start');

let lastRound = 0;
const roundsSeen = [];
let guard = 0;
while (guard < 90) {
  guard += 1;
  if (await p.locator('.result').count()) break;
  const s = await state();
  if (!s) {
    await wait(250);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.phase === 'goal') {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      await wait(500);
    }
    continue;
  }
  if (s.round !== lastRound) {
    lastRound = s.round;
    roundsSeen.push(s.round);
    if (s.round >= 3 && s.round <= 9 && !roundsSeen.includes(-s.round)) {
      roundsSeen.push(-s.round);
      await shot(`live-round-${s.round}`);
    }
  }
  if (s.activeId !== s.myId) {
    await wait(150);
    continue;
  }
  const me = s.players.find((x) => x.id === s.myId);
  const gap = Math.max(0, 3 - me.res.food);
  const marketBtn = p.locator('.bact', { hasText: '시장' }).first();
  const devBtn = p.locator('.bact', { hasText: '발전' }).first();
  const contractBtn = p.locator('.bact', { hasText: '계약' }).first();
  let acted = false;

  if (gap > 0 && me.res.money >= 7 && !(await marketBtn.isDisabled())) {
    await marketBtn.click();
    await wait(400);
    const buy = p.locator('.sheet-cta .btn-primary');
    if ((await buy.count()) && (await buy.isEnabled())) {
      await buy.click();
      acted = true;
    } else {
      await closeSheet();
    }
  }
  if (!acted && !(await devBtn.isDisabled())) {
    await devBtn.click();
    await wait(400);
    const go = p.locator('.sheet-cta .btn-primary');
    if ((await go.count()) && (await go.isEnabled())) {
      await go.click();
      acted = true;
    } else {
      await closeSheet();
    }
  }
  if (!acted && !(await contractBtn.isDisabled())) {
    const c = s.contract;
    const stock = me.res[c.resource] + (c.bids[s.myId] ?? 0);
    const lead = Object.entries(c.bids).sort((a, b) => b[1] - a[1])[0];
    const leading = lead && lead[0] === s.myId;
    if (stock >= c.minBid && !leading) {
      await contractBtn.click();
      await wait(400);
      const bid = p.locator('.sheet-cta .btn-primary');
      if ((await bid.count()) && (await bid.isEnabled())) {
        await bid.click();
        acted = true;
      } else {
        await closeSheet();
      }
    }
  }
  if (!acted && (await p.locator('.bt-offer').count())) {
    await p.locator('.bt-offer').first().click();
    await wait(400);
    const accept = p.locator('.inbox-card .btn-primary').first();
    if ((await accept.count()) && (await accept.isEnabled())) {
      await accept.click();
      acted = true;
    } else {
      await closeSheet();
    }
  }
  if (!acted && (await p.locator('.bt-pass').count())) {
    await p.locator('.bt-pass').click();
    acted = true;
  }
  if (!acted) await closeSheet();
  await wait(450);
  if (await p.locator('.overlay').count()) await closeSheet();
  if (guard % 10 === 0) {
    const st = await state();
    console.log('…', guard, 'R', st?.round, 'turn', st?.turnIndex, 'active', st?.activeId === st?.myId, 'overlay', await p.locator('.overlay').count());
    await shot(`live-debug-${guard}`);
  }
}
await wait(600);
const final = await state();
const resultVisible = (await p.locator('.result').count()) > 0;
const resultText = resultVisible ? await p.locator('.result').innerText() : '';
if (resultVisible) {
  await shot('live-90-result-top');
  await p.locator('.result').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await wait(300);
  await shot('live-91-result-bottom');
}

console.log('\n=== 라이브 완주 결과 ===');
console.log('결과 화면', resultVisible);
console.log(resultText.split('\n').slice(0, 14).join(' | '));
console.log('스크린샷 라운드', roundsSeen.filter((r) => r > 0).join(','));
console.log('오류', errors.length ? errors : '없음');
await b.close();
if (!resultVisible || errors.length) process.exitCode = 1;
