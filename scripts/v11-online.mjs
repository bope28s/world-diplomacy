/**
 * v11.0 온라인 2기기 검증 — 방 생성 → 2기기 입장 → 10라운드 완주 → 결과 일치 · 황금 항로 동기화
 *   + v11.0 상태(정세 집계·외교 기억)가 서버 세이브에 함께 저장되는지.
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v11-online node scripts/v11-online.mjs
 *   (WD_URL 없으면 dist/를 로컬에서 띄워 같은 흐름을 검사한다)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4198);
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (/^\/join\/\d{4}\/?$/.test(url)) file = path.join(ROOT, 'index.html');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  URL_ = `http://127.0.0.1:${PORT}/`;
}
const IS_LIVE = !!process.env.WD_URL;
/** 몇 라운드까지 실제로 주행할지 — 기본 4라운드 스모크(전체 완주는 FULL=1) */
const ROUNDS = process.env.FULL === '1' ? 10 : Number(process.env.ROUNDS ?? 4);
const LABEL = `R${ROUNDS}까지`;
const OUT = process.env.OUT ?? (IS_LIVE ? 'screens/v100-live' : 'screens/v100-local');
fs.mkdirSync(OUT, { recursive: true });
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];
const fetchRow = async (code) => {
  const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status,state`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const j = await r.json();
  return Array.isArray(j) ? j[0] : { error: j };
};

const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = async (label) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message.slice(0, 140)}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${label} console: ${m.text().slice(0, 140)}`));
  await p.goto(URL_, { waitUntil: 'networkidle' });
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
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
await B.locator('.rival', { hasText: '미국' }).first().click().catch(() => {});
await B.locator('.code-input').fill(code);
await B.locator('.btn-ghost', { hasText: '참가' }).first().click();
await B.waitForSelector('.room-code-card b', { timeout: 20000 });
for (let i = 0; i < 14; i += 1) {
  if ((await A.locator('.pick').count()) >= 2) break;
  await wait(700);
}
console.log('[lobby] A', await A.locator('.pick').count(), '· B', await B.locator('.pick').count());
await A.locator('.btn-primary', { hasText: '게임 시작' }).first().click();
await wait(2800);

const pickMission = async (p) => {
  const m = p.locator('.overlay[aria-label="비밀임무 선택"]');
  if (await m.count()) {
    const card = p.locator('.mission-card');
    if (await card.count()) await card.first().click().catch(() => {});
    await wait(400);
  }
};
await pickMission(A);
await pickMission(B);
await wait(2600);
console.log('[board] A', await A.locator('.bd').count(), '· B', await B.locator('.bd').count());

/* R1 보드 — 황금 항로 핀·선이 두 기기에 같은지 */
const pinOf = (p) => p.evaluate(() => ({ golden: document.querySelector('.line-pill.is-golden')?.textContent?.trim() ?? null, route: document.querySelectorAll('.route-golden').length, round: document.querySelector('.bd-round')?.textContent?.trim() ?? '', dock: document.querySelectorAll('.v10-dock .bact').length }));
await wait(1200);
const pinA = await pinOf(A);
const pinB = await pinOf(B);
check('온라인 — 두 기기 모두 지도 보드', (await A.locator('.bd').count()) === 1 && (await B.locator('.bd').count()) === 1);
check('온라인 — 황금 항로 핀 두 기기 동일', !!pinA.golden && pinA.golden === pinB.golden && pinA.route >= 1 && pinB.route >= 1, `A ${pinA.golden} / B ${pinB.golden}`);
check('온라인 — 두 기기 도크 6개(3×2)', pinA.dock === 6 && pinB.dock === 6, `${pinA.dock}/${pinB.dock}`);
await A.screenshot({ path: `${OUT}/online-board-a.png` });
await B.screenshot({ path: `${OUT}/online-board-b.png` });

const tidy = async (p) => {
  for (let i = 0; i < 3; i += 1) {
    const ov = p.locator('.overlay');
    if (!(await ov.count())) return false;
    // 비밀임무 선택
    const mc = p.locator('.mission-card');
    if (await mc.count()) { await mc.first().click().catch(() => {}); await wait(350); continue; }
    // 거절 가능한 협상 — 무역·동맹·원조 제안 팝업(aria-label이 '협상'이 아닐 수 있다)
    const rej = p.locator('.overlay .btn-quiet', { hasText: '거절' });
    if (await rej.count()) { await rej.first().click().catch(() => {}); await wait(300); continue; }
    // 닫기/확인 버튼이 있는 모달
    const primary = p.locator('.overlay .btn-primary, .overlay .btn-ghost', { hasText: /^(확인|닫기|알겠어요|좋아요|계속)$/ });
    if (await primary.count()) { await primary.first().click().catch(() => {}); await wait(300); continue; }
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
  }
  return true;
};

let guard = 0;
let passes = 0;
let goldenSeenMid = null;
let lastRound = 0;
while (guard < 420) {
  guard += 1;
  if (await A.locator('.result').count()) break;
  if (await B.locator('.result').count()) break;
  // 라운드 한계 도달 — 화면의 R표시를 읽어 멈춘다
  const roundTxt = await A.locator('.bd-round b').first().textContent().catch(() => '');
  const rn = Number((roundTxt ?? '').replace(/[^0-9]/g, '')) || 0;
  if (rn !== lastRound) {
    lastRound = rn;
    if (rn > ROUNDS) break;
  }
  let acted = false;
  for (const p of [A, B]) {
    if (await tidy(p)) { acted = true; break; }
    const pass = p.locator('.v10-dock .act-pass');
    if ((await pass.count()) && !(await pass.isDisabled().catch(() => true))) {
      if (!goldenSeenMid) {
        goldenSeenMid = await p.evaluate(() => ({ golden: !!document.querySelector('.line-pill.is-golden'), round: document.querySelector('.bd-round')?.textContent?.trim() ?? '' }));
      }
      await pass.click().catch(() => {});
      passes += 1;
      acted = true;
      await wait(520);
      break;
    }
  }
  if (!acted) await wait(400);
  if (guard % 20 === 0) {
    const st = await A.evaluate(() => ({
      r: document.querySelector('.bd-round')?.textContent?.replace(/\s+/g, '') ?? '',
      chip: document.querySelector('.v10-turnchip')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      ov: document.querySelectorAll('.overlay').length,
    })).catch(() => null);
    console.log('[drive]', guard, JSON.stringify(st), '· passes', passes);
  }
}

for (const p of [A, B]) for (let i = 0; i < 4; i += 1) await tidy(p);
await wait(1500);
// 결과 공개 연출이 끝날 때까지(건너뛰기 버튼이 사라질 때까지) 기다린다
for (let i = 0; i < 24; i += 1) {
  const skipA = await A.locator('.result-skip').count();
  const skipB = await B.locator('.result-skip').count();
  if (!skipA && !skipB) break;
  await wait(500);
}
await wait(500);

const resA = await A.evaluate(() => !!document.querySelector('.result'));
const resB = await B.evaluate(() => !!document.querySelector('.result'));
const row = await fetchRow(code);
const game = row?.state?.game ?? null;
const champOf = (p) => p.evaluate(() => ({
  rows: document.querySelectorAll('.result .rank-row').length,
  champion: document.querySelector('.result .rank-row.is-first .rname b')?.textContent?.trim() ?? '',
  stars: [...document.querySelectorAll('.result .rank-row .rname b')].map((el) => el.textContent.trim()).join(','),
}));
const txtA = await champOf(A);
const txtB = await champOf(B);
console.log('[drive] guard', guard, '· 패스', passes, '· DB', game?.phase, 'round', game?.round, '· mid', JSON.stringify(goldenSeenMid));
const full = process.env.FULL === '1';
if (full) {
  check('온라인 — 두 기기 결과 화면', resA && resB, `A ${resA} / B ${resB}`);
  check('온라인 — DB 최종 상태 finished · 10라운드', game?.phase === 'finished' && game?.round === game?.maxRounds, `${game?.phase} R${game?.round}/${game?.maxRounds}`);
  check('온라인 — 두 기기 우승국·4개국 순위 일치', txtA.champion.length > 0 && txtA.champion === txtB.champion && txtA.rows === 4 && txtB.rows === 4, `${txtA.champion} · ${txtA.stars}`);
} else {
  // v11.0 스모크 — 두 기기가 같은 라운드·같은 상태를 보고, 서버 세이브가 새 필드까지 저장하는지
  const viewOf = (p) => p.evaluate(() => ({
    round: document.querySelector('.bd-round')?.textContent?.replace(/\s+/g, '') ?? '',
    turn: document.querySelector('.v10-turnchip b')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    cards: [...document.querySelectorAll('.mn-card b')].map((el) => el.textContent.trim()).join(','),
  }));
  const vA = await viewOf(A);
  const vB = await viewOf(B);
  check('온라인 — 두 기기 같은 라운드·같은 나라 카드', vA.round === vB.round && vA.cards === vB.cards && vA.round.includes(String(Math.min(ROUNDS + 1, 10))), `A ${vA.round} / B ${vB.round} · ${vA.cards}`);
  check('온라인 — 서버 세이브가 라운드를 따라감', (game?.round ?? 0) >= ROUNDS, `DB R${game?.round}`);
}
check('온라인 — 최종 상태에 황금 항로 저장', Array.isArray(game?.goldenRoute) && game.goldenRoute.length === 2, JSON.stringify(game?.goldenRoute));
check(
  '온라인 — v11.0 정세 집계·외교 기억도 함께 저장',
  !!game?.flow && Array.isArray(game?.players) && game.players.every((x) => Array.isArray(x.memory)),
  `flow trades ${game?.flow?.trades} · memory ${game?.players?.reduce((n, x) => n + (x.memory?.length ?? 0), 0)}건`,
);
await A.screenshot({ path: `${OUT}/online-finish-a.png` });
await B.screenshot({ path: `${OUT}/online-finish-b.png` });

const passed = results.filter(Boolean).length;
console.log('\n콘솔 오류', errors.length ? JSON.stringify([...new Set(errors)].slice(0, 6)) : '0건');
console.log(`=== v11.0 온라인 ${passed}/${results.length} 통과 · ${IS_LIVE ? 'LIVE' : 'LOCAL'} ${URL_} ===`);
await b.close();
if (server) server.close();
process.exit(passed === results.length ? 0 : 1);
