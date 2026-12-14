/**
 * v7.0 라이브 온라인 2기기 검증 — 순차 연출·동기화·새로고침 중복 방지.
 *
 *  1) 4자리 방 코드로 두 기기 입장 → 목표 선택 → 교차 턴
 *  2) 한 기기가 행동하면 두 기기의 라운드·현재 차례가 같아야 한다(AI 3개국 포함)
 *  3) 행동하지 않은 기기도 서버 확정 사건을 배너로 **하나씩** 재생한다(즉시 건너뛰지 않음)
 *  4) 새로고침·재접속 뒤 이미 본 사건은 다시 뜨지 않는다(sessionStorage 커서)
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/live-v70-online.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = process.env.WD_OUT ?? 'screens/live70';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const make = async () => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 140)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 140)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  return p;
};
const wait = (p, ms) => p.waitForTimeout(ms);
const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const goOnline = async (p, countryLabel = '한국') => {
  await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await wait(p, 500);
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 1300);
  await p.locator('.rival', { hasText: countryLabel }).first().click();
  await wait(p, 300);
};
const isMine = async (p) => (await p.locator('.bd-turn.is-mine').count()) > 0;
const roundOf = async (p) => (await p.locator('.bd-round b').innerText().catch(() => 'R?')).trim();
const activeOf = (p) =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v7');
    if (!raw) return null;
    const s = JSON.parse(raw);
    return { activeId: s.activeId, round: s.round, myId: s.myId, phase: s.phase };
  });

const A = await make();
await goOnline(A, '한국');
await A.getByRole('button', { name: /새 방 만들기/ }).click();
await wait(A, 1800);
const code = (await A.locator('.room-code-card b').innerText()).trim();
console.log('방 코드', code);

const B = await make();
await goOnline(B, '미국');
await B.locator('.code-input').fill(code);
await B.getByRole('button', { name: '참가', exact: true }).click();
await wait(B, 2000);

await A.getByRole('button', { name: /게임 시작/ }).click();
await wait(A, 2000);
await wait(B, 1200);
for (const p of [A, B]) {
  for (let k = 0; k < 20; k += 1) {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      await wait(p, 1000);
      break;
    }
    await wait(p, 350);
  }
}
// 목표 선택이 서버에 반영되면 phase가 play로 바뀐다 — 늦게 뜨는 기기를 한 번 더 눌러 준다
let started = false;
for (let k = 0; k < 30; k += 1) {
  const s = await activeOf(A);
  if (s?.phase === 'play') {
    started = true;
    break;
  }
  if (k === 10) {
    for (const q of [A, B]) {
      if (await q.locator('.goal-card').count()) {
        await q.locator('.goal-card').first().click().catch(() => {});
        await wait(q, 600);
      }
    }
  }
  await wait(A, 400);
}
console.log('게임 시작', started);
if (!started) errors.push('목표 선택 뒤 게임이 시작되지 않음');
await wait(A, 1200);
await shot(A, 'live70-90-online-start-a');
await shot(B, 'live70-91-online-start-b');

let turns = 0;
let played = 0;
let mismatch = 0;
let observerBanner = false;
let lastRound = '';
for (let i = 0; i < 30 && played < 12; i += 1) {
  const aMine = await isMine(A);
  const bMine = await isMine(B);
  if (aMine && bMine) {
    console.log('오류: 두 기기가 동시에 내 차례');
    mismatch += 1;
    break;
  }
  if (!aMine && !bMine) {
    await wait(A, 350);
    continue;
  }
  const p = aMine ? A : B;
  const other = aMine ? B : A;
  const name = aMine ? 'A' : 'B';
  // 관찰 기기에서 배너가 하나씩 뜨는지 지켜본다
  await other.evaluate(() => {
    window.__banners = 0;
    window.__obs = new MutationObserver(() => {
      if (document.querySelector('.event-flash')) window.__banners += 1;
    });
    window.__obs.observe(document.body, { childList: true, subtree: true });
  });
  let didDev = false;
  if (turns % 3 === 0) {
    const dev = p.locator('.bact', { hasText: '발전' }).first();
    if (!(await dev.isDisabled())) {
      await dev.click();
      await wait(p, 500);
      const go = p.locator('.sheet-cta .btn-primary');
      if ((await go.count()) && (await go.isEnabled())) {
        await go.click();
        didDev = true;
      }
    }
  }
  if (!didDev) await p.locator('.bt-pass').click();
  turns += 1;
  played += 1;
  console.log(`${name} ${didDev ? '발전' : '패스'} (${played})`);
  await wait(p, 800);
  // 두 기기의 상태가 같은지(라운드·현재 차례)
  let sa = null;
  let sb = null;
  for (let k = 0; k < 24; k += 1) {
    sa = await activeOf(A);
    sb = await activeOf(B);
    if (sa && sb && sa.round === sb.round && sa.activeId === sb.activeId) break;
    await wait(p, 300);
  }
  if (!sa || !sb || sa.round !== sb.round || sa.activeId !== sb.activeId) {
    mismatch += 1;
    console.log('오류: 상태 불일치', JSON.stringify(sa), JSON.stringify(sb));
  }
  const banners = await other.evaluate(() => {
    window.__obs?.disconnect();
    return window.__banners;
  });
  if (banners > 0) observerBanner = true;
  const ra = await roundOf(A);
  if (ra !== lastRound) {
    lastRound = ra;
    await shot(A, `live70-92-online-${ra}`);
  }
}

// 새로고침 뒤 이미 본 사건이 다시 뜨지 않는지 — 커서 확인
await wait(A, 900);
const beforeReload = await A.evaluate(() => document.querySelectorAll('.event-flash').length);
await A.reload({ waitUntil: 'networkidle' });
await wait(A, 1200);
const resume = A.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await wait(A, 1200);
}
let replay = 0;
for (let k = 0; k < 16; k += 1) {
  replay += await A.evaluate(() => document.querySelectorAll('.event-flash').length);
  await wait(A, 100);
}
await shot(A, 'live70-93-online-reload');

console.log('\n=== v7.0 온라인 결과 ===');
console.log('방', code, '· 행동', played, '· 상태 불일치', mismatch, '· 관찰 기기 배너 재생', observerBanner);
console.log('새로고침 전 배너', beforeReload, '· 새로고침 뒤 재생 표본', replay);
console.log('오류', errors.length ? errors.slice(0, 6) : '없음');
await b.close();
if (mismatch || !observerBanner || replay > 0 || errors.length) process.exitCode = 1;
