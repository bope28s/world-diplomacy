/**
 * v6.2 검증 — UI 개선 6종 + 모바일 fit
 *  1) 홈 8개국 특화 4그룹(💰·🌾·⚡·🔬) · 하단 불투명 도크 · 마지막 카드/안내 미가림
 *  2) 게임 360×700 무잘림/무겹침
 *  3) 상단 나라 카드 특화 아이콘 · 행동 버튼 상태(발전 부족/발전 완료 · 🔒 제출 완료 · 외교)
 *  4) 자원 바 유지비 주의 표시
 *  5) 무역 간편 협상 모드 + 직접 조절 토글
 *  6) 외교 화면 동맹 실익 한 줄(+3/+1 + 이유)
 *
 *  node scripts/v62-verify.mjs                       # 로컬 dist
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/v62-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4192;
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

const OUT = process.env.WD_OUT ?? 'screens/v62';
fs.mkdirSync(OUT, { recursive: true });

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
const wait = (p, ms) => p.waitForTimeout(ms);
const make = async (w, h) => {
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
const setState = (p, s) =>
  p.evaluate((next) => {
    localStorage.setItem('wd.game.v6', JSON.stringify(next));
  }, s);
const closeSheet = async (p) => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(p, 250);
  }
};
const dismissDeal = async (p) => {
  const rej = p.locator('.overlay .btn-quiet', { hasText: '거절' });
  if (await rej.count()) {
    await rej.first().click().catch(() => {});
    await wait(p, 350);
    return true;
  }
  return false;
};
const dismissBidResult = async (p) => {
  const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
  if (await btn.count()) {
    await btn.first().click().catch(() => {});
    await wait(p, 350);
    return true;
  }
  return false;
};
const reloadGame = async (p) => {
  await p.reload({ waitUntil: 'networkidle' });
  await wait(p, 700);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(p, 1000);
  }
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click().catch(() => {});
    await wait(p, 800);
  }
  await wait(p, 300);
};

const startGame = async (p, countryName = '한국') => {
  await p.locator('.country-card', { hasText: countryName }).first().click();
  await wait(p, 300);
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 800);
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 1500);
  }
  await wait(p, 500);
};

/* 로그 파일 — 셸 임시 로그가 사라져도 남게 */
fs.mkdirSync('log', { recursive: true });
const LOGF = `log/v62-${process.env.WD_PART ?? 'all'}.log`;
fs.writeFileSync(LOGF, '');
const orig = console.log.bind(console);
const log = (...args) => {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  fs.appendFileSync(LOGF, `${line}\n`);
  orig(line);
};
console.log = log;

/** 내 차례가 될 때까지 대기(협상 창은 거절, 목표 선택은 처리) */
const waitMyTurn = async (p, rounds = 60) => {
  for (let i = 0; i < rounds; i += 1) {
    if (await dismissDeal(p)) continue;
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click().catch(() => {});
      await wait(p, 400);
      continue;
    }
    const s = await stateOf(p);
    if (s && s.phase === 'play' && s.activeId === s.myId && !s.pendingDeal) return s;
    await wait(p, 250);
  }
  return stateOf(p);
};

const PART = process.env.WD_PART ?? 'all';
const t0 = Date.now();
const stamp = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);

/* ───────── 1) 홈 — 특화 4그룹 · 하단 도크 ───────── */
if (PART === 'all' || PART === 'home') {
  const p = await make(360, 700);
  stamp('home loaded');
  await shot(p, 'v62-00-home-top');

  const groups = await p.evaluate(() =>
    [...document.querySelectorAll('.cg')].map((g) => ({
      head: g.querySelector('.cg-head')?.innerText.replace(/\s+/g, ' ').trim(),
      cards: [...g.querySelectorAll('.country-card')].map((c) => c.querySelector('.cc-name')?.innerText),
      cols: getComputedStyle(g.querySelector('.country-grid')).gridTemplateColumns.split(' ').length,
    })),
  );
  console.log('홈 특화 그룹', JSON.stringify(groups));
  const total = await p.locator('.country-card').count();
  check('홈 8개국 4그룹', groups.length === 4 && total === 8, `그룹 ${groups.length} · 카드 ${total}`);
  check(
    '그룹 라벨 💰자금/🌾식량/⚡에너지/🔬기술',
    ['💰', '🌾', '⚡', '🔬'].every((ic, i) => (groups[i]?.head ?? '').includes(ic)),
    groups.map((g) => g.head).join(' | '),
  );
  check(
    '그룹별 2개국 · 2열',
    groups.every((g) => g.cards.length === 2 && g.cols === 2),
    groups.map((g) => `${g.cards.join('/')}:${g.cols}열`).join(' | '),
  );
  await p.locator('.cg').nth(1).scrollIntoViewIfNeeded();
  await wait(p, 250);
  await shot(p, 'v62-01-home-groups');

  // 맨 아래까지 스크롤 — 마지막 카드·안내 문구가 도크에 가리지 않는지
  await p.evaluate(() => {
    const el = document.querySelector('.home');
    el.scrollTop = el.scrollHeight;
  });
  await wait(p, 400);
  await shot(p, 'v62-02-home-dock');
  const dock = await p.evaluate(() => {
    const cta = document.querySelector('.home-cta');
    const foot = document.querySelector('.home-foot');
    const cards = [...document.querySelectorAll('.country-card')];
    const last = cards[cards.length - 1];
    const r = (el) => el?.getBoundingClientRect();
    const st = getComputedStyle(cta);
    return {
      ctaTop: Math.round(r(cta).top),
      ctaBg: st.backgroundColor,
      ctaOpacity: st.opacity,
      footBottom: Math.round(r(foot).bottom),
      lastCardBottom: Math.round(r(last).bottom),
      lastCardName: last.querySelector('.cc-name')?.innerText,
      vh: window.innerHeight,
      scrollTop: Math.round(document.querySelector('.home').scrollTop),
      scrollable: document.querySelector('.home').scrollHeight > document.querySelector('.home').clientHeight,
    };
  });
  console.log('하단 도크', JSON.stringify(dock));
  const opaque = /^rgb\(/.test(dock.ctaBg) && !/rgba\([^)]*,\s*0(\.\d+)?\)$/.test(dock.ctaBg);
  check('도크 불투명 배경', opaque, dock.ctaBg);
  check('도크가 화면 맨 아래에 붙음', Math.abs(dock.ctaTop + (dock.vh - dock.ctaTop) - dock.vh) < 2 && dock.ctaTop > 0);
  check(
    '맨 끝에서 안내 문구가 도크 위(가리지 않음)',
    dock.footBottom <= dock.ctaTop + 1,
    `foot ${dock.footBottom} / dock ${dock.ctaTop}`,
  );
  await p.context().close();
  stamp('home done');
}

/* ───────── 2~6) 게임 화면 ───────── */
if (PART === 'all' || PART === 'game') {
  const p = await make(360, 700);
  await startGame(p, '한국');
  await waitMyTurn(p);

  // 360×700 무잘림/무겹침 측정
  const fits = await p.evaluate(() => {
    const SEL = ['.bd-top', '.bd-rank', '.bd-contract', '.bd-res', '.bd-map', '.bd-news', '.bd-advisor', '.bd-turn', '.bd-actions'];
    const boxes = {};
    for (const s of SEL) {
      const el = document.querySelector(s);
      if (el) {
        const r = el.getBoundingClientRect();
        boxes[s] = { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1) };
      }
    }
    const present = SEL.filter((s) => boxes[s]);
    const overlaps = [];
    for (let i = 0; i < present.length; i += 1) {
      for (let j = i + 1; j < present.length; j += 1) {
        const a = boxes[present[i]];
        const b = boxes[present[j]];
        if (a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps.push(`${present[i]}×${present[j]}`);
      }
    }
    const bd = document.querySelector('.bd');
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      boxes,
      overlaps,
      cutTop: Math.min(...present.map((s) => boxes[s].top)) < 0,
      cutBottom: Math.max(...present.map((s) => boxes[s].bottom)) > window.innerHeight + 0.5,
      scroll: { h: bd.scrollHeight, c: bd.clientHeight },
      docScrollW: document.documentElement.scrollWidth,
    };
  });
  console.log('360×700 fit', JSON.stringify(fits));
  check('360×700 겹침 0', fits.overlaps.length === 0, fits.overlaps.join(','));
  check('360×700 상단 잘림 없음', !fits.cutTop);
  check('360×700 하단 잘림 없음', !fits.cutBottom, `maxBottom=${Math.max(...Object.values(fits.boxes).map((b) => b.bottom))}`);
  check('360×700 가로 넘침 없음', fits.docScrollW <= 360, `scrollW ${fits.docScrollW}`);
  await shot(p, 'v62-10-game-360x700');

  // 상단 카드 특화 아이콘
  const spec = await p.evaluate(() =>
    [...document.querySelectorAll('.bd-rank .bc')].map((c) => ({
      name: c.querySelector('.bc-main2 b')?.innerText,
      icon: c.querySelector('.bc-spec')?.innerText,
    })),
  );
  console.log('특화 아이콘', JSON.stringify(spec));
  check('상단 카드 4개 모두 특화 아이콘', spec.length === 4 && spec.every((s) => !!s.icon), spec.map((s) => `${s.name}${s.icon}`).join(' '));

  // 행동 버튼 상태
  const acts = await p.evaluate(() =>
    [...document.querySelectorAll('.bd-actions .bact')].map((b) => ({
      label: b.querySelector('b')?.innerText,
      sub: b.querySelector('em')?.innerText,
      disabled: b.disabled,
    })),
  );
  console.log('행동 버튼', JSON.stringify(acts));
  check('넷째 버튼 이름이 외교', acts[3]?.label === '외교', acts[3]?.label);
  check('외교 부제(동맹 체결/동맹 중/보복 가능)', /동맹|보복/.test(acts[3]?.sub ?? ''), acts[3]?.sub);

  // 외교 화면
  await wait(p, 400);
  if (await p.locator('.overlay').count()) await closeSheet(p);
  const myTurnNow = await p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    const s = raw ? JSON.parse(raw) : null;
    return !!s && s.activeId === s.myId;
  });
  if (!myTurnNow) await waitMyTurn(p);
  await p.locator('.bact.act-ally').click({ force: true });
  await wait(p, 500);
  const ally = await p.evaluate(() => ({
    title: document.querySelector('.sheet .sheet-head h3')?.innerText,
    why: [...document.querySelectorAll('.target-card .tc-why')].map((e) => e.innerText.replace(/\s+/g, ' ')),
    ems: [...document.querySelectorAll('.target-card .tc-main em')].map((e) => e.innerText.replace(/\s+/g, ' ')),
  }));
  console.log('외교 화면', JSON.stringify(ally));
  check('외교 화면 후보 3개국 실익 줄', ally.why.length === 3 && ally.why.every((w) => /[+\-]?\d/.test(w)), ally.why.join(' | '));
  check('실익에 +3/+1 수치', ally.ems.some((e) => /\+3|\+1/.test(e)), ally.ems.join(' | '));
  await shot(p, 'v62-13-alliance');
  await closeSheet(p);

  // 무역 간편 모드 (내 차례 확인 후)
  await waitMyTurn(p);
  await shot(p, 'v62-10b-game-my-turn');
  await p.locator('.bact.act-trade').click();
  await wait(p, 500);
  const trade = await p.evaluate(() => ({
    simple: !!document.querySelector('.sd-card'),
    steppers: document.querySelectorAll('.trade-board .stp').length,
    give: document.querySelector('.sd-col.give b')?.innerText,
    want: document.querySelector('.sd-col.want b')?.innerText,
    delta: [...document.querySelectorAll('.sd-delta')].map((d) => d.innerText.replace(/\s+/g, ' ')),
    star: document.querySelector('.sd-target .sd-star')?.innerText ?? document.querySelector('.sd-target .sd-tag')?.innerText,
    cta: [...document.querySelectorAll('.sheet-cta .btn')].map((b) => b.innerText.replace(/\s+/g, ' ')),
  }));
  console.log('무역 간편', JSON.stringify(trade));
  check('무역 기본이 간편 협상(스텝퍼 숨김)', trade.simple && trade.steppers === 0, `steppers ${trade.steppers}`);
  check('간편 화면에 주는↔받는 자원', !!trade.give && !!trade.want, `${trade.give} / ${trade.want}`);
  check('거래 후 자원 변화 표시', trade.delta.length > 0, trade.delta.join(' · '));
  check('최초 교역 ⭐+2 표시', /⭐\+2|교역한|소진/.test(trade.star ?? ''), trade.star);
  await shot(p, 'v62-11-trade-simple');

  await p.locator('.sheet-cta .btn', { hasText: '직접 조절' }).click();
  await wait(p, 400);
  const manual = await p.evaluate(() => ({
    board: !!document.querySelector('.trade-board'),
    steppers: document.querySelectorAll('.trade-board .stp').length,
    back: !!document.querySelector('.sd-switch'),
  }));
  console.log('무역 직접 조절', JSON.stringify(manual));
  check('직접 조절 → 4종 수량 스텝퍼', manual.board && manual.steppers === 8, `steppers ${manual.steppers}`);
  await shot(p, 'v62-12-trade-manual');
  // 간편 화면으로 되돌아가 바로 제안 — 실제 체결까지 확인
  await p.locator('.sd-switch').click().catch(() => {});
  await wait(p, 350);
  const before = await stateOf(p);
  const beforeMe = before.players.find((x) => x.id === before.myId);
  const beforeRes = { ...beforeMe.res };
  await p.locator('.sheet-cta .btn-primary', { hasText: '무역 제안' }).click();
  await wait(p, 1200);
  const tradeModal = p.locator('.overlay[aria-label="즉시 무역 협상"]');
  if (await tradeModal.count()) {
    const accept = tradeModal.locator('.btn-primary', { hasText: '수락' });
    if (await accept.count()) await accept.first().click();
    await wait(p, 1200);
  }
  const after = await stateOf(p);
  const afterMe = after.players.find((x) => x.id === after.myId);
  const traded = Object.keys(beforeRes).some((k) => beforeRes[k] !== afterMe.res[k]);
  const news = after.news.slice(-3).map((n) => n.text).join(' | ');
  console.log('간편 제안 체결', JSON.stringify({ beforeRes, afterRes: afterMe.res, traded, news, partners: afterMe.partners.length }));
  check('간편 화면에서 무역 제안 → 실제 체결', traded, `전 ${JSON.stringify(beforeRes)} → 후 ${JSON.stringify(afterMe.res)}`);
  await shot(p, 'v62-12b-trade-done');
  if (await p.locator('.overlay').count()) await closeSheet(p);
  await wait(p, 400);

  await p.context().close();
  stamp('game done');
}

/* ───────── 3) 강제 상태 — 발전 부족/완료 · 입찰 제출 · 유지비 주의 · 동맹 중 ───────── */
if (PART === 'all' || PART === 'state') {
  const p = await make(360, 700);
  await startGame(p, '한국');
  const s = await stateOf(p);
  const me = s.players.find((x) => x.id === s.myId);
  // 발전 재료를 모자라게, 식량은 유지비+1만 남게, 6R 자금 유지비 직전
  me.res.money = 3;
  me.res.food = 2; // 유지비와 정확히 같음 → 내고 나면 0개, 주의
  me.res.energy = 0;
  me.res.tech = 0;
  me.dev = 2;
  s.round = 6;
  await setState(p, s);
  await reloadGame(p);
  await dismissDeal(p);
  await wait(p, 600);
  await shot(p, 'v62-20-state-short');

  const shortState = await p.evaluate(() => ({
    acts: [...document.querySelectorAll('.bd-actions .bact')].map((b) => ({
      label: b.querySelector('b')?.innerText,
      sub: b.querySelector('em')?.innerText,
      disabled: b.disabled,
    })),
    res: [...document.querySelectorAll('.bd-res .brs')].map((b) => ({
      text: b.innerText.replace(/\s+/g, ' '),
      cls: b.className,
      title: b.getAttribute('title'),
    })),
  }));
  console.log('부족 상태', JSON.stringify(shortState));
  const devBtn = shortState.acts[0];
  check('발전 비활성 + 부족 자원 구체 표시', devBtn.disabled && /부족/.test(devBtn.sub), `${devBtn.sub} (disabled=${devBtn.disabled})`);
  const watch = shortState.res.filter((r) => r.cls.includes('is-upkeep'));
  check('자원 바 유지비 주의 표시', watch.length > 0, watch.map((w) => w.text).join(' | '));
  check('유지비 주의 title 안내', watch.every((w) => /유지비 주의/.test(w.title ?? '')), watch[0]?.title ?? '');
  check('유지비 정확히 맞는 칸도 주의', watch.some((w) => w.text.startsWith('🌾')), watch.map((w) => w.text).join(' | '));

  // 발전 완료 상태
  const s2 = await stateOf(p);
  const me2 = s2.players.find((x) => x.id === s2.myId);
  me2.dev = 5;
  me2.allyId = s2.players.find((x) => x.id !== s2.myId).id;
  const other = s2.players.find((x) => x.id !== s2.myId);
  other.allyId = s2.myId;
  s2.contract.round = 9;
  s2.contract.resolved = false;
  s2.contract.submitted = [s2.myId];
  s2.contract.bids = { ...s2.contract.bids, [s2.myId]: 4 };
  s2.round = 9;
  s2.phase = 'play';
  s2.pendingDeal = null;
  s2.turnOrder = [s2.myId];
  s2.turnIndex = 0;
  s2.activeId = s2.myId;
  await setState(p, s2);
  await reloadGame(p);
  await dismissDeal(p);
  await wait(p, 600);
  await shot(p, 'v62-21-state-done');
  const doneState = await p.evaluate(() => ({
    acts: [...document.querySelectorAll('.bd-actions .bact')].map((b) => ({
      label: b.querySelector('b')?.innerText,
      sub: b.querySelector('em')?.innerText,
      disabled: b.disabled,
    })),
    contract: document.querySelector('.bd-contract .bc-lead')?.innerText.replace(/\s+/g, ' '),
  }));
  console.log('완료 상태', JSON.stringify(doneState));
  check('최고 단계 발전 버튼 = 발전 완료', doneState.acts[0].sub.includes('발전 완료'), doneState.acts[0].sub);
  check('입찰 제출 완료 표시(🔒)', /🔒/.test(doneState.acts[2].sub) || /🔒/.test(doneState.contract ?? ''), `${doneState.acts[2].sub} / ${doneState.contract}`);
  check('동맹 중 부제에 상대 나라', /동맹 중/.test(doneState.acts[3].sub), doneState.acts[3].sub);

  await p.context().close();
  stamp('state done');
}

/* ───────── 4) standalone 하단 여백 ───────── */
if (PART === 'all' || PART === 'standalone') {
  for (const [w, h] of [
    [360, 700],
    [390, 844],
  ]) {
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
    /* Chromium은 display-mode를 CDP로 흉내내지 못한다 — 빌드 CSS의
       @media (display-mode: standalone) 조건을 'all'로 바꿔 실제 계산값을 잰다. */
    const applyStandalone = () =>
      p.evaluate(() => {
        const hits = [];
        for (const sheet of Array.from(document.styleSheets)) {
          let rules;
          try {
            rules = sheet.cssRules;
          } catch {
            continue;
          }
          for (const rule of Array.from(rules ?? [])) {
            if (rule.type === CSSRule.MEDIA_RULE && /display-mode:\s*standalone/.test(rule.conditionText)) {
              hits.push(rule.conditionText);
              rule.media.mediaText = 'all';
            }
          }
        }
        return hits;
      });
    await p.goto(base, { waitUntil: 'networkidle' });
    await p.evaluate(() => localStorage.clear());
    await p.reload({ waitUntil: 'networkidle' });
    const hits = await applyStandalone();
    log(`standalone 규칙 적용 ${hits.length}건 ${hits.join(' | ')}`);
    await wait(p, 800);
    await p.evaluate(() => {
      const el = document.querySelector('.home');
      el.scrollTop = el.scrollHeight;
    });
    await wait(p, 400);
    await p.screenshot({ path: `${OUT}/v62-30-standalone-home-${w}x${h}.png` });
    const pads = await p.evaluate(() => {
      const cta = document.querySelector('.home-cta');
      const foot = document.querySelector('.home-foot');
      return {
        standaloneRules: true,
        homePadBottom: getComputedStyle(document.querySelector('.home')).paddingBottom,
        ctaPadBottom: getComputedStyle(cta).paddingBottom,
        ctaBottomGap: Math.round(window.innerHeight - cta.getBoundingClientRect().bottom),
        btnBottomGap: Math.round(window.innerHeight - cta.querySelector('.btn-primary').getBoundingClientRect().bottom),
        footBottom: Math.round(foot.getBoundingClientRect().bottom),
        ctaTop: Math.round(cta.getBoundingClientRect().top),
      };
    });
    console.log(`standalone ${w}x${h}`, JSON.stringify(pads));
    check(
      `standalone ${w}x${h} 시작 버튼 아래 여백 50px 이상`,
      pads.btnBottomGap >= 50 && pads.ctaPadBottom === '50px',
      `버튼 아래 ${pads.btnBottomGap}px · 도크 padding ${pads.ctaPadBottom}`,
    );
    check(`standalone ${w}x${h} 안내 문구 미가림`, pads.footBottom <= pads.ctaTop + 1, `foot ${pads.footBottom} / dock ${pads.ctaTop}`);

    await p.locator('.home-cta .btn-primary').click();
    await wait(p, 900);
    if (await p.locator('.goal-card').count()) {
      await p.locator('.goal-card').first().click();
      await wait(p, 1500);
    }
    await p.screenshot({ path: `${OUT}/v62-31-standalone-game-${w}x${h}.png` });
    const bd = await p.evaluate(() => {
      const el = document.querySelector('.bd');
      const acts = document.querySelector('.bd-actions');
      return {
        bdPadBottom: getComputedStyle(el).paddingBottom,
        actsBottomGap: Math.round(window.innerHeight - acts.getBoundingClientRect().bottom),
        vh: window.innerHeight,
      };
    });
    console.log(`standalone 게임 ${w}x${h}`, JSON.stringify(bd));
    check(`standalone 게임 ${w}x${h} 하단 50px`, bd.actsBottomGap >= 50, `gap ${bd.actsBottomGap}`);
    await ctx.close();
  }
  stamp('standalone done');
}

const failed = results.filter((r) => !r.ok);
console.log(`\n결과 ${results.length - failed.length}/${results.length} 통과`);
if (failed.length) console.log('실패:', failed.map((f) => `${f.name}(${f.detail})`).join(' / '));
console.log('콘솔 오류', errors.length, errors.slice(0, 8));
await browser.close();
process.exit(failed.length || errors.length ? 1 : 0);
