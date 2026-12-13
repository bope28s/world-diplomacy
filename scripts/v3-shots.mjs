import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

import { existsSync } from 'node:fs';
const colorPath = ['dist/emoji-subset.ttf', 'public/emoji-subset.ttf', 'raw/emoji-subset.ttf'].find((f) => existsSync(f));
const FONT = colorPath
  ? `@font-face{font-family:'EmojiColor';src:url(data:font/ttf;base64,${readFileSync(colorPath).toString('base64')}) format('truetype');unicode-range:U+1F000-1FAFF,U+2600-27BF;}
     .marker-flag, .hud-flag, .pflag, .dflag, .cc-flag, .gcf, .gc-ico, .gs-ico { font-family:'EmojiColor',sans-serif !important; }`
  : '';
const URL = process.env.WD_URL ?? 'http://127.0.0.1:4173/';
const OUT = 'screens/v3';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});

const shot = async (name) => {
  if (FONT) await p.addStyleTag({ content: FONT });
  await p.waitForTimeout(320);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

const clearModals = async (tag) => {
  for (let i = 0; i < 6; i += 1) {
    if (!(await p.locator('.overlay').count())) return true;
    if (await p.locator('.result').count()) return true;
    const startBtn = p.locator('.overlay').getByRole('button', { name: '시작하기' });
    if (await startBtn.count()) {
      if (tag === 'r2') await shot('14-round2-briefing');
      await startBtn.first().click().catch(() => {});
      await p.waitForTimeout(450);
      continue;
    }
    const out = p.locator('.overlay').getByRole('button', { name: '회담장 나가기' });
    if (await out.count()) {
      await out.first().click().catch(() => {});
      await p.waitForTimeout(350);
      continue;
    }
    const free = p.locator('.overlay button.option', { hasText: '자유무역' });
    if (await free.count()) {
      await shot('16-summit');
      console.log('free html:', (await free.first().evaluate((e) => e.outerHTML.slice(0, 160))));
      let voted = false;
      for (let k = 0; k < 4 && !voted; k += 1) {
        await free.first().click({ timeout: 3000 }).catch(() => {});
        await p.waitForTimeout(600);
        const ph = await p.evaluate(() => {
          const s = localStorage.getItem('wd.game.v3');
          const g = s ? JSON.parse(s) : null;
          return g?.phase;
        });
        voted = ph !== 'summit';
      }
      const st = await p.evaluate(() => {
        const s = localStorage.getItem('wd.game.v3');
        const g = s ? JSON.parse(s) : null;
        return { round: g?.round, phase: g?.phase, votes: g?.summit?.votes, resolved: g?.summit?.resolved, done: g?.summitDone, active: g?.activeId, overlays: [...document.querySelectorAll('.overlay')].map((e) => e.getAttribute('aria-label')) };
      });
      console.log('summit voted:', voted, JSON.stringify(st));
      continue;
    }
    const reject = p.locator('.overlay').getByRole('button', { name: '거절' });
    if (await reject.count()) {
      if (tag === 'r2') await shot('17-proposal');
      await reject.first().click().catch(() => {});
      await p.waitForTimeout(400);
      continue;
    }
    const x = p.locator('.modal .icon-btn').first();
    if (await x.count()) {
      await x.click().catch(() => {});
      await p.waitForTimeout(300);
      continue;
    }
    return false;
  }
  return !(await p.locator('.overlay').count());
};

await p.goto(URL, { waitUntil: 'domcontentloaded' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(900);
await shot('01-home');

// 시작 → 비밀 목표
await p.getByRole('button', { name: /로 시작$/ }).click();
await p.waitForTimeout(700);
await shot('02-goal');
await p.locator('.goal-card').first().click();
await p.waitForTimeout(800);
await shot('03-briefing');
const startBtn = p.locator('.overlay').getByRole('button', { name: '시작하기' });
if (await startBtn.count()) await startBtn.first().click();
await p.waitForTimeout(700);
await shot('04-play');

// 계약 입찰
await clearModals('');
await p.locator('.gx-contract').click();
await p.waitForTimeout(600);
await shot('05-contract');
const bidBtn = p.locator('.sheet .btn-primary');
if (await bidBtn.count()) await bidBtn.first().click();
await p.waitForTimeout(700);
await shot('06-contract-bid');

// 별 내역
await clearModals('');
await p.locator('.gx-star').click();
await p.waitForTimeout(600);
await shot('07-stars');
await p.locator('.modal .icon-btn').first().click();
await p.waitForTimeout(300);

// 외교 → 국가
await clearModals('');
await p.locator('.gact', { hasText: '무역' }).click();
await p.waitForTimeout(500);
await shot('08-diplomacy');
await p.locator('.pick').first().click();
await p.waitForTimeout(600);
await shot('09-country');
await p.locator('.option', { hasText: '무역 협상' }).click();
await p.waitForTimeout(500);
await shot('10-trade');
const send = p.locator('.sheet .btn-primary');
if (await send.count()) await send.last().click();
await p.waitForTimeout(900);
await shot('11-after-trade');
await clearModals('');
await p.waitForTimeout(300);

// 투자/시장
await p.locator('.gact', { hasText: '투자' }).click();
await p.waitForTimeout(500);
await shot('12-invest');
await p.locator('.tabs button', { hasText: '시장 매매' }).click();
await p.waitForTimeout(400);
await shot('13-market');
await p.locator('.sheet .icon-btn').first().click();
await p.waitForTimeout(300);

// 10라운드 진행
for (let r = 1; r <= 12; r += 1) {
  await clearModals(r === 2 ? 'r2' : '');
  if (await p.locator('.result').count()) break;
  if (r === 3) await shot('15-round3-play');
  const end = p.locator('.gact-end');
  if (!(await end.count()) || (await end.isDisabled())) {
    await p.waitForTimeout(500);
    continue;
  }
  await end.click({ timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(900);
}

await p.waitForTimeout(900);
if (await p.locator('.result').count()) await shot('18-result');
else {
  await shot('18-not-finished');
  console.log('phase text:', await p.locator('.gx-round').innerText().catch(() => '?'));
  console.log('modals:', await p.locator('.modal h3').allInnerTexts().catch(() => []));
}

// 데스크톱/태블릿 한 장
const p2 = await ctx.newPage();
await p2.setViewportSize({ width: 820, height: 1100 });
await p2.goto(URL, { waitUntil: 'networkidle' });
await p2.waitForTimeout(900);
if (FONT) await p2.addStyleTag({ content: FONT });
await p2.screenshot({ path: `${OUT}/19-tablet-home.png` });

console.log('errors:', errors.length ? errors.slice(0, 10) : 'none');
await b.close();
