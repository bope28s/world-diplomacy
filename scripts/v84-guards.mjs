/**
 * v8.4 안전장치 단위 검증(실서버) — 2기기 브라우저.
 *
 *  ① 저장 실패 시 서버 상태로 되돌림 — B의 PATCH만 막으면 저장이 실패하고,
 *     B 화면이 서버 확정 상태로 롤백되며 '⚠️ 저장에 실패해 서버 상태로 되돌렸습니다'가 뜬다.
 *     (폴링 GET은 살려 두므로 연결 끊김 배너와 구분된다)
 *  ② 막았던 저장을 풀면 같은 행동이 정상 저장되고 판이 이어진다
 *  ③ 오래된 방 재사용 — 48시간 지난 방 하나를 만들면 createRoom이 그 코드를 되살려 쓴다
 *
 *   node scripts/v84-guards.mjs
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v84-guards.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4196/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? 'screens/v84-live';
const LABEL = process.env.LABEL ?? 'guards';
const errors = [];
const barriered = [];
let blockPhase = false;
const results = [];

const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};

const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const fetchRow = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status,state,created_at,updated_at`, {
    headers: H,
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
  p.on('pageerror', (e) => (blockPhase ? barriered : errors).push(`${label} pageerror: ${e.message.slice(0, 140)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') (blockPhase ? barriered : errors).push(`${label} console: ${m.text().slice(0, 140)}`);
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
const createRoomUi = async (p, name) => {
  if (name) await p.locator('.text-input').first().fill(name);
  await p.locator('.btn-primary', { hasText: '새 방 만들기' }).first().click();
  await p.waitForSelector('.room-code-card b', { timeout: 25000 });
  return (await p.locator('.room-code-card b').first().textContent())?.trim();
};

const A = await mk('A');
await enterOnline(A);
const code = await createRoomUi(A, '나');
console.log('[room]', code, '·', LABEL);

/* v8.5 — 방을 만들 때 고유 판 ID가 발급되는가 */
const opened = await fetchRow(code);
const instanceA = opened?.state?.instanceId;
check('v8.5 새 방에 고유 판 ID(instanceId) 발급', typeof instanceA === 'string' && instanceA.length >= 8, String(instanceA ?? '').slice(0, 24));

const B = await mk('B');
await enterOnline(B);
await B.locator('.text-input').first().fill('비기기');
await B.locator('.rival', { hasText: '미국' }).first().click();
await B.locator('.code-input').fill(code);
await B.locator('.btn-ghost', { hasText: '참가' }).first().click();
await B.waitForSelector('.room-code-card b', { timeout: 20000 });
for (let i = 0; i < 12; i += 1) {
  if ((await A.locator('.pick').count()) >= 2) break;
  await wait(700);
}
await A.locator('.btn-primary', { hasText: '게임 시작' }).first().click();
await wait(2600);
for (const p of [A, B]) {
  const card = p.locator('.mission-card');
  if (await card.count()) await card.first().click().catch(() => {});
}
await wait(2800);

const game = async () => (await fetchRow(code))?.state?.game ?? null;
const bId = (await game())?.players?.find((p) => p.name === '비기기')?.id;
check('시험 방 준비 — 2인 시작', !!bId, `code=${code} bId=${bId}`);

/** B의 PATCH(저장)만 실패시킨다 — GET 폴링은 살려 둔다 */
let blocking = false;
await B.route('**/rest/v1/diplomacy_rooms**', async (route) => {
  if (blocking && route.request().method() === 'PATCH') {
    await route.abort('failed');
    return;
  }
  await route.continue();
});

/** 어떤 팝업이 떠 있어도 진행을 막지 않게 정리(협상은 거절) */
const tidy = async (p) => {
  if (!(await p.locator('.overlay').count())) return false;
  const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
  if (await rej.count()) {
    await rej.first().click().catch(() => {});
    await wait(350);
    return true;
  }
  await p.keyboard.press('Escape').catch(() => {});
  await wait(300);
  return true;
};

/** B 차례까지 진행 — 두 기기의 협상 팝업도 함께 정리한다(사람 응답 없이는 턴이 멈춘다) */
let reachedB = false;
for (let i = 0; i < 60; i += 1) {
  const g = await game();
  if (g?.activeId === bId) {
    reachedB = true;
    break;
  }
  let acted = false;
  for (const p of [A, B]) {
    if (await tidy(p)) {
      acted = true;
      break;
    }
  }
  if (!acted && (await A.locator('.bt-pass').count())) {
    await A.locator('.bt-pass').click().catch(() => {});
    await wait(700);
  }
  await wait(350);
}
check('B 차례 도달', reachedB, `${(await game())?.activeId} / ${bId}`);

if (reachedB) {
  // 저장을 막기 전에 걸린 팝업을 먼저 정리한다(그 뒤 B가 바로 행동할 수 있게)
  await tidy(B);
  const before = await game();
  const serialBefore = before.turnSerial;
  const rowBefore = await fetchRow(code);

  // B가 직접 행동 → 저장(PATCH)이 막혀 실패해야 한다
  blocking = true;
  blockPhase = true;
  if (await B.locator('.bt-pass').count()) await B.locator('.bt-pass').click().catch(() => {});
  let banner = '';
  for (let i = 0; i < 20; i += 1) {
    await wait(500);
    banner = ((await B.locator('.net-alert').first().textContent().catch(() => '')) ?? '').trim();
    if (/되돌렸습니다/.test(banner)) break;
  }
  await B.screenshot({ path: `${OUT}/${LABEL}-rollback-b.png` });
  check('① 저장 실패 → "저장에 실패해 서버 상태로 되돌렸습니다"', /되돌렸습니다/.test(banner), banner.slice(0, 60));

  const rowAfter = await fetchRow(code);
  check(
    '① 서버는 그대로(저장 안 됨) — turnSerial·차례 불변',
    (rowAfter.state?.game?.turnSerial ?? -1) === serialBefore && rowAfter.state?.game?.activeId === bId,
    `version ${rowBefore.version}→${rowAfter.version} · serial ${serialBefore}→${rowAfter.state?.game?.turnSerial} · active ${rowAfter.state?.game?.activeId}`,
  );
  const backOnTurn = await B.evaluate((id) => {
    const t = document.querySelector('.bt-pass');
    return { pass: !!t, disabled: t ? t.disabled : null, id };
  }, bId);
  check('① 내 화면이 서버 상태로 돌아가 다시 내 차례', backOnTurn.pass === true, JSON.stringify(backOnTurn));
  const offlineShown = await B.locator('.net-alert.is-offline').count();
  check('① 폴링은 살아 있으므로 연결 끊김 배너는 뜨지 않는다', offlineShown === 0, `${offlineShown}개`);

  // 저장을 풀고 다시 시도
  blocking = false;
  blockPhase = false;
  await tidy(B);
  if (await B.locator('.bt-pass').count()) await B.locator('.bt-pass').click().catch(() => {});
  let saved = false;
  let detail = '';
  for (let i = 0; i < 20; i += 1) {
    await wait(500);
    const r = await fetchRow(code);
    if ((r.state?.game?.turnSerial ?? 0) > serialBefore) {
      saved = true;
      detail = `version ${rowBefore.version}→${r.version} · serial ${serialBefore}→${r.state?.game?.turnSerial}`;
      break;
    }
    if (await B.locator('.bt-pass').count()) await B.locator('.bt-pass').click().catch(() => {});
  }
  check('② 막았던 저장을 풀면 정상 저장되고 판이 이어진다', saved, detail);
}
await B.unroute('**/rest/v1/diplomacy_rooms**').catch(() => {});

/* ── ③ 오래된 방 재사용 ── */
const staleCode = code;
const oldStamp = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
// 진짜 '버려진 방'을 만든다 — state.createdAt까지 5일 전으로 돌린다.
// (updated_at만 돌리면 state.createdAt이 방금이라 '최근 방'으로 옳게 판정된다 — 그 보호 장치도 확인하는 셈)
const before3 = await fetchRow(staleCode);
await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${staleCode}`, {
  method: 'PATCH',
  headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
  body: JSON.stringify({
    state: { ...before3.state, createdAt: Date.now() - 5 * 24 * 60 * 60 * 1000 },
    updated_at: oldStamp,
    status: 'finished',
  }),
});
const patched = await fetchRow(staleCode);
check(
  '③ 시험 방을 5일 전 버려진 방으로 되돌림(정리 대상)',
  Math.abs(Date.parse(patched.updated_at) - Date.parse(oldStamp)) < 60_000 &&
    Date.now() - (patched.state?.createdAt ?? 0) > 48 * 60 * 60 * 1000,
  `updated_at ${patched.updated_at} · state.createdAt ${new Date(patched.state?.createdAt ?? 0).toISOString()}`,
);

// 지금 48시간 넘게 갱신이 없는 방들 — createRoom이 이 중 하나를 되살려 써야 한다
const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
const staleList = await fetch(`${SB}/rest/v1/diplomacy_rooms?select=code&updated_at=lt.${cutoff}`, { headers: H }).then((r) => r.json());
const staleCodes = (Array.isArray(staleList) ? staleList : []).map((r) => r.code);
console.log('[stale]', staleCodes.length, '개 —', staleCodes.slice(0, 6).join(' '));
check('③ 정리 대상 방이 DB에 있다', staleCodes.includes(staleCode), `${staleCodes.length}개`);

const C = await mk('C');
await enterOnline(C);
const reused = await createRoomUi(C, '재사용');
check(
  '③ 48시간 지난 방의 코드를 되살려 새 방을 만든다(새 코드를 뽑지 않음)',
  staleCodes.includes(reused),
  `새 방 코드 ${reused} · 정리 대상 ${staleCodes.length}개`,
);
const revived = await fetchRow(reused);
const hostId = revived?.state?.hostId;
check(
  '③ 되살린 방은 새 방장·새 좌석·lobby로 초기화',
  revived?.status === 'lobby' && revived?.state?.seats?.length === 1 && revived?.state?.seats?.[0]?.name === '재사용' && !!hostId,
  `status=${revived?.status} seats=${revived?.state?.seats?.length} version=${revived?.version} code=${reused}`,
);
check(
  '③ 되살린 방의 활동 시각이 방금으로 갱신',
  Date.now() - Date.parse(revived?.updated_at ?? '') < 5 * 60 * 1000,
  revived?.updated_at,
);

/* ── v8.5 ④ 코드를 되살려 쓴 다른 판 — 옛 기기 세션이 복귀하지 않는다 ── */
{
  const instanceB = revived?.state?.instanceId;
  check(
    'v8.5 되살린 방은 새 판 ID를 받는다(코드만 재사용)',
    typeof instanceB === 'string' && instanceB.length >= 8 && instanceB !== instanceA,
    `이전 ${String(instanceA ?? '').slice(0, 12)}… → 이후 ${String(instanceB ?? '').slice(0, 12)}…`,
  );

  const hostSeat = revived?.state?.seats?.[0];
  const mkSession = (instanceId) => ({ code: reused, seat: hostSeat, instanceId, ts: Date.now() });
  /** 세션 표식을 심고 온라인 화면까지 들어가 본다 — 복귀하면 방 코드 카드가, 아니면 새 방 화면이 나온다 */
  const tryResume = async (session) => {
    const p = await mk(`D-${String(session.instanceId).slice(0, 6)}`);
    await p.evaluate((s) => localStorage.setItem('wd.online', JSON.stringify(s)), session);
    await p.goto(URL, { waitUntil: 'networkidle' });
    // 표식이 남아 있으면 앱이 바로 온라인 화면으로 들어간다 — 홈이면 모드 카드를 눌러 들어간다
    if (await p.locator('.mode-card', { hasText: '온라인 대전' }).count()) await enterOnline(p);
    await wait(2500);
    return {
      p,
      code: ((await p.locator('.room-code-card b').first().textContent().catch(() => '')) ?? '').trim(),
      create: await p.locator('.btn-primary', { hasText: '새 방 만들기' }).count(),
    };
  };

  const stale = await tryResume(mkSession('v8-4-old-instance'));
  check(
    'v8.5 옛 판 세션은 되살아난 방으로 복귀하지 않는다',
    stale.code === '' && stale.create >= 1,
    `방 카드 '${stale.code}' · 새 방 화면 ${stale.create}개`,
  );
  await stale.p.screenshot({ path: `${OUT}/${LABEL}-v85-stale-session.png` });
  const cleared = await stale.p.evaluate(() => localStorage.getItem('wd.online'));
  check('v8.5 옛 세션 표식은 지운다', cleared === null, String(cleared).slice(0, 40));

  const fresh = await tryResume(mkSession(instanceB));
  check(
    'v8.5 같은 판 세션은 그대로 복귀한다(정상 재접속 유지)',
    fresh.code === reused,
    `방 카드 '${fresh.code}'`,
  );
  await fresh.p.screenshot({ path: `${OUT}/${LABEL}-v85-same-session.png` });
}

const uniq = [...new Set(errors)];
check('콘솔·페이지 오류 0건(저장 실패 시험 구간 포함)', uniq.length === 0, uniq.slice(0, 3).join(' | '));
console.log(`[expected-while-blocked] ${barriered.length}건 (저장 실패 시험 구간 — 정상)`);

const passed = results.filter((r) => r.pass).length;
console.log(`\n[summary] ${passed}/${results.length} 통과 · ${LABEL}`);
if (passed !== results.length) {
  for (const r of results.filter((x) => !x.pass)) console.log('  ✗', r.name, r.detail);
  process.exitCode = 1;
}
await b.close();
