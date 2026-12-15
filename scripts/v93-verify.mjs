/**
 * v9.3 라이브/로컬 검증 — 상품성·아트·가독성 완성판.
 *
 * 확인 항목
 *  1) 타이틀 화면: 세계지도 배경·금빛 인장·8개국 국기·모드 선택·시작 도크
 *  2) 세계 정세 브리핑: 중앙 팝업 카드, 4개국 국기, 14.5px 본문, [확인] 1탭으로 닫힘, 판당 1회
 *  3) 보드 가독성(360×700 / 1280×800): 나라 이름 15px·별/Lv 13px·자원 16px·행동 14px, 넘침 0
 *  4) 8개국 건물: 4개국 12장 로드, 지도 위 상단 잘림 0, 국기(마커) 가림 0
 *  5) 발전 창: 지금 건물 → 다음 단계 건물 두 장
 *  6) 결과: 승리 연출·칭호·서사·⭐ 추이, 결과 이미지 카드 PNG 다운로드
 *  7) 즉시 재대전: 같은 국가·같은 상대로 새 판(비밀임무 선택부터)
 *
 * 사용:
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib \
 *   TMPDIR=/workspace/tmp-browser node scripts/v93-verify.mjs
 *   WD_LIVE=1 WD_URL=https://world-diplomacy.vercel.app/ ... (라이브)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_LIVE === '1';
const OUT = process.env.OUT ?? (LIVE ? 'screens/v93-live' : 'screens/v93-local');
const SHOTS = process.env.WD_SHOTS === '1';
fs.mkdirSync(OUT, { recursive: true });

let base = process.env.WD_URL ?? '';
let server = null;
if (!base) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4189);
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
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}

const fails = [];
const notes = [];
const check = (cond, name, detail = '') => {
  if (cond) notes.push(`✔ ${name}${detail ? ` — ${detail}` : ''}`);
  else fails.push(`${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({
  viewport: { width: 360, height: 700 },
  deviceScaleFactor: 2,
  locale: 'ko-KR',
  serviceWorkers: 'block',
  acceptDownloads: true,
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  if (SHOTS) await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
};

/** 화면 글자 크기·넘침·잘림을 한 번에 읽는다 */
const metrics = () =>
  p.evaluate(() => {
    const px = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : null);
    const q = (s) => document.querySelector(s);
    // 실제로 화면을 넘는 것만 — 지도 마커 배지는 지도 안에서 잘리는 설계라 제외한다
    const pageOver = document.documentElement.scrollWidth - window.innerWidth;
    const outOfView = [...document.querySelectorAll('.bd-top, .bd-rank, .bd-res, .bd-news, .bd-turn, .bd-actions, .v51-stage, .bact, .bc')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
      })
      .map((el) => `${el.className.split(' ')[0]}:${Math.round(el.getBoundingClientRect().right)}`);
    const over = pageOver > 1 ? [`page:${pageOver}px`] : outOfView.slice(0, 4);
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      name: px(q('.bd.v51 .bc-main2 b')),
      starLine: px(q('.bd.v51 .bc-main2 span')),
      lastLine: px(q('.bd.v51 .bc-main2 .bc-last')),
      res: px(q('.bd.v51 .brs b')),
      resWeight: getComputedStyle(q('.bd.v51 .brs b')).fontWeight,
      act: px(q('.bd.v51 .bact b')),
      actSub: px(q('.bd.v51 .bact em')),
      mapH: q('.bd-map')?.getBoundingClientRect().height ?? 0,
      overflow: over,
      clipped: [...document.querySelectorAll('.bd-top, .bd-rank, .bd-res, .bd-news, .bd-turn, .bd-actions')].filter(
        (el) => el.getBoundingClientRect().bottom > window.innerHeight + 1,
      ).length,
      actionsInner: q('.bd-actions') ? q('.bd-actions').getBoundingClientRect().height : 0,
    };
  });

/** 지도 위 건물: 로드 여부·상단 잘림·마커 가림 */
const buildingReport = () =>
  p.evaluate(() => {
    const map = document.querySelector('.bd-map')?.getBoundingClientRect();
    const imgs = [...document.querySelectorAll('.building-img')];
    const markers = [...document.querySelectorAll('.marker-dot')];
    const covered = [];
    for (const m of markers) {
      const r = m.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!el || !m.contains(el)) covered.push(m.parentElement?.getAttribute('aria-label') ?? '?');
    }
    const tops = imgs.map((i) => i.getBoundingClientRect().top - (map?.top ?? 0));
    return {
      count: imgs.length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      srcs: imgs.map((i) => i.getAttribute('src')),
      clippedTop: map ? tops.filter((t) => t < -0.5).length : -1,
      minTop: map ? Math.round(Math.min(...tops)) : null,
      covered,
      markers: markers.length,
    };
  });

/* ── 1) 타이틀 화면 ── */
await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await p.reload({ waitUntil: 'networkidle' });
await wait(800);
await shot('01-home');
const home = await p.evaluate(() => ({
  title: document.querySelector('.home-hero h1')?.textContent?.replace(/\s+/g, ' ').trim(),
  seal: !!document.querySelector('.hero-seal svg'),
  art: !!document.querySelector('.hero-art svg'),
  flags: document.querySelectorAll('.hero-flags svg').length,
  cards: document.querySelectorAll('.country-card').length,
  modes: [...document.querySelectorAll('.mode-card b')].map((b) => b.textContent.trim()),
  cta: !!document.querySelector('.home-cta .btn-primary'),
  detail: document.querySelector('.country-detail')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80),
  pageH: document.querySelector('.home')?.scrollHeight,
  vh: window.innerHeight,
}));
check(/세계/.test(home.title ?? '') && /외교 대전/.test(home.title ?? ''), '타이틀 — 브랜드 제목', home.title);
check(home.seal, '타이틀 — 금빛 인장');
check(home.art, '타이틀 — 세계지도 배경');
check(home.flags === 8, '타이틀 — 8개국 국기 띠', `${home.flags}개`);
check(home.cards === 8, '타이틀 — 나라 카드 8장', `${home.cards}장`);
check(home.modes.join('|').includes('온라인 대전') && home.modes.join('|').includes('1인 AI 대전'), '타이틀 — 모드 선택', home.modes.join(' / '));
check(home.cta, '타이틀 — 시작 도크');
check(/호주|브라질|대한민국/.test(home.detail ?? ''), '타이틀 — 나라 상세 카드', home.detail);

await p.locator('.country-card', { hasText: '호주' }).first().click();
await wait(350);
const picked = await p.evaluate(() => document.querySelector('.country-detail')?.textContent?.replace(/\s+/g, ' ').trim());
check(/호주/.test(picked ?? '') && /원조 중개국/.test(picked ?? ''), '타이틀 — 나라를 바꾸면 상세도 바뀐다', picked?.slice(0, 60));
await shot('02-home-aus');

/* ── 2) 새 판 → 비밀임무 → 세계 정세 브리핑 팝업 ── */
await p.locator('.home-cta .btn-primary').click();
await p.waitForSelector('.goal-card', { timeout: 15000 });
await p.locator('.goal-card').first().click();
// 목표를 고르면 엔진이 AI 첫 턴을 진행한다 — AI가 건 협상이 있으면 먼저 응답해야 브리핑이 뜬다
for (let i = 0; i < 4; i += 1) {
  if (await p.locator('.brief-card').count()) break;
  const deal = p.locator('.overlay', { hasText: '거절' });
  if (await deal.count()) {
    const reject = p.locator('.overlay button', { hasText: '거절' });
    if (await reject.count()) {
      notes.push('[브리핑] 시작 직후 AI 협상이 먼저 떠 응답(거절) 후 브리핑');
      await reject.first().click();
      await wait(700);
      continue;
    }
  }
  await wait(500);
}
await p.waitForSelector('.brief-card', { timeout: 15000 });
await wait(350);
await shot('03-brief');
const brief = await p.evaluate(() => {
  const card = document.querySelector('.brief-card');
  const lines = [...document.querySelectorAll('.brief-lines li')];
  return {
    title: document.querySelector('.brief-title')?.textContent?.trim(),
    teams: document.querySelectorAll('.brief-team').length,
    flags: document.querySelectorAll('.brief-team .bt-flag svg').length,
    icons: document.querySelectorAll('.brief-team .bt-spec svg').length,
    lineSize: lines[0] ? parseFloat(getComputedStyle(lines[0]).fontSize) : 0,
    texts: lines.map((l) => l.textContent.trim()),
    buttons: [...document.querySelectorAll('.brief-card button')].map((b) => b.textContent.trim()),
    insideViewport:
      !!card && card.getBoundingClientRect().top >= 0 && card.getBoundingClientRect().bottom <= window.innerHeight + 1,
    modal: !!document.querySelector('.overlay.center .modal .brief-card'),
    overflow: card ? card.scrollWidth > card.clientWidth + 2 : true,
  };
});
check(brief.title === '세계 정세 브리핑', '브리핑 — 제목', brief.title);
check(brief.modal, '브리핑 — 중앙 팝업 카드(Modal)');
check(brief.teams === 4 && brief.flags === 4, '브리핑 — 4개국 국기', `${brief.flags}개`);
check(brief.icons === 4, '브리핑 — 4개 특화 SVG 아이콘', `${brief.icons}개`);
check(brief.lineSize >= 14, '브리핑 — 본문 14px 이상', `${brief.lineSize}px`);
check(brief.texts.length >= 2 && brief.texts.length <= 3, '브리핑 — 2~3줄', `${brief.texts.length}줄`);
check(brief.buttons.includes('확인'), '브리핑 — [확인] 버튼', brief.buttons.join(','));
check(brief.insideViewport && !brief.overflow, '브리핑 — 360×700 안에 다 들어옴');
await p.locator('.brief-card button', { hasText: '확인' }).click();
await wait(500);
const closed = await p.locator('.brief-card').count();
check(closed === 0, '브리핑 — 1탭으로 닫힘');

/* ── 3) 보드 가독성 (360×700) ── */
await wait(1200);
await shot('04-board-360');
const m360 = await metrics();
check(m360.name >= 14.5, '보드 — 나라 이름 14.5px 이상', `${m360.name}px`);
check(m360.starLine >= 13, '보드 — 별·Lv 13px 이상', `${m360.starLine}px`);
check(m360.res >= 15 && Number(m360.resWeight) >= 700, '보드 — 자원 보유량 15px 볼드', `${m360.res}px/${m360.resWeight}`);
check(m360.act >= 13.5, '보드 — 행동 버튼 14px', `${m360.act}px`);
check(m360.actSub >= 12, '보드 — 행동 부제 12px', `${m360.actSub}px`);
check(m360.overflow.length === 0, '보드 — 가로 넘침 0', m360.overflow.join(' '));
check(m360.clipped === 0, '보드 — 하단 잘림 0', `${m360.clipped}개`);
check(m360.mapH >= 132, '보드 — 지도 높이 유지', `${Math.round(m360.mapH)}px`);
notes.push(`[360] 지도 ${Math.round(m360.mapH)}px · 행동줄 ${Math.round(m360.actionsInner)}px`);

const b360 = await buildingReport();
check(b360.count === 4, '건물 — 참가 4개국 스프라이트', `${b360.count}개`);
check(b360.loaded === 4, '건물 — 4장 모두 로드', `${b360.loaded}/4`);
check(b360.srcs.every((s) => /\/buildings\/[a-z]{2}-\d\.webp$/.test(s ?? '')), '건물 — 나라별 파일 경로', [...new Set(b360.srcs)].join(','));
check(b360.clippedTop === 0, '건물 — 지도 위 상단 잘림 0', `minTop ${b360.minTop}px`);
check(b360.covered.length === 0, '건물 — 국기·마커 가림 0', b360.covered.join(','));

/* ── 4) 1280×800 ── */
await p.setViewportSize({ width: 1280, height: 800 });
await wait(700);
await shot('05-board-1280');
const m1280 = await metrics();
check(m1280.name >= 14.5 && m1280.starLine >= 13 && m1280.res >= 15, '보드(1280) — 핵심 글자 유지', `${m1280.name}/${m1280.starLine}/${m1280.res}px`);
check(m1280.clipped === 0, '보드(1280) — 하단 잘림 0');
const b1280 = await buildingReport();
check(b1280.clippedTop === 0 && b1280.covered.length === 0, '건물(1280) — 잘림·가림 0');
await p.setViewportSize({ width: 360, height: 700 });

/* ── 5) 발전 창 — 지금 건물 → 다음 건물 ── */
const devState = JSON.parse(fs.readFileSync('scripts/tmp-v91-r4.json', 'utf8'));
devState.players[0].res = { money: 40, food: 20, energy: 20, tech: 20 };
devState.players[0].dev = 2;
await p.evaluate((s) => {
  localStorage.setItem('wd.game.v7', JSON.stringify(s));
}, devState);
await p.reload({ waitUntil: 'networkidle' });
await wait(600);
const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await wait(800);
}
const devBtn = p.locator('.bact.act-dev').first();
if (await devBtn.count()) {
  if (await devBtn.isDisabled()) {
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('wd.game.v7'));
      s.players.find((x) => x.id === s.myId).res = { money: 60, food: 30, energy: 30, tech: 30 };
      localStorage.setItem('wd.game.v7', JSON.stringify(s));
    });
    await p.reload({ waitUntil: 'networkidle' });
    await wait(500);
    if (await p.locator('.home-cta .btn-ghost', { hasText: '이어하기' }).count()) {
      await p.locator('.home-cta .btn-ghost', { hasText: '이어하기' }).first().click();
      await wait(800);
    }
  }
  await p.locator('.bact.act-dev').first().click();
  await wait(500);
  await shot('06-dev-preview');
  const devInfo = await p.evaluate(() => {
    const box = document.querySelector('.dev-grow');
    const imgs = [...document.querySelectorAll('.dev-grow img')];
    return {
      exists: !!box,
      imgs: imgs.map((i) => ({ src: i.getAttribute('src'), h: Math.round(i.getBoundingClientRect().height), ok: i.complete && i.naturalWidth > 0 })),
      labels: [...document.querySelectorAll('.dev-grow .dg-cell span')].map((s) => s.textContent.trim()),
      text: box?.textContent?.replace(/\s+/g, ' ').trim(),
    };
  });
  check(devInfo.exists, '발전 창 — 건물 미리보기 블록');
  check(devInfo.imgs.length === 2 && devInfo.imgs.every((i) => i.ok), '발전 창 — 현재·다음 건물 두 장 로드', JSON.stringify(devInfo.imgs.map((i) => i.src)));
  check(
    devInfo.imgs.length === 2 && /-2\.webp$|-3\.webp$/.test(devInfo.imgs[1]?.src ?? ''),
    '발전 창 — 다음 단계 그림',
    devInfo.imgs[1]?.src,
  );
  check(devInfo.imgs[1] && devInfo.imgs[0] && devInfo.imgs[1].h > devInfo.imgs[0].h, '발전 창 — 다음 건물이 더 크다', `${devInfo.imgs[0]?.h}→${devInfo.imgs[1]?.h}px`);
  notes.push(`[발전] ${devInfo.labels.join(' → ')}`);
  await p.keyboard.press('Escape');
  await wait(300);
} else {
  check(false, '발전 창 — 발전 버튼이 없다');
}

/* ── 6) 결과 화면 — 10라운드 마지막 턴 직전 상태에서 패스해 실제 결과를 만든다 ── */
const fin = JSON.parse(fs.readFileSync('scripts/tmp-v93-final.json', 'utf8'));
await p.evaluate((s) => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('wd.game.v7', JSON.stringify(s));
}, fin);
await p.goto(base, { waitUntil: 'networkidle' });
await wait(600);
const resume2 = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume2.count()) {
  await resume2.first().click();
  await wait(900);
}
await shot('07-last-turn');
const pass = p.locator('.bt-pass');
if (await pass.count()) await pass.first().click();
await p.waitForSelector('.result', { timeout: 30000 });
await wait(3200);
await shot('08-result');
const result = await p.evaluate(() => ({
  hero: document.querySelector('.result-hero h1')?.textContent?.replace(/\s+/g, ' ').trim(),
  celebrate: document.querySelectorAll('.celebrate i').length,
  title: document.querySelector('.play-title b')?.textContent?.trim(),
  basis: document.querySelector('.play-title em')?.textContent?.trim(),
  lines: [...document.querySelectorAll('.play-title li')].map((l) => l.textContent.trim()),
  chart: !!document.querySelector('.star-chart polyline'),
  card: [...document.querySelectorAll('.result-actions button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
  rematch: !!document.querySelector('.result-actions .btn-gold'),
  overflowX: document.querySelector('.result')?.scrollWidth > document.querySelector('.result')?.clientWidth + 2,
}));
notes.push(`[결과] ${result.hero} · ${result.title} (${result.basis})`);
check(!!result.title && !!result.basis && /\d/.test(result.basis ?? ''), '결과 — 칭호·근거', `${result.title} / ${result.basis}`);
check(result.lines.length >= 2, '결과 — 서사 2~3줄', `${result.lines.length}줄`);
check(result.chart, '결과 — ⭐ 추이 차트');
check(result.card.some((t) => t.includes('결과 이미지')), '결과 — 이미지 카드 버튼', result.card.join(' / '));
check(result.rematch, '결과 — 즉시 재대전 버튼');
check(!result.overflowX, '결과 — 가로 넘침 0');
if (result.celebrate > 0) notes.push(`[결과] 우승 축하 연출 ${result.celebrate}조각`);

let pngOk = false;
try {
  const [download] = await Promise.all([
    p.waitForEvent('download', { timeout: 15000 }),
    p.locator('.result-actions button', { hasText: '결과 이미지' }).first().click(),
  ]);
  const target = path.join(OUT, 'result-card.png');
  await download.saveAs(target);
  const size = fs.statSync(target).size;
  const head = fs.readFileSync(target).subarray(0, 8).toString('hex');
  pngOk = head.startsWith('89504e47') && size > 20000;
  check(pngOk, '결과 카드 — PNG 파일 저장', `${Math.round(size / 1024)}KB · ${head.slice(0, 8)}`);
  await wait(400);
  await shot('09-result-card');
} catch (e) {
  check(false, '결과 카드 — PNG 다운로드', e.message.slice(0, 120));
}

/* ── 7) 즉시 재대전 ── */
const seedBefore = await p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v7') ?? '{}').seed ?? null);
if (await p.locator('.result-actions .btn-gold').count()) {
  await p.locator('.result-actions .btn-gold').first().click();
  await p.waitForSelector('.goal-card', { timeout: 15000 }).catch(() => {});
  await wait(600);
  await shot('10-rematch');
  const rematch = await p.evaluate(() => ({
    goal: document.querySelectorAll('.goal-card').length,
    round: document.querySelector('.bd-round b')?.textContent ?? null,
    seed: JSON.parse(localStorage.getItem('wd.game.v7') ?? '{}').seed ?? null,
  }));
  check(rematch.goal >= 4, '재대전 — 새 판(비밀임무 4장)', `${rematch.goal}장`);
  check(!!rematch.seed && rematch.round === 'R1', '재대전 — R1 새 판', `${rematch.round} · seed ${rematch.seed}`);
  if (seedBefore) check(rematch.seed !== seedBefore, '재대전 — 이전 판과 다른 seed', `${seedBefore} → ${rematch.seed}`);
}
await shot('11-rematch-board');

/* ── 콘솔 오류 ── */
check(errors.length === 0, '콘솔 오류 0건', errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();

console.log(notes.join('\n'));
console.log(`\n${notes.length}개 통과 · ${fails.length}개 실패`);
if (fails.length) {
  for (const f of fails) console.log('  ✗', f);
  process.exit(1);
}
console.log('v9.3 검증 통과 ✔');
