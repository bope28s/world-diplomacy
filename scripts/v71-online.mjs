/**
 * v7.1 온라인 검증 — 방 생성 → 참가 → 비밀임무 선택 → 게임 시작 → 무동작 10초 동안
 * `diplomacy_rooms.version`이 증가하지 않는지(2초 폴링 무한 쓰기 제거) → 새로고침 후 자동 복귀.
 *
 *   WD_URL=http://127.0.0.1:4173/ npx node scripts/v71-online.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4173/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? 'screens/v71';
const errors = [];

const row = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const j = await r.json();
  return Array.isArray(j) ? j[0] : { error: j };
};

const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const mk = async (label) => {
  const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message.slice(0, 120)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console: ${m.text().slice(0, 120)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await p.reload({ waitUntil: 'networkidle' });
  return p;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const A = await mk('A');
await A.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await A.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
await A.locator('.btn-primary', { hasText: '새 방 만들기' }).first().click();
await A.waitForSelector('.room-code-card b', { timeout: 25000 });
const code = (await A.locator('.room-code-card b').first().textContent())?.trim();
console.log('[room]', code);
await A.screenshot({ path: `${OUT}/20-online-lobby-a.png` });

const B = await mk('B');
await B.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await B.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
// B는 다른 나라를 고른다
await B.locator('.rival', { hasText: '미국' }).first().click();
await B.locator('.code-input').fill(code);
await B.locator('.btn-ghost', { hasText: '참가' }).first().click();
await B.waitForSelector('.room-code-card b', { timeout: 20000 });
// 방장 화면이 2자리를 볼 때까지 기다린다(2초 폴링·실시간 반영)
for (let i = 0; i < 12; i += 1) {
  if ((await A.locator('.pick').count()) >= 2) break;
  await wait(700);
}
console.log('[lobby] A seats:', await A.locator('.pick').count(), '· B seats:', await B.locator('.pick').count());

/* 방장이 시작 */
await A.locator('.btn-primary', { hasText: '게임 시작' }).first().click();
await wait(2500);
const missionA = await A.locator('.overlay[aria-label="비밀임무 선택"]').count();
const missionB = await B.locator('.overlay[aria-label="비밀임무 선택"]').count();
console.log('[mission] A', missionA, '· B', missionB);
await A.screenshot({ path: `${OUT}/21-online-mission-a.png` });
await B.screenshot({ path: `${OUT}/22-online-mission-b.png` });

if (missionA) await A.locator('.mission-card').first().click();
if (missionB) await B.locator('.mission-card').nth(1).click();
await wait(2500);
const boardA = await A.locator('.bd').count();
const boardB = await B.locator('.bd').count();
console.log('[board] A', boardA, '· B', boardB);

/* ── 핵심: 무동작 10초 동안 version이 그대로인지 ── */
const v0 = await row(code);
await wait(2500);
const v1 = await row(code);
await wait(2500);
const v2 = await row(code);
await wait(2500);
const v3 = await row(code);
await wait(2500);
const v4 = await row(code);
console.log('[idle-version]', [v0.version, v1.version, v2.version, v3.version, v4.version].join(' → '), 'status', v4.status);
const idleStable = v0.version === v4.version;
console.log('[idle-stable]', idleStable ? 'OK — 무동작 중 DB 쓰기 없음' : `!! ${v4.version - v0.version}회 증가`);

/* ── 새로고침 후 자동 복귀(localStorage) ── */
await B.reload({ waitUntil: 'networkidle' });
await wait(2500);
const back = await B.evaluate(() => ({
  marker: !!localStorage.getItem('wd.online'),
  session: !!sessionStorage.getItem('wd.online'),
  roomCode: document.querySelector('.bt-room')?.textContent?.trim() ?? document.querySelector('.room-code-card b')?.textContent?.trim() ?? '',
  board: !!document.querySelector('.bd'),
  title: document.querySelector('h1')?.textContent?.trim(),
}));
console.log('[resume-after-reload]', JSON.stringify(back));
await B.screenshot({ path: `${OUT}/23-online-resume-b.png` });

/* ── 새 탭에서도 복귀(같은 context) ── */
const B2 = await B.context().newPage();
await B2.goto(URL, { waitUntil: 'networkidle' });
await wait(2500);
const back2 = await B2.evaluate(() => ({
  marker: !!localStorage.getItem('wd.online'),
  board: !!document.querySelector('.bd'),
  title: document.querySelector('h1')?.textContent?.trim(),
}));
console.log('[resume-new-tab]', JSON.stringify(back2));

console.log('[console-errors]', errors.length ? JSON.stringify([...new Set(errors)], null, 1) : '0건');
await b.close();
