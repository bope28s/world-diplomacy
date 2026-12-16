/**
 * v9.4 온라인 검증 — 초대 링크(2기기) · 이미 시작된 방 안내 · 국가 변경 후 재대전.
 *
 * 흐름
 *  1) A가 방을 만들고 대기실의 초대 링크(`/join/{코드}`)를 확인 → 복사·공유(폴백 복사)
 *  2) B가 그 링크로 바로 입장 — 이름·나라 선택 화면 + 방 상태 안내, 이미 쓰인 나라는 잠김
 *  3) 게임 시작 뒤 C가 같은 링크로 들어오면 '이미 시작됐어요' 안내
 *  4) 검증용으로 서버 상태를 finished로 바꿔 결과 화면을 만든다
 *  5) A(방장) '국가 변경 후 재대전' → 두 기기 모두 대기실, 나라만 새로(중복 없음)
 *  6) B가 대기실에서 나라를 바꾸고, A가 시작 → 두 기기가 바뀐 나라로 새 판
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v94-online.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL = process.env.WD_URL ?? '';
let server = null;
if (!URL) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4192);
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
  };
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (/^\/join\/\d{4}\/?$/.test(url)) file = path.join(ROOT, 'index.html');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  URL = `http://127.0.0.1:${PORT}/`;
}
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const OUT = process.env.OUT ?? (process.env.WD_URL ? 'screens/v94-live' : 'screens/v94-local');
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
const api = (path, init = {}) =>
  fetch(`${SB}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  }).then((r) => r.json());

const A = await mk();
const B = await mk();
const wait = (ms) => A.waitForTimeout(ms);

/* 1) 방 만들기 → 초대 링크 */
await A.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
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
const inviteUrl = `https://world-diplomacy.vercel.app/join/${code}`;
const lobbyInvite = await A.evaluate(() => ({
  url: document.querySelector('.ib-url')?.textContent?.trim() ?? '',
  buttons: [...document.querySelectorAll('.invite-box button')].map((b) => b.textContent.trim()),
}));
check(lobbyInvite.url === inviteUrl, '대기실 — 초대 링크 형식', lobbyInvite.url);
check(lobbyInvite.buttons.some((b) => /링크 복사/.test(b)) && lobbyInvite.buttons.some((b) => /공유/.test(b)), '대기실 — 복사·공유 버튼', lobbyInvite.buttons.join(','));
await A.locator('.invite-box button', { hasText: '링크 복사' }).click();
await A.waitForTimeout(500);
const copied = await A.evaluate(() => ({
  label: document.querySelector('.invite-box button')?.textContent?.trim() ?? '',
  clip: navigator.clipboard ? 'yes' : 'no',
}));
check(/복사됨/.test(copied.label), '대기실 — 복사 피드백', `${copied.label} (clipboard ${copied.clip})`);
await A.locator('.invite-box button', { hasText: '공유' }).click();
await A.waitForTimeout(500);
const shared = await A.locator('.invite-box button').first().textContent();
check(/복사됨|공유됨/.test(shared ?? ''), '대기실 — 공유(막히면 복사 폴백)', (shared ?? '').trim());
await A.screenshot({ path: `${OUT}/online-01-lobby-invite.png` });

/* 2) B가 초대 링크로 바로 입장 */
await B.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await B.goto(`${URL.replace(/\/$/, '')}/join/${code}`, { waitUntil: 'networkidle' });
await B.waitForTimeout(2500);
const bInvite = await B.evaluate(() => ({
  url: location.pathname,
  card: document.querySelector('.invite-card')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  cls: document.querySelector('.invite-card')?.className ?? '',
  selected: document.querySelector('.rival.is-on b')?.textContent?.trim() ?? '',
  disabled: [...document.querySelectorAll('.rival[disabled] b')].map((b) => b.textContent.trim()),
  code: document.querySelector('input.code-input')?.value ?? '',
}));
check(bInvite.url === `/join/${code}`, '초대 링크 — 입장 화면으로 바로 연결', bInvite.url);
check(/is-ok/.test(bInvite.cls) && /이름과 나라/.test(bInvite.card), '초대 링크 — 입장 가능 안내', bInvite.card.slice(0, 50));
check(bInvite.code === code, '초대 링크 — 방 코드 자동 입력', bInvite.code);
check(!!bInvite.selected && bInvite.selected !== '한국', '초대 링크 — 빈 나라 자동 선택', `${bInvite.selected} (잠김: ${bInvite.disabled.join(',')})`);
check(bInvite.disabled.includes('한국'), '초대 링크 — 이미 고른 나라는 잠김', bInvite.disabled.join(','));
await B.screenshot({ path: `${OUT}/online-02-invite-entry.png` });
await B.locator('.card button.btn-ghost', { hasText: '참가' }).click();
await B.waitForSelector('.room-code-card b', { timeout: 20000 }).catch(() => {});
check((await B.locator('.room-code-card b').count()) > 0, '초대 링크 — 참가 성공');
await A.waitForTimeout(4200); // A는 폴링·구독으로 B의 입장을 받는다
const seats2 = await A.evaluate(() => document.querySelectorAll('.pick').length);
check(seats2 >= 2, 'A 대기실 — B 입장 반영', `${seats2}명`);
await A.screenshot({ path: `${OUT}/online-03-lobby-2p.png` });

/* 3) 게임 시작 → 이미 시작된 방 안내 */
const startBtn = A.locator('button', { hasText: '게임 시작' }).first();
if (await startBtn.count()) await startBtn.click();
await A.waitForTimeout(1800);
for (const p of [A, B]) {
  const goal = p.locator('.goal-card').first();
  if (await goal.count()) await goal.click();
  await p.waitForTimeout(500);
  const brief = p.locator('.brief-card button', { hasText: '확인' });
  if (await brief.count()) await brief.click();
  await p.waitForTimeout(300);
}
await wait(1200);
check((await A.locator('.bd').count()) > 0 && (await B.locator('.bd').count()) > 0, '두 기기 판 진입');

const C = await mk();
await C.goto(`${URL.replace(/\/$/, '')}/join/${code}`, { waitUntil: 'networkidle' });
await C.waitForTimeout(2500);
const cInvite = await C.evaluate(() => ({
  card: document.querySelector('.invite-card')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  disabled: !!document.querySelector('.card button.btn-ghost[disabled]'),
}));
check(/이미 시작/.test(cInvite.card), '초대 링크 — 이미 시작된 방 안내', cInvite.card.slice(0, 60));
check(cInvite.disabled, '초대 링크 — 시작된 방은 참가 버튼 잠김');
await C.screenshot({ path: `${OUT}/online-04-invite-started.png` });
await C.close();

/* 4) 결과 화면 만들기 — 서버 상태를 finished로(검증용) */
const rows = await api(`diplomacy_rooms?code=eq.${code}&select=code,version,status,state`);
const row = Array.isArray(rows) ? rows[0] : null;
check(!!row?.state?.game, '방 상태 읽기', `v${row?.version}`);
const state = row.state;
const oldInstance = state.instanceId;
const winner = state.game.players[0].id;
state.game.phase = 'finished';
state.game.winnerIds = [winner];
state.status = 'finished';
await api(`diplomacy_rooms?code=eq.${code}`, {
  method: 'PATCH',
  headers: { Prefer: 'return=representation' },
  body: JSON.stringify({ state, status: 'finished', version: (row.version ?? 0) + 1 }),
});
await wait(4500);
check((await A.locator('.result').count()) > 0, 'A 결과 화면', (await A.locator('.result-hero h1').textContent().catch(() => '')) ?? '');
check((await B.locator('.result').count()) > 0, 'B 결과 화면');
const aBtns = await A.evaluate(() => [...document.querySelectorAll('.result-actions button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
const bBtns = await B.evaluate(() => [...document.querySelectorAll('.result-actions button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
check(aBtns.some((t) => /국가 변경 후 재대전/.test(t)), 'A(방장) — 국가 변경 후 재대전 버튼', aBtns.join(' / '));
check(aBtns.some((t) => /즉시 재대전/.test(t)), 'A(방장) — 같은 국가 재대전 버튼도 유지');
check(!bBtns.some((t) => /재대전/.test(t)), 'B(참가자) — 재대전 버튼 없음', bBtns.join(' / '));
await A.screenshot({ path: `${OUT}/online-05-result.png` });

/* 5) 국가 변경 후 재대전 */
const beforeSeats = (await api(`diplomacy_rooms?code=eq.${code}&select=state`))?.[0]?.state?.seats ?? [];
await A.locator('.result-actions button', { hasText: '국가 변경 후 재대전' }).click();
await A.waitForTimeout(2500);
await B.waitForTimeout(2500);
const afterLobby = await api(`diplomacy_rooms?code=eq.${code}&select=status,state`);
const room = Array.isArray(afterLobby) ? afterLobby[0] : null;
const seatsAfter = room?.state?.seats ?? [];
check(room?.status === 'lobby' && !room?.state?.game, '국가 변경 — 서버가 대기실로', `${room?.status} · game ${room?.state?.game ? '있음' : '없음'}`);
check(seatsAfter.length === beforeSeats.length, '국가 변경 — 좌석 유지', `${seatsAfter.length}명`);
check(new Set(seatsAfter.map((s) => s.country)).size === seatsAfter.length, '국가 변경 — 나라 중복 없음', seatsAfter.map((s) => s.country).join(','));
check(seatsAfter.every((s, i) => s.country !== beforeSeats[i]?.country), '국가 변경 — 이전과 다른 나라', `${beforeSeats.map((s) => s.country).join(',')} → ${seatsAfter.map((s) => s.country).join(',')}`);
check(!!room?.state?.instanceId && room.state.instanceId !== oldInstance, '국가 변경 — 새 판 ID', `${String(oldInstance).slice(0, 8)} → ${String(room?.state?.instanceId).slice(0, 8)}`);
const aLobby = await A.evaluate(() => ({
  lobby: !!document.querySelector('.room-code-card'),
  picks: document.querySelectorAll('.ps-btn').length,
  invite: document.querySelector('.ib-url')?.textContent?.trim() ?? '',
  seats: document.querySelectorAll('.pick').length,
}));
check(aLobby.lobby, 'A — 대기실로 돌아옴');
check(aLobby.picks === 8 && aLobby.seats === seatsAfter.length, 'A — 나라 고르기·좌석 표시', `${aLobby.picks}개 버튼 · ${aLobby.seats}명`);
check(aLobby.invite.endsWith(`/join/${code}`), 'A — 대기실 초대 링크 유지', aLobby.invite);
await A.screenshot({ path: `${OUT}/online-06-lobby-newcountry.png` });
await B.waitForSelector('.room-code-card', { timeout: 20000 }).catch(() => {});
const bLobby = await B.evaluate(() => ({
  lobby: !!document.querySelector('.room-code-card'),
  picks: document.querySelectorAll('.ps-btn').length,
}));
check(bLobby.lobby && bLobby.picks === 8, 'B — 폴링으로 대기실 전환(자동)', `${bLobby.picks}개 버튼`);
await B.screenshot({ path: `${OUT}/online-07-lobby-B.png` });

/* 6) B가 나라를 바꾸고 A가 시작 */
const roomSeats = async () => (await api(`diplomacy_rooms?code=eq.${code}&select=state`))?.[0]?.state?.seats ?? [];
const bSeatBefore = seatsAfter.find((s) => s.id !== room?.state?.hostId) ?? seatsAfter[0];
const freeBtn = B.locator('.ps-btn:not([disabled]):not(.is-on)').first();
const freeLabel = ((await freeBtn.textContent()) ?? '').trim();
await freeBtn.click();
await B.waitForTimeout(2600);
const seatsNow = await roomSeats();
const bCountryAfter = seatsNow.find((s) => s.id === bSeatBefore?.id)?.country;
check(!!bCountryAfter && bCountryAfter !== bSeatBefore?.country, 'B — 대기실에서 나라 변경', `${bSeatBefore?.country} → ${bCountryAfter}`);
check(new Set(seatsNow.map((s) => s.country)).size === seatsNow.length, 'B — 나라 변경 뒤에도 중복 없음', seatsNow.map((s) => s.country).join(','));
await A.waitForTimeout(1200);
const startBtn2 = A.locator('button', { hasText: '게임 시작' }).first();
await startBtn2.click();
await A.waitForTimeout(2000);
for (const p of [A, B]) {
  const goal = p.locator('.goal-card').first();
  if (await goal.count()) await goal.click();
  await p.waitForTimeout(500);
  const brief = p.locator('.brief-card button', { hasText: '확인' });
  if (await brief.count()) await brief.click();
  await p.waitForTimeout(300);
}
await A.waitForTimeout(1500);
const newGame = (await api(`diplomacy_rooms?code=eq.${code}&select=state`))?.[0]?.state;
const gameCountries = (newGame?.game?.players ?? []).filter((p) => !p.isAI).map((p) => p.country);
const seatCountries = (newGame?.seats ?? []).map((s) => s.country);
check((await A.locator('.bd').count()) > 0 && (await B.locator('.bd').count()) > 0, '새 판 — 두 기기 보드 진입');
const allCountries = (newGame?.game?.players ?? []).map((p) => p.country);
check(newGame?.game?.round === 1 || newGame?.game?.phase === 'goal', '새 판 — 라운드 초기화', `R${newGame?.game?.round ?? '?'}`);
check(
  gameCountries.length === seatCountries.length && gameCountries.every((c, i) => c === seatCountries[i]),
  '새 판 — 대기실 나라 그대로 시작',
  `${seatCountries.join(',')} / ${gameCountries.join(',')}`,
);
check(new Set(allCountries).size === allCountries.length, '새 판 — 나라 중복 없음', allCountries.join(','));
await A.screenshot({ path: `${OUT}/online-08-newcountry-board-A.png` });
await B.screenshot({ path: `${OUT}/online-09-newcountry-board-B.png` });

check(errors.length === 0, '콘솔 오류 0건', errors.slice(0, 2).join(' | '));

await browser.close();
if (server) server.close();
console.log(`\n[summary] ${results.filter(Boolean).length}/${results.length} 통과 · room ${code}`);
if (results.some((x) => !x)) process.exit(1);
