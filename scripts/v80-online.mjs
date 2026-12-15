/**
 * v8.0 온라인 2기기 검증 — 방 생성 → 2인 참가 → 게임 시작 → 양쪽에서 턴을 진행하며
 *  · 한쪽 기기의 발전(그리고 Lv.3 전략 분기 선택)이 다른 기기와 DB에 그대로 동기화되는지
 *  · 무동작 중에는 DB 쓰기가 없고, 새로고침 뒤 방으로 복귀하는지
 *
 *   node scripts/v80-online.mjs                       # 로컬 dist + 라이브 Supabase
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v80-online.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4196/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? 'screens/v80-online';
const errors = [];
const events = [];

const fetchRow = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status,state`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const j = await r.json();
  return Array.isArray(j) ? j[0] : { error: j };
};

const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const mk = async (label) => {
  const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message.slice(0, 140)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console: ${m.text().slice(0, 140)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await p.reload({ waitUntil: 'networkidle' });
  return p;
};

const A = await mk('A');
await A.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await A.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
await A.locator('.btn-primary', { hasText: '새 방 만들기' }).first().click();
await A.waitForSelector('.room-code-card b', { timeout: 25000 });
const code = (await A.locator('.room-code-card b').first().textContent())?.trim();
console.log('[room]', code);

const B = await mk('B');
await B.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await B.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
await B.locator('.rival', { hasText: '미국' }).first().click();
await B.locator('.code-input').fill(code);
await B.locator('.btn-ghost', { hasText: '참가' }).first().click();
await B.waitForSelector('.room-code-card b', { timeout: 20000 });
for (let i = 0; i < 12; i += 1) {
  if ((await A.locator('.pick').count()) >= 2) break;
  await wait(700);
}
console.log('[lobby] A', await A.locator('.pick').count(), '· B', await B.locator('.pick').count());

await A.locator('.btn-primary', { hasText: '게임 시작' }).first().click();
await wait(2600);
for (const [p, label] of [[A, 'A'], [B, 'B']]) {
  const m = p.locator('.overlay[aria-label="비밀임무 선택"]');
  if (await m.count()) {
    const card = p.locator('.mission-card');
    if (await card.count()) await card.first().click().catch(() => {});
    events.push(`${label} 임무 선택`);
  }
}
await wait(2600);
console.log('[board] A', await A.locator('.bd').count(), '· B', await B.locator('.bd').count());

/** 어떤 팝업이 떠 있어도 진행을 막지 않게 정리 */
const tidy = async (p) => {
  if (!(await p.locator('.overlay').count())) return false;
  const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
  if (await rej.count()) {
    await rej.first().click().catch(() => {});
    await wait(300);
    return true;
  }
  const ok = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary, .overlay[aria-label="특별 계약 입찰 공고"] .btn-primary');
  if (await ok.count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
    return true;
  }
  await p.keyboard.press('Escape').catch(() => {});
  await wait(250);
  return true;
};

/** 시장에서 부족한 자원을 산다 — 발전 재료(⚡·🔬) 우선 */
const buyForDev = async (p) => {
  const mine = await p.evaluate(() => {
    const el = document.querySelector('.bd');
    if (!el) return null;
    const num = (sel) => Number((document.querySelector(sel)?.textContent ?? '').replace(/[^0-9]/g, ''));
    return { money: num('.brs.is-money b'), energy: num('.brs:nth-of-type(3) b'), tech: num('.brs:nth-of-type(4) b') };
  });
  void mine;
  await p.locator('.bact.act-trade').click().catch(() => {});
  await wait(320);
  const tab = p.locator('.sheet .tab, .sheet button', { hasText: '시장' }).first();
  if (await tab.count()) await tab.click().catch(() => {});
  await wait(260);
  for (const res of ['에너지', '기술', '식량']) {
    const plus = p.locator(`.sheet [aria-label="${res} 늘리기"]`).first();
    if (!(await plus.count())) continue;
    if (await plus.isDisabled().catch(() => true)) continue;
    await plus.click().catch(() => {});
    await wait(120);
    break;
  }
  const go = p.locator('.sheet .sheet-cta .btn-primary').last();
  if ((await go.count()) && !(await go.isDisabled())) {
    await go.click().catch(() => {});
    await wait(600);
    return true;
  }
  await p.keyboard.press('Escape').catch(() => {});
  await wait(200);
  return false;
};

let guard = 0;
let branchSeen = null;
let devActions = 0;
while (guard < 220) {
  guard += 1;
  if (await A.locator('.result').count()) break;
  if (await B.locator('.result').count()) break;
  let acted = false;
  for (const [p, label] of [[A, 'A'], [B, 'B']]) {
    if (await tidy(p)) {
      acted = true;
      break;
    }
    if (!(await p.locator('.bt-pass').count())) continue;
    const dev = p.locator('.bact.act-dev');
    if ((await dev.count()) && !(await dev.isDisabled())) {
      await dev.click().catch(() => {});
      await wait(300);
      const cards = p.locator('.branch-card');
      if (await cards.count()) {
        await cards.nth(1).click().catch(() => {});
        await wait(200);
        branchSeen = label;
        await p.screenshot({ path: `${OUT}/online-branch-${label}.png` });
      }
      const go = p.locator('.sheet-cta .btn-primary').first();
      if ((await go.count()) && !(await go.isDisabled())) {
        await go.click().catch(() => {});
        devActions += 1;
        acted = true;
        await wait(700);
        break;
      }
      await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
    if (await buyForDev(p)) {
      acted = true;
      await wait(500);
      break;
    }
    const pass = p.locator('.bt-pass');
    if (await pass.count()) {
      await pass.click().catch(() => {});
      acted = true;
      await wait(450);
      break;
    }
  }
  if (!acted) await wait(250);
}

// 진행을 멈추고 양쪽 화면을 같은 지점으로 맞춘다
for (const [p] of [[A], [B]]) {
  for (let i = 0; i < 4; i += 1) {
    if (!(await tidy(p))) break;
    await wait(200);
  }
}
await wait(1200);

const row = await fetchRow(code);
const game = row?.state?.game ?? null;
const players = (game?.players ?? []).map((p) => ({ id: p.id, country: p.country, dev: p.dev, branch: p.branchChoice ?? null, stars: p.stars, isAI: p.isAI }));
const branchPlayers = players.filter((p) => p.branch);
const aiBranch = players.filter((p) => p.isAI && p.branch);
const readBoard = (p) =>
  p.evaluate(() => ({
    room: document.querySelector('.bt-room')?.textContent?.trim() ?? '',
    round: document.querySelector('.bd-round b')?.textContent ?? '',
    result: !!document.querySelector('.result'),
    cards: [...document.querySelectorAll('.bd-rank .bc')].map((c) => c.textContent.replace(/[^가-힣A-Za-z0-9★·-]/g, '').trim()),
  }));
const boardA = await readBoard(A);
const boardB = await readBoard(B);

console.log('[drive] guard', guard, '· 발전 행동', devActions, '· 분기 선택', branchSeen);
console.log('[db-players]', JSON.stringify(players));
console.log('[branch-in-db]', JSON.stringify(branchPlayers), '· AI', JSON.stringify(aiBranch));
console.log('[board A]', JSON.stringify(boardA));
console.log('[board B]', JSON.stringify(boardB));
// DB 상태가 두 기기 화면의 근거다 — 별·발전 단계·최종 결과까지 함께 본다
const dbSummary = players.map((p) => `${p.country}★${p.stars}/Lv${p.dev}`).join(' ');
const finished = boardA.result && boardB.result;
let same;
if (finished) {
  const winA = await A.evaluate(() => document.querySelector('.result')?.textContent?.replace(/[^가-힣A-Za-z0-9★ ]/g, '').slice(0, 60) ?? '');
  const winB = await B.evaluate(() => document.querySelector('.result')?.textContent?.replace(/[^가-힣A-Za-z0-9★ ]/g, '').slice(0, 60) ?? '');
  same = winA === winB && winA.length > 0;
  console.log('[sync] 10라운드 종료 — 두 기기 결과 동일:', same ? 'OK' : 'X', winA.slice(0, 40));
} else {
  same =
    boardA.cards.length > 0 &&
    boardB.cards.length > 0 &&
    JSON.stringify(boardA.cards) === JSON.stringify(boardB.cards) &&
    boardA.round === boardB.round;
  console.log('[sync] 두 기기 화면 동일:', same ? 'OK' : 'X', `· A ${boardA.round} / B ${boardB.round}`);
}
console.log('[db-summary]', dbSummary);
console.log('[db-finished]', game?.phase ?? 'playing', '· 우승', JSON.stringify(game?.winnerIds ?? []));

/* 무동작 중 DB 쓰기 없음 */
const v0 = await fetchRow(code);
await wait(2500);
const v1 = await fetchRow(code);
await wait(2500);
const v2 = await fetchRow(code);
console.log('[idle-version]', [v0.version, v1.version, v2.version].join(' → '), v0.version === v2.version ? 'OK' : '증가함');

/* 새로고침 뒤 방 복귀 */
await B.reload({ waitUntil: 'networkidle' });
let back = null;
for (let i = 0; i < 12; i += 1) {
  await wait(900);
  back = await B.evaluate(() => ({
    marker: !!localStorage.getItem('wd.online'),
    board: !!document.querySelector('.bd'),
    result: !!document.querySelector('.result'),
    room: document.querySelector('.bt-room')?.textContent?.trim() ?? '',
  }));
  if (back.board || back.result) break;
}
console.log('[resume-after-reload]', JSON.stringify(back));
await A.screenshot({ path: `${OUT}/online-a.png` });
await B.screenshot({ path: `${OUT}/online-b.png` });

console.log('[console-errors]', errors.length ? JSON.stringify([...new Set(errors)].slice(0, 6), null, 1) : '0건');
await b.close();
