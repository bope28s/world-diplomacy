/**
 * v5.3 로컬 검증 — 즉시 무역 협상(역제안 창)·동맹/배신 UI·10라운드 완주·스크린샷
 * dist를 정적으로 띄우고 모바일 세로(390×844)로 조작한다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4175);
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

const LIVE = process.env.WD_LIVE === '1';
const server = LIVE
  ? null
  : http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    const ext = path.extname(file);
      res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
if (server) await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const URL = LIVE ? process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/' : `http://127.0.0.1:${PORT}/`;

const OUT = process.env.WD_OUT ?? (LIVE ? 'screens/v53-live' : 'screens/v53');
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const state = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });
const writeState = async (mut) => {
  await p.evaluate((fnBody) => {
    const raw = localStorage.getItem('wd.game.v6');
    if (!raw) return;
    const s = JSON.parse(raw);
    // eslint-disable-next-line no-new-func
    new Function('s', fnBody)(s);
    localStorage.setItem('wd.game.v6', JSON.stringify(s));
  }, mut);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(500);
  const resume = p.locator('.home-cta .btn-ghost');
  if (await resume.count()) {
    await resume.first().click();
    await wait(500);
  }
};
const closeSheet = async () => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(200);
  }
};
const dismissBidResult = async () => {
  const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
  if (await btn.count()) {
    await btn.first().click().catch(() => {});
    await wait(300);
  }
};
// AI가 협상 창을 띄웠으면 거절하고 계속 진행
let dealShots = 0;
const clearDeal = async () => {
  if (await p.locator('.overlay[aria-label*="협상"]').count()) {
    dealShots += 1;
    if (dealShots <= 4) await shot(`11b-deal-during-play-${dealShots}`);
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    else await p.locator('.overlay[aria-label*="협상"] .btn-primary').first().click().catch(() => {});
    await wait(450);
    return true;
  }
  return false;
};

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(600);
await shot('01-home');

// 규칙 도움말
await p.locator('.home-foot .btn-quiet', { hasText: '규칙' }).click();
await wait(350);
await shot('02-rules');
const rulesText = await p.locator('.rules-list').innerText();
await closeSheet();

await p.locator('.home-cta .btn-primary').click();
await wait(600);
await p.locator('.goal-card').first().click();
await wait(1800);
await shot('03-play');
await clearDeal();

// ── (1) AI에게 제안 → 역제안 확인 창(즉시 협상)
let gotDeal = false;
for (let attempt = 0; attempt < 4 && !gotDeal; attempt += 1) {
  if (await clearDeal()) continue;
  const s = await state();
  if (!s || s.activeId !== s.myId) {
    await wait(300);
    continue;
  }
  await p.locator('.bact.act-trade').click();
  await wait(300);
  await shot(`04-trade-sheet-${attempt}`);
  const inc = async (label) => {
    const b = p.getByLabel(label, { exact: false });
    if (await b.count()) await b.first().click();
  };
  await inc('에너지 주기 늘리기');
  await inc('기술 받기 늘리기');
  await inc('기술 받기 늘리기');
  const go = p.locator('.sheet .btn-primary', { hasText: '무역 제안' });
  if (await go.count()) {
    await go.first().click();
    await wait(700);
    gotDeal = (await p.locator('.overlay .deal-terms').count()) > 0;
    if (gotDeal) {
      await shot('05-deal-counter');
      const terms = await p.locator('.overlay .modal').innerText();
      console.log('[역제안 창]', terms.replace(/\n/g, ' | ').slice(0, 200));
      await p.locator('.overlay .modal .btn-primary', { hasText: '수락' }).first().click();
      await wait(600);
      const after = await state();
      console.log('역제안 수락 후 pendingDeal =', after.pendingDeal);
    } else {
      const toast = await p.locator('.toast').innerText().catch(() => '');
      console.log('[제안 결과]', toast);
      await closeSheet();
    }
  }
}

// ── (2) AI가 나에게 건 동맹 제안 → 즉시 협상 창
await writeState(`
  const ai = s.players.find((x) => x.isAI);
  s.round = 4;
  s.phase = 'play';
  s.pendingDeal = { fromId: ai.id, toId: s.myId, kind: 'alliance', give: {}, want: {}, chain: 0, note: '배신·해제 전까지 영구 동맹', counterLeft: 0 };
`);
await wait(400);
if (await p.locator('.overlay .deal-terms').count()) {
  await shot('06-deal-alliance');
  await p.locator('.overlay .modal .btn-primary', { hasText: '수락' }).first().click();
  await wait(600);
  const s = await state();
  console.log('동맹 체결 =', !!s.players.find((x) => x.id === s.myId)?.allyId, '· 별', s.players.find((x) => x.id === s.myId)?.stars);
}

// ── (3) 무역 제안 즉시 응답(수락) — AI가 건 무역
await writeState(`
  const ai = s.players.find((x) => x.isAI);
  const me = s.players.find((x) => x.id === s.myId);
  me.allyId = null;
  ai.allyId = null;
  s.pendingDeal = { fromId: ai.id, toId: s.myId, kind: 'trade', give: { energy: 2 }, want: { money: 5 }, chain: 0, note: 'AI가 먼저 무역을 걸어왔습니다.', counterLeft: 1 };
`);
await wait(400);
if (await p.locator('.overlay .deal-terms').count()) {
  await shot('07-deal-trade');
  await p.locator('.overlay .modal .btn-ghost', { hasText: '역제안' }).first().click();
  await wait(300);
  await shot('08-deal-counter-edit');
  await p.locator('.overlay .modal .btn-primary', { hasText: '역제안 보내기' }).first().click();
  await wait(700);
  const s = await state();
  console.log('역제안 즉답 후 pendingDeal =', s.pendingDeal, '· 토스트', await p.locator('.toast').innerText().catch(() => ''));
}

// ── (4) 동맹·배신 시트 + 배신 확인 창
await writeState(`
  const ai = s.players.find((x) => x.isAI);
  const me = s.players.find((x) => x.id === s.myId);
  s.pendingDeal = null;
  me.allyId = ai.id;
  ai.allyId = me.id;
  me.allySince = s.round;
  ai.allySince = s.round;
  me.firstAllianceDone = true;
  ai.firstAllianceDone = true;
  ai.res[s.players.find((x) => x.id === ai.id).country === 'DE' ? 'tech' : 'tech'] = 6;
  s.activeId = me.id;
`);
await wait(300);
await p.locator('.bact.act-ally').click();
await wait(350);
await shot('09-alliance-sheet');
await p.locator('.overlay .btn-danger', { hasText: '배신' }).first().click();
await wait(300);
await shot('10-betray-confirm');
const betrayBox = await p.locator('.overlay .betray-box').last().innerText();
console.log('[배신 확인]', betrayBox.replace(/\n/g, ' | ').slice(0, 260));
await p.locator('.overlay .btn-danger', { hasText: '배신 단행' }).first().click();
await wait(700);
const sBetray = await state();
const meB = sBetray.players.find((x) => x.id === sBetray.myId);
console.log('배신 후 =', { betrayCount: meB.betrayCount, ally: meB.allyId, starBreak: meB.starBreak, retaliation: !!meB.retaliationChoice });
await shot('11-after-betray');
await clearDeal();
await wait(200);

// 속보 우선순위 — 마지막 중요 속보가 1줄에 떠 있는지
await wait(300);
const ticker = await p.locator('.bn-text').innerText().catch(() => '');
const tickerImportant = await p.locator('.bn-text.is-important').count();
console.log('[속보 1줄]', ticker, '· 강조', tickerImportant > 0);

// ── (5) 별 내역 시트
await p.locator('.bd-stars').click();
await wait(350);
await shot('12-star-sheet');
await closeSheet();

// ── (6) 10라운드 완주
let guard = 0;
let acts = 0;
const rounds = new Set();
let lastRound = 0;
while (guard < 220) {
  guard += 1;
  if (await p.locator('.result').count()) break;
  await dismissBidResult();
  // 협상 창이 뜨면 거절하고 진행
  if (await p.locator('.overlay[aria-label*="협상"]').count()) {
    await clearDeal();
    continue;
  }
  const s = await state();
  if (!s) {
    await wait(200);
    continue;
  }
  if (s.phase === 'finished') break;
  rounds.add(s.round);
  if (s.round !== lastRound) {
    lastRound = s.round;
    if (s.round >= 6 && s.round <= 7) await shot(`13-round-${s.round}`);
  }
  if (s.activeId !== s.myId) {
    await wait(200);
    continue;
  }
  await clearDeal();
  const c = s.contract;
  const me = s.players.find((x) => x.id === s.myId);
  const canBid = c && c.round === s.round && !c.submitted.includes(s.myId) && me.res[c.resource] >= c.minBid;
  if (canBid) {
    await p.locator('.bd-contract').click();
    await wait(250);
    const btn = p.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
    if (await btn.count()) {
      await btn.first().click();
      acts += 1;
      await wait(700);
      await dismissBidResult();
      continue;
    }
    await closeSheet();
  }
  const devBtn = p.locator('.bact.act-dev');
  if ((await devBtn.count()) && !(await devBtn.isDisabled())) {
    await devBtn.click();
    await wait(200);
    const go = p.locator('.modal .btn-primary', { hasText: '발전하기' });
    if (await go.count()) {
      await go.first().click();
      acts += 1;
      await wait(500);
      continue;
    }
    await closeSheet();
  }
  const pass = p.locator('.bt-pass');
  if (await pass.count()) {
    await pass.click();
    acts += 1;
    await wait(350);
  } else {
    await wait(200);
  }
}
await wait(600);
await shot('14-result');
const finished = (await p.locator('.result').count()) > 0;
const hero = finished ? await p.locator('.result-hero .eyebrow').first().innerText().catch(() => '') : '';
const title = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
console.log('라운드', [...rounds].sort((a, b) => a - b).join(','), '· 행동', acts, '· 종료', finished, hero, title);
if (finished) {
  const sources = await p.locator('.rank-row').first().innerText().catch(() => '');
  console.log('[결과 카드]', sources.replace(/\n/g, ' | ').slice(0, 220));
}
console.log('규칙 도움말 — 유지비', /6~10R/.test(rulesText), '· 반복 배신', /2번째부터/.test(rulesText), '· 첫 동맹 별', /첫 동맹 \+1/.test(rulesText));
console.log('콘솔 오류', errors.length, errors.slice(0, 6));

await browser.close();
server?.close();
if (!finished) process.exit(1);
