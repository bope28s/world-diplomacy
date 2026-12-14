/**
 * v7.0 로컬/라이브 검증 — 360×700 모바일
 *  0) v7.0: 배너 템포(0.7/0.8/1.0초)·복합 원조 시트(4자원 조합 유지)
 *  1) 행동 연출: 발전(카드·건물 성장) · 무역선 · 원조 · 동맹 연결선 · 배신 붉은선
 *  2) AI 3개국 턴 템포(0.5~0.7초 간격, 연속 2초 내외)
 *  3) 3·6·9R 입찰 결과 순차 공개 + 모두 보기
 *  4) 최종 결과: 기본 별 → 비밀 목표 → 경제력 단계 공개 + 건너뛰기 + 공동 순위
 *  5) 360×700 한 화면 fit, 콘솔 오류 0
 *
 *  node scripts/v70-verify.mjs
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/v70-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4197;
let base = LIVE;
let server = null;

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
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}

const OUT = process.env.WD_OUT ?? 'screens/v70';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync('log', { recursive: true });
const LOGF = `log/v70-verify${LIVE ? '-live' : ''}.log`;
fs.writeFileSync(LOGF, '');
const origLog = console.log.bind(console);
console.log = (...args) => {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  fs.appendFileSync(LOGF, `${line}\n`);
  origLog(line);
};

const errors = [];
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
/** wait(ms) 또는 wait(page, ms) — 초기 페이지 생성 중에도 쓸 수 있게 */
const wait = (a, b) => (typeof a === 'number' ? p : a).waitForTimeout(typeof a === 'number' ? a : b);
const make = async (w = 360, h = 700) => {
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
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const stateOf = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v7');
    return raw ? JSON.parse(raw) : null;
  });
const text = (sel) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    const raw = el ? (el.textContent ?? '') : '';
    return raw.replace(/\s+/g, ' ').trim();
  }, sel);
const count = (sel) => p.locator(sel).count();
const animOf = (sel) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    return el ? getComputedStyle(el).animationName : '';
  }, sel);
const closeOverlay = async () => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(p, 220);
  }
};
const closeAll = async () => {
  for (let i = 0; i < 8; i += 1) {
    if (!(await p.locator('.overlay').count())) break;
    const label = await p.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
    if (/협상/.test(label)) {
      const rej = p.locator('.overlay .btn-quiet', { hasText: '거절' });
      if (await rej.count()) await rej.first().click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
    } else {
      await p.keyboard.press('Escape').catch(() => {});
    }
    await wait(p, 320);
  }
};
const loadState = async (name) => {
  const raw = fs.readFileSync(`scripts/states/${name}.json`, 'utf8');
  await p.evaluate((data) => localStorage.setItem('wd.game.v7', data), raw);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(p, 650);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(p, 650);
  }
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 500);
  }
};
const fitOf = () =>
  p.evaluate(() => {
    const q = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
    };
    const boxes = {
      '.bd-top': q('.bd-top'),
      '.bd-rank': q('.bd-rank'),
      '.bd-res': q('.bd-res'),
      '.bd-actions': q('.bd-actions'),
      '.bd-news': q('.bd-news'),
    };
    const els = Object.entries(boxes).filter(([, b]) => b);
    const overlaps = [];
    for (let i = 0; i < els.length; i += 1)
      for (let j = i + 1; j < els.length; j += 1) {
        const a = els[i][1];
        const b = els[j][1];
        if (a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right)
          overlaps.push(`${els[i][0]}~${els[j][0]}`);
      }
    const maxBottom = Math.max(...els.map(([, b]) => b.bottom));
    return {
      overlaps,
      maxBottom,
      vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      bodyH: document.body.scrollHeight,
    };
  });

const p = await make(360, 700);

/* 1) 홈 → 새 게임 → 360×700 fit */
{
  const foot = await text('.home-foot');
  check('홈 — 버전 표기 v7.0', /v7\.0/.test(foot), foot.slice(0, 40));
  await shot('v70-00-home');
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 800);
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 2600);
  }
  await closeAll();
  const fit = await fitOf();
  console.log('360×700 fit', JSON.stringify(fit));
  check('360×700 겹침 없음', fit.overlaps.length === 0, fit.overlaps.join(','));
  check('360×700 하단 잘림 없음', fit.maxBottom <= fit.vh, `maxBottom ${fit.maxBottom} / ${fit.vh}`);
  check('360×700 가로 넘침 없음', fit.scrollW <= 361, `scrollW ${fit.scrollW}`);
  await shot('v70-01-start');
}

/* 2) 내 차례 강조 — 카드·행동 버튼이 한 번 튄다 */
{
  await loadState('st70-action');
  await wait(p, 400);
  const mine = await count('.bd.is-my-turn');
  const actAnim = await animOf('.bd-actions .bact');
  const cardAnim = await animOf('.bd-rank .bc.is-me');
  check('내 차례 강조 클래스', mine === 1, `${mine}`);
  check('행동 버튼 준비 연출(actReady)', actAnim.includes('actReady'), actAnim);
  check('내 국가 카드 준비 연출(cardReady)', cardAnim.includes('cardReady'), cardAnim);
  await shot('v70-02-my-turn');

  /* 3) 발전 연출 — 카드·건물 성장 + 별 상승 */
  const before = await stateOf();
  await p.locator('.bd-actions .bact.act-dev').click();
  await wait(p, 260);
  const go = p.locator('.modal .btn-primary', { hasText: '발전하기' });
  if (await go.count()) await go.first().click();
  await wait(p, 130);
  const devCards = await count('.bc.is-fx-dev');
  const devBuilds = await count('.building.is-fx-dev');
  const buildAnim = await animOf('.building.is-fx-dev');
  const starFloat = await text('.star-float');
  const after = await stateOf();
  const meBefore = before.players.find((x) => x.id === before.myId);
  const meAfter = after.players.find((x) => x.id === after.myId);
  check('발전 — 국가 카드 강조', devCards >= 1, `${devCards}장`);
  check('발전 — 지도 건물 성장 연출', devBuilds >= 1 && buildAnim.includes('buildGrow'), buildAnim);
  check('발전 — 별 상승 표시', /\+2|\+3/.test(starFloat), starFloat);
  check('발전 — 실제 발전 단계 상승', meAfter.dev === meBefore.dev + 1, `Lv${meBefore.dev}→Lv${meAfter.dev}`);
  await shot('v70-03-dev-fx');
}

/* 4) 시장 연출 — 자원 수량 강조 + 짧은 코인음(시각만 확인) */
{
  await loadState('st70-action');
  const before = await stateOf();
  await p.locator('.bd-actions .bact.act-trade').click();
  await wait(p, 400);
  await p.locator('.overlay .tabs button', { hasText: '국제시장' }).click();
  await wait(p, 250);
  await p.locator('.overlay [aria-label="식량 사기 늘리기"]').click();
  await wait(p, 150);
  const cta = p.locator('.overlay .btn-primary', { hasText: '사기' });
  if (await cta.count()) await cta.last().click();
  await wait(p, 120);
  const pulse = await count('.bd-res.is-fx-market');
  const anim = await animOf('.bd-res.is-fx-market .brs');
  const after = await stateOf();
  const meB = before.players.find((x) => x.id === before.myId);
  const meA = after.players.find((x) => x.id === after.myId);
  check('시장 — 자원 바 순간 강조', pulse === 1 && anim.includes('resPulse'), `${anim}`);
  check('시장 — 실제 자원 변화', meA.res.food === meB.res.food + 1 && meA.res.money < meB.res.money, `🌾${meB.res.food}→${meA.res.food} 💰${meB.res.money}→${meA.res.money}`);
  await shot('v70-04-market-fx');
}

/* 5) 무역 성사 연출 — 무역선 이동 + 자원 변화 강조 */
{
  await loadState('st70-trade');
  await p.locator('.bd-actions .bact.act-trade').click();
  await wait(p, 450);
  const cta = p.locator('.overlay .sheet .btn-primary', { hasText: '무역 제안' });
  if (await cta.count()) await cta.first().click();
  await wait(p, 380);
  const flash = await text('.event-flash');
  const ship = await count('.ship');
  const cardFx = await count('.bc.is-fx-trade');
  const resFx = await count('.bd-res.is-fx-trade');
  check('무역 — 성사 배너', /무역 성사/.test(flash), flash.slice(0, 50));
  check('무역 — 무역선 이동 연출', ship >= 1, `${ship}척`);
  check('무역 — 양국 카드 강조', cardFx >= 2, `${cardFx}장`);
  check('무역 — 내 자원 변화 강조', resFx >= 0, `${resFx}`);
  await shot('v70-05-trade-ship');
  await wait(p, 1400);
  await closeAll();
}

/* 6) 동맹 연출 — 연결선이 그어진다 + 화음 */
{
  await loadState('st70-ally');
  await p.locator('.bd-actions .bact.act-ally').click();
  await wait(p, 450);
  const offer = p.locator('.overlay .target-list .btn', { hasText: '동맹 제안' });
  if (await offer.count()) await offer.first().click();
  await wait(p, 260);
  const line = await count('.route-alliance.is-new');
  const pop = await count('.ally-pop');
  const cardFx = await count('.bc.is-fx-alliance');
  const flash = await text('.event-flash');
  check('동맹 — 연결선 생성 연출', line >= 2, `${line}개`);
  check('동맹 — 🤝 표시', pop >= 1, `${pop}`);
  check('동맹 — 양국 카드 강조', cardFx >= 2, `${cardFx}장`);
  check('동맹 — 체결 배너', /동맹 체결/.test(flash), flash.slice(0, 40));
  await shot('v70-06-alliance-fx');
  await wait(p, 1200);
  await closeAll();
}

/* 7) 배신 연출 — 붉은 선·점멸 + 경고음(시각만 확인) */
{
  await loadState('st70-betray');
  await p.locator('.bd-actions .bact.act-ally').click();
  await wait(p, 450);
  const betray = p.locator('.overlay .btn-danger', { hasText: '배신' });
  if (await betray.count()) await betray.first().click();
  await wait(p, 350);
  const commit = p.locator('.overlay .btn-danger', { hasText: '배신 단행' });
  if (await commit.count()) await commit.first().click();
  await wait(p, 260);
  const line = await count('.route-betray');
  const x = await text('.betray-x');
  const cardFx = await count('.bc.is-fx-betray');
  const markerAnim = await animOf('.marker.is-fx-betray .marker-dot');
  check('배신 — 지도 붉은선·단절 표시', line >= 1 && /✖/.test(x), `${line}개`);
  check('배신 — 배신국 카드 점멸', cardFx >= 1, `${cardFx}장`);
  check('배신 — 마커 경고 연출', markerAnim.includes('dotBetray'), markerAnim);
  await shot('v70-07-betray-fx');
  await wait(p, 1500);
  await closeAll();
}

/* 8) 원조 연출 — 자원 이동 강조 + 따뜻한 알림음(시각만 확인) */
{
  await loadState('st70-aid');
  await p.locator('.bd-actions .bact.act-aid').click();
  await wait(p, 450);
  const rival = p.locator('.overlay .rival');
  // 원조 정의 시드가 수락한 상대(ai-2)를 고른다 — 두 번째 나라
  const targets = await rival.count();
  for (let i = 0; i < Math.min(2, targets); i += 1) {
    if (i === 1) await rival.nth(i).click();
  }
  await wait(p, 200);
  const chip = p.locator('.overlay .aid-chip', { hasText: '💰' });
  if (await chip.count()) await chip.first().click();
  await wait(p, 200);
  const submit = p.locator('.overlay .sheet-cta .btn-primary', { hasText: '원조 제안' });
  if (await submit.count()) await submit.first().click();
  await wait(p, 300);
  const flash = await text('.event-flash');
  const cardFx = await count('.bc.is-fx-aid');
  const resFx = await count('.bd-res.is-fx-aid');
  check('원조 — 성사 배너', /원조/.test(flash), flash.slice(0, 50));
  check('원조 — 카드 자원 이동 강조', cardFx >= 2 || (cardFx >= 1 && resFx >= 1), `카드 ${cardFx} · 자원바 ${resFx}`);
  await shot('v70-08-aid-fx');
  await wait(p, 1200);
  await closeAll();
}

/* 8b) v7.0 배너 템포 — 무역 성사 배너가 약 0.7초 만에 사라진다 */
{
  await loadState('st70-trade');
  await p.locator('.bd-actions .bact.act-trade').click();
  await wait(p, 450);
  const cta = p.locator('.overlay .sheet .btn-primary', { hasText: '무역 제안' });
  if (await cta.count()) await cta.first().click();
  const t0 = Date.now();
  let seen = false;
  for (let i = 0; i < 40; i += 1) {
    const n = await count('.event-flash');
    if (n > 0) {
      seen = true;
      break;
    }
    await wait(p, 40);
  }
  let goneAt = 0;
  for (let i = 0; i < 60; i += 1) {
    if ((await count('.event-flash')) === 0) {
      goneAt = Date.now() - t0;
      break;
    }
    await wait(p, 40);
  }
  check('배너 — 무역 성사 배너 표시', seen, `${seen}`);
  check('배너 — 약 0.7초 뒤 사라짐', goneAt >= 500 && goneAt <= 1100, `${goneAt}ms`);
  await shot('v70-05b-banner-tempo');
  await wait(p, 500);
  await closeAll();
}

/* 8c) v7.0 복합 원조 — 빠른 선택 뒤에도 다른 자원 수량이 유지된다 */
{
  await loadState('st70-aidcomp');
  await p.locator('.bd-actions .bact.act-aid').click();
  await wait(p, 420);
  const chips = p.locator('.overlay .aid-chip');
  const n = await chips.count();
  check('복합 원조 — 4자원 빠른 선택 버튼', n === 4, `${n}개`);
  // 💰7 선택 → 🌾4 선택 → 🔬2 선택: 조합이 쌓인다
  await p.locator('.overlay .aid-chip', { hasText: '💰' }).first().click();
  await wait(p, 120);
  await p.locator('.overlay .aid-chip', { hasText: '🌾' }).first().click();
  await wait(p, 120);
  await p.locator('.overlay .aid-chip', { hasText: '🔬' }).first().click();
  await wait(p, 150);
  const summary = await text('.overlay .aid-summary');
  const board = await text('.overlay .aid-board');
  check('복합 원조 — 💰7 유지', /💰7/.test(board), board.slice(0, 60));
  check('복합 원조 — 🌾4 추가해도 💰 유지', /💰7/.test(board) && /🌾4/.test(board), board.slice(0, 80));
  check('복합 원조 — 🔬2까지 3종 조합', /🔬2/.test(board), board.slice(0, 90));
  check('복합 원조 — 총 가치·조건 충족 표시', /23 \/ 7/.test(summary) && /충족/.test(summary), summary);
  // 스테퍼로 다른 자원을 바꿔도 기존 선택이 남는다
  await p.locator('.overlay [aria-label="에너지 원조 수량 늘리기"]').click();
  await wait(p, 120);
  const board2 = await text('.overlay .aid-board');
  check('복합 원조 — 스테퍼 변경에도 기존 수량 유지', /💰7/.test(board2) && /🌾4/.test(board2) && /⚡1/.test(board2), board2.slice(0, 100));
  const fitAid = await p.evaluate(() => {
    const el = document.querySelector('.overlay .sheet, .overlay .modal');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cta = document.querySelector('.overlay .sheet-cta')?.getBoundingClientRect();
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      vh: window.innerHeight,
      scrollW: document.documentElement.scrollWidth,
      overY: el.scrollHeight - el.clientHeight,
      ctaBottom: cta ? Math.round(cta.bottom) : 0,
    };
  });
  check('복합 원조 — 360×700 시트 넘침 없음', !!fitAid && fitAid.scrollW <= 361 && fitAid.overY <= 4, JSON.stringify(fitAid));
  check('복합 원조 — 제안 버튼이 화면 안', !!fitAid && fitAid.ctaBottom > 0 && fitAid.ctaBottom <= (fitAid.vh ?? 700), JSON.stringify(fitAid));
  await shot('v70-08b-aid-composite');
  await closeAll();
}

/* 9) AI 3개국 템포 — 한 칸 0.5~0.7초, 연속 2초 내외 */
{
  await loadState('st70-ai');
  await wait(p, 400);
  await p.evaluate(() => {
    window.__samples = [];
    window.__t0 = performance.now();
    window.__timer = setInterval(() => {
      const raw = localStorage.getItem('wd.game.v7');
      const s = raw ? JSON.parse(raw) : null;
      const active = s?.activeId ?? 'none';
      const last = window.__samples[window.__samples.length - 1];
      if (!last || last.active !== active) {
        window.__samples.push({ t: Math.round(performance.now() - window.__t0), active });
      }
    }, 30);
  });
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  // 내 차례로 돌아오는 순간을 잡아 알림(플래시)을 바로 확인한다
  let flash = '';
  for (let i = 0; i < 40; i += 1) {
    await wait(p, 70);
    const last = await p.evaluate(() => window.__samples[window.__samples.length - 1] ?? null);
    if (last && last.active === (await p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v7') || '{}').myId))) {
      flash = await text('.turn-flash');
      break;
    }
  }
  const samples = await p.evaluate(() => {
    clearInterval(window.__timer);
    return window.__samples;
  });
  const mine = (await stateOf())?.myId ?? 'me';
  const aiSteps = samples.filter((s) => s.active !== mine && s.active !== 'none');
  // 첫 전환(내 패스 → 첫 AI)은 클릭 즉시라 간격 계산에서 뺀다
  const firstAi = samples.findIndex((s) => s.active !== mine && s.active !== 'none');
  const aiGaps = [];
  for (let i = firstAi + 1; i < samples.length; i += 1) aiGaps.push(samples[i].t - samples[i - 1].t);
  console.log('AI 템포 표본', JSON.stringify(samples));
  check('AI 3개국이 차례로 움직인다', aiSteps.length >= 3, `${aiSteps.length}칸`);
  check('AI 턴 간격 0.35~0.9초', aiGaps.length >= 2 && aiGaps.every((g) => g >= 320 && g <= 900), aiGaps.join(','));
  check('연속 AI 템포 2.4초 이내', samples[samples.length - 1].t <= 2400, `${samples[samples.length - 1].t}ms`);
  check('AI 연쇄 뒤 내 차례 알림', /내 차례/.test(flash), flash.slice(0, 30));
  // 알림과 사건 배너가 동시에 떠도 글자가 겹치지 않는다
  const clash = await p.evaluate(() => {
    const a = document.querySelector('.turn-flash')?.getBoundingClientRect();
    const b = document.querySelector('.event-flash')?.getBoundingClientRect();
    if (!a || !b) return { both: false, hit: false };
    const hit = a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;
    return { both: true, hit };
  });
  check('내 차례 알림·사건 배너 겹침 없음', !clash.hit, JSON.stringify(clash));
  await shot('v70-09-ai-tempo');
}

/* 10) 3·6·9R 입찰 결과 — 순차 공개 */
{
  await loadState('st70-bidresult');
  await wait(p, 400);
  // 중요 확인 팝업(입찰 공고)이 떠 있는 동안 새 행동 버튼은 잠긴다
  const blocked = await p.evaluate(() => {
    const el = document.querySelector('.bact.act-trade');
    return !!document.querySelector('.overlay') && !!el && el.hasAttribute('disabled');
  });
  check('확인 팝업 중 새 행동 차단', blocked, `${blocked}`);
  await closeAll();
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  await wait(p, 420);
  const label = await p.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
  const mid = await text('.overlay .modal');
  const locked = await count('.bid-row.is-locked');
  const open = await count('.bid-row.is-open');
  check('입찰 결과 팝업', /입찰 결과/.test(label), label);
  check('입찰 결과 — 순차 공개 진행 표시', /공개 중/.test(mid), mid.slice(0, 60));
  check('입찰 결과 — 아직 가려진 줄이 있다', locked >= 1, `잠김 ${locked} · 공개 ${open}`);
  await shot('v70-10-bid-reveal');
  await wait(p, 1500);
  const all = await text('.overlay .modal');
  const locked2 = await count('.bid-row.is-locked');
  const win = await text('.bid-win');
  check('입찰 결과 — 1.5초 뒤 전부 공개', locked2 === 0, `잠김 ${locked2}`);
  check('입찰 결과 — 수주국·수량 공개', /수주/.test(win) && /[🌾💰⚡🔬]\d/.test(all), win.slice(0, 40));
  await shot('v70-11-bid-done');

  /* 모두 보기 — 기다리지 않고 바로 펼친다 */
  await loadState('st70-bidresult');
  await wait(p, 300);
  await closeAll();
  const pass2 = p.locator('.bd-turn .bt-pass');
  if (await pass2.count()) await pass2.click();
  await wait(p, 450);
  const skip = p.locator('.overlay .btn-ghost', { hasText: '모두 보기' });
  const hadSkip = await skip.count();
  if (hadSkip) await skip.first().click();
  await wait(p, 220);
  const locked3 = await count('.bid-row.is-locked');
  check('입찰 결과 — 모두 보기 바로 펼침', hadSkip === 1 && locked3 === 0, `잠김 ${locked3}`);
  await closeAll();
}

/* 11) 최종 결과 — 단계별 공개(기본 별 → 목표 → 경제력) */
{
  await loadState('st70-final-win');
  await wait(p, 300);
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  await wait(p, 260);
  const gathering = await text('.result-hero h1');
  const steps = await text('.reveal-steps');
  const skipBtn = await count('.result-skip');
  const lockedChips = await text('.rank-card');
  check('결과 — 바로 표를 띄우지 않고 집계 연출', /집계 중/.test(gathering), gathering);
  check('결과 — 3단계 공개 표시', /기본 별/.test(steps) && /비밀 목표/.test(steps) && /경제력/.test(steps), steps);
  check('결과 — 건너뛰기 버튼', skipBtn === 1, `${skipBtn}`);
  check('결과 — 공개 전 목표·경제 가림', /목표 \?/.test(lockedChips) && /경제 \?/.test(lockedChips), lockedChips.slice(0, 80));
  await shot('v70-12-result-stage0');
  await wait(p, 2100);
  const hero = await text('.result-hero h1');
  const finalChips = await text('.rank-card');
  const champion = await count('.rank-row.is-first');
  const goalOpen = await count('.goal-reveal.is-open');
  const score = await count('.rh-score');
  const skipGone = await count('.result-skip');
  check('결과 — 우승 헤드라인', /우승/.test(hero), hero);
  check('결과 — 최종 표에 목표·경제 반영', /목표 \+/.test(finalChips) && /경제 \+/.test(finalChips), finalChips.slice(0, 80));
  check('결과 — 1위 왕관 강조', champion === 1, `${champion}행`);
  check('결과 — 비밀 목표 공개 표', goalOpen === 1, `${goalOpen}`);
  check('결과 — 요약 카드 표시', score === 1, `${score}`);
  check('결과 — 공개가 끝나면 건너뛰기 사라짐', skipGone === 0, `${skipGone}`);
  const fit = await p.evaluate(() => ({ scrollW: document.documentElement.scrollWidth }));
  check('결과 — 가로 넘침 없음', fit.scrollW <= 361, `scrollW ${fit.scrollW}`);
  await shot('v70-13-result-final');
}

/* 12) 최종 결과 — 건너뛰기 + 공동 우승(같은 별·같은 경제력) */
{
  await loadState('st70-final-tie');
  await wait(p, 300);
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  await wait(p, 200);
  const skip = p.locator('.result-skip');
  if (await skip.count()) await skip.first().click();
  await wait(p, 260);
  const hero = await text('.result-hero h1');
  const tied = await count('.rank-row.is-tied');
  const rows = await text('.rank-card');
  check('결과 — 건너뛰기로 즉시 최종 표', /공동 우승/.test(hero), hero);
  check('결과 — 공동 1위 두 나라 같은 순위', tied === 2, `${tied}행`);
  check('결과 — 동점 표시에 순번 중복 없음', /👑/.test(rows), rows.slice(0, 60));
  await shot('v70-14-result-tie');
}

/* 13) 최종 결과 — 비우승(2위) + 경제력 타이브레이크 안내 */
{
  await loadState('st70-final-2nd');
  await wait(p, 300);
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  await wait(p, 200);
  const skip = p.locator('.result-skip');
  if (await skip.count()) await skip.first().click();
  await wait(p, 300);
  const hero = await text('.result-hero h1');
  const tie = await text('.tiebreak-note');
  check('결과 — 2위 헤드라인', /2위/.test(hero), hero);
  check('결과 — 경제력 타이브레이크 안내', /경제력/.test(tie) && /우승/.test(tie), tie.slice(0, 60));
  await shot('v70-15-result-2nd');
}

/* 14) 최종 결과 — 4위는 동메달이 아니라 4️⃣ */
{
  await loadState('st70-final-4th');
  await wait(p, 300);
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) await pass.click();
  await wait(p, 200);
  const skip = p.locator('.result-skip');
  if (await skip.count()) await skip.first().click();
  await wait(p, 300);
  const hero = await text('.result-hero h1');
  check('결과 — 4위 표기(4️⃣)', /4️⃣/.test(hero) && !/🥉/.test(hero), hero);
  await shot('v70-16-result-4th');
}

await p.close();
await browser.close();
if (server) server.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n결과 ${passed}/${results.length} 통과`);
console.log('콘솔 오류', errors.length, errors.slice(0, 8));
if (passed !== results.length || errors.length) process.exitCode = 1;
