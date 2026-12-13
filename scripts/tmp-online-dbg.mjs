import { chromium } from 'playwright-core';
const URL = 'https://world-diplomacy.vercel.app/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const room = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=*`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const j = await r.json();
  return j?.[0];
};
const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const mk = async () => {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
  const p = await c.newPage();
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  await p.locator('.mode-card').nth(3).click();
  await p.waitForTimeout(500);
  await p.getByRole('button', { name: /온라인 대전 시작/ }).click();
  await p.waitForTimeout(1200);
  return p;
};
const A = await mk();
await A.getByRole('button', { name: /새 방 만들기/ }).click();
await A.waitForTimeout(1800);
const code = (await A.locator('.room-code-card b').innerText()).trim();
const B = await mk();
await B.locator('.rival', { hasText: '미국' }).click();
await B.locator('.code-input').fill(code);
await B.locator('button', { hasText: '참가' }).last().click();
await B.waitForTimeout(2200);
await A.getByRole('button', { name: /게임 시작/ }).click();
await A.waitForTimeout(2600);
await B.waitForTimeout(2600);
console.log('A phase view', await A.locator('.goal-card').count(), await B.locator('.goal-card').count());
await A.locator('.goal-card').first().click();
await A.waitForTimeout(1200);
let r = await room(code);
console.log('after A pick:', r?.state?.game?.phase, r?.state?.game?.players?.map((p) => `${p.id}:${p.goal}`));
console.log('A wait visible', await A.locator('.goal-wait').count(), 'B cards', await B.locator('.goal-card').count());
await B.locator('.goal-card').first().click();
await B.waitForTimeout(1800);
r = await room(code);
console.log('after B pick:', r?.state?.game?.phase, r?.state?.game?.players?.map((p) => `${p.id}:${p.goal}`), 'active', r?.state?.game?.activeId);
await A.waitForTimeout(1500);
console.log('A wait', await A.locator('.goal-wait').count(), 'A goal cards', await A.locator('.goal-card').count());
const briefA = await A.locator('.overlay').getByRole('button', { name: '시작하기' }).count();
console.log('A briefing', briefA, 'A bid disabled', await A.locator('.gact', { hasText: '입찰' }).first().isDisabled().catch(() => 'n/a'));
await A.screenshot({ path: 'screens/live/dbg-a.png' });
await B.screenshot({ path: 'screens/live/dbg-b.png' });
await b.close();
