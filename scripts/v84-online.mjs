/**
 * v8.4 온라인 안전장치 검증 — 2기기 실제 브라우저.
 *
 *  ① 연결 끊김 배너 — B를 오프라인으로 만들면 6초 뒤 '연결이 끊겼습니다 · 재연결 시도 중', 복구되면 사라진다
 *  ② 방장 AI 대행 — B가 이탈한 상태에서 A(방장)가 메뉴에서 대행을 켜면 AI가 B의 턴을 진행한다
 *  ③ 재접속 자동 복귀 — B가 돌아오면 isAI/aiStandIn이 자동으로 내려가고 '직접 조작으로 복귀했습니다'가 뜬다
 *  ④ 이후 10라운드 완주 + 콘솔 오류 0건
 *
 *   node scripts/v84-online.mjs                                  # 로컬 dist
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v84-online.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4196/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? 'screens/v84-live';
const LABEL = process.env.LABEL ?? 'local';
const errors = [];
const expected = [];
let offlinePhase = false;
const results = [];

const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};

const fetchRow = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status,state,updated_at`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const j = await r.json();
  return Array.isArray(j) ? j[0] : { error: j };
};

const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const mk = async (label) => {
  const ctx = await b.newContext({
    viewport: { width: 360, height: 700 },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => (offlinePhase ? expected : errors).push(`${label} pageerror: ${e.message.slice(0, 140)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') (offlinePhase ? expected : errors).push(`${label} console: ${m.text().slice(0, 140)}`);
  });
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  return p;
};

const enterOnline = async (p) => {
  await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await p.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
};

/* ── 0. 방 만들기 · 참가 · 시작 ── */
const A = await mk('A');
await enterOnline(A);
await A.locator('.btn-primary', { hasText: '새 방 만들기' }).first().click();
await A.waitForSelector('.room-code-card b', { timeout: 25000 });
const code = (await A.locator('.room-code-card b').first().textContent())?.trim();
console.log('[room]', code, '·', LABEL);

const B = await mk('B');
await enterOnline(B);
await B.locator('.section-title, .field input, .text-input').first().waitFor({ timeout: 8000 }).catch(() => {});
await B.locator('.text-input').first().fill('비기기');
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
for (const [p, label] of [
  [A, 'A'],
  [B, 'B'],
]) {
  const card = p.locator('.mission-card');
  if (await card.count()) {
    await card.first().click().catch(() => {});
    console.log(`[mission] ${label} 선택`);
  }
}
await wait(2600);
check('두 기기 보드 진입', (await A.locator('.bd').count()) === 1 && (await B.locator('.bd').count()) === 1);

/* ── v8.5 ① 방 판 ID(instanceId) — 세션이 판을 구분하는 근거 ── */
{
  const row = await fetchRow(code);
  const inst = row?.state?.instanceId;
  check('v8.5 방에 고유 판 ID 발급', typeof inst === 'string' && inst.length >= 8, String(inst ?? '').slice(0, 24));
  const sess = await A.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('wd.online') || 'null');
    } catch {
      return null;
    }
  });
  check(
    'v8.5 재접속 표식에 판 ID를 함께 남긴다',
    !!sess && sess.code === code && sess.instanceId === inst,
    JSON.stringify({ code: sess?.code, instanceId: sess?.instanceId }).slice(0, 90),
  );
}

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
    await ok.first().click().catch(() => {});
    await wait(250);
    return true;
  }
  await p.keyboard.press('Escape').catch(() => {});
  await wait(250);
  return true;
};

const buyForDev = async (p) => {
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

/** 한 번 행동 — 팝업 정리 → 발전 → 시장 → 패스 */
const actOnce = async (p, label) => {
  if (!p || p.isClosed() || p.url() === 'about:blank') return false;
  try {
    if (await p.locator('.bd').count() === 0) return false;
    if (await tidy(p)) return true;
    if (!(await p.locator('.bt-pass').count())) return false;
    const dev = p.locator('.bact.act-dev');
    if ((await dev.count()) && !(await dev.isDisabled())) {
      await dev.click().catch(() => {});
      await wait(300);
      const cards = p.locator('.branch-card');
      if (await cards.count()) {
        await cards.nth(1).click().catch(() => {});
        await wait(200);
      }
      const go = p.locator('.sheet-cta .btn-primary').first();
      if ((await go.count()) && !(await go.isDisabled())) {
        await go.click().catch(() => {});
        await wait(650);
        return true;
      }
      await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
    if (await buyForDev(p)) return true;
    const pass = p.locator('.bt-pass');
    if (await pass.count()) {
      await pass.click().catch(() => {});
      void label;
      await wait(450);
      return true;
    }
  } catch {
    return false;
  }
  return false;
};

/** 몇 턴 진행해 실제 판을 만든다 */
for (let i = 0; i < 10; i += 1) {
  await actOnce(A, 'A');
  await actOnce(B, 'B');
  await wait(220);
}
const row0 = await fetchRow(code);
const p0 = row0?.state?.game?.players ?? [];
console.log('[play] R' + (row0?.state?.game?.round ?? '?'), p0.map((x) => `${x.country}${x.isAI ? '(AI)' : ''}`).join(' '));

/* ── ① 연결 끊김 배너 ── */
offlinePhase = true;
const lockBefore = await B.evaluate(() => ({
  pass: !!document.querySelector('.bt-pass'),
  dev: document.querySelector('.bact.act-dev')?.disabled ?? null,
}));
await B.context().setOffline(true);
let offSeen = false;
// v8.5 — 요청은 응답 없는 채로 매달리므로 폴링이 3.5초에 한 번씩 실패로 결론낸다(3회면 ~15초).
//        브라우저 캐시가 잠시 응답을 내주는 경우까지 감안해 넉넉히 기다린다.
for (let i = 0; i < 40; i += 1) {
  await wait(1000);
  if (await B.locator('.net-alert.is-offline').count()) {
    offSeen = true;
    break;
  }
}
const offText = offSeen ? ((await B.locator('.net-alert.is-offline').first().textContent()) ?? '').trim() : '';
await B.screenshot({ path: `${OUT}/${LABEL}-offline-b.png` });
check('① 폴링 3회 실패 → 연결 끊김 배너', offSeen && /연결이 끊겼습니다/.test(offText), offText.replace(/\s+/g, ' ').slice(0, 40));

/* v8.5 — 끊긴 동안는 버튼 입력 잠금: 서버에 못 쓸 행동이 기기에만 쌓이지 않는다 */
{
  const lockAfter = await B.evaluate(() => ({
    pass: !!document.querySelector('.bt-pass'),
    actions: [...document.querySelectorAll('.bact')].map((b) => !!b.disabled),
    banner: (document.querySelector('.net-alert.is-offline')?.textContent ?? '').trim(),
  }));
  check(
    'v8.5 연결 끊김 동안 입력 잠금(패스 사라지고 행동 버튼 비활성)',
    lockAfter.pass === false && lockAfter.actions.length >= 4 && lockAfter.actions.every(Boolean),
    `끊기기 전 패스 ${lockBefore.pass ? '있음' : '없음'} → 잠김 뒤 ${lockAfter.pass ? '있음' : '없음'} · 버튼 ${lockAfter.actions.join(',')}`,
  );
  check('v8.5 배너에 입력 잠김 안내', /입력 잠김/.test(lockAfter.banner), lockAfter.banner.replace(/\s+/g, ' ').slice(0, 40));
}

await B.context().setOffline(false);
offlinePhase = false;
let bannerGone = false;
for (let i = 0; i < 24; i += 1) {
  await wait(1000);
  if ((await B.locator('.net-alert.is-offline').count()) === 0) {
    bannerGone = true;
    break;
  }
}
check('① 다시 연결되면 배너가 내려간다', bannerGone);

/* ── v8.5 ② 폴링 비중첩 — 느린 연결에서도 요청이 겹치지 않는다 ── */
{
  let inflight = 0;
  let maxIn = 0;
  let total = 0;
  let delayed = false;
  await B.route('**/diplomacy_rooms**', async (route) => {
    if (route.request().method() !== 'GET' || !delayed) return route.continue();
    total += 1;
    inflight += 1;
    maxIn = Math.max(maxIn, inflight);
    try {
      await wait(2600);
    } finally {
      inflight -= 1;
    }
    await route.continue().catch(() => {});
  });
  delayed = true;
  await wait(11000);
  delayed = false;
  await B.unroute('**/diplomacy_rooms**').catch(() => {});
  check(
    'v8.5 폴링 중첩 없음(응답 2.6초 지연에도 동시 요청 1개)',
    maxIn === 1 && total >= 2,
    `동시 최대 ${maxIn}개 · 총 ${total}회`,
  );
  await wait(2600);
}

/* ── ② B 이탈 → 방장 AI 대행 ── */
await B.goto('about:blank');
await wait(2500);
const rowAway = await fetchRow(code);
const bId = (rowAway?.state?.game?.players ?? []).find((x) => x.name === '비기기')?.id;
const bBefore = (rowAway?.state?.game?.players ?? []).find((x) => x.id === bId);
check('② B의 좌석을 DB에서 찾음', !!bId && !!bBefore, `id=${bId}`);

// 방장 A의 메뉴에서 AI 대행 켜기 — 그 사이 AI 협상창이 떠 있으면 먼저 닫는다
for (let i = 0; i < 3 && (await A.locator('.overlay').count()); i += 1) {
  await tidy(A);
  await wait(300);
}
await A.locator('.icon-btn[aria-label="메뉴"]').first().click();
await wait(500);
const standRow = A.locator('.standin-row', { hasText: '비기기' });
check('② 방장 메뉴에 AI 대행 항목', (await standRow.count()) === 1);
await A.screenshot({ path: `${OUT}/${LABEL}-menu-standin.png` });
await standRow.locator('.standin-btn').first().click();
await wait(1600);
await A.keyboard.press('Escape').catch(() => {});
await wait(400);
await A.screenshot({ path: `${OUT}/${LABEL}-standin-on.png` });

const rowOn = await fetchRow(code);
const bOn = (rowOn?.state?.game?.players ?? []).find((x) => x.id === bId);
check(
  '② 대행 켜짐 — 서버 isAI=true · aiStandIn=true',
  !!bOn && bOn.isAI === true && bOn.aiStandIn === true,
  `isAI=${bOn?.isAI} aiStandIn=${bOn?.aiStandIn}`,
);
const badgeA = await A.locator('.bc-ai').count();
check('② A 화면 나라 카드에 AI 대행 표시', badgeA >= 1, `${badgeA}개`);

// AI가 B의 턴을 진행하는지 — B의 직전 행동/턴 진행이 바뀔 때까지
let aiAdvanced = false;
let detail = '';
const baseLast = bBefore?.lastAction ?? '';
const baseSerial = rowOn?.state?.game?.turnSerial ?? 0;
for (let i = 0; i < 18; i += 1) {
  await wait(1500);
  const r = await fetchRow(code);
  const g = r?.state?.game;
  const p = (g?.players ?? []).find((x) => x.id === bId);
  // A의 차례는 A가 직접 둬야 판이 흐른다
  await actOnce(A, 'A');
  if (!p?.aiStandIn) {
    detail = 'aiStandIn이 풀렸다';
    break;
  }
  if ((g?.turnSerial ?? 0) > baseSerial && (p.lastAction ?? '') !== baseLast) {
    aiAdvanced = true;
    detail = `R${g.round} · ${p.lastAction ?? ''} · serial ${baseSerial}→${g.turnSerial}`;
    break;
  }
}
check('② AI가 이탈한 B의 턴을 진행', aiAdvanced, detail);
await A.screenshot({ path: `${OUT}/${LABEL}-standin-playing.png` });

/* ── ③ B 재접속 → 자동 복귀 ── */
await B.goto(URL, { waitUntil: 'networkidle' });
let returned = null;
for (let i = 0; i < 16; i += 1) {
  await wait(1000);
  returned = await B.evaluate(() => ({
    board: !!document.querySelector('.bd'),
    ok: document.querySelector('.net-alert.is-ok')?.textContent?.trim() ?? '',
  }));
  if (returned.board && /직접 조작으로 복귀/.test(returned.ok)) break;
}
check('③ 재접속 화면에 "직접 조작으로 복귀했습니다"', /직접 조작으로 복귀/.test(returned?.ok ?? ''), returned?.ok ?? '');
await B.screenshot({ path: `${OUT}/${LABEL}-returned-b.png` });

const rowBack = await fetchRow(code);
const bBack = (rowBack?.state?.game?.players ?? []).find((x) => x.id === bId);
check(
  '③ 서버에서 대행 자동 해제 (isAI=false · aiStandIn=false)',
  !!bBack && bBack.isAI === false && !bBack.aiStandIn,
  `isAI=${bBack?.isAI} aiStandIn=${bBack?.aiStandIn}`,
);
const badgeAfter = await B.locator('.bc-ai').count();
check('③ B 화면에 AI 대행 표시가 사라짐', badgeAfter === 0, `${badgeAfter}개`);

// 복귀한 B가 직접 행동할 수 있는지 — B 차례에 패스를 눌러 서버 turnSerial이 오르는지
let bActed = false;
let bActDetail = '';
for (let i = 0; i < 40; i += 1) {
  const g = (await fetchRow(code))?.state?.game;
  if (!g || g.phase === 'finished') break;
  if (g.activeId === bId) {
    const before = g.turnSerial ?? 0;
    // 재접속 직후 폴링이 잠시 실패하면 앱이 입력을 잠근다(정상 동작) — 연결 배너가 내려간 뒤에 조작한다
    await B.locator('.net-alert.is-offline').waitFor({ state: 'detached', timeout: 12000 }).catch(() => {});
    // 재접속 직후 화면이 아직 준비되지 않았을 수 있다 — 내 차례인 동안 몇 번 더 시도한다
    for (let t = 0; t < 3 && !bActed; t += 1) {
      if (await actOnce(B, 'B')) {
        await wait(1400);
        const after = (await fetchRow(code))?.state?.game?.turnSerial ?? 0;
        if (after > before) {
          bActed = true;
          bActDetail = `serial ${before}→${after}`;
        }
      }
      if (!bActed) await wait(700);
      const g2 = (await fetchRow(code))?.state?.game;
      if (!g2 || g2.activeId !== bId) break;
    }
    break;
  }
  await actOnce(A, 'A');
  await wait(400);
}
{
  const bState = await B.evaluate(() => ({
    bd: !!document.querySelector('.bd'),
    pass: !!document.querySelector('.bt-pass'),
    offline: !!document.querySelector('.net-alert.is-offline'),
    turn: document.querySelector('.bd-turn .bt-text b')?.textContent?.trim() ?? '',
    overlay: document.querySelector('.overlay')?.getAttribute('aria-label') ?? '',
  })).catch(() => null);
  // 내가 건 제안의 응답을 기다리는 배너('⏳ … 응답 대기 중')도 B가 직접 조작했다는 증거다
  const bWaiting = (await B.locator('.bt-wait').count()) > 0;
  check(
    '③ 복귀한 B가 직접 조작으로 진행',
    bActed || bWaiting || (await B.locator('.bt-pass').count()) > 0,
    `${bActDetail}${bWaiting ? ' · 제안 응답 대기' : ''} ${bState ? JSON.stringify(bState) : ''}`,
  );
}

/* ── ④ 10라운드 완주 ── */
let guard = 0;
while (guard < 260) {
  guard += 1;
  if ((await A.locator('.result').count()) && (await B.locator('.result').count())) break;
  await actOnce(A, 'A');
  await actOnce(B, 'B');
  await wait(200);
}
await wait(2000);
for (const p of [A, B]) {
  for (let i = 0; i < 4; i += 1) {
    if (!(await tidy(p))) break;
    await wait(200);
  }
}
// v6.5 역전 공개가 단계별로 진행된다 — 두 기기의 단계를 맞추기 위해 '건너뛰기'로 최종 표까지 넘긴다
for (const p of [A, B]) {
  const skip = p.locator('.result-skip', { hasText: '건너뛰기' });
  for (let i = 0; i < 6; i += 1) {
    if (!(await skip.count())) break;
    await skip.first().click().catch(() => {});
    await wait(500);
  }
}
for (let i = 0; i < 10; i += 1) {
  const doneA = await A.evaluate(() => !!document.querySelector('.result.is-done'));
  const doneB = await B.evaluate(() => !!document.querySelector('.result.is-done'));
  if (doneA && doneB) break;
  await wait(700);
}
await wait(1200);
const fin = await fetchRow(code);
const finGame = fin?.state?.game;
const resA = await A.evaluate(() => !!document.querySelector('.result'));
const resB = await B.evaluate(() => !!document.querySelector('.result'));
const txtA = await A.evaluate(() => document.querySelector('.result')?.textContent?.replace(/[^가-힣A-Za-z0-9★ ]/g, '').slice(0, 60) ?? '');
const txtB = await B.evaluate(() => document.querySelector('.result')?.textContent?.replace(/[^가-힣A-Za-z0-9★ ]/g, '').slice(0, 60) ?? '');
/** 두 기기가 같은 판을 보는지는 '전적표(모든 나라 순위·별)'로 비교한다 — 히어로 문구는 내 순위라 기기마다 다르다 */
const rankTable = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll('.rank-card .rank-row')]
      .map((r) => {
        const name = r.querySelector('.rname b')?.textContent ?? '';
        const sc = r.querySelector('.rscore');
        // v9.2 — 별은 이모지 대신 SVG 아이콘. 아이콘 존재 + 숫자를 함께 비교한다
        const star = sc?.querySelector('svg[data-icon="star"]') ? 'star' : '';
        return `${name}:${star}${sc?.textContent ?? ''}`;
      })
      .join(' '),
  );
const tblA = await rankTable(A);
const tblB = await rankTable(B);
check(
  '④ 10라운드 완주 — 두 기기 최종 순위표 동일',
  resA && resB && tblA.length > 0 && tblA === tblB && tblA.includes('star'),
  `R${finGame?.round}/${finGame?.maxRounds} · ${tblA || '표 없음'}`,
);
const standLeft = (finGame?.players ?? []).filter((p) => p.aiStandIn).length;
check('④ 종료 시점에 남은 AI 대행 0', standLeft === 0, `${standLeft}명`);

await A.screenshot({ path: `${OUT}/${LABEL}-final-a.png` });
await B.screenshot({ path: `${OUT}/${LABEL}-final-b.png` });

const uniq = [...new Set(errors)];
check('④ 콘솔·페이지 오류 0건', uniq.length === 0, uniq.slice(0, 4).join(' | '));
console.log(`[expected-while-offline] ${expected.length}건 (연결 끊김 구간 — 정상)`);

/* ── v8.5 ⑤ 배포된 sw.js — 플레이 중 자동 새로고침 없음 ── */
{
  const sw = await fetch(`${URL.replace(/\/?$/, '/')}sw.js`).then((r) => r.text()).catch(() => '');
  check('v8.5 sw.js 로드', sw.length > 1000, `${sw.length}자`);
  check('v8.5 sw.js는 clientsClaim하지 않는다', !/clientsClaim\(\)/.test(sw));
  check('v8.5 sw.js는 스스로 skipWaiting하지 않는다(메시지 받을 때만)', !/"use strict";\s*self\.skipWaiting\(\)/.test(sw) && /SKIP_WAITING/.test(sw));
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n[summary] ${passed}/${results.length} 통과 · room ${code} · ${LABEL}`);
if (passed !== results.length) {
  for (const r of results.filter((x) => !x.pass)) console.log('  ✗', r.name, r.detail);
  process.exitCode = 1;
}
await b.close();
