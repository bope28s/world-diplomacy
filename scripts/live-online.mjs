/**
 * 라이브 온라인 2기기 검증 — 순차 교차 턴 동기화
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = 'screens/live';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const make = async () => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 120)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 120)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(async () => {
    const rs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(rs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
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
const roundOf = async (p) => {
  const t = await p.locator('.bd-round b').innerText().catch(() => 'R?');
  return t;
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
await shot(A, 'live-91-online-lobby-a');

await A.getByRole('button', { name: /게임 시작/ }).click();
await wait(A, 1800);
await wait(B, 1200);

// 두 기기 모두 비밀 목표 선택 (모달이 뜰 때까지 대기)
for (const p of [A, B]) {
  let seen = false;
  for (let k = 0; k < 20; k += 1) {
    if (await p.locator('.goal-card').count()) {
      seen = true;
      break;
    }
    await wait(p, 400);
  }
  if (seen) {
    await p.locator('.goal-card').first().click();
    await wait(p, 1200);
  } else {
    console.log('목표 모달 미표시');
  }
}
await wait(A, 1200);
await wait(B, 1200);
await shot(A, 'live-92-online-start-a');
await shot(B, 'live-93-online-start-b');

const r0a = await roundOf(A);
const r0b = await roundOf(B);
console.log('시작 라운드', r0a, r0b);

let turns = 0;
let sawOtherTurn = false;
for (let i = 0; i < 24; i += 1) {
  const aMine = await isMine(A);
  const bMine = await isMine(B);
  if (aMine && bMine) {
    console.log('오류: 두 기기가 동시에 내 차례');
    break;
  }
  if (!aMine && !bMine) {
    await wait(A, 400);
    continue;
  }
  const p = aMine ? A : B;
  const other = aMine ? B : A;
  const name = aMine ? 'A' : 'B';
  let didDev = false;
  if (turns === 0) {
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
  console.log(`${name} ${didDev ? '발전' : '패스'} (${turns})`);
  await wait(p, 900);
  const ra = await roundOf(A);
  const rb = await roundOf(B);
  if (ra !== r0a && ra === rb) {
    console.log('라운드 전환 동기화', ra, rb);
    await shot(A, 'live-94-online-round-a');
    await shot(B, 'live-95-online-round-b');
    break;
  }
  // 어느 한쪽이라도 다음 차례를 받았는지 확인
  let seen = false;
  for (let k = 0; k < 30; k += 1) {
    if ((await isMine(A)) || (await isMine(B))) {
      seen = true;
      break;
    }
    await wait(A, 400);
  }
  if (seen) sawOtherTurn = true;
  else console.log('오류: 다음 차례 동기화 안 됨', name);
  if (didDev) {
    const card = await B.locator('.bc', { hasText: '한국' }).first().innerText().catch(() => '');
    console.log('B가 본 A 카드:', card.replace(/\n/g, ' '));
    if (!/⭐2|Lv2/.test(card)) console.log('오류: 발전 결과가 상대 기기에 동기화되지 않음');
  }
}

const fa = await roundOf(A);
const fb = await roundOf(B);
console.log('\n=== 온라인 결과 ===');
console.log('방', code, '· 턴', turns, '· 교차 확인', sawOtherTurn, '· 라운드', fa, fb);
console.log('오류', errors.length ? errors : '없음');
await b.close();
if (!sawOtherTurn || fa !== fb || errors.length) process.exitCode = 1;
