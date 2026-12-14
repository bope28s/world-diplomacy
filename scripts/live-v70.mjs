/**
 * v7.0 라이브 실플레이 — 390×844 모바일에서 AI 3개국과 10라운드 완주.
 *  - 새 이벤트 대기열 팝업(입찰 공고·거절 사유·유지비 부족)을 하나씩 닫고 진행
 *  - 🎯 목표 팝업·자원 상세를 한 번씩 열어 확인
 *  - 콘솔 오류 0, Final 화면 도달
 *
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/live-v65.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = process.env.WD_OUT ?? 'screens/live70';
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

const wait = (ms) => p.waitForTimeout(ms);
const state = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v7');
    return raw ? JSON.parse(raw) : null;
  });
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

/** 모든 오버레이를 순서대로 처리한다 — 협상은 거절, 나머지는 확인/나중에 */
const clearOverlays = async (max = 6) => {
  let handled = 0;
  for (let i = 0; i < max; i += 1) {
    if (!(await p.locator('.overlay').count())) break;
    const label = await p.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
    if (/협상/.test(label)) {
      const rej = p.locator('.overlay .btn-quiet', { hasText: '거절' });
      if (await rej.count()) await rej.first().click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    } else if (/입찰 공고/.test(label)) {
      const later = p.locator('.overlay .btn-ghost', { hasText: '나중에' });
      if (await later.count()) await later.first().click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    } else {
      const okBtn = p.locator('.overlay .btn-primary, .overlay .btn-ghost').last();
      if (await okBtn.count()) await okBtn.click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    }
    handled += 1;
    await wait(350);
  }
  return handled;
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
await wait(900);
await shot('live70-00-home');

await p.locator('.home-cta .btn-primary').click();
await wait(700);
if (await p.locator('.goal-card').count()) {
  await p.locator('.goal-card').first().click();
  await wait(2200);
}
await shot('live70-01-start');

// 🎯 목표 팝업 · 자원 상세 한 번씩
await clearOverlays();
if (await p.locator('.bd-goal').count()) {
  await p.locator('.bd-goal').click();
  await wait(450);
  const goalTxt = await p.locator('.overlay .sheet').innerText().catch(() => '');
  if (goalTxt) console.log('🎯', goalTxt.replace(/\s+/g, ' ').slice(0, 100));
  await shot('live70-02-goal');
  await clearOverlays();
}
await p.locator('.bd-res .brs').first().click().catch(() => {});
await wait(450);
await shot('live70-03-resource');
await clearOverlays();

let lastRound = 0;
const rounds = [];
let guard = 0;
let acts = 0;
let upkeepSeen = 0;

while (guard < 220) {
  guard += 1;
  if (await p.locator('.result').count()) break;
  const handled = await clearOverlays(4);
  if (handled) continue;
  const s = await state();
  if (!s) {
    await wait(250);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.phase === 'goal') {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      await wait(600);
    }
    continue;
  }
  if (s.round !== lastRound) {
    lastRound = s.round;
    rounds.push(s.round);
  }
  if (s.activeId !== s.myId) {
    await wait(220);
    continue;
  }

  // 내 차례: 입찰 → 발전 → 협상 제안 → 패스
  const me = s.players.find((x) => x.id === s.myId);
  const c = s.contract;
  const canBid = c && c.round === s.round && !c.submitted.includes(s.myId) && me.res[c.resource] >= c.minBid;
  if (canBid) {
    await p.locator('.bd-contract').click().catch(() => {});
    await wait(350);
    const btn = p.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
    if (await btn.count()) {
      await btn.first().click();
      acts += 1;
      await wait(800);
      await clearOverlays();
      continue;
    }
    await clearOverlays();
  }

  const devBtn = p.locator('.bact.act-dev');
  if ((await devBtn.count()) && !(await devBtn.isDisabled())) {
    await devBtn.click();
    await wait(300);
    const go = p.locator('.modal .btn-primary', { hasText: '발전하기' });
    if (await go.count()) {
      await go.first().click();
      acts += 1;
      await wait(700);
      await clearOverlays();
      continue;
    }
    await clearOverlays();
  }

  const pass = p.locator('.bt-pass');
  if (await pass.count()) {
    await pass.click();
    acts += 1;
    await wait(450);
    // 유지비 부족 팝업이 떴는지 세어 둔다
    const t = await p.locator('.overlay .modal').innerText().catch(() => '');
    if (/유지비를 내지 못했습니다/.test(t)) {
      upkeepSeen += 1;
      await shot(`live70-upkeep-r${s.round}`);
    }
  } else {
    await wait(200);
  }
}

await wait(600);
await clearOverlays();
// v7.0 — 최종 결과는 기본 별 → 목표 → 경제력 순서로 공개된다(약 2초).
// 공개 중 화면을 한 장 남기고, 끝난 뒤 최종 순위를 읽는다.
const finished = (await p.locator('.result').count()) > 0;
const gathering = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
await shot('live70-90-result-reveal');
await wait(2400);
await clearOverlays();
await shot('live70-91-result');
const hero = finished ? await p.locator('.result-hero .eyebrow').first().innerText().catch(() => '') : '';
const rank = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
const rankRows = finished ? await p.locator('.rank-row').count() : 0;
console.log('결과 공개 시작 문구:', gathering.trim().slice(0, 30), '· 순위 행', rankRows);
if (finished && /집계 중/.test(rank)) {
  errors.push('최종 결과가 2.4초 뒤에도 집계 중에 머묾');
}
console.log('라운드', rounds.join(','));
console.log('행동', acts, '· 유지비 부족 팝업', upkeepSeen);
console.log('종료', finished, '·', hero.trim(), '·', rank.trim());
console.log('콘솔 오류', errors.length, errors.slice(0, 5));
await b.close();
if (!finished || errors.length) process.exitCode = 1;
