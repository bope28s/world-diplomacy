/**
 * v6.3 라이브/로컬 검증 — 360×700 모바일
 *  1) 홈(10라운드·원조 안내) · 1턴 하단 4버튼(발전·무역·외교·원조) · 입찰 버튼 없음
 *  2) 무역 간편 카드 안 수량 - / + · 원조 시트(제공/요청·가치 기준·한도)
 *  3) R3 입찰 공고 팝업 + 지도 위 입찰 버튼 + 시트의 동점 3단계
 *  4) 외교 다중 동맹(2자리) · 배신당함 팝업 · 타국 동맹 배너 · Final 등수 화면
 *  5) 360×700 무잘림·무겹침 · 콘솔 오류 0
 *
 *  node scripts/v63-verify.mjs
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/v63-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4193;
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

const OUT = process.env.WD_OUT ?? 'screens/v63';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync('log', { recursive: true });
const LOGF = `log/v63-verify${LIVE ? '-live' : ''}.log`;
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
const wait = (p, ms) => p.waitForTimeout(ms);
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
const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
const stateOf = (p) =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });
const text = (p, sel) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    return el ? el.innerText.replace(/\s+/g, ' ').trim() : '';
  }, sel);
const closeOverlay = async (p) => {
  if (await p.locator('.overlay').count()) {
    await p.keyboard.press('Escape').catch(() => {});
    await wait(p, 250);
  }
};

/** 저장된 상태를 넣고 이어하기 */
const loadState = async (p, name, keepOverlay = false) => {
  const raw = fs.readFileSync(`scripts/states/${name}.json`, 'utf8');
  await p.evaluate((data) => localStorage.setItem('wd.game.v6', data), raw);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(p, 600);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(p, 900);
  } else {
    await p.locator('.country-card', { hasText: '한국' }).first().click();
    await wait(p, 200);
    await p.locator('.home-cta .btn-primary').click();
    await wait(p, 900);
  }
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 700);
  }
  // 입찰 라운드 상태를 열면 공고 팝업이 뜬다 — 검증 대상이 아니면 닫는다
  if (!keepOverlay) {
    const later = p.locator('.overlay .btn-ghost', { hasText: '나중에' });
    if (await later.count()) {
      await later.first().click().catch(() => {});
      await wait(p, 350);
    }
  }
  await wait(p, 300);
};

/** 내 차례가 될 때까지 — AI 연쇄·즉시 협상 창을 정리한다 */
const waitMyTurn = async (p, tries = 90) => {
  for (let i = 0; i < tries; i += 1) {
    const st = await stateOf(p);
    if (st && st.phase === 'goal' && (await p.locator('.goal-card').count())) {
      await p.locator('.goal-card').first().click().catch(() => {});
      await wait(p, 400);
      continue;
    }
    if (st && st.phase === 'play' && st.activeId === st.myId && !st.pendingDeal) return st;
    if (st && st.pendingDeal && st.pendingDeal.toId === st.myId) {
      await p.locator('.overlay .btn-quiet', { hasText: '거절' }).first().click().catch(() => {});
      await wait(p, 400);
      continue;
    }
    await wait(p, 250);
  }
  return stateOf(p);
};

const startGame = async (p) => {
  await p.locator('.country-card', { hasText: '한국' }).first().click();
  await wait(p, 250);
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 800);
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 1600);
  }
  await wait(p, 400);
};

/* ───────── 1) 홈 ───────── */
const p = await make(360, 700);
{
  await shot(p, 'v63-00-home');
  const hero = await text(p, '.home-hero p:last-of-type');
  const foot = await text(p, '.home-foot span');
  check('홈 히어로 — 10라운드 완주·최다 별', /10라운드를 꼭 끝까지 완주/.test(hero) && /최다 별/.test(hero), hero);
  check('홈 하단 — ⭐20 승리 문구 제거', !/⭐20/.test(foot) && /최다 별 승리/.test(foot), foot);

  await p.locator('.home-foot .btn-quiet', { hasText: '규칙' }).click();
  await wait(p, 500);
  const rules = await text(p, '.rules-list');
  check('규칙 — 🎁 원조 항목', /🎁 원조/.test(rules) && /가치 7/.test(rules));
  check('규칙 — 동맹 최대 2개국', /최대 2개국/.test(rules));
  check('규칙 — 입찰 동점 3단계', /① 수량/.test(rules) && /② 현재 별이 적은 나라/.test(rules));
  check('규칙 — 조기 종료 없음', /조기 종료 없이 항상 10라운드/.test(rules));
  await shot(p, 'v63-01-rules');
  await p.keyboard.press('Escape');
  await wait(p, 300);
}

/* ───────── 2) 1턴 화면 ───────── */
{
  await startGame(p);
  await waitMyTurn(p);
  const st = await stateOf(p);
  check('1턴 진입', !!st && st.round === 1 && st.phase === 'play', st ? `R${st.round}` : 'no state');
  const labels = await p.evaluate(() =>
    [...document.querySelectorAll('.bd-actions .bact')].map((b) => ({
      label: b.querySelector('b')?.innerText,
      sub: b.querySelector('em')?.innerText,
      disabled: b.hasAttribute('disabled'),
    })),
  );
  console.log('행동 버튼', JSON.stringify(labels));
  check(
    '하단 4버튼 = 발전·무역·외교·원조',
    labels.length === 4 && labels.map((l) => l.label).join(',') === '발전,무역,외교,원조',
    labels.map((l) => l.label).join('·'),
  );
  check('입찰 버튼은 하단에서 제거', !labels.some((l) => l.label === '입찰'));
  check('R1에는 지도 위 입찰 버튼 없음', (await p.locator('.bd-contract').count()) === 0);
  const head = await text(p, '.bd-stars');
  check('상단 별 표시 — 목표 별 없음', !/\//.test(head), head);
  await shot(p, 'v63-02-turn1');

  // 360×700 fit
  const fit = await p.evaluate(() => {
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
        if (a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right) overlaps.push(`${els[i][0]}~${els[j][0]}`);
      }
    const maxBottom = Math.max(...els.map(([, b]) => b.bottom));
    return { overlaps, maxBottom, vh: window.innerHeight, scrollW: document.documentElement.scrollWidth };
  });
  console.log('360×700 fit', JSON.stringify(fit));
  check('360×700 겹침 없음', fit.overlaps.length === 0, fit.overlaps.join(','));
  check('360×700 하단 잘림 없음', fit.maxBottom <= fit.vh, `maxBottom ${fit.maxBottom} / ${fit.vh}`);
  check('360×700 가로 넘침 없음', fit.scrollW <= 361, `scrollW ${fit.scrollW}`);
}

/* ───────── 3) 무역 간편 카드 수량 조절 ───────── */
{
  await waitMyTurn(p);
  await p.locator('.bd-actions .bact', { hasText: '무역' }).click({ timeout: 4000 }).catch(() => {});
  await wait(p, 500);
  const simple = await p.locator('.sd-card').count();
  console.log('간편 카드', simple, '스텝퍼', await p.locator('.sd-step').count());
  check('무역 간편 카드 안 - / + 스텝퍼', simple > 0 && (await p.locator('.sd-step').count()) > 0);
  const before = await p.evaluate(() => {
    const step = document.querySelector('.sd-step');
    return step ? Number(step.querySelector('b')?.textContent ?? 0) : -1;
  });
  await p.locator('.sd-step').first().locator('button').last().click();
  await wait(p, 250);
  const after = await p.evaluate(() => {
    const step = document.querySelector('.sd-step');
    return step ? Number(step.querySelector('b')?.textContent ?? 0) : -1;
  });
  check('간편 카드 + 버튼으로 수량 증가', after === before + 1, `${before} → ${after}`);
  await shot(p, 'v63-03-trade-simple');

  // 바텀시트 아래로 쓸어내려 닫기 (터치 90px 이상)
  const swiped = await p.evaluate(() => {
    const sheet = document.querySelector('.sheet');
    if (!sheet) return 'no-sheet';
    const mk = (type, y) => {
      const t = new Touch({ identifier: 1, target: sheet, clientX: 180, clientY: y, pageX: 180, pageY: y });
      return new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: type === 'touchend' ? [] : [t],
        targetTouches: type === 'touchend' ? [] : [t],
        changedTouches: [t],
      });
    };
    sheet.dispatchEvent(mk('touchstart', 300));
    sheet.dispatchEvent(mk('touchmove', 340));
    sheet.dispatchEvent(mk('touchmove', 420));
    sheet.dispatchEvent(mk('touchend', 430));
    return 'ok';
  });
  await wait(p, 400);
  const stillOpen = await p.locator('.overlay').count();
  check('바텀시트 쓸어내려 닫기', swiped === 'ok' && stillOpen === 0, `swiped ${swiped} · overlay ${stillOpen}`);
  await closeOverlay(p);
  await wait(p, 200);
}

/* ───────── 4) 원조 시트 ───────── */
{
  await loadState(p, 'st-aid');
  await p.locator('.bd-actions .bact', { hasText: '원조' }).click();
  await wait(p, 500);
  const aidTxt = await text(p, '.overlay .sheet');
  console.log('원조 시트', aidTxt.slice(0, 220));
  check('원조 시트 — 제공/요청 전환', /원조 제안/.test(aidTxt) && /원조 요청/.test(aidTxt));
  check('원조 시트 — 횟수 한도 표시', /제공 0\/2/.test(aidTxt) && /요청 0\/2/.test(aidTxt));
  check('원조 시트 — 가치 기준 표시', /\/ 7/.test(aidTxt));
  const chips = await p.locator('.aid-chip').count();
  check('원조 — 자원 빠른 선택 칩', chips === 4, `${chips}개`);
  await shot(p, 'v63-04-aid-offer');
  await p.locator('.seg.aid-seg button', { hasText: '원조 요청' }).click();
  await wait(p, 300);
  const reqTxt = await text(p, '.overlay .sheet');
  check('원조 요청 모드 — 요청 자원 선택', /요청할 자원/.test(reqTxt), reqTxt.slice(0, 80));
  await shot(p, 'v63-05-aid-request');
  // 실제 제안 → 상대(AI) 응답: 거절이면 사유 모달, 수락이면 배너
  await p.locator('.seg.aid-seg button', { hasText: '원조 제안' }).click();
  await wait(p, 200);
  const cta = p.locator('.overlay .sheet .btn-primary');
  if (await cta.count()) {
    const enabled = await cta.first().isEnabled();
    if (enabled) {
      await cta.first().click();
      await wait(p, 900);
      const rejectModal = await p.locator('.overlay[aria-label]').count();
      const hasReject = await p.evaluate(
        () => !!document.querySelector('.overlay .modal')?.innerText.includes('거절'),
      );
      const hasFlash = await p.locator('.event-flash').count();
      check('원조 제안 응답 — 거절 사유 팝업 또는 성사 배너', hasReject || hasFlash > 0, `overlay ${rejectModal} · flash ${hasFlash}`);
      if (hasReject) await shot(p, 'v63-06-aid-reject');
      await wait(p, 600);
      await closeOverlay(p);
    }
  }
  await closeOverlay(p);
  await wait(p, 200);
}

/* ───────── 5) R3 입찰 공고 + 입찰 시트 ───────── */
{
  await loadState(p, 'st-r3', true);
  await wait(p, 400);
  const announce = await p.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label]');
    const m = document.querySelector('.overlay .modal');
    return {
      label: ov?.getAttribute('aria-label') ?? '',
      body: m ? m.innerText.replace(/\s+/g, ' ') : '',
    };
  });
  console.log('입찰 공고', JSON.stringify(announce).slice(0, 200));
  check(
    'R3 시작 — 입찰 공고 팝업',
    /입찰 공고/.test(announce.label) && /CONTRACT AUCTION/.test(announce.body) && /1회 한정/.test(announce.body),
    `${announce.label} / ${announce.body.slice(0, 50)}`,
  );
  await shot(p, 'v63-07-bid-announce');
  if (await p.locator('.overlay .btn-primary', { hasText: '입찰하러 가기' }).count()) {
    await p.locator('.overlay .btn-primary', { hasText: '입찰하러 가기' }).click();
    await wait(p, 500);
  }
  const bidSheet = await text(p, '.overlay .sheet');
  check('입찰 시트 — 수주 동점 3단계', /수주 우선순위/.test(bidSheet) && /현재 별이 적은 나라/.test(bidSheet) && /턴 순서/.test(bidSheet));
  await shot(p, 'v63-08-bid-sheet');
  await closeOverlay(p);
  await wait(p, 300);
  const loud = await p.locator('.bd-contract.bid-loud').count();
  const loudTxt = await text(p, '.bd-contract.bid-loud');
  check('R3 지도 위 입찰 버튼 강조', loud === 1 && /지금 입찰/.test(loudTxt), loudTxt.slice(0, 40));
  await shot(p, 'v63-09-bid-button');
}

/* ───────── 6) 외교 — 다중 동맹 ───────── */
{
  await loadState(p, 'st-ally2');
  await p.locator('.bd-actions .bact', { hasText: '외교' }).click();
  await wait(p, 500);
  const allyTxt = await text(p, '.overlay .sheet');
  const slots = await p.locator('.ally-slot').count();
  const filled = await p.locator('.ally-card.is-slot').count();
  console.log('외교 시트', allyTxt.slice(0, 200), 'slots', slots, 'filled', filled);
  check('외교 — 동맹 2개국 표시', filled === 2 && /최대 2개국/.test(allyTxt), `filled ${filled}`);
  check('외교 — 두 번째 동맹은 체결 즉시만', /매 라운드 생산 보너스 없음/.test(allyTxt));
  check('외교 — 배신 대상 선택 가능', (await p.locator('.overlay .btn-danger').count()) >= 2);
  await shot(p, 'v63-10-alliance2');
  await closeOverlay(p);
  await wait(p, 200);
}

/* ───────── 7) 배신당함 팝업 ───────── */
{
  await loadState(p, 'st-betray');
  await wait(p, 700);
  const alert = await p.evaluate(() => {
    const m = document.querySelector('.overlay .modal');
    return m ? m.innerText.replace(/\s+/g, ' ') : '';
  });
  console.log('배신 팝업', alert.slice(0, 180));
  check('배신당함 — 🚨 팝업', /🚨/.test(alert) && /배신/.test(alert), alert.slice(0, 50));
  check('배신당함 — 탈취 자원 표시', /−3/.test(alert) && /가져감/.test(alert));
  check('배신당함 — 보복 가능 안내', /보복/.test(alert));
  await shot(p, 'v63-11-betray-alert');
  await closeOverlay(p);
  await wait(p, 200);
}

/* ───────── 8) 타국 동맹 체결 배너 ───────── */
{
  await loadState(p, 'st-allyflash');
  const flashSeen = await p
    .locator('.event-flash.is-alliance')
    .count()
    .catch(() => 0);
  if (flashSeen) await shot(p, 'v63-12-alliance-flash');
  check('타국 동맹 체결 — 중앙 배너', flashSeen > 0, `${flashSeen}개`);
}

/* ───────── 9) Final — 등수 중심 ───────── */
{
  await loadState(p, 'st-final');
  await wait(p, 400);
  await p.locator('.bd-turn .bt-pass').click().catch(async () => {
    await p.locator('.bd-actions .bact', { hasText: '무역' }).click();
    await wait(p, 300);
    await closeOverlay(p);
  });
  await wait(p, 1400);
  const result = await p.evaluate(() => {
    const el = document.querySelector('.result');
    return el ? el.innerText.replace(/\s+/g, ' ') : '';
  });
  console.log('결과 화면', result.slice(0, 220));
  check('Final — 내 등수 헤드라인', /🥈 2위 \(4개국 중\)|🥇|🥉|4위/.test(result), result.slice(0, 40));
  check('Final — 1위와 별 격차', /1위와 차이/.test(result) && /−\d/.test(result));
  check('Final — 세부 점수(별·경제력·발전)', /내 별/.test(result) && /내 경제력/.test(result) && /내 발전/.test(result));
  await shot(p, 'v63-13-final');
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.evaluate(() => document.querySelector('.result')?.scrollTo(0, 0));
  await shot(p, 'v63-13b-final-top');
}

await browser.close();
if (server) server.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n결과 ${passed}/${results.length} 통과`);
console.log('콘솔 오류', errors.length, errors.slice(0, 6));
if (passed !== results.length || errors.length) process.exitCode = 1;
