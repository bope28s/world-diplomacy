/**
 * 라이브 검증 — 모바일 세로로 10라운드(또는 20⭐ 조기 종료) 완주
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = 'screens/live';
const errors = [];

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 140)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 140)}`);
});

const state = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const closeSheet = async () => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(200);
  }
};
/** AI 즉시 협상 창(v5.3) — 거절하고 진행 */
const dismissDeal = async () => {
  const box = p.locator('.overlay[aria-label*="협상"]');
  if (await box.count()) {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    await wait(350);
    return true;
  }
  return false;
};

/** 3·6·9R 입찰 결과 모달 — [확인]으로 닫고 진행 */
const dismissBidResult = async () => {
  const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
  if (await btn.count()) {
    await btn.first().click().catch(() => {});
    console.log('입찰 결과 모달 확인');
    await wait(300);
  }
};

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
});
await p.reload({ waitUntil: 'networkidle' });
await wait(700);
await shot('live-00-home');

await p.locator('.home-cta .btn-primary').click();
await wait(600);
await p.locator('.goal-card').first().click();
await wait(2200);
await shot('live-01-start');

let lastRound = 0;
const roundsSeen = [];
let guard = 0;
let acts = 0;

while (guard < 160) {
  guard += 1;
  if (await p.locator('.result').count()) break;
  if (await dismissDeal()) continue;
  await dismissBidResult();
  const s = await state();
  if (!s) {
    await wait(250);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.phase === 'goal') {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      await wait(500);
    }
    continue;
  }
  if (s.round !== lastRound) {
    lastRound = s.round;
    roundsSeen.push(s.round);
    if (!roundsSeen.includes(-s.round) && s.round >= 2 && s.round <= 9) {
      roundsSeen.push(-s.round);
      await shot(`live-round-${s.round}`);
    }
  }
  await dismissBidResult();
  if (await dismissDeal()) continue;
  if (s.activeId !== s.myId) {
    await wait(200);
    continue;
  }

  // 내 차례: 입찰 → 발전 → 패스 순으로 시도
  const c = s.contract;
  const canBid = c && c.round === s.round && !c.submitted.includes(s.myId) && s.players.find((x) => x.id === s.myId).res[c.resource] >= c.minBid;
  if (canBid) {
    await p.locator('.bd-contract').click();
    await wait(300);
    const btn = p.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
    if (await btn.count()) {
      await btn.first().click();
      acts += 1;
      await wait(900);
      await dismissBidResult();
      if (await p.locator('.overlay').count()) await closeSheet();
      continue;
    }
    await closeSheet();
  }

  const devBtn = p.locator('.bact.act-dev');
  if ((await devBtn.count()) && !(await devBtn.isDisabled())) {
    await devBtn.click();
    await wait(250);
    const go = p.locator('.modal .btn-primary', { hasText: '발전하기' });
    if (await go.count()) {
      await go.first().click();
      acts += 1;
      await wait(700);
      await dismissBidResult();
      continue;
    }
    await closeSheet();
  }

  const pass = p.locator('.bt-pass');
  if (await pass.count()) {
    await pass.click();
    acts += 1;
    await wait(500);
  } else {
    await wait(200);
  }
}

await wait(600);
await shot('live-90-result');
const finished = (await p.locator('.result').count()) > 0;
const hero = finished ? await p.locator('.result-hero .eyebrow').first().innerText().catch(() => '') : '';
const winner = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
console.log('라운드', roundsSeen.filter((r) => r > 0).join(','));
console.log('행동', acts);
console.log('종료', finished, '·', hero.trim(), '·', winner.trim());
console.log('콘솔 오류', errors.length, errors.slice(0, 5));
await b.close();
const end = await state().catch(() => null);
void end;
if (!finished) process.exit(1);
