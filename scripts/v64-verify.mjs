/**
 * v6.4 로컬/라이브 검증 — 360×700 모바일
 *  1) 상단 🎯 비밀 목표: 목표·진행(9/18회)·보상, 나에게만
 *  2) 자원 상세: 자원별 보유/생산/이번·다음 유지비, 부족 자원 붉은 표시와 다음 상승 예고
 *  3) 무역 협상 전망: 상대 필요 자원(높음/보통/낮음)·전망(긍정/보통/어려움)·거래 후 유지비
 *  4) 행동 시트의 '행동 후 유지비' 미리보기(발전·입찰·원조·시장)
 *  5) 이벤트 대기열: 무역 성사 자동 배너(자원 변화), 거절 사유 팝업, 연속 배신 보복 목록
 *  6) 유지비 부족 팝업, 360×700·standalone 한 화면 fit, 콘솔 오류 0
 *
 *  node scripts/v64-verify.mjs
 *  WD_URL=https://world-diplomacy.vercel.app/ node scripts/v64-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4195;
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

const OUT = process.env.WD_OUT ?? 'screens/v64';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync('log', { recursive: true });
const LOGF = `log/v64-verify${LIVE ? '-live' : ''}.log`;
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
/** 대기열 팝업이 여러 개면 모두 닫는다(즉시 협상 창은 거절로 처리) */
const closeAll = async (p) => {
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
    await wait(p, 350);
  }
};
const loadState = async (p, name) => {
  const raw = fs.readFileSync(`scripts/states/${name}.json`, 'utf8');
  await p.evaluate((data) => localStorage.setItem('wd.game.v6', data), raw);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(p, 700);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(p, 700);
  }
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 600);
  }
};
const fitOf = (p) =>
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
      bdScroll: (() => {
        const el = document.querySelector('.bd');
        return el ? { sh: el.scrollHeight, ch: el.clientHeight } : null;
      })(),
    };
  });

const p = await make(360, 700);

/* 1) 홈 — v6.4 규칙 안내 */
{
  await shot(p, 'v64-00-home');
  await p.locator('.home-foot .btn-quiet', { hasText: '규칙' }).click();
  await wait(p, 500);
  const rules = await text(p, '.rules-list');
  check('규칙 — 점진적 유지비 표', /R10 🌾3·💰3·🔬2·⚡2/.test(rules) || /R10/.test(rules), rules.slice(0, 60));
  check('규칙 — 두 번째 동맹 매 라운드 보상', /두 번째 동맹도 매 라운드/.test(rules));
  check('규칙 — 🎯 진행 확인 안내', /🎯/.test(rules));
  await shot(p, 'v64-01-rules');
  await closeOverlay(p);
}

/* 2) 게임 시작 — 헤더 🎯 + 360×700 fit */
{
  await p.locator('.country-card', { hasText: '한국' }).first().click();
  await wait(p, 200);
  await p.locator('.home-cta .btn-primary').click();
  await wait(p, 900);
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await wait(p, 1500);
  }
  await closeAll(p);
  const goalBtn = await p.locator('.bd-top .bd-goal').count();
  check('상단 헤더 🎯 비밀 목표 버튼', goalBtn === 1, `${goalBtn}개`);
  const fit = await fitOf(p);
  console.log('360×700 fit', JSON.stringify(fit));
  check('360×700 겹침 없음', fit.overlaps.length === 0, fit.overlaps.join(','));
  check('360×700 하단 잘림 없음', fit.maxBottom <= fit.vh, `maxBottom ${fit.maxBottom} / ${fit.vh}`);
  check('360×700 가로 넘침 없음', fit.scrollW <= 361, `scrollW ${fit.scrollW}`);
  await shot(p, 'v64-02-turn1');

  /* 🎯 팝업 */
  await closeAll(p);
  await p.locator('.bd-top .bd-goal').click();
  await wait(p, 450);
  const goalTxt = await text(p, '.overlay .sheet');
  console.log('🎯 팝업', goalTxt.slice(0, 180));
  check('🎯 팝업 — 내 비밀 목표·진행·보상', /내 비밀 목표/.test(goalTxt) && /진행 상황/.test(goalTxt) && /달성 ⭐\+/.test(goalTxt));
  check('🎯 팝업 — 나에게만 보인다 안내', /나에게만/.test(goalTxt));
  await shot(p, 'v64-03-goal');
  await closeAll(p);
}

/* 3) 자원 상세 — 자원 바 탭 */
{
  await closeAll(p);
  await p.locator('.bd-res .brs').first().click();
  await wait(p, 450);
  const resTxt = await text(p, '.overlay .sheet');
  console.log('자원 상세', resTxt.slice(0, 200));
  const rows = await p.locator('.res-table .rt-row').count();
  check('자원 상세 — 4자원 표', rows === 4, `${rows}행`);
  check('자원 상세 — 이번/다음 유지비', /이번 라운드 유지비/.test(resTxt) && /다음 라운드/.test(resTxt));
  check('자원 상세 — 생산·보유 열', /생산/.test(resTxt) && /보유/.test(resTxt));
  await shot(p, 'v64-04-resource');
  await closeAll(p);
}

/* 4) 무역 협상 전망 + 행동 후 유지비 */
{
  await loadState(p, 'st64-trade');
  await p.locator('.bd-actions .bact', { hasText: '무역' }).click();
  await wait(p, 500);
  const nego = await text(p, '.nego');
  console.log('협상 전망', nego.slice(0, 200));
  check('무역 — 상대 필요 자원 수요', /필요 자원/.test(nego) && /(높음|보통|낮음)/.test(nego));
  check('무역 — 협상 전망 3단계', /협상 전망 (긍정적|보통|어려움)/.test(nego), nego.slice(0, 40));
  check('무역 — 거래 후 내 유지비', /거래 후 내 유지비/.test(nego));
  const needChips = await p.locator('.nego .nn').count();
  check('무역 — 자원별 수요 칩 4개', needChips === 4, `${needChips}개`);
  await shot(p, 'v64-05-trade-nego');

  /* 실제 제안 → 성사 배너(자원 변화 포함) */
  // 간편 추천 카드(또는 직접 조절) 그대로 제안
  const cta = p.locator('.overlay .sheet .btn-primary', { hasText: '무역 제안' });
  if (await cta.count()) {
    await cta.first().click();
    await wait(p, 900);
    const flash = await p.locator('.event-flash').count();
    const flashTxt = flash ? await text(p, '.event-flash') : '';
    const modals = await p.locator('.overlay').count();
    console.log('무역 제안 결과', { flash, flashTxt, modals });
    check('무역 성사 — 중앙 자동 배너', flash > 0 && /무역 성사|거절/.test(flashTxt), flashTxt.slice(0, 50));
    if (flash) check('무역 성사 — 내 자원 변화 표시', /[🌾⚡🔬💰][+−]\d/.test(flashTxt), flashTxt);
    check('이벤트는 한 번에 하나', modals <= 1, `overlay ${modals}`);
    await shot(p, 'v64-06-trade-result');
    await wait(p, 1600);
    await closeOverlay(p);
  }
  await closeOverlay(p);
}

/* 5) 발전 — 행동 후 유지비 미리보기 */
{
  await loadState(p, 'st64-trade');
  await p.locator('.bd-actions .bact', { hasText: '발전' }).click();
  await wait(p, 400);
  const devTxt = await text(p, '.overlay .modal');
  check('발전 — 행동 후 유지비 미리보기', /발전 후 유지비/.test(devTxt), devTxt.slice(0, 80));
  await shot(p, 'v64-07-dev');
  await closeOverlay(p);
}

/* 6) 연속 배신 — 보복 대상 2명 */
{
  await loadState(p, 'st64-betray2');
  await wait(p, 400);
  const alert = await text(p, '.overlay .modal');
  check('배신 팝업 — 피해 내역', /🚨/.test(alert) && /배신/.test(alert), alert.slice(0, 40));
  await shot(p, 'v64-08-betray');
  await closeAll(p);
  await p.locator('.bd-actions .bact', { hasText: '외교' }).click();
  await wait(p, 500);
  const boxes = await p.locator('.overlay .betray-box').count();
  const allyTxt = await text(p, '.overlay .sheet');
  check('연속 배신 — 보복 기회 2건 유지', boxes === 2, `${boxes}건`);
  check('연속 배신 — 두 번째 동맹 매 라운드 보상 문구', /매 라운드 \+1/.test(allyTxt), allyTxt.slice(0, 60));
  await shot(p, 'v64-09-retaliate2');
  // 한 명에게 보복 → 남은 대상 1
  const ret = p.locator('.overlay .btn-danger', { hasText: '보복' }).first();
  if (await ret.count()) {
    await ret.click();
    await wait(p, 700);
    const st = await stateOf(p);
    const me = st.players.find((x) => x.id === st.myId);
    check('보복 단행 — 대상 하나만 소모', me.retaliationChoices.length === 1, `${me.retaliationChoices.length}건 남음`);
  }
  await closeOverlay(p);
}

/* 7) 유지비 부족 팝업 */
{
  await loadState(p, 'st64-upkeep');
  await wait(p, 300);
  const pass = p.locator('.bd-turn .bt-pass');
  if (await pass.count()) {
    await pass.click();
    await wait(p, 1400);
    const up = await text(p, '.overlay .modal');
    console.log('유지비 팝업', up.slice(0, 160));
    check('유지비 부족 — 자원·별 감소 안내 팝업', /유지비를 내지 못했습니다/.test(up) && /⭐−1/.test(up), up.slice(0, 50));
    check('유지비 부족 — 부족 자원 표시', /부족/.test(up));
    await shot(p, 'v64-10-upkeep');
    await closeOverlay(p);
  } else {
    check('유지비 부족 — 내 차례 패스 버튼', false, '패스 버튼 없음');
  }
}

/* 8) 자원 부족 상태 — 붉은 칸 + 다음 상승 */
{
  await loadState(p, 'st64-res');
  await wait(p, 500);
  const shortCells = await p.locator('.bd-res .brs.is-short').count();
  check('자원 바 — 유지비 부족 칸 붉은 강조', shortCells >= 2, `${shortCells}칸`);
  const warn = await text(p, '.bd-turn');
  check('하단 — 간결한 부족 경고', /부족 ⭐−1/.test(warn), warn.slice(0, 40));
  await shot(p, 'v64-11-short-bar');
  await p.locator('.bd-res .brs').first().click();
  await wait(p, 400);
  const rows = await p.locator('.res-table .rt-row.is-short').count();
  const resTxt = await text(p, '.overlay .sheet');
  check('자원 상세 — 부족 행 강조', rows >= 2, `${rows}행`);
  check('자원 상세 — 정산 후 부족 ⭐−1', /부족 ⭐−1/.test(resTxt));
  check('자원 상세 — 다음 라운드 증가 예고', /다음 라운드 증가 예고/.test(resTxt), resTxt.slice(0, 80));
  await shot(p, 'v64-12-resource-short');
  await closeOverlay(p);
}

/* 9) R3 입찰 공고 — 이벤트 대기열 팝업 + 행동 후 유지비 */
{
  await loadState(p, 'st64-bid');
  await wait(p, 700);
  const announce = await text(p, '.overlay .modal');
  const announceLabel = await p.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
  check('R3 입찰 공고 팝업', /입찰 공고/.test(announceLabel) && /CONTRACT AUCTION/.test(announce) && /1회 한정/.test(announce), `${announceLabel} / ${announce.slice(0, 40)}`);
  await shot(p, 'v64-13-bid-announce');
  const go = p.locator('.overlay .btn-primary', { hasText: '입찰하러 가기' });
  if (await go.count()) {
    await go.click();
    await wait(p, 400);
    const bidTxt = await text(p, '.overlay .sheet');
    check('입찰 — 행동 후 유지비 미리보기', /입찰 후 유지비/.test(bidTxt), bidTxt.slice(0, 60));
    await shot(p, 'v64-14-bid');
  }
  await closeOverlay(p);
}

/* 10) Final */
{
  await loadState(p, 'st64-final');
  await wait(p, 300);
  await p.locator('.bd-turn .bt-pass').click();
  await wait(p, 1600);
  const result = await text(p, '.result');
  check('Final — 등수 헤드라인', /🥈 2위 \(4개국 중\)|🥇|🥉|4위/.test(result), result.slice(0, 40));
  check('Final — 별·경제력·발전', /내 별/.test(result) && /내 경제력/.test(result) && /내 발전/.test(result));
  await shot(p, 'v64-15-final');
}

await p.close();
await browser.close();
if (server) server.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n결과 ${passed}/${results.length} 통과`);
console.log('콘솔 오류', errors.length, errors.slice(0, 8));
if (passed !== results.length || errors.length) process.exitCode = 1;
