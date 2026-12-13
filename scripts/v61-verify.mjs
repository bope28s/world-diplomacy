/**
 * v6.1 검증 — 로컬 dist(또는 WD_URL)에서
 *  1) 홈 8개국 카드 2열×4행 배치
 *  2) 호주 시작 → 지도 위 호주 마커·건물·라벨 위치 캡처
 *  3) 동맹·배신 창 새 수치(자금 +3, 탈취 8/4/4/3) 문구
 *  4) 10라운드 완주 (콘솔 오류 0)
 *  5) standalone(홈 화면 앱) 하단 여백 50px
 *
 *   node scripts/v61-verify.mjs                 # 로컬 dist
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v61-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4189;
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
const wait = (p, ms) => p.waitForTimeout(ms);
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
  await wait(p, 700);
  return p;
};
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

if (PART === 'all' || PART === 'home') {
/* ───────── 1) 홈 — 8개국 카드 ───────── */
const home = await make();
stamp('home loaded');
await shot(home, 'v61-00-home');
const cards = await home.locator('.country-card').count();
const flags = await home.locator('.country-card .cc-flag').allInnerTexts();
const grid = await home.evaluate(() => {
  const g = document.querySelector('.country-grid');
  const cs = g ? getComputedStyle(g) : null;
  const rect = g?.getBoundingClientRect();
  const cardsEls = [...document.querySelectorAll('.country-card')].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  });
  const rows = new Set(cardsEls.map((c) => c.y)).size;
  return { cols: cs?.gridTemplateColumns, rows, cardsEls, gridW: Math.round(rect?.width ?? 0), scrollW: document.documentElement.scrollWidth };
});
console.log('홈 카드', JSON.stringify({ cards, flags: flags.join(''), grid }));
await home.locator('.home-hero').scrollIntoViewIfNeeded();
await home.evaluate(() => window.scrollTo(0, 0));

/* ───────── 2) 호주로 시작 — 지도 마커 ───────── */
await home.locator('.country-card', { hasText: '호주' }).first().click();
await wait(home, 400);
await shot(home, 'v61-01-home-au-selected');
// 호주 상세 문구
const auDetail = await home.locator('.tiny-note').first().innerText();
console.log('호주 설명', JSON.stringify(auDetail));
await home.locator('.home-cta .btn-primary').click();
await wait(home, 700);
if (await home.locator('.goal-card').count()) {
  await home.locator('.goal-card').first().click();
  await wait(home, 1600);
}
await shot(home, 'v61-02-game-au');
const s0 = await stateOf(home);
const auMe = s0?.players.find((p) => p.id === s0.myId);
console.log('내 나라', JSON.stringify({ country: auMe?.country, res: auMe?.res, others: s0?.players.map((p) => p.country).join(',') }));

// 지도 위 마커 위치 — 화면 좌표와 지도 영역 대비 %
const markerInfo = await home.evaluate(() => {
  const stage = document.querySelector('.worldmap-stage');
  const ms = [...document.querySelectorAll('.worldmap-markers .marker')].map((el) => {
    const r = el.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    return {
      label: el.getAttribute('aria-label'),
      left: +((r.x + r.width / 2 - sr.x) / sr.width * 100).toFixed(1),
      top: +((r.y + r.height / 2 - sr.y) / sr.height * 100).toFixed(1),
    };
  });
  return { markup: ms, map: { w: Math.round(stage.getBoundingClientRect().width), h: Math.round(stage.getBoundingClientRect().height) } };
});
console.log('마커 %', JSON.stringify(markerInfo));
const mapShot = await home.locator('.worldmap').screenshot({ path: `${OUT}/v61-03-map-au.png` });
console.log('shot v61-03-map-au.png', !!mapShot);

stamp('map done');
/* ───────── 3) 동맹·배신 창 문구 ───────── */
await home.locator('.bact.act-ally').click().catch(() => {});
await wait(home, 500);
const allySheet = await home.locator('.sheet').innerText().catch(() => '');
console.log('동맹 창', JSON.stringify(allySheet.replace(/\s+/g, ' ').slice(0, 400)));
await shot(home, 'v61-04-ally-sheet');
await closeSheet(home);

stamp('sheet done');
/* ───────── 4) 10라운드 완주 ───────── */
let guard = 0;
let acts = 0;
const rounds = new Set();
while (guard < 220) {
  guard += 1;
  if (await home.locator('.result').count()) break;
  if (await dismissDeal(home)) continue;
  await dismissBidResult(home);
  const s = await stateOf(home);
  if (!s) {
    await wait(home, 250);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.phase === 'goal') {
    if (await home.locator('.goal-card').count()) {
      await home.locator('.goal-card').first().click();
      await wait(home, 500);
    }
    continue;
  }
  rounds.add(s.round);
  if (s.activeId !== s.myId) {
    await wait(home, 200);
    continue;
  }
  const c = s.contract;
  const mine = s.players.find((x) => x.id === s.myId);
  if (c && c.round === s.round && !c.submitted.includes(s.myId) && mine.res[c.resource] >= c.minBid) {
    await home.locator('.bact.act-contract').click({ force: true }).catch(() => {});
    await wait(home, 300);
    const btn = home.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
    if (await btn.count()) {
      await btn.first().click();
      acts += 1;
      await wait(home, 900);
      await dismissBidResult(home);
      if (await home.locator('.overlay').count()) await closeSheet(home);
      continue;
    }
    await closeSheet(home);
  }
  const dev = home.locator('.bact.act-dev');
  if ((await dev.count()) && !(await dev.isDisabled())) {
    await dev.click();
    await wait(home, 250);
    const go = home.locator('.modal .btn-primary', { hasText: '발전하기' });
    if (await go.count()) {
      await go.first().click();
      acts += 1;
      await wait(home, 700);
      await dismissBidResult(home);
      continue;
    }
    await closeSheet(home);
  }
  const pass = home.locator('.bt-pass');
  if (await pass.count()) {
    await pass.click();
    acts += 1;
    await wait(home, 500);
  } else {
    await wait(home, 200);
  }
}
stamp('loop done');
await wait(home, 600);
await shot(home, 'v61-90-result');
const final = await stateOf(home);
console.log(
  '완주',
  JSON.stringify({
    finished: (await home.locator('.result').count()) > 0,
    round: final?.round,
    acts,
    rounds: [...rounds].sort((a, b) => a - b).join(','),
    winner: final?.winnerIds,
    betrayals: final?.players.map((p) => p.stats.betrayals).join(','),
    alliances: final?.players.map((p) => p.stats.alliances).join(','),
  }),
);
await home.context().close();
stamp('home part done');
}

if (PART === 'all' || PART === 'standalone') {
/* ───────── 5) standalone 하단 여백 ───────── */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'display-mode', value: 'standalone' }],
  });
  await p.goto(base, { waitUntil: 'networkidle' });
  await wait(p, 800);
  const pads = await p.evaluate(() => {
    const get = (sel) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).paddingBottom : null;
    };
    const foot = document.querySelector('.home-cta');
    return {
      home: get('.home'),
      cta: get('.home-cta'),
      foot: get('.home-foot'),
      mode: window.matchMedia('(display-mode: standalone)').matches,
      ctaBottomGap: foot ? Math.round(window.innerHeight - foot.getBoundingClientRect().bottom) : null,
    };
  });
  await p.screenshot({ path: `${OUT}/v61-91-standalone-home.png` });
  console.log('standalone 여백', JSON.stringify(pads));

  // 게임 화면 하단 여백
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 900);
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 1500);
  }
  const bd = await p.evaluate(() => {
    const el = document.querySelector('.bd');
    const bar = document.querySelector('.action-bar');
    return {
      bd: el ? getComputedStyle(el).paddingBottom : null,
      bar: bar ? getComputedStyle(bar).paddingBottom : null,
      barBottomGap: bar ? Math.round(window.innerHeight - bar.getBoundingClientRect().bottom) : null,
    };
  });
  await p.screenshot({ path: `${OUT}/v61-92-standalone-game.png` });
  console.log('standalone 게임 여백', JSON.stringify(bd));
  await ctx.close();
}
}

console.log('\n콘솔 오류', errors.length, errors.slice(0, 6));
await browser.close();
if (errors.length) process.exitCode = 1;
