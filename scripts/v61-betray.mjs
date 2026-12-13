/**
 * v6.1 배신·동맹 수치 검증 — 세이브를 심어 실제 UI로 확인한다.
 *  1) 자금 특화국(중국)과 동맹 → 체결 즉시·매 라운드 +3, 화면 문구
 *  2) 배신 확인 창 — 탈취 상한 8 · 지금 탈취량 표시, 실행 후 +8
 *
 *   node scripts/v61-betray.mjs                 # 로컬 dist
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v61-betray.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4190;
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

const OUT = process.env.WD_OUT ?? 'screens/v61';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const stateOf = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });

await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(700);

// 호주로 시작 — 상대에 중국(자금 특화)이 들어가도록 다시 뽑기
await p.locator('.country-card', { hasText: '호주' }).first().click();
await wait(300);
for (let i = 0; i < 12; i += 1) {
  const rivals = await p.locator('.rival.is-on b').allInnerTexts();
  if (rivals.includes('중국')) break;
  await p.locator('.section-head .btn-quiet.small').click();
  await wait(200);
}
console.log('상대', JSON.stringify(await p.locator('.rival.is-on b').allInnerTexts()));
await p.locator('.home-cta .btn-primary').click();
await wait(700);
if (await p.locator('.goal-card').count()) {
  await p.locator('.goal-card').first().click();
  await wait(1500);
}

// 세이브 조작 — 중국과 동맹 상태, 내 차례로
await p.evaluate(() => {
  const KEY = 'wd.game.v6';
  const s = JSON.parse(localStorage.getItem(KEY));
  const me = s.players.find((x) => x.id === s.myId);
  const cn = s.players.find((x) => x.country === 'CN');
  me.allyId = cn.id;
  cn.allyId = me.id;
  me.allySince = s.round;
  cn.allySince = s.round;
  cn.res.money = 20;
  me.res.money = 10;
  s.activeId = me.id;
  s.turnOrder[s.turnIndex] = me.id;
  s.round = 4;
  localStorage.setItem(KEY, JSON.stringify(s));
  window.__expect = { meId: me.id, cnId: cn.id };
});
await p.reload({ waitUntil: 'networkidle' });
await wait(900);
const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await wait(1600);
}
for (let i = 0; i < 15; i += 1) {
  const ally = p.locator('.bact.act-ally');
  if ((await ally.count()) && (await ally.isEnabled())) break;
  await wait(400);
}
console.log('내 차례?', await p.locator('.bact.act-ally').isEnabled().catch(() => 'none'));
const s1 = await stateOf();
console.log('이어하기 상태', JSON.stringify({ round: s1?.round, my: s1?.myId, ally: s1?.players.find((x) => x.id === s1.myId)?.allyId }));

// 동맹·배신 창
await p.locator('.bact.act-ally').click();
await wait(500);
const cardText = await p.locator('.sheet .ally-card').innerText().catch(() => '');
console.log('동맹 카드', JSON.stringify(cardText.replace(/\s+/g, ' ')));
await p.screenshot({ path: `${OUT}/v61-10-ally-money.png` });

// 배신 확인 창
await p.locator('.sheet .ally-card .btn-danger', { hasText: '배신' }).first().click();
await wait(400);
const betrayBox = await p.locator('.sheet .betray-box').innerText().catch(() => '');
console.log('배신 확인', JSON.stringify(betrayBox.replace(/\s+/g, ' ')));
await p.screenshot({ path: `${OUT}/v61-11-betray-confirm.png` });

const before = await stateOf();
const meBefore = before.players.find((x) => x.id === before.myId).res.money;
await p.locator('.sheet .betray-box .btn-danger', { hasText: '배신 단행' }).first().click();
await wait(1200);
await p.screenshot({ path: `${OUT}/v61-12-betray-done.png` });
const after = await stateOf();
const meAfter = after.players.find((x) => x.id === after.myId).res.money;
const cnAfter = after.players.find((x) => x.country === 'CN').res.money;
console.log('배신 결과', JSON.stringify({ before: meBefore, after: meAfter, gained: meAfter - meBefore, cnLeft: cnAfter, betrayCount: after.players.find((x) => x.id === after.myId).betrayCount }));

// 동맹 체결 즉시 +3 — 새 게임 상태를 심어 실제 액션으로 확인
await p.evaluate(() => {
  const KEY = 'wd.game.v6';
  const s = JSON.parse(localStorage.getItem(KEY));
  const me = s.players.find((x) => x.id === s.myId);
  const cn = s.players.find((x) => x.country === 'CN');
  for (const x of s.players) {
    x.allyId = null;
    x.allySince = 0;
    x.noAllyUntil = 0;
    x.retaliationChoice = null;
    x.rejectedOffers = [];
  }
  me.betrayCount = 0;
  me.starBreak.betray = 0;
  me.firstAllianceDone = false;
  me.res.money = 5;
  cn.res.tech = 5;
  s.relations = {};
  s.round = 2;
  s.pendingDeal = null;
  s.activeId = me.id;
  s.turnOrder[s.turnIndex] = me.id;
  localStorage.setItem(KEY, JSON.stringify(s));
});
// 동맹 제안(중국 → 나)을 세이브에 심고 이어하기 → 협상 창 문구·수락 결과 확인
await p.evaluate(() => {
  const KEY = 'wd.game.v6';
  const s = JSON.parse(localStorage.getItem(KEY));
  const me = s.players.find((x) => x.id === s.myId);
  const cn = s.players.find((x) => x.country === 'CN');
  s.pendingDeal = {
    fromId: cn.id,
    toId: me.id,
    kind: 'alliance',
    give: {},
    want: {},
    chain: 0,
    note: '배신·해제 전까지 이어지는 영구 동맹 제안입니다.',
    counterLeft: 0,
  };
  localStorage.setItem(KEY, JSON.stringify(s));
});
await p.reload({ waitUntil: 'networkidle' });
await wait(900);
if (await p.locator('.home-cta .btn-ghost', { hasText: '이어하기' }).count()) {
  await p.locator('.home-cta .btn-ghost', { hasText: '이어하기' }).first().click();
}
const deal = p.locator('.overlay[aria-label*="동맹 협상"]');
let dealOk = false;
for (let i = 0; i < 20; i += 1) {
  if (await deal.count()) {
    dealOk = true;
    break;
  }
  await wait(400);
}
console.log('동맹 협상 창 표시', dealOk);
if (dealOk) {
  const txt = (await deal.innerText()).replace(/\s+/g, ' ');
  console.log('동맹 협상 창', JSON.stringify(txt.slice(0, 400)));
  await p.screenshot({ path: `${OUT}/v61-13-alliance-deal.png` });
  const s0 = await stateOf();
  const me0 = s0.players.find((x) => x.id === s0.myId);
  const before = { money: me0.res.money, food: me0.res.food, tech: me0.res.tech };
  await deal.locator('.btn-primary', { hasText: '수락' }).first().click();
  await wait(1500);
  const s1 = await stateOf();
  const me1 = s1.players.find((x) => x.id === s1.myId);
  const ally = s1.players.find((x) => x.id === me1.allyId);
  console.log(
    '동맹 체결 결과',
    JSON.stringify({ ally: ally?.country, before, after: { money: me1.res.money, food: me1.res.food, tech: me1.res.tech }, stars: me1.stars }),
  );
  await p.screenshot({ path: `${OUT}/v61-14-alliance-formed.png` });
}

console.log('\n콘솔 오류', errors.length, errors.slice(0, 6));
await browser.close();
if (errors.length) process.exitCode = 1;
