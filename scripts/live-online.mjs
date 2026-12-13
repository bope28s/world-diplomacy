/** 온라인 2기기 동기화 검증 */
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
  await p.locator('.mode-card', { hasText: '온라인 대전' }).click();
  await p.waitForTimeout(700);
  await p.getByRole('button', { name: /온라인 대전 시작/ }).click();
  await p.waitForTimeout(1200);
  if (!(await p.locator('.room-code-card, .code-input').count())) {
    console.log('온라인 진입 실패, 현재 화면:', (await p.locator('h1').innerText().catch(() => '?')).replace(/\n/g, ' '));
  }
};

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
if (await B.locator('.crisis-note').count()) console.log('B 오류:', await B.locator('.crisis-note').innerText());
await A.screenshot({ path: `${OUT}/live-08-online-lobby.png` });

await A.getByRole('button', { name: /게임 시작/ }).click();
await A.waitForTimeout(2200);
await B.waitForTimeout(2600);
const aGoal = await A.locator('.goal-card').count();
const bGoal = await B.locator('.goal-card').count();
console.log('목표 화면 A/B:', aGoal, bGoal);
if (aGoal) await A.locator('.goal-card').first().click();
await A.waitForTimeout(900);
if (bGoal) await B.locator('.goal-card').first().click();
await B.waitForTimeout(1200);
for (const p of [A, B]) {
  const s = p.locator('.overlay').getByRole('button', { name: '시작하기' });
  if (await s.count()) await s.first().click().catch(() => {});
  await p.waitForTimeout(400);
}

// A가 계약 입찰 → B 화면에 반영
await A.locator('.gact', { hasText: '입찰' }).click();
await A.waitForTimeout(500);
await A.locator('.sheet .btn-primary').first().click();
await A.waitForTimeout(1000);
await A.locator('.sheet .icon-btn').first().click().catch(() => {});
await B.waitForTimeout(3200);
const leadA = (await A.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' ');
const leadB = (await B.locator('.gx-contract .gc-lead').innerText().catch(() => '?')).replace(/\n/g, ' ');
console.log('입찰 표시 A:', leadA, '| B:', leadB);
const starsA = await A.locator('.gx-star .gs-num').innerText();
const starsB = await B.locator('.gx-star .gs-num').innerText();
console.log('별 표시 A/B:', starsA, starsB);
await A.screenshot({ path: `${OUT}/live-09-online-a.png` });
await B.screenshot({ path: `${OUT}/live-10-online-b.png` });

// A 턴 종료 → B에 '1/2 완료' 표시
await A.locator('.gact-end').click();
await A.waitForTimeout(2500);
const bannerB = await B.locator('.ob-turn').innerText().catch(() => '?');
console.log('B 배너:', bannerB.replace(/\n/g, ' '));
await B.screenshot({ path: `${OUT}/live-11-online-wait.png` });

console.log('errors:', errors.length ? errors.slice(0, 6) : 'none');
await b.close();
