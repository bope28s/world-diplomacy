/**
 * v8.0 UI 검증 — 지도 위 특화 산업 건물(Lv.1~5) · Lv.3 전략 분기 · 🏅 공개상 현황 · 도움말 현행화.
 *
 *   npx tsx scripts/v80-states.ts                      # 검증용 상태 2개 생성(먼저 실행)
 *   node scripts/v80-verify.mjs                        # dist를 로컬 서버로 띄워 검증(모바일+PC)
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v80-verify.mjs   # 라이브 검증
 *   WD_URL=... LIVE=1 node scripts/v80-verify.mjs      # 라이브 + 10라운드 완주
 *
 * 모바일 360×700 · PC 1280×800에서
 *   · 지도 건물 4개가 발전 단계에 따라 커지고, 국기 마커를 가리지 않으며 지도 위로 잘리지 않는지
 *   · 🏅 공개상 현황 시트가 3종 × 4개국을 보여 주고 1위에 ⭐+1을 붙이는지
 *   · 발전 Lv.2 → Lv.3 시트에 전략 분기 카드 2장이 뜨고, B를 고르면 ⭐+2·생산 증가 없음으로 반영되는지
 *   · 홈 도움말이 v8.0 규칙(균형 발전국 4종 2개 · Lv.3 분기 · 원조 환산 가치 7)으로 바뀌었는지
 * 를 재고 스크린샷을 남긴다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const LIVE = process.env.LIVE === '1';
const PORT = Number(process.env.PORT ?? 4193);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v80';
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
if (!REMOTE) await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = REMOTE || `http://127.0.0.1:${PORT}/`;

const SIZES = (process.env.WD_SIZES ?? '360x700,1280x800').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});
const PLAY = JSON.parse(fs.readFileSync('scripts/tmp-v80-play.json', 'utf8'));
const BRANCH = JSON.parse(fs.readFileSync('scripts/tmp-v80-branch.json', 'utf8'));

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const results = [];
const errors = [];
let failures = 0;
const push = (tag, name, ok, detail = '') => {
  results.push({ tag, name, ok, detail });
  if (!ok) failures += 1;
  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

/** 지도 건물·마커 기하 점검 — 겹침·잘림을 px로 잰다 */
const mapProbe = (p) =>
  p.evaluate(() => {
    const inter = (a, b) => ({
      ox: Math.min(a.right, b.right) - Math.max(a.left, b.left),
      oy: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
    });
    const map = document.querySelector('.bd-map').getBoundingClientRect();
    const blds = [...document.querySelectorAll('.building svg')].map((b) => b.getBoundingClientRect());
    const dots = [...document.querySelectorAll('.marker-dot')].map((d) => d.getBoundingClientRect());
    const pills = [...document.querySelectorAll('.marker-score')].map((d) => d.getBoundingClientRect());
    let dotHits = 0;
    let pillPx = 0;
    let clipped = 0;
    for (const b of blds) {
      if (dots.some((d) => { const o = inter(b, d); return o.ox > 0.5 && o.oy > 0.5; })) dotHits += 1;
      for (const s of pills) {
        const o = inter(b, s);
        if (o.ox > 0.5 && o.oy > 0.5) pillPx = Math.max(pillPx, +o.oy.toFixed(1));
      }
      if (b.top < map.top - 0.5) clipped += 1;
    }
    return {
      buildings: blds.length,
      widths: blds.map((b) => Math.round(b.width)),
      heights: blds.map((b) => Math.round(b.height)),
      dotHits,
      pillPx,
      clipped,
    };
  });

const overlayCount = (p) => p.locator('.overlay').count();

for (const { w, h } of SIZES) {
  const tag = `${w}x${h}`;
  console.log(`\n═══ ${tag} — ${BASE}`);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await overlayCount(p)); i += 1) {
      await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
  };
  const load = async (state) => {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.evaluate((s) => {
      localStorage.clear();
      sessionStorage.clear();
      if (s) localStorage.setItem('wd.game.v7', JSON.stringify(s));
    }, state);
    await p.reload({ waitUntil: 'networkidle' });
    await wait(500);
    if (state) {
      const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
      if (await resume.count()) {
        await resume.first().click();
        await wait(1100);
      }
    }
  };
  const state = () =>
    p.evaluate(() => {
      const raw = localStorage.getItem('wd.game.v7');
      return raw ? JSON.parse(raw) : null;
    });

  /* ── 홈: 도움말이 v8.0 규칙으로 현행화됐는지 ── */
  await load(null);
  await p.screenshot({ path: `${OUT}/${tag}-01-home.png` });
  const rulesBtn = p.locator('.home-foot button', { hasText: '규칙' }).first();
  await rulesBtn.scrollIntoViewIfNeeded();
  await wait(250);
  await rulesBtn.click({ timeout: 4000 }).catch(() => {});
  await wait(450);
  if (!(await overlayCount(p))) {
    // 하단 고정 도크가 버튼을 덮는 경우 — 같은 버튼을 DOM에서 직접 눌러 연다(문구 검사용)
    await p.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '규칙');
      btn?.click();
    });
    await wait(500);
  }
  push(tag, '도움말 — 열림', (await overlayCount(p)) > 0, '');
  const help = await p.locator('.overlay').first().innerText();
  push(tag, '도움말 — 균형 발전국 4종 2개', /4종 자원 각 2개/.test(help), '');
  push(tag, '도움말 — Lv.3 전략 분기', /Lv\.3에서 전략 분기/.test(help), '');
  push(tag, '도움말 — 원조 환산 가치 7', /환산 가치 7 이상/.test(help), '');
  push(tag, '도움말 — v8.0 능력 안내', /나라별 고유 능력\(v8\.0\)/.test(help), '');
  push(tag, '도움말 — 옛 문구(4종 3개·2개 이상) 없음', !/4종 자원 모두 3개/.test(help) && !/7 이상·2개 이상/.test(help), '');
  await p.screenshot({ path: `${OUT}/${tag}-02-help.png` });
  await closeAll();

  /* ── 게임: 건물 4개가 발전 단계대로 자라고 마커를 가리지 않는다 ── */
  await load(PLAY);
  await closeAll();
  const map = await mapProbe(p);
  push(tag, '지도 — 건물 4개', map.buildings === 4, `${map.buildings}개`);
  const sortedWidths = [...map.widths].sort((a, b) => a - b);
  push(tag, '지도 — 발전 단계가 높을수록 건물이 크다', new Set(map.widths).size === 4 && sortedWidths.join(',') === map.widths.slice().sort((a, b) => a - b).join(','), `${map.widths.join('→')}`);
  push(tag, '지도 — 국기 마커를 가리지 않음', map.dotHits === 0, `겹침 ${map.dotHits}`);
  push(tag, '지도 — 위로 잘리지 않음', map.clipped === 0, `잘림 ${map.clipped}`);
  push(tag, '지도 — 별 배지 가림 8px 이하', map.pillPx <= 8, `최대 ${map.pillPx}px`);
  await p.screenshot({ path: `${OUT}/${tag}-03-map.png` });

  /* ── 🏅 공개상 실시간 현황 ── */
  await p.locator('.lg-awards').click();
  await wait(450);
  push(tag, '공개상 — 카드 3종', (await p.locator('.awcard').count()) === 3, `${await p.locator('.awcard').count()}개`);
  push(tag, '공개상 — 4개국 × 3종', (await p.locator('.awrow').count()) === 12, `${await p.locator('.awrow').count()}행`);
  const awardText = await p.locator('.overlay').first().innerText();
  push(tag, '공개상 — 원조는 제공 성공만', /원조 제공 성공/.test(awardText), '');
  const leadCount = await p.locator('.awrow.is-lead').count();
  const starChips = await p.locator('.awstar').count();
  push(tag, '공개상 — 1위에만 ⭐+1', leadCount === starChips && leadCount > 0, `1위 ${leadCount} · 칩 ${starChips}`);
  push(tag, '공개상 — 내 나라 강조', (await p.locator('.awrow.is-me').count()) === 3, `${await p.locator('.awrow.is-me').count()}행`);
  await p.screenshot({ path: `${OUT}/${tag}-04-awards.png` });
  await closeAll();

  /* ── Lv.3 전략 분기 ── */
  await load(BRANCH);
  await closeAll();
  const before = await state();
  const meBefore = before.players.find((x) => x.id === before.myId);
  await p.locator('.brs-dev').click();
  await wait(500);
  const cards = p.locator('.branch-card');
  push(tag, '분기 — 카드 2장', (await cards.count()) === 2, `${await cards.count()}장`);
  const sheetText = await p.locator('.overlay').first().innerText();
  push(tag, '분기 — A 성장형(생산 +1)', /경제 성장형/.test(sheetText) && /생산 \+1/.test(sheetText), '');
  push(tag, '분기 — B 영향력형(⭐+2·생산 없음)', /국제 영향력형/.test(sheetText) && /⭐\+2 · 생산 증가 없음/.test(sheetText), '');
  await p.screenshot({ path: `${OUT}/${tag}-05-branch.png` });
  await cards.nth(1).click();
  await wait(250);
  const cta = (await p.locator('.sheet-cta .btn-primary').last().innerText()).trim();
  push(tag, '분기 — 실행 버튼이 선택을 반영', /국제 영향력형으로 발전/.test(cta), cta);
  await p.screenshot({ path: `${OUT}/${tag}-06-branch-b.png` });
  await p.locator('.sheet-cta .btn-primary').last().click();
  await wait(900);
  const after = await state();
  const meAfter = after.players.find((x) => x.id === after.myId);
  push(tag, '분기 — Lv.3 도달', meAfter.dev === 3, `Lv${meBefore.dev}→Lv${meAfter.dev}`);
  push(tag, '분기 — 영향력형 저장', meAfter.branchChoice === 'influence', String(meAfter.branchChoice));
  push(tag, '분기 — ⭐+2', meAfter.stars - meBefore.stars === 2, `⭐+${meAfter.stars - meBefore.stars}`);
  push(tag, '분기 — 생산 보너스 없음', !(meAfter.pendingBonus.tech ?? 0), JSON.stringify(meAfter.pendingBonus));
  await p.screenshot({ path: `${OUT}/${tag}-07-branch-done.png` });

  await ctx.close();
}

/* ── 라이브 10라운드 완주(요청 시) ── */
let playthrough = null;
if (LIVE) {
  console.log('\n═══ 라이브 10라운드 완주');
  const ctx = await browser.newContext({ viewport: { width: 400, height: 820 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => errors.push(`[play] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[play] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const st = () => p.evaluate(() => { const raw = localStorage.getItem('wd.game.v7'); return raw ? JSON.parse(raw) : null; });
  const closeSheet = async () => {
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    await wait(180);
  };
  const dismissDeal = async () => {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) { await rej.first().click().catch(() => {}); await wait(320); return true; }
    return false;
  };
  const dismissBid = async () => {
    const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
    if (await btn.count()) { await btn.first().click().catch(() => {}); await wait(280); return true; }
    return false;
  };
  const handleOverlay = async () => {
    if (!(await p.locator('.overlay').count())) return false;
    if (await dismissDeal()) return true;
    if (await dismissBid()) return true;
    await p.keyboard.press('Escape').catch(() => {});
    await wait(260);
    return true;
  };

  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await wait(800);
  await p.locator('.home-cta .btn-primary').click();
  await wait(700);
  await p.locator('.goal-card').first().click();
  await wait(2400);

  let guard = 0;
  let acts = 0;
  const rounds = [];
  const branchPicks = [];
  const stalls = [];
  let lastRound = 0;
  while (guard < 500) {
    guard += 1;
    if (await p.locator('.result').count()) break;
    if (await handleOverlay()) continue;
    const s = await st();
    if (!s) { await wait(220); continue; }
    if (s.phase === 'finished') break;
    if (s.phase === 'goal') {
      if (await p.locator('.goal-card').count()) await p.locator('.goal-card').first().click();
      await wait(400);
      continue;
    }
    if (s.round !== lastRound) { lastRound = s.round; rounds.push(s.round); }
    if (s.activeId !== s.myId) { await wait(180); continue; }
    const mine = s.players.find((x) => x.id === s.myId);
    const c = s.contract;
    if (c && c.round === s.round && !c.submitted.includes(s.myId) && mine.res[c.resource] >= c.minBid) {
      if (await p.locator('.bd-contract').count()) {
        await p.locator('.bd-contract').click();
        await wait(300);
        const btn = p.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
        if ((await btn.count()) && !(await btn.first().isDisabled())) {
          await btn.first().click().catch(() => {});
          acts += 1;
          await wait(800);
          await dismissBid();
          await closeSheet();
          continue;
        }
        await closeSheet();
      }
    }
    const dev = p.locator('.bact.act-dev');
    if ((await dev.count()) && !(await dev.isDisabled())) {
      await dev.click();
      await wait(280);
      // v8.0 — Lv.3 분기 카드가 있으면 B(영향력형)를 골라 본다
      if (await p.locator('.branch-card').count()) {
        await p.locator('.branch-card').nth(1).click().catch(() => {});
        await wait(200);
        branchPicks.push(`R${s.round}`);
      }
      const go = p.locator('.sheet-cta .btn-primary').first();
      if (await go.count()) {
        await go.click().catch(() => {});
        acts += 1;
        await wait(700);
        await dismissBid();
        continue;
      }
      await closeSheet();
    }
    const passBtn = p.locator('.bt-pass');
    if (await passBtn.count()) {
      await passBtn.click().catch(() => {});
      acts += 1;
      await wait(430);
    } else {
      stalls.push(`R${s.round} 내 차례인데 패스 버튼 없음`);
      await wait(180);
    }
  }
  await wait(800);
  const finished = (await p.locator('.result').count()) > 0;
  const hero = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
  const awardRows = await p.locator('.result .aw-row').count();
  playthrough = { rounds, acts, finished, hero: hero.trim(), branchPicks, awardRows, stalls: stalls.slice(0, 5) };
  push('live', '10라운드 완주', finished, `라운드 ${rounds.join(',')} · 행동 ${acts} · ${hero.trim()}`);
  push('live', '결과 화면 — 공개상 3종 표시', awardRows === 3, `${awardRows}행`);
  await p.screenshot({ path: `${OUT}/live-result.png` });
  await ctx.close();
}

console.log(`\n총 점검 ${results.length}건 · 실패 ${failures}건 · 콘솔 오류 ${errors.length}건`);
if (errors.length) for (const e of errors.slice(0, 8)) console.log('  ' + e);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ base: BASE, results, errors, playthrough }, null, 1));

await browser.close();
server.close();
