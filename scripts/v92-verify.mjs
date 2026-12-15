/**
 * v9.2 검증 — 가독성(글자 크기·밀도) · 자체 SVG 아이콘 · 시트 잘림 · 효과음 트리거.
 *
 *   node scripts/v92-verify.mjs                                   # dist 로컬 서버
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v92-verify.mjs
 *
 * 360×700(모바일) · 1280×800(PC)에서
 *  · 화면에 그려진 글자 중 11px 미만 0건, 본문 문단 12px 이상
 *  · 자원 바·4개국 카드·미리보기·시트·결과·지도 배지의 자체 SVG 아이콘(이모지 대체)
 *  · 바텀시트: 가로 넘침 0 · 하단 실행 버튼이 화면 안 · 스크롤로 끝까지 닿음
 *  · 보드: 가로 잘림 0 · 행동 버튼이 화면 안 · 지도 높이 132px 이상
 *  · 효과음: 행동 뒤 오실레이터 생성 > 0, 음소거 상태에서는 0
 *  · 콘솔 오류 0
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const PORT = Number(process.env.PORT ?? 4199);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v92-live';
const LABEL = process.env.LABEL ?? (REMOTE ? 'live' : 'local');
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
console.log(`[v92] ${LABEL} — ${BASE}`);

const read = (f) => JSON.parse(fs.readFileSync(`scripts/${f}`, 'utf8'));
const STATES = {
  r1: read('tmp-v91-r1.json'),
  r3: read('tmp-v91-r3bid.json'),
  r4: read('tmp-v91-r4.json'),
  ally: read('tmp-v91-ally.json'),
  deal: read('tmp-v91-deal.json'),
  final: read('tmp-v91-final.json'),
};

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  env: {
    ...process.env,
    LD_LIBRARY_PATH: [
      '/workspace/tmp-browser/libs/lib',
      '/workspace/.cache/chlibs/root/usr/lib/x86_64-linux-gnu',
      '/workspace/.cache/chlibs/root/lib/x86_64-linux-gnu',
      process.env.LD_LIBRARY_PATH,
    ]
      .filter(Boolean)
      .join(':'),
  },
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

/** 이모지 자원 글리프 — 화면 텍스트에 남아 있으면 아이콘 교체가 덜 된 것 */
const EMOJI_RES = /[💰🌾⚡🔬⭐]/u;

for (const { w, h } of (process.env.WD_SIZES ?? '360x700,1280x800')
  .split(',')
  .map((s) => s.split('x').map(Number))
  .map(([w, h]) => ({ w, h }))) {
  const tag = `${w}x${h}`;
  console.log(`\n═══ ${tag} — ${LABEL}`);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  // 효과음 계측 — AudioContext 오실레이터 생성 횟수를 센다
  await p.addInitScript(() => {
    window.__osc = 0;
    const Orig = window.AudioContext || window.webkitAudioContext;
    if (!Orig) return;
    const wrap = function (...args) {
      const c = new Orig(...args);
      const orig = c.createOscillator.bind(c);
      c.createOscillator = (...a) => {
        window.__osc += 1;
        return orig(...a);
      };
      return c;
    };
    window.AudioContext = wrap;
    if (window.webkitAudioContext) window.webkitAudioContext = wrap;
  });
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const shot = async (name) => {
    await p.screenshot({ path: `${OUT}/${tag}-${name}.png` });
    console.log('    shot', `${tag}-${name}.png`);
  };
  const load = async (state, clear = true) => {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    if (clear) {
      await p.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
    }
    await p.evaluate((s) => localStorage.setItem('wd.game.v7', JSON.stringify(s)), state);
    await p.reload({ waitUntil: 'networkidle' });
    await wait(420);
    const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
    if (await resume.count()) {
      await resume.first().click();
      await wait(850);
    }
  };
  const safeClick = async (loc) => {
    await loc.click({ timeout: 1600 }).catch(async () => {
      await loc.evaluate((el) => el.click()).catch(() => {});
    });
  };
  const closeBrief = async () => {
    const x = p.locator('.wb-x');
    if (await x.count()) {
      await safeClick(x.first());
      await wait(150);
    }
  };
  const closeOverlays = async () => {
    for (let i = 0; i < 4; i += 1) {
      if (!(await p.locator('.overlay').count())) return;
      let clicked = false;
      for (const text of ['나중에', '거절', '확인', '모두 보기', '건너뛰기']) {
        const btn = p.locator('.overlay .btn', { hasText: text });
        if (await btn.count()) {
          await safeClick(btn.first());
          clicked = true;
          break;
        }
      }
      if (!clicked) await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
  };

  /** 글자 크기 감사 — scope 안에서 보이는 텍스트 노드의 최소 크기와 11px 미만 목록 */
  const fontAudit = (scope) =>
    p.evaluate((scopeSel) => {
      const root = document.querySelector(scopeSel);
      if (!root) return null;
      const out = [];
      const walk = (el) => {
        for (const node of el.children) {
          const t = node.tagName.toLowerCase();
          if (t === 'svg' || t === 'script' || t === 'style') continue;
          const hasText = [...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
          if (hasText && node.offsetParent !== null) {
            const fs = parseFloat(getComputedStyle(node).fontSize);
            out.push({ cls: `${t}.${[...node.classList].join('.')}`.slice(0, 48), text: node.textContent.trim().slice(0, 24), fs });
          }
          walk(node);
        }
      };
      walk(root);
      return out;
    }, scope);

  const checkFonts = async (name, scope, { min = 11, bodyMin = 0 } = {}) => {
    const rows = await fontAudit(scope);
    if (!rows) {
      push(tag, `[${name}] 글자 감사`, false, `${scope} 없음`);
      return;
    }
    const tiny = rows.filter((r) => r.fs < min);
    // 본문 = 문단(p·li)·안내문(tiny-note·hint-line)·대사·추천 이유 — 배지·라벨 칸은 제외
    const body = rows.filter((r) => /^(p|li)\./.test(r.cls) || /tiny-note|hint-line|pl-text|rec-card em|nego-note|sd-note|ap-row/.test(r.cls));
    const smallBody = bodyMin ? body.filter((r) => r.fs < bodyMin) : [];
    const minFs = rows.reduce((m, r) => Math.min(m, r.fs), 99);
    push(tag, `[${name}] 글자 ${min}px 미만 0`, tiny.length === 0, tiny.slice(0, 4).map((r) => `${r.fs}px ${r.cls} "${r.text}"`).join(' | ') || `최소 ${minFs}px`);
    if (bodyMin) {
      push(
        tag,
        `[${name}] 본문 글자 ${bodyMin}px 이상`,
        smallBody.length === 0,
        smallBody.slice(0, 4).map((r) => `${r.fs}px ${r.cls} "${r.text}"`).join(' | ') || `${body.length}개 문단`,
      );
    }
  };

  /** SVG 자원 아이콘 — 종류와 개수 */
  const icons = () =>
    p.evaluate(() => {
      const svgs = [...document.querySelectorAll('svg.ri')];
      const kinds = {};
      for (const s of svgs) kinds[s.getAttribute('data-icon')] = (kinds[s.getAttribute('data-icon')] ?? 0) + 1;
      return { n: svgs.length, kinds };
    });

  /** 화면 텍스트에 남은 이모지 자원 글리프 */
  const emojiLeft = (scope) =>
    p.evaluate((sel) => {
      const root = document.querySelector(sel);
      if (!root) return [];
      const bad = [];
      const walk = (el) => {
        for (const node of el.childNodes) {
          if (node.nodeType === 3) {
            const m = node.textContent.match(/[💰🌾⚡🔬⭐]/gu);
            if (m) bad.push(node.textContent.trim().slice(0, 30));
          } else if (node.nodeType === 1) {
            // AI 지도자 대사는 생성된 문장(텍스트 복사)이라 이모지가 남아도 된다
            if (node.classList?.contains('persona-line') || node.classList?.contains('pl-text')) continue;
            walk(node);
          }
        }
      };
      walk(root);
      return bad;
    }, scope);

  const sheetBox = () =>
    p.evaluate(() => {
      const sheet = document.querySelector('.overlay .sheet, .overlay > div');
      const cta = document.querySelector('.sheet-cta');
      const r = (el) => (el ? el.getBoundingClientRect() : null);
      const s = r(sheet);
      const c = r(cta);
      return {
        sheet: s ? { left: Math.round(s.left), right: Math.round(s.right), top: Math.round(s.top), bottom: Math.round(s.bottom), w: Math.round(s.width) } : null,
        overflowX: sheet ? sheet.scrollWidth - sheet.clientWidth : 0,
        cta: c ? { top: Math.round(c.top), bottom: Math.round(c.bottom) } : null,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });

  /* ── 1. 보드 ── */
  await load(STATES.r1);
  await closeBrief();
  await closeOverlays();
  await wait(250);
  await checkFonts('보드', '.bd', { min: 11 });
  const board = await p.evaluate(() => {
    const q = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height) };
    };
    const star = document.querySelector('.bd-stars')?.getBoundingClientRect();
    return {
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      actions: q('.bd-actions'),
      map: q('.bd-map'),
      stars: star ? { right: Math.round(star.right), w: Math.round(star.width) } : null,
    };
  });
  push(tag, '보드 가로 잘림 없음', board.sw <= board.iw + 1, `${board.sw}/${board.iw}`);
  push(tag, '행동 버튼이 화면 안', !!board.actions && board.actions.bottom <= h + 1 && board.actions.top >= 0, JSON.stringify(board.actions));
  push(tag, '지도 높이 132px 이상', !!board.map && board.map.h >= 132, board.map ? `${board.map.h}px` : '없음');
  push(tag, '상단 별 배지가 헤더 안', !!board.stars && board.stars.right <= w + 1, board.stars ? `오른쪽 ${board.stars.right} / ${w}` : '없음');
  const bIcons = await icons();
  push(
    tag,
    '보드 — 자체 SVG 자원 아이콘',
    bIcons.n >= 10 && ['money', 'food', 'energy', 'tech', 'star'].every((k) => (bIcons.kinds[k] ?? 0) > 0),
    `${bIcons.n}개 ${JSON.stringify(bIcons.kinds)}`,
  );
  const bEmoji = await emojiLeft('.bd-res');
  push(tag, '자원 바에 이모지 자원 없음', bEmoji.length === 0, bEmoji.join(' | '));
  await shot('01-board');

  /* ── 2. 무역 시트(협상·시장) ── */
  await p.locator('.bact.act-trade').first().click();
  await wait(420);
  await checkFonts('무역 협상', '.overlay .sheet, .overlay', { min: 11, bodyMin: 12 });
  const tradeBox = await sheetBox();
  push(tag, '무역 시트 가로 넘침 0', tradeBox.overflowX <= 1, `${tradeBox.overflowX}px`);
  push(tag, '무역 시트 실행 버튼이 화면 안', !!tradeBox.cta && tradeBox.cta.bottom <= tradeBox.vh + 1, tradeBox.cta ? `bottom ${tradeBox.cta.bottom}/${tradeBox.vh}` : '없음');
  const tIcons = await icons();
  push(tag, '무역 시트 — SVG 아이콘', tIcons.n >= 3, `${tIcons.n}개`);
  await shot('02-trade');
  const marketTab = p.locator('.tabs button', { hasText: '국제시장' });
  if (await marketTab.count()) {
    await marketTab.first().click();
    await wait(280);
    await checkFonts('국제시장', '.overlay', { min: 11 });
    await shot('03-market');
  }
  await p.keyboard.press('Escape').catch(() => {});
  await wait(220);

  /* ── 3. 발전 시트 — 미리보기 아이콘 ── */
  const devBtn = p.locator('.bact.act-dev').first();
  const oscBefore = await p.evaluate(() => window.__osc);
  if (await devBtn.isEnabled()) {
    await devBtn.click();
    await wait(420);
    await checkFonts('발전', '.overlay', { min: 11, bodyMin: 12 });
    const prev = await p.evaluate(() => {
      const rows = [...document.querySelectorAll('.after-preview .ap-row')];
      return { n: rows.length, svg: rows.reduce((s, r) => s + r.querySelectorAll('svg.ri').length, 0) };
    });
    push(tag, '발전 미리보기 — 행마다 SVG 아이콘', prev.n > 0 && prev.svg >= prev.n, `${prev.svg}/${prev.n}`);
    await shot('04-dev');
    const cta = p.locator('.sheet-cta .btn-primary').first();
    if (await cta.count()) {
      await safeClick(cta);
      await wait(700);
      const oscAfter = await p.evaluate(() => window.__osc);
      push(tag, '효과음 — 발전 소리 트리거', oscAfter > oscBefore, `오실레이터 ${oscBefore} → ${oscAfter}`);
    }
  }
  await closeOverlays();
  await wait(250);

  /* ── 4. 외교 시트 ── */
  await load(STATES.r1);
  await closeBrief();
  await closeOverlays();
  await p.locator('.bact.act-ally').first().click();
  await wait(400);
  await checkFonts('외교', '.overlay', { min: 11, bodyMin: 12 });
  const allyIcons = await icons();
  const allyEmoji = await emojiLeft('.overlay');
  push(tag, '외교 시트 — SVG 아이콘', allyIcons.n >= 6, `${allyIcons.n}개`);
  push(tag, '외교 시트 — 이모지 자원 없음', allyEmoji.length === 0, allyEmoji.slice(0, 3).join(' | '));
  await shot('05-ally');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(200);

  /* ── 5. 원조 시트 ── */
  await load(STATES.ally);
  await closeOverlays();
  await closeBrief();
  await p.locator('.bact.act-aid').first().click();
  await wait(400);
  await checkFonts('원조', '.overlay', { min: 11, bodyMin: 12 });
  const aid = await p.evaluate(() => {
    const head = document.querySelector('.sheet-head p');
    const holds = document.querySelector('.tb-head span');
    return {
      headVisible: !!head && getComputedStyle(head).display !== 'none' && head.getBoundingClientRect().height > 4,
      // 한 줄(약 18~26px)이면 정상 — 예전에는 자식 칩이 블록으로 쌓여 80px를 넘었다
      holdsInline: !holds || holds.getBoundingClientRect().height <= 26,
      holdsH: holds ? Math.round(holds.getBoundingClientRect().height) : 0,
    };
  });
  push(tag, '원조 시트 — 설명 한 줄 표시', aid.headVisible);
  push(tag, '원조 시트 — 보유량이 한 줄', aid.holdsInline, `${aid.holdsH}px`);
  await shot('06-aid');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(200);

  /* ── 6. 입찰 시트 ── */
  await load(STATES.r3);
  await closeOverlays();
  await closeBrief();
  const bidOpen = p.locator('.bd-contract').first();
  if (await bidOpen.count()) {
    await safeClick(bidOpen);
    await wait(400);
    await checkFonts('입찰', '.overlay', { min: 11, bodyMin: 12 });
    await shot('07-bid');
    await p.keyboard.press('Escape').catch(() => {});
    await wait(200);
  } else {
    push(tag, '입찰 시트 열기', false, '.bd-contract 없음');
  }

  /* ── 7. 즉시 협상(AI 대사) ── */
  await load(STATES.deal);
  await wait(350);
  const deal = await p.evaluate(() => ({
    open: !!document.querySelector('.overlay'),
    persona: document.querySelector('.overlay .persona-line .pl-text')?.textContent?.trim() ?? '',
  }));
  push(tag, '즉시 협상 — AI 대사', deal.open && deal.persona.length > 0, deal.persona.slice(0, 40));
  await shot('08-deal');

  /* ── 8. 결과 화면 ── */
  await load(STATES.final);
  await closeOverlays();
  const pass = p.locator('.bt-pass');
  if (await pass.count()) await safeClick(pass.first());
  await p.waitForSelector('.result', { timeout: 40000 }).catch(() => {});
  await wait(2900);
  await checkFonts('결과', '.result', { min: 11 });
  const res = await p.evaluate(() => {
    const chart = document.querySelector('.star-chart');
    const rows = [...document.querySelectorAll('.rank-card .rank-row')];
    return {
      result: !!document.querySelector('.result'),
      series: document.querySelectorAll('.star-chart polyline').length,
      history: document.querySelectorAll('.world-history .wh-row').length,
      rowH: rows.map((r) => Math.round(r.getBoundingClientRect().height)),
      rowW: rows.map((r) => Math.round(r.getBoundingClientRect().right)),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      chartH: chart ? Math.round(chart.getBoundingClientRect().height) : 0,
    };
  });
  push(tag, '결과 화면 도달', res.result);
  push(tag, '⭐ 추이 차트 4개국', res.series === 4, `${res.series}개`);
  push(tag, '세계의 역사 3~5줄', res.history >= 3 && res.history <= 5, `${res.history}줄`);
  push(tag, '순위 카드가 한 화면 폭 안', Math.max(...res.rowW, 0) <= w + 1, `오른쪽 ${Math.max(...res.rowW, 0)} / ${w}`);
  push(tag, '순위 카드 한 줄 높이 110px 이하', Math.max(...res.rowH, 0) <= 110, res.rowH.join(','));
  push(tag, '결과 가로 잘림 없음', res.overflow <= 1, `${res.overflow}px`);
  const rIcons = await icons();
  push(tag, '결과 — SVG 별 아이콘', (rIcons.kinds.star ?? 0) >= 5, `${rIcons.kinds.star ?? 0}개`);
  await shot('09-result');
  await p.locator('.star-chart').scrollIntoViewIfNeeded().catch(() => {});
  await wait(280);
  await shot('10-result-chart');

  /* ── 9. 음소거 — 소리 0 ── */
  await load(STATES.r1);
  await closeBrief();
  await closeOverlays();
  const muteBtn = p.locator('.bd-top .icon-btn[aria-label="소리 전환"]').first();
  if (await muteBtn.count()) {
    await safeClick(muteBtn);
    await wait(250);
    const before = await p.evaluate(() => window.__osc);
    const trade = p.locator('.bact.act-trade').first();
    if (await trade.isEnabled()) {
      await trade.click();
      await wait(400);
      const cta = p.locator('.sheet-cta .btn-primary').first();
      if (await cta.count()) await safeClick(cta);
      await wait(600);
    }
    const after = await p.evaluate(() => window.__osc);
    push(tag, '음소거 — 효과음 재생 0', after === before, `오실레이터 ${before} → ${after}`);
    await safeClick(muteBtn);
    await wait(200);
  } else {
    push(tag, '음소거 버튼', false, '찾지 못함');
  }

  await ctx.close();
}

await browser.close();
server.close();

const okCount = results.filter((r) => r.ok).length;
console.log(`\n── v9.2 ${LABEL} 검증: ${okCount}/${results.length} 통과 · 콘솔 오류 ${errors.length}건`);
if (errors.length) for (const e of errors.slice(0, 10)) console.log('  !', e);
push('all', '콘솔 오류 0건', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${OUT}/v92-verify-${LABEL}.json`, JSON.stringify({ results, errors }, null, 1));
if (failures || errors.length) process.exit(1);
