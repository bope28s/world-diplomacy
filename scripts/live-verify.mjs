/**
 * 라이브 검증: 10라운드 완주(R5 정상회담 1회, R10 비밀목표 합산) + 온라인 2기기 동기화
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = 'screens/live';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const newPage = async (w = 390, h = 844) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 120)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 120)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  return { ctx, p };
};

const gState = (p) =>
  p.evaluate(() => {
    const s = localStorage.getItem('wd.game.v3');
    const g = s ? JSON.parse(s) : null;
    return g
      ? { round: g.round, phase: g.phase, summitDone: g.summitDone, summitRound: g.summit?.round, resolved: g.summit?.resolved, winner: g.winnerId, goalResults: g.goalResults, stars: g.players.map((x) => x.stars), me: g.myId }
      : null;
  });

/* ── 1) 10라운드 완주 ── */
const { ctx, p } = await newPage();
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(800);
await p.getByRole('button', { name: /로 시작$/ }).click();
await p.waitForTimeout(600);
await p.locator('.goal-card').first().click();
await p.waitForTimeout(800);

const startBrief = async () => {
  const s = p.locator('.overlay').getByRole('button', { name: '시작하기' });
  if (await s.count()) {
    await s.first().click().catch(() => {});
    await p.waitForTimeout(400);
    return true;
  }
  return false;
};
await startBrief();

const phases = [];
let summitSeen = 0;
for (let step = 0; step < 40; step += 1) {
  if (await p.locator('.result').count()) break;
  const st = await gState(p);
  if (st) phases.push(`${st.round}:${st.phase}`);
  if (!(await startBrief())) {
    const summit = p.locator('.overlay button.option', { hasText: '자유무역' });
    if (await summit.count()) {
      summitSeen += 1;
      if (summitSeen === 1) {
        await p.screenshot({ path: `${OUT}/live-05-summit.png` });
      }
      for (let k = 0; k < 3; k += 1) {
        await summit.first().click({ timeout: 2500 }).catch(() => {});
        await p.waitForTimeout(500);
        const s2 = await gState(p);
        if (s2?.phase !== 'summit') break;
      }
      continue;
    }
    const out = p.locator('.overlay').getByRole('button', { name: '회담장 나가기' });
    if (await out.count()) {
      await out.first().click().catch(() => {});
      await p.waitForTimeout(350);
      continue;
    }
    const rej = p.locator('.overlay').getByRole('button', { name: '거절' });
    if (await rej.count()) {
      await rej.first().click().catch(() => {});
      await p.waitForTimeout(300);
      continue;
    }
    const end = p.locator('.gact-end');
    if (await end.count()) {
      if (!(await end.isDisabled())) {
        // 라운드마다 한 번은 실제 행동: 입찰 → 투자
        const bidBtn = p.locator('.gac' + 't', { hasText: '입찰' });
        if (await bidBtn.count()) {
          await bidBtn.first().click().catch(() => {});
          await p.waitForTimeout(350);
          const sheetBid = p.locator('.sheet .btn-primary');
          if (await sheetBid.count()) await sheetBid.first().click().catch(() => {});
          await p.waitForTimeout(300);
          const close = p.locator('.sheet .icon-btn').first();
          if (await close.count()) await close.first().click().catch(() => {});
          await p.waitForTimeout(200);
        }
      }
      await end.click({ timeout: 5000 }).catch(() => {});
      await p.waitForTimeout(800);
    } else {
      await p.waitForTimeout(500);
    }
  }
}

const fin = await gState(p);
console.log('완주 상태:', JSON.stringify(fin));
console.log('단계 흐름:', phases.join(' → '));
console.log('정상회담 화면 노출 횟수:', summitSeen);
if (await p.locator('.result').count()) {
  await p.screenshot({ path: `${OUT}/live-06-result.png` });
  await p.locator('.result').evaluate((e) => e.scrollTo(0, 9999));
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/live-07-result-bottom.png` });
}

/* ── 2) 온라인 2기기 ── */
const A = await newPage();
const B = await newPage();
await A.p.getByRole('button', { name: /온라인 대전 시작/ }).click();
await A.p.waitForTimeout(700);
await A.p.getByRole('button', { name: /새 방 만들기/ }).click();
await A.p.waitForTimeout(1800);
const code = (await A.p.locator('.room-code-card b').innerText()).trim();
console.log('방 코드:', code);
await A.p.screenshot({ path: `${OUT}/live-08-online-lobby.png` });

await B.p.getByRole('button', { name: /온라인 대전 시작/ }).click();
await B.p.waitForTimeout(700);
await B.p.locator('.code-input').fill(code);
const joinBtn = B.p.getByRole('button', { name: '참가', exact: true });
await joinBtn.click();
await B.p.waitForTimeout(2200);
const seatsA = await A.p.locator('.pick').count();
const seatsB = await B.p.locator('.pick').count();
console.log('참가자 수 A/B:', seatsA, seatsB);

await A.p.getByRole('button', { name: /게임 시작/ }).click();
await A.p.waitForTimeout(2500);
await B.p.waitForTimeout(2500);
const aGoal = await A.p.locator('.goal-card').count();
const bGoal = await B.p.locator('.goal-card').count();
console.log('양쪽 목표 화면:', aGoal, bGoal);
if (aGoal) await A.p.locator('.goal-card').first().click();
await A.p.waitForTimeout(800);
if (bGoal) await B.p.locator('.goal-card').first().click();
await B.p.waitForTimeout(1200);
await startBrief.call(null);
for (const pg of [A.p, B.p]) {
  const s = pg.locator('.overlay').getByRole('button', { name: '시작하기' });
  if (await s.count()) await s.first().click().catch(() => {});
  await pg.waitForTimeout(400);
}

// A가 입찰 → B에 반영되는지
const bidA = A.p.locator('.gact', { hasText: '입찰' });
if (await bidA.count()) {
  await bidA.first().click();
  await A.p.waitForTimeout(500);
  const sb = A.p.locator('.sheet .btn-primary');
  if (await sb.count()) await sb.first().click();
  await A.p.waitForTimeout(900);
  const closeA = A.p.locator('.sheet .icon-btn').first();
  if (await closeA.count()) await closeA.first().click();
  await A.p.waitForTimeout(300);
}
await B.p.waitForTimeout(3000);
const aBidText = await A.p.locator('.gx-contract .gc-lead').innerText().catch(() => '?');
const bBidText = await B.p.locator('.gx-contract .gc-lead').innerText().catch(() => '?');
console.log('입찰 표시 A:', aBidText.replace(/\n/g, ' '), '| B:', bBidText.replace(/\n/g, ' '));
await A.p.screenshot({ path: `${OUT}/live-09-online-a.png` });
await B.p.screenshot({ path: `${OUT}/live-10-online-b.png` });

console.log('errors:', errors.length ? errors.slice(0, 8) : 'none');
await b.close();
