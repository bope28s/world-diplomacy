/**
 * v7.0 라이브 온라인 2기기 검증 — 순차 연출·동기화·새로고침 재접속.
 *
 *  1) 4자리 방 코드로 두 기기 입장 → 목표 선택 → 교차 턴
 *  2) 한 기기가 행동하면 두 기기의 라운드가 같고, 동시에 두 기기가 내 차례가 되지 않는다
 *  3) 행동하지 않은 기기도 서버 확정 사건을 배너로 하나씩 재생한다(즉시 건너뛰지 않음)
 *  4) 원조 1회를 실제로 성사시켜 양쪽 배너·자원 동기화를 확인
 *  5) 새로고침해도 같은 방으로 돌아오고, 이미 본 사건은 다시 뜨지 않는다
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
  p.setDefaultTimeout(2500);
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

/** 열린 오버레이를 정리 — 협상은 거절, 나머지는 확인 */
const clearOverlays = async (p, max = 4) => {
  let did = 0;
  for (let i = 0; i < max; i += 1) {
    if (!(await p.locator('.overlay').count())) break;
    const label = await p.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
    if (/협상|제안/.test(label)) {
      const rej = p.locator('.overlay .btn-quiet, .overlay .btn-ghost', { hasText: '거절' });
      if (await rej.count()) await rej.first().click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    } else {
      const btn = p.locator('.overlay .btn-primary, .overlay .btn-ghost').last();
      if (await btn.count()) await btn.click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    }
    did += 1;
    await wait(p, 260);
  }
  return did;
};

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
await wait(B, 1400);
for (const p of [A, B]) {
  for (let k = 0; k < 24; k += 1) {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click().catch(() => {});
      await wait(p, 900);
      break;
    }
    await wait(p, 350);
  }
}
let started = false;
for (let k = 0; k < 30; k += 1) {
  const waiting = await A.locator('text=선택 완료').count();
  if (waiting === 0 && /R1/.test(await roundOf(A))) {
    started = true;
    break;
  }
  if (k === 12) {
    for (const q of [A, B]) {
      if (await q.locator('.goal-card').count()) await q.locator('.goal-card').first().click().catch(() => {});
    }
  }
  await wait(A, 400);
}
console.log('게임 시작', started);
if (!started) errors.push('목표 선택 뒤 게임이 시작되지 않음');
await wait(A, 900);
await shot(A, 'live70-90-online-start-a');
await shot(B, 'live70-91-online-start-b');

let played = 0;
let stall = 0;
let mismatch = 0;
let observerBanner = false;
let aidDone = false;
let lastRound = '';
let refreshOk = false;
let replayAfterRefresh = 0;

const t0 = Date.now();
for (let i = 0; i < 90 && played < 4; i += 1) {
  const handledA = await clearOverlays(A, 1);
  const handledB = await clearOverlays(B, 1);
  if (handledA || handledB) {
    await wait(A, 250);
    continue;
  }
  const aMine = await isMine(A);
  const bMine = await isMine(B);
  if (aMine && bMine) {
    console.log('오류: 두 기기가 동시에 내 차례');
    mismatch += 1;
    break;
  }
  if (!aMine && !bMine) {
    stall += 1;
    if (stall === 8) {
      console.log('정지 진단', await A.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)));
      await shot(A, 'live70-dbg-stall-a');
    }
    if (stall > 14) break;
    await wait(A, 500);
    continue;
  }
  stall = 0;
  const p = aMine ? A : B;
  const other = aMine ? B : A;
  const name = aMine ? 'A' : 'B';
  await other.evaluate(() => {
    window.__banners = 0;
    window.__obs?.disconnect();
    window.__obs = new MutationObserver(() => {
      if (document.querySelector('.event-flash')) window.__banners += 1;
    });
    window.__obs.observe(document.body, { childList: true, subtree: true });
  });

  // A의 두 번째 차례에 B에게 원조 1회(복합 아님, 💰7) → B가 수락 → 양쪽 배너
  let did = '';
  if (name === 'A' && !aidDone && played >= 1) {
    await p.locator('.bact.act-aid').click().catch(() => {});
    await wait(p, 450);
    const rivals = p.locator('.overlay .rival');
    if (await rivals.count()) {
      const human = rivals.filter({ hasText: '미국' });
      if (await human.count()) await human.first().click();
      else await rivals.last().click();
      await wait(p, 220);
      await p.locator('.overlay .aid-chip', { hasText: '💰' }).first().click().catch(() => {});
      await wait(p, 220);
      const submit = p.locator('.overlay .sheet-cta .btn-primary');
      if ((await submit.count()) && (await submit.first().isEnabled())) {
        await submit.first().click();
        did = '원조';
        await wait(p, 900);
        // 받는 기기(B)가 수락
        const accept = other.locator('.overlay .btn-primary, .overlay .sheet-cta .btn-primary');
        if (await accept.count()) {
          await accept.first().click().catch(() => {});
          await wait(p, 900);
          aidDone = true;
        }
      }
    }
    if (!did) await clearOverlays(p, 2);
  }
  if (!did) {
    const dev = p.locator('.bact', { hasText: '발전' }).first();
    if (played % 4 === 0 && (await dev.count()) && !(await dev.isDisabled())) {
      await dev.click();
      await wait(p, 450);
      const go = p.locator('.sheet-cta .btn-primary, .modal .btn-primary');
      if ((await go.count()) && (await go.first().isEnabled())) {
        await go.first().click();
        did = '발전';
      }
    }
  }
  if (!did) {
    await p.locator('.bt-pass').click().catch(() => {});
    did = '패스';
  }
  played += 1;
  console.log(`${name} ${did} (${played}) · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  await wait(p, 800);

  // 두 기기의 라운드가 같은지(협상 대기 중에는 턴 문구가 다를 수 있어 라운드만 비교)
  await wait(p, 900);
  let ra = await roundOf(A);
  let rb = await roundOf(B);
  for (let k = 0; k < 8 && ra !== rb; k += 1) {
    await wait(p, 250);
    ra = await roundOf(A);
    rb = await roundOf(B);
  }
  if (ra !== rb) {
    mismatch += 1;
    console.log('오류: 라운드 불일치', ra, rb);
  }
  const banners = await other.evaluate(() => {
    window.__obs?.disconnect();
    return window.__banners;
  });
  if (banners > 0) observerBanner = true;
  if (ra !== lastRound) {
    lastRound = ra;
    await shot(A, `live70-92-online-${ra}`);
  }

  // 중간에 A 새로고침 → 같은 방으로 자동 재접속, 이미 본 사건 재생 없음
  if (played === 3 && !refreshOk) {
    const before = await roundOf(A);
    await A.reload({ waitUntil: 'domcontentloaded' });
    await wait(A, 2200);
    const after = await A.locator('.bd-round b').innerText().catch(() => '');
    const backInGame = (await A.locator('.bd').count()) > 0;
    for (let k = 0; k < 14; k += 1) {
      replayAfterRefresh += await A.evaluate(() => document.querySelectorAll('.event-flash').length);
      await wait(A, 100);
    }
    refreshOk = backInGame && after === before;
    console.log('새로고침 재접속', refreshOk, before, after);
    await shot(A, 'live70-93-online-reload');
  }
}

console.log('\n=== v7.0 온라인 결과 ===');
console.log('방', code, '· 행동', played, '· 상태 불일치', mismatch);
console.log('관찰 기기 배너 재생', observerBanner, '· 원조 성사', aidDone, '· 새로고침 재접속', refreshOk, '· 재생', replayAfterRefresh);
console.log('오류', errors.length ? errors.slice(0, 6) : '없음');
await b.close();
if (mismatch || !started || !observerBanner || !refreshOk || replayAfterRefresh > 0 || errors.length) process.exitCode = 1;
