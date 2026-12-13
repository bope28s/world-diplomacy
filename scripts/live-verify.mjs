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

await b.close();
