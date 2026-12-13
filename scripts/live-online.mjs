/** 온라인 2기기 동기화 검증 (순차 턴) */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = 'screens/live';
const errors = [];
const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const newPage = async () => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 120)}`));
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  return p;
};
const goOnline = async (p) => {
  await p.locator('.mode-card').nth(3).click();
  await p.waitForTimeout(700);
  await p.getByRole('button', { name: /온라인 대전 시작/ }).click();
  await p.waitForTimeout(1200);
};
const closeBrief = async (p) => {
  const s = p.locator('.overlay').getByRole('button', { name: '시작하기' });
  if (await s.count()) {
    await s.first().click().catch(() => {});
    await p.waitForTimeout(400);
  }
};
const roundOf = (p) => p.locator('.gx-round b').innerText().catch(() => '?');

const A = await newPage();
await goOnline(A);
await A.getByRole('button', { name: /새 방 만들기/ }).click();
await A.waitForTimeout(1800);
const code = (await A.locator('.room-code-card b').innerText()).trim();
console.log('방 코드:', code);

const B = await newPage();
await goOnline(B);
await B.locator('.rival', { hasText: '미국' }).click();
await B.waitForTimeout(300);
await B.locator('.code-input').fill(code);
await B.locator('button', { hasText: '참가' }).last().click();
await B.waitForTimeout(2200);
console.log('참가자 A/B:', await A.locator('.pick').count(), await B.locator('.pick').count());
await A.screenshot({ path: `${OUT}/live-08-online-lobby.png` });

await A.getByRole('button', { name: /게임 시작/ }).click();
await A.waitForTimeout(2200);
await B.waitForTimeout(2600);
console.log('목표 화면 A/B:', await A.locator('.goal-card').count(), await B.locator('.goal-card').count());
await A.locator('.goal-card').first().click();
await A.waitForTimeout(900);
await B.locator('.goal-card').first().click().catch(() => {});
await B.waitForTimeout(1400);
console.log('A 목표 대기문구:', await A.locator('.goal-wait').count());
await closeBrief(A);
await closeBrief(B);
await A.waitForTimeout(600);

// A 입찰 → B 반영
await A.locator('.gact', { hasText: '입찰' }).click();
await A.waitForTimeout(500);
await A.locator('.sheet .btn-primary').first().click();
await A.waitForTimeout(900);
await A.locator('.sheet .icon-btn').first().click().catch(() => {});
await B.waitForTimeout(3200);
console.log('입찰 A:', (await A.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' '));
console.log('입찰 B:', (await B.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' '));
await A.screenshot({ path: `${OUT}/live-09-online-a.png` });
await B.screenshot({ path: `${OUT}/live-10-online-b.png` });

// A 턴 종료 → B 차례
await A.locator('.gact-end').click();
await A.waitForTimeout(2600);
console.log('A 종료 후 A 버튼:', (await A.locator('.gact-end').innerText()).replace(/\n/g, ' '));
console.log('A 종료 후 B 버튼:', (await B.locator('.gact-end').innerText()).replace(/\n/g, ' '));
console.log('B 배너:', (await B.locator('.ob-turn').innerText()).replace(/\n/g, ' '));
await B.screenshot({ path: `${OUT}/live-11-online-turn-b.png` });

// B 입찰 → A 반영, B 턴 종료 → 라운드 2
await B.locator('.gact', { hasText: '입찰' }).click();
await B.waitForTimeout(500);
await B.locator('.sheet .btn-primary').first().click();
await B.waitForTimeout(900);
await B.locator('.sheet .icon-btn').first().click().catch(() => {});
await A.waitForTimeout(3000);
console.log('B 입찰 후 B:', (await B.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' '));
console.log('B 입찰 후 A:', (await A.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' '));
await B.locator('.gact-end').click();
await B.waitForTimeout(3000);
await A.waitForTimeout(1500);
console.log('라운드 A/B:', await roundOf(A), await roundOf(B));
await closeBrief(A);
await closeBrief(B);
await A.waitForTimeout(500);
console.log('R2 라운드 A/B:', await roundOf(A), await roundOf(B));
await A.screenshot({ path: `${OUT}/live-12-online-r2-a.png` });
await B.screenshot({ path: `${OUT}/live-13-online-r2-b.png` });

console.log('errors:', errors.length ? errors.slice(0, 6) : 'none');
await b.close();
