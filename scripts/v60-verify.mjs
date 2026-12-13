/**
 * v6.0 검증 — 로컬 dist(또는 WD_URL)에서
 *  1) 홈 새 타이틀·아이콘 캡처
 *  2) 10라운드 완주 (콘솔 오류 0, 즉시 협상 창 처리)
 *  3) 온라인 2기기 — 사람끼리 무역 제안 → 즉시 협상 창 → 역제안 → 최종 수락 동기화, 동맹 동기화
 *
 *   node scripts/v60-verify.mjs           # 로컬 dist
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v60-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4188;
let base = LIVE;

if (!LIVE) {
  const ROOT = path.resolve('dist');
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
  const server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}

const OUT = process.env.WD_OUT ?? 'screens/v6';
fs.mkdirSync(OUT, { recursive: true });

const errors = [];
const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const make = async (w = 390, h = 844) => {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
  });
  await p.goto(base, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  return p;
};
const wait = (p, ms) => p.waitForTimeout(ms);
const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const stateOf = (p) =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });
const closeSheet = async (p) => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(p, 250);
  }
};
/** 즉시 협상 창 — 거절하고 진행 */
const dismissDeal = async (p) => {
  const box = p.locator('.overlay[aria-label*="협상"]');
  if (await box.count()) {
    const rej = box.locator('.btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    await wait(p, 350);
    return true;
  }
  return false;
};
const dismissBidResult = async (p) => {
  const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
  if (await btn.count()) {
    await btn.first().click().catch(() => {});
    await wait(p, 300);
    return true;
  }
  return false;
};

const PART = process.env.WD_PART ?? 'all';
const t0 = Date.now();
const stamp = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);

if (PART === 'all' || PART === 'solo') {
/* ───────── 1) 홈 — 새 타이틀·아이콘 ───────── */
const solo = await make();
await shot(solo, 'v6-00-home');
const heroTitle = (await solo.locator('.home-hero h1').innerText()).replace(/\s+/g, ' ').trim();
const eyebrow = await solo.locator('.home-hero .eyebrow').innerText();
const sub = await solo.locator('.home-hero .hero-sub').innerText();
const docTitle = await solo.title();
const iconOk = await solo.evaluate(async () => {
  const img = await fetch('/pwa-192.png');
  return img.ok && (img.headers.get('content-type') ?? '').includes('png');
});
console.log('홈 제목:', JSON.stringify({ heroTitle, eyebrow, sub, docTitle, iconOk }));

/* ───────── 2) 10라운드 완주 ───────── */
await solo.locator('.home-cta .btn-primary').click();
await wait(solo, 600);
await solo.locator('.goal-card').first().click();
await wait(solo, 2000);
await shot(solo, 'v6-01-start');

let guard = 0;
let acts = 0;
let deals = 0;
stamp('10라운드 시작');
const rounds = new Set();
while (guard < 200) {
  guard += 1;
  if (await solo.locator('.result').count()) break;
  if (await dismissDeal(solo)) {
    deals += 1;
    continue;
  }
  await dismissBidResult(solo);
  const s = await stateOf(solo);
  if (!s) {
    await wait(solo, 250);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.phase === 'goal') {
    if (await solo.locator('.goal-card').count()) {
      await solo.locator('.goal-card').first().click();
      await wait(solo, 500);
    }
    continue;
  }
  rounds.add(s.round);
  if (s.activeId !== s.myId) {
    await wait(solo, 200);
    continue;
  }
  const c = s.contract;
  const mine = s.players.find((x) => x.id === s.myId);
  if (c && c.round === s.round && !c.submitted.includes(s.myId) && mine.res[c.resource] >= c.minBid) {
    await solo.locator('.bact.act-contract').click({ force: true }).catch(() => {});
    await wait(solo, 300);
    const btn = solo.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
    if (await btn.count()) {
      await btn.first().click();
      acts += 1;
      await wait(solo, 900);
      await dismissBidResult(solo);
      if (await solo.locator('.overlay').count()) await closeSheet(solo);
      continue;
    }
    await closeSheet(solo);
  }
  const dev = solo.locator('.bact.act-dev');
  if ((await dev.count()) && !(await dev.isDisabled())) {
    await dev.click();
    await wait(solo, 250);
    const go = solo.locator('.modal .btn-primary', { hasText: '발전하기' });
    if (await go.count()) {
      await go.first().click();
      acts += 1;
      await wait(solo, 700);
      await dismissBidResult(solo);
      continue;
    }
    await closeSheet(solo);
  }
  const pass = solo.locator('.bt-pass');
  if (await pass.count()) {
    await pass.click();
    acts += 1;
    await wait(solo, 500);
  } else {
    await wait(solo, 200);
  }
}
stamp('10라운드 루프 종료');
await wait(solo, 600);
await shot(solo, 'v6-90-result');
const finished = (await solo.locator('.result').count()) > 0;
const final = await stateOf(solo).catch(() => null);
console.log(
  '완주:',
  JSON.stringify({
    finished,
    round: final?.round,
    acts,
    deals,
    rounds: [...rounds].sort((a, b) => a - b).join(','),
    winner: final?.winnerIds,
  }),
);

console.log('solo 완료', ((Date.now() - t0) / 1000).toFixed(0) + 's');
await solo.context().close();
}

if (PART === 'all' || PART === 'online') {
/* ───────── 3) 온라인 2기기 — 사람끼리 즉시 협상 ───────── */
const goOnline = async (p, countryLabel) => {
  await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await wait(p, 500);
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 1300);
  await p.locator('.rival', { hasText: countryLabel }).first().click();
  await wait(p, 300);
};
const isMine = async (p) => (await p.locator('.bd-turn.is-mine').count()) > 0;
const myTurn = async (p, tries = 15) => {
  for (let i = 0; i < tries; i += 1) {
    if (await isMine(p)) return true;
    if (await dismissDeal(p)) continue;
    if (await dismissBidResult(p)) continue;
    await wait(p, 400);
  }
  return false;
};
/** A 차례까지 — 협상 창·입찰 결과를 정리하고 상대 차례면 패스 */
const advanceToA = async (tries = 30) => {
  for (let i = 0; i < tries; i += 1) {
    for (const p of [A, B]) {
      if (await dismissDeal(p)) continue;
      if (await dismissBidResult(p)) continue;
    }
    if (await isMine(A)) return true;
    if (await isMine(B)) {
      const pass = B.locator('.bt-pass');
      if (await pass.count()) await pass.click().catch(() => {});
    }
    await wait(A, 600);
  }
  return await isMine(A);
};

const SB_URL = 'https://ushboobehhbdkxbqhygx.supabase.co';
const SB_KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
/** 방의 정본 상태(서버 저장분) — 두 기기 화면이 아니라 저장된 게임 상태로 확인 */
const roomState = async (c) => {
  const res = await fetch(`${SB_URL}/rest/v1/diplomacy_rooms?code=eq.${c}&select=state`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
  });
  const rows = await res.json();
  return rows?.[0]?.state ?? null;
};
const sumRoom = (room) => {
  const g = room?.game;
  if (!g) return null;
  return {
    round: g.round,
    turnIndex: g.turnIndex,
    pending: g.pendingDeal ? { from: g.pendingDeal.fromId, to: g.pendingDeal.toId, chain: g.pendingDeal.chain } : null,
    proposals: g.proposals.length,
    players: g.players.map((p) => ({ id: p.id, res: p.res, stars: p.stars, trades: p.stats.trades, ally: p.allyId })),
  };
};

const A = await make();
await goOnline(A, '한국');
await A.getByRole('button', { name: /새 방 만들기/ }).click();
await wait(A, 1800);
const code = (await A.locator('.room-code-card b').innerText()).trim();
console.log('방 코드', code);

const B = await make();
await goOnline(B, '미국');
await B.locator('.code-input').fill(code);
await B.getByRole('button', { name: '참가', exact: true }).click();
await wait(B, 2000);

await A.getByRole('button', { name: /게임 시작/ }).click();
await wait(A, 1800);
await wait(B, 1200);
for (const p of [A, B]) {
  for (let k = 0; k < 20; k += 1) {
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      break;
    }
    await wait(p, 400);
  }
  await wait(p, 900);
}
await wait(A, 1200);
await wait(B, 1200);
await shot(A, 'v6-91-online-a');
await shot(B, 'v6-92-online-b');

const brief = (g) => (g ? { my: g.myId, active: g.activeId, round: g.round, pending: !!g.pendingDeal, turn: g.turnIndex } : null);
console.log('온라인 시작', JSON.stringify({ a: brief(await stateOf(A)), b: brief(await stateOf(B)) }));
const turnA = await advanceToA();
console.log('A 차례', turnA, ((Date.now() - t0) / 1000).toFixed(0) + 's');

/** 무역 제안 UI — 상대 국가 선택 후 자원 주기/받기 조절 */
const offerTrade = async (p, targetLabel, giveSteps, wantSteps) => {
  await p.locator('.bact.act-trade').click();
  await wait(p, 400);
  await p.locator('.overlay .rival', { hasText: targetLabel }).first().click();
  await wait(p, 200);
  for (const [label, n] of giveSteps) {
    for (let i = 0; i < n; i += 1) await p.getByLabel(`${label} 늘리기`).click();
  }
  for (const [label, n] of wantSteps) {
    for (let i = 0; i < n; i += 1) await p.getByLabel(`${label} 늘리기`).click();
  }
  const go = p.locator('.sheet-cta .btn-primary', { hasText: '무역 제안' });
  await go.click();
  await wait(p, 1600);
};

await offerTrade(A, '미국', [['자금 주기', 2]], [['식량 받기', 1]]);
await wait(A, 1800);
await wait(B, 1800);
await shot(A, 'v6-93-online-a-waiting');
await shot(B, 'v6-94-online-b-deal');

const aDealUi = {
  banner: await A.locator('.bt-wait').innerText().catch(() => ''),
  devDisabled: await A.locator('.bact.act-dev').isDisabled().catch(() => null),
  tradeDisabled: await A.locator('.bact.act-trade').isDisabled().catch(() => null),
  passGone: (await A.locator('.bt-pass').count()) === 0,
  inboxBadge: await A.locator('.bt-offer').count(),
};
const bDealUi = {
  modal: await B.locator('.overlay[aria-label*="협상"]').count(),
  title: await B.locator('.overlay[aria-label*="협상"] h3').innerText().catch(() => ''),
  counterBtn: await B.locator('.overlay[aria-label*="협상"] .btn-ghost', { hasText: '역제안' }).count(),
};
console.log('A 대기 UI', JSON.stringify(aDealUi));
console.log('B 협상 창', JSON.stringify(bDealUi));

// B 역제안 — 식량 1 주고 자금 3 받기
await B.locator('.overlay[aria-label*="협상"] .btn-ghost', { hasText: '역제안' }).first().click();
await wait(B, 400);
await B.getByLabel('자금 받기 늘리기').click();
await wait(B, 150);
await B.locator('.overlay[aria-label*="협상"] .btn-primary', { hasText: '역제안 보내기' }).click();
await wait(B, 1800);
await wait(A, 1800);
await shot(A, 'v6-95-online-a-final');
await shot(B, 'v6-96-online-b-waiting');

const aFinal = {
  modal: await A.locator('.overlay[aria-label*="협상"]').count(),
  counterBtn: await A.locator('.overlay[aria-label*="협상"] .btn-ghost', { hasText: '역제안' }).count(),
  h3: await A.locator('.overlay[aria-label*="협상"] h3').innerText().catch(() => ''),
};
const bWait = { banner: await B.locator('.bt-wait').innerText().catch(() => '') };
console.log('A 최종 창', JSON.stringify(aFinal));
console.log('B 대기', JSON.stringify(bWait));

// A 수락 → 무역 성사·턴 넘김
await A.locator('.overlay[aria-label*="협상"] .btn-primary', { hasText: '수락' }).first().click();
await wait(A, 2200);
await wait(B, 2000);
await shot(A, 'v6-97-online-a-after');
const aAfter = await stateOf(A);
const bAfter = await stateOf(B);
const aMe = aAfter?.players.find((x) => x.id === aAfter.myId);
const bMe = bAfter?.players.find((x) => x.id === bAfter.myId);
console.log(
  '무역 결과',
  JSON.stringify({
    pendingA: aAfter?.pendingDeal,
    pendingB: bAfter?.pendingDeal,
    aTraded: aMe?.stats.trades,
    bTraded: bMe?.stats.trades,
    aFood: aMe?.res.food,
    aMoney: aMe?.res.money,
    bFood: bMe?.res.food,
    bMoney: bMe?.res.money,
  }),
);

// 동맹 즉시 협상 — 다음 A 차례에
const got = await advanceToA(30);
if (!got) console.log('동맹 시도 실패: A 차례 없음');
if (got) {
  await A.locator('.bact.act-ally').click();
  await wait(A, 400);
  await A.locator('.overlay .target-card', { hasText: '미국' }).locator('button', { hasText: '동맹 제안' }).click();
  await wait(A, 1800);
  await wait(B, 1800);
  await shot(A, 'v6-98-online-alliance-wait');
  await shot(B, 'v6-99-online-alliance-deal');
  const bAlliance = await B.locator('.overlay[aria-label*="동맹 협상"] h3').innerText().catch(() => '');
  const aBanner = await A.locator('.bt-wait').innerText().catch(() => '');
  await B.locator('.overlay[aria-label*="협상"] .btn-primary', { hasText: '수락' }).first().click();
  await wait(A, 2200);
  await wait(B, 2000);
  const aAlly = (await stateOf(A))?.players.map((p) => p.allyId ?? '-').join(',');
  const bAlly = (await stateOf(B))?.players.map((p) => p.allyId ?? '-').join(',');
  console.log('동맹', JSON.stringify({ bAlliance, aBanner, aAlly, bAlly }));
  await shot(A, 'v6-100-online-alliance-done');
}

const room = await roomState(code);
console.log('저장된 방 상태', JSON.stringify(sumRoom(room)));
console.log(
  '검증',
  JSON.stringify({
    pendingCleared: room?.game?.pendingDeal === null,
    proposalsEmpty: room?.game?.proposals.length === 0,
    tradeRecorded: room?.game?.players.every((p) => p.stats.trades === 0) === false,
    alliance: room?.game?.players.filter((p) => p.allyId).length,
  }),
);
const inbox = await A.locator('.bt-offer, .inbox').count();
console.log('편지함 UI 잔재', inbox);
}
console.log('\n콘솔 오류', errors.length, errors.slice(0, 6));
await browser.close();
if (errors.length) process.exitCode = 1;
