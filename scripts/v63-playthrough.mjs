/**
 * v6.3 라이브 실플레이 — 10라운드 완주 확인
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/v63-playthrough.mjs
 */
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const base = process.env.WD_URL ?? 'http://127.0.0.1:4193/';
const OUT = process.env.WD_OUT ?? 'screens/v63-live';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];

const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({
  viewport: { width: 360, height: 700 },
  deviceScaleFactor: 2,
  locale: 'ko-KR',
  serviceWorkers: 'block',
});
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 140)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 140)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(600);

const stateOf = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });

await p.locator('.country-card', { hasText: '한국' }).first().click();
await wait(200);
await p.locator('.home-cta .btn-primary').click();
await wait(900);

let acts = 0;
let shots = 0;
for (let i = 0; i < 400; i += 1) {
  const st = await stateOf();
  if (!st) break;
  if (st.phase === 'goal' && (await p.locator('.goal-card').count())) {
    await p.locator('.goal-card').first().click().catch(() => {});
    await wait(350);
    continue;
  }
  if (st.pendingDeal && st.pendingDeal.toId === st.myId) {
    await p.locator('.overlay .btn-quiet', { hasText: '거절' }).first().click().catch(() => {});
    await wait(350);
    continue;
  }
  // 입찰 공고·결과 같은 안내 모달은 닫고 진행
  if (await p.locator('.overlay').count()) {
    const later = p.locator('.overlay .btn-ghost', { hasText: '나중에' });
    const okBtn = p.locator('.overlay .btn-primary', { hasText: '확인' });
    if (await later.count()) await later.first().click({ timeout: 2000 }).catch(() => {});
    else if (await okBtn.count()) await okBtn.first().click({ timeout: 2000 }).catch(() => {});
    else await p.keyboard.press('Escape').catch(() => {});
    await wait(300);
    if ((await p.locator('.overlay').count()) === 0) continue;
  }
  if (st.phase === 'play' && st.activeId === st.myId && !st.pendingDeal) {
    console.log('act', acts, 'R', st.round, 'turn', st.turnIndex);
    // 간단한 행동: 발전 가능하면 발전, 아니면 패스
    const dev = p.locator('.bd-actions .bact', { hasText: '발전' });
    const canDev = (await dev.count()) > 0 && (await dev.first().isEnabled());
    if (canDev) {
      await dev.first().click({ timeout: 3000 }).catch(() => {});
      await wait(250);
      const go = p.locator('.overlay .modal .btn-primary', { hasText: '발전하기' });
      if (await go.count()) await go.first().click({ timeout: 3000 }).catch(() => {});
      acts += 1;
    } else {
      await p.locator('.bd-turn .bt-pass').click({ timeout: 3000 }).catch(() => {});
      acts += 1;
    }
    await wait(250);
    continue;
  }
  await wait(220);
  if (await p.locator('.result').count()) break;
}

const result = await p.evaluate(() => {
  const el = document.querySelector('.result');
  return el ? el.innerText.replace(/\s+/g, ' ').slice(0, 200) : '';
});
const finalState = await stateOf();
console.log('행동', acts, '· 최종 화면', result ? '결과' : '미도달', result.slice(0, 80));
console.log('10라운드 완주', result.includes('10라운드 완주'));
console.log('콘솔 오류', errors.length, errors.slice(0, 4));
await p.screenshot({ path: `${OUT}/v63-play-final.png` });
await browser.close();
if (!result.includes('10라운드 완주') || errors.length) process.exitCode = 1;
