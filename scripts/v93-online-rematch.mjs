/**
 * v9.3 온라인 즉시 재대전 — 2기기 검증.
 *
 * 흐름
 *  1) A가 방을 만들고 B가 들어와 2인 판 시작 → 두 기기 모두 비밀임무 선택
 *  2) 결과 화면을 빨리 만들기 위해 방 상태를 'finished'로 표시(서버 REST) — 화면이 결과로 넘어간다
 *  3) A(방장)에게만 [즉시 재대전] 버튼, B에게는 '방장이 시작합니다' 안내
 *  4) A가 누르면 같은 방·같은 좌석으로 새 판(phase goal) + 새 instanceId — 두 기기 모두 비밀임무 화면
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v93-online-rematch.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4190/';
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? 'screens/v93-live';
const results = [];
const check = (pass, name, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const mk = async (w = 390, h = 844) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 120)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 120)}`);
  });
  await page.goto(URL, { waitUntil: 'networkidle' });
  return page;
};
const A = await mk();
const B = await mk();
const wait = (ms) => A.waitForTimeout(ms);

const api = (path, init = {}) =>
  fetch(`${SB}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  }).then((r) => r.json());

/* 1) 방 만들기 → B 입장 → 시작 */
await A.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await A.reload({ waitUntil: 'networkidle' });
await A.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await A.locator('.home-cta .btn-primary').click();
await A.waitForTimeout(600);
const createBtn = A.locator('button', { hasText: '새 방 만들기' }).first();
if (await createBtn.count()) await createBtn.click();
await A.waitForSelector('.room-code-card b', { timeout: 20000 }).catch(() => {});
const code = ((await A.locator('.room-code-card b').first().textContent().catch(() => '')) ?? '').trim();
check(!!code, 'A 방 생성', code);
if (!code) {
  await browser.close();
  process.exit(1);
}

await B.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
await B.reload({ waitUntil: 'networkidle' });
await B.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
await B.locator('.home-cta .btn-primary').click();
await B.waitForTimeout(600);
// A가 한국을 골랐으니 B는 다른 나라로 참가한다(같은 나라 중복 불가)
const bCountry = B.locator('.rival', { hasText: '미국' }).first();
if (await bCountry.count()) await bCountry.click();
const codeInput = B.locator('input.code-input').first();
if (await codeInput.count()) {
  await codeInput.fill(code);
  await codeInput.press('Enter').catch(() => {});
}
const joinBtn = B.locator('button.btn-ghost', { hasText: '참가' }).first();
if (await joinBtn.count()) await joinBtn.click();
await B.waitForSelector('.room-code-card b', { timeout: 15000 }).catch(() => {});
if (!(await B.locator('.room-code-card b').count())) {
  await B.screenshot({ path: `${OUT}/online-rematch-B-join.png` });
  console.log('[B] 화면:', (await B.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 300));
}
const seats = await A.evaluate(() => document.querySelectorAll('.pick').length);
check(seats >= 2, 'B가 방에 들어옴', `${seats}명`);

const startBtn = A.locator('button', { hasText: '게임 시작' }).first();
if (await startBtn.count()) await startBtn.click();
await A.waitForTimeout(1500);
for (const p of [A, B]) {
  const goal = p.locator('.goal-card').first();
  if (await goal.count()) await goal.click();
  await p.waitForTimeout(400);
  const brief = p.locator('.brief-card button', { hasText: '확인' });
  if (await brief.count()) await brief.click();
  await p.waitForTimeout(300);
}
await wait(1200);
check(await A.locator('.bd').count() > 0 && (await B.locator('.bd').count()) > 0, '두 기기 판 진입');

/* 2) 결과 화면을 위해 서버 상태를 finished로 (검증용 표시) */
const rows = await api(`diplomacy_rooms?code=eq.${code}&select=code,version,status,state`);
const row = Array.isArray(rows) ? rows[0] : null;
check(!!row?.state?.game, '방 상태 읽기', `v${row?.version}`);
const state = row.state;
const winner = state.game.players[0].id;
state.game.phase = 'finished';
state.game.winnerIds = [winner];
state.status = 'finished';
await api(`diplomacy_rooms?code=eq.${code}`, {
  method: 'PATCH',
  headers: { Prefer: 'return=representation' },
  body: JSON.stringify({ state, status: 'finished', version: (row.version ?? 0) + 1 }),
});
await wait(4000);

check(await A.locator('.result').count() > 0, 'A 결과 화면', (await A.locator('.result-hero h1').textContent().catch(() => '')) ?? '');
check(await B.locator('.result').count() > 0, 'B 결과 화면');
const aBtn = A.locator('.result-actions .btn-gold');
const bBtn = B.locator('.result-actions .btn-gold');
check((await aBtn.count()) === 1, 'A(방장)에게 즉시 재대전 버튼');
check((await bBtn.count()) === 0, 'B(참가자)에게는 버튼 없음');
const hint = await B.locator('.rematch-hint').textContent().catch(() => '');
check(/방장/.test(hint ?? ''), 'B에게 방장 안내', (hint ?? '').trim().slice(0, 40));

const before = (await api(`diplomacy_rooms?code=eq.${code}&select=state`))?.[0]?.state?.instanceId ?? '';

/* 3) 즉시 재대전 */
await aBtn.first().click();
await A.waitForTimeout(2500);
await B.waitForTimeout(2000);
const aGoal = (await A.locator('.goal-card').count()) > 0;
const bGoal = (await B.locator('.goal-card').count()) > 0;
check(aGoal, 'A — 새 판 비밀임무 화면');
check(bGoal, 'B — 새 판 비밀임무 화면(자동으로 따라옴)');
const after = (await api(`diplomacy_rooms?code=eq.${code}&select=state,status`))?.[0];
check(!!after?.state?.instanceId && after.state.instanceId !== before, '새 판 ID 발급', `${before.slice(0, 8)} → ${String(after?.state?.instanceId).slice(0, 8)}`);
check(after?.state?.game?.phase === 'goal', '서버 게임 phase goal', after?.state?.game?.phase);
check(after?.state?.game?.players?.length === state.game.players.length, '좌석 수 유지', `${after?.state?.game?.players?.length}명`);
check((after?.state?.game?.round ?? 9) === 0 || after?.state?.game?.round === 1, '라운드 초기화', `R${after?.state?.game?.round}`);

await A.screenshot({ path: `${OUT}/online-rematch-A.png` });
await B.screenshot({ path: `${OUT}/online-rematch-B.png` });
check(errors.length === 0, '콘솔 오류 0건', errors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\n[summary] ${results.filter(Boolean).length}/${results.length} 통과 · room ${code}`);
if (results.some((x) => !x)) process.exit(1);
