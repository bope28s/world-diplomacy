/**
 * v10.0 라이브/로컬 검증 — 인터랙티브 지도 · 직접 터치 · 황금 항로 · 텍스트 다이어트 · 자원 아이콘 · Lv.3 분기.
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v100-live \
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v100-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4197);
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  URL_ = `http://127.0.0.1:${PORT}/`;
}
const IS_LIVE = !!process.env.WD_URL;
const OUT = process.env.OUT ?? (IS_LIVE ? 'screens/v100-live' : 'screens/v100-local');
fs.mkdirSync(OUT, { recursive: true });
const state = JSON.parse(fs.readFileSync('screens/v100-states/state-mid.json', 'utf8'));

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const mk = async (w, h) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 120)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 120)}`));
  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.home-cta', { timeout: 30000 });
  return page;
};

const tidy = async (p) => {
  for (let i = 0; i < 3; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(250);
      continue;
    }
    if (await p.locator('.overlay').count()) {
      const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
      if (await rej.count()) { await rej.first().click().catch(() => {}); await p.waitForTimeout(250); continue; }
      await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(200);
      continue;
    }
    break;
  }
};

const startFreshGame = async (p) => {
  await p.locator('.home-cta .btn-primary').click();
  await p.waitForSelector('.goal-card, .mission-card', { timeout: 10000 });
  await p.locator('.goal-card, .mission-card').first().click();
  for (let i = 0; i < 8; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      break;
    }
    await tidy(p);
    await p.waitForTimeout(300);
  }
  await p.waitForSelector('.bd.v10', { timeout: 10000 });
  await p.waitForTimeout(700);
  await tidy(p);
};

const metricsOf = (p) =>
  p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const rect = (s) => { const el = q(s); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    const svgOf = (s) => { const el = q(s); if (!el) return null; const sv = el.querySelector('svg'); return sv ? { w: sv.getBoundingClientRect().width, h: sv.getBoundingClientRect().height, grad: /Gradient/.test(sv.innerHTML) } : null; };
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      overflowY: document.documentElement.scrollHeight - window.innerHeight,
      oldCards: document.querySelectorAll('.bd-rank').length,
      dockButtons: [...document.querySelectorAll('.v10-dock .bact')].map((b) => b.textContent.replace(/\s+/g, ' ').trim().slice(0, 24)),
      resIcons: [...document.querySelectorAll('.v10-res .brs')].map((el) => { const sv = el.querySelector('svg'); return sv ? { w: Math.round(sv.getBoundingClientRect().width), h: Math.round(sv.getBoundingClientRect().height), grad: /Gradient/.test(sv.innerHTML) } : null; }),
      golden: q('.line-pill.is-golden')?.textContent?.trim() ?? null,
      goldenVisible: (() => { const el = q('.line-pill.is-golden'); if (!el) return false; const b = el.getBoundingClientRect(); const st = q('.worldmap-stage').getBoundingClientRect(); return b.width > 10 && b.x >= st.x - 2 && b.right <= st.right + 2 && b.y >= st.y && b.bottom <= st.bottom; })(),
      stage: rect('.worldmap-stage'), map: rect('.v10-map'), dock: rect('.v10-dock'),
      legend: rect('.v10-legend'), legendH: Math.round(q('.v10-legend')?.getBoundingClientRect().height ?? 0),
      advisor: q('.v10-advisor')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      news: q('.v10-news')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      nodes: [...document.querySelectorAll('.mnode')].map((el) => { const c = el.querySelector('.mn-card').getBoundingClientRect(); return { t: el.getAttribute('aria-label'), x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.width), right: Math.round(c.right), bottom: Math.round(c.bottom) }; }),
      branches: [...document.querySelectorAll('.building')].map((el) => el.className),
      pills: [...document.querySelectorAll('.line-pill')].map((el) => ({ t: el.textContent.trim(), cls: el.className })),
      routes: { alliance: document.querySelectorAll('.route-alliance').length, trade: document.querySelectorAll('.route-trade').length, betray: document.querySelectorAll('.route-betray').length, hostile: document.querySelectorAll('.route-hostile').length, golden: document.querySelectorAll('.route-golden').length },
      info: svgOf('.v10-res .brs'),
    };
  });

/* ─────────── 1) 모바일 360×700 · 새 판 ─────────── */
const m = await mk(360, 700);
const homeText = await m.locator('body').innerText();
check('홈 — v10.0 표기', /v10\.0 ·/.test(homeText));
check('홈 — 긴 안내 제거(1턴 1행동·10라운드)', homeText.includes('1턴 1행동 · 10라운드') && !homeText.includes('한 턴에 한 가지 행동'));
await m.screenshot({ path: `${OUT}/m-home.png` });
const ruleBtn = m.locator('button', { hasText: /^규칙$/ }).first();
let ruleCount = 0;
if (await ruleBtn.count()) {
  await ruleBtn.click();
  await m.waitForTimeout(400);
  ruleCount = await m.locator('.rules-list li').count();
  await m.screenshot({ path: `${OUT}/m-rules.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(300);
}
check('홈 — 규칙 도움말 압축(8~12줄)', ruleCount >= 8 && ruleCount <= 12, `${ruleCount}줄`);

await startFreshGame(m);
await m.screenshot({ path: `${OUT}/m-board.png` });
let M = await metricsOf(m);
check('모바일 — 가로·세로 넘침 없음', M.overflowX === 0 && M.overflowY === 0, `x${M.overflowX} y${M.overflowY}`);
check('모바일 — 2×2 국가 카드 제거', M.oldCards === 0);
check('모바일 — 하단 도크 3개(내 나라 발전·특별 계약·턴/정보)', Array.isArray(M.dockButtons) && M.dockButtons.length === 3 && String(M.dockButtons[0]).includes('내 나라 발전') && String(M.dockButtons[1]).includes('특별 계약') && String(M.dockButtons[2]).includes('턴 넘기기') && String(M.dockButtons[2]).includes('정보'), JSON.stringify(M.dockButtons));
check('모바일 — 지도가 화면 주인공(높이 비율)', !!M.stage && M.stage.h / 700 >= 0.45, `${M.stage?.h}px / 700 (${Math.round(((M.stage?.h ?? 0) / 700) * 100)}%)`);
check('모바일 — 지도 카드 경계 안에 노드 카드', M.nodes.length === 4 && M.nodes.every((n) => n.x >= M.stage.x - 2 && n.right <= M.stage.x + M.stage.w + 2 && n.bottom <= M.stage.y + M.stage.h), JSON.stringify(M.nodes.map((n) => [n.t?.slice(0, 2), n.x, n.right])));
check('모바일 — 자원 아이콘 4종 그라데이션·확대(≥22px)', M.resIcons.length === 4 && M.resIcons.every((x) => x && x.grad && x.w >= 22), JSON.stringify(M.resIcons.map((x) => `${Math.round(x?.w ?? 0)}${x?.grad ? 'g' : ''}`)));
check('모바일 — 황금 항로 핀 표시', !!M.golden && M.golden.includes('황금 항로') && M.goldenVisible, M.golden ?? '없음');
check('모바일 — 범례 한 줄', M.legendH <= 22, `${M.legendH}px`);
check('모바일 — 텍스트 다이어트(참모·속보 1줄)', M.advisor.length <= 48 && M.news.length <= 48, `참모 ${M.advisor.length}자 · 속보 ${M.news.length}자`);

/* 지도 직접 터치 — 상대국 팝업 */
const otherNode = m.locator('.mnode:not(.is-me) .mn-card').first();
await otherNode.click();
await m.waitForTimeout(350);
const pop = await m.evaluate(() => {
  const el = document.querySelector('.map-pop');
  if (!el) return null;
  const b = el.getBoundingClientRect();
  const st = document.querySelector('.worldmap-stage').getBoundingClientRect();
  return { text: el.textContent.replace(/\s+/g, ' ').trim(), btns: [...el.querySelectorAll('.mp-btn')].map((x) => x.textContent.trim()), inside: b.x >= st.x - 2 && b.right <= st.right + 2 && b.y >= st.y - 2 && b.bottom <= st.bottom + 2, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
});
check('직접 터치 — 상대국 플로팅 팝업(무역·동맹·원조·정보)', !!pop && pop.btns.length === 4 && ['무역', '동맹', '원조', '정보'].every((t) => pop.btns.some((b) => b.includes(t))), pop ? pop.btns.join(',') : '없음');
check('직접 터치 — 팝업이 지도(화면) 경계 안쪽', !!pop && pop.inside === true, pop ? `x${pop.x} y${pop.y} ${pop.w}×${pop.h}` : '');
await m.screenshot({ path: `${OUT}/m-popup-enemy.png` });

/* 팝업에서 바로 무역 시트 열기 */
await m.locator('.map-pop .mp-btn', { hasText: '무역' }).first().click();
await m.waitForTimeout(500);
const tradeHead = await m.evaluate(() => document.querySelector('.overlay .sheet-head')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) ?? '');
const tradeTiny = await m.evaluate(() => [...document.querySelectorAll('.overlay .tiny-note')].map((x) => x.textContent.trim().length).slice(0, 3));
check('직접 터치 — [무역]으로 무역 시트 바로 열림', tradeHead.includes('무역'), tradeHead);
check('텍스트 다이어트 — 무역 시트 안내 짧음', tradeTiny.every((n) => n <= 60), JSON.stringify(tradeTiny));
await m.screenshot({ path: `${OUT}/m-trade-sheet.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);

/* 내 나라 터치 → 내 정보 */
await m.locator('.mnode.is-me .mn-card').first().click();
await m.waitForTimeout(350);
const popMe = await m.evaluate(() => ({ btns: [...document.querySelectorAll('.map-pop .mp-btn')].map((x) => x.textContent.trim()) }));
check('직접 터치 — 내 나라 팝업(발전·내 정보)', popMe.btns.length === 2 && popMe.btns.some((b) => b.includes('발전')) && popMe.btns.some((b) => b.includes('내 정보')), popMe.btns.join(','));
await m.screenshot({ path: `${OUT}/m-popup-me.png` });
await m.locator('.map-pop .mp-btn', { hasText: '내 정보' }).first().click();
await m.waitForTimeout(450);
const countrySheet = await m.evaluate(() => !!document.querySelector('.cs-building'));
check('내 나라 터치 — 국가 상세 시트', countrySheet === true);
await m.screenshot({ path: `${OUT}/m-country-sheet.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);
await m.locator('.v10-dock .bpi-info').click();
await m.waitForTimeout(450);
const infoSheet = await m.evaluate(() => ({ grid: document.querySelectorAll('.info-grid button').length, text: document.querySelector('.overlay')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 160) ?? '' }));
check('정보 시트 — 2×4 메뉴 그리드', infoSheet.grid >= 8, `${infoSheet.grid}개 · ${infoSheet.text.slice(0, 60)}`);
await m.screenshot({ path: `${OUT}/m-info-sheet.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);

/* 발전 시트 · 메뉴 */
await m.locator('.v10-dock .act-dev').click();
await m.waitForTimeout(450);
await m.screenshot({ path: `${OUT}/m-dev-sheet.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(250);
await m.locator('button[aria-label="메뉴"]').first().click();
await m.waitForTimeout(350);
await m.screenshot({ path: `${OUT}/m-menu.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(200);

/* ─────────── 2) PC 1280×800 · 새 판 ─────────── */
const pc = await mk(1280, 800);
await pc.screenshot({ path: `${OUT}/pc-home.png` });
await startFreshGame(pc);
await pc.screenshot({ path: `${OUT}/pc-board.png` });
const P = await metricsOf(pc);
check('PC — 넘침 없음', P.overflowX === 0 && P.overflowY === 0, `x${P.overflowX} y${P.overflowY}`);
check('PC — 지도 확대·황금 핀', !!P.stage && P.stage.h >= 480 && !!P.golden && P.goldenVisible, `stage ${P.stage?.w}×${P.stage?.h}`);
check('PC — 하단 도크 3개', P.dockButtons?.length === 3, JSON.stringify(P.dockButtons));
const pcNode = pc.locator('.mnode:not(.is-me) .mn-card').first();
await pcNode.click();
await pc.waitForTimeout(350);
await pc.screenshot({ path: `${OUT}/pc-popup.png` });
const pcPop = await pc.evaluate(() => document.querySelectorAll('.map-pop .mp-btn').length);
check('PC — 직접 터치 팝업', pcPop === 4, `${pcPop}개`);
await pc.keyboard.press('Escape');
await pc.waitForTimeout(200);

/* ─────────── 3) 중반 상태 — Lv.3 분기 시각 구분 · 선 4종 ─────────── */
async function midState(page, name) {
  await page.evaluate((st) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(st));
  }, state);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const resume = page.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await page.waitForTimeout(900);
  await tidy(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}-branch-board.png` });
  const r = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const br = [...document.querySelectorAll('.bld-branch')].map((el) => ({ cls: el.className, text: el.textContent.replace(/\s+/g, ' ').trim() }));
    const by = (s) => q(s) ? getComputedStyle(q(s)).backgroundImage + '|' + getComputedStyle(q(s)).borderColor : null;
    const img = [...document.querySelectorAll('.building')].map((el) => ({ cls: el.className, after: getComputedStyle(el, '::after').backgroundImage.slice(0, 60), shadow: getComputedStyle(el.querySelector('.building-img')).filter.slice(0, 70) }));
    return {
      growthCard: getComputedStyle(q('.mnode.is-branch-growth .mn-card')).borderBottomColor,
      inflCard: getComputedStyle(q('.mnode.is-branch-influence .mn-card')).borderBottomColor,
      badges: br,
      pills: [...document.querySelectorAll('.line-pill')].map((el) => el.textContent.trim()),
      routes: { alliance: document.querySelectorAll('.route-alliance').length, trade: document.querySelectorAll('.route-trade').length, betray: document.querySelectorAll('.route-betray').length, hostile: document.querySelectorAll('.route-hostile').length, golden: document.querySelectorAll('.route-golden').length },
      buildings: img,
      golden: q('.line-pill.is-golden')?.textContent?.trim() ?? null,
    };
  });
  check(`${name} — 경제(금빛)/외교(보라) 배지`, r.badges.length === 2 && r.badges.some((b) => b.cls.includes('is-growth') && b.text.includes('경제')) && r.badges.some((b) => b.cls.includes('is-influence') && b.text.includes('외교')), JSON.stringify(r.badges));
  check(`${name} — 분기 건물 오라 다름`, r.buildings.some((b) => b.cls.includes('is-branch-growth') && /255, 20|255, 19|radial-gradient/.test(b.after)) && r.buildings.some((b) => b.cls.includes('is-branch-influence') && /radial-gradient/.test(b.after)) && r.growthCard !== r.inflCard, `카드 하단 ${r.growthCard} vs ${r.inflCard}`);
  check(`${name} — 선 4종(동맹·교역·배신·황금 항로)`, r.routes.alliance >= 1 && r.routes.trade >= 1 && (r.routes.betray + r.routes.hostile) >= 1 && r.routes.golden >= 1 && String(r.golden ?? '').includes('황금 항로'), `선 ${JSON.stringify(r.routes)} · 핀 ${r.golden} · 라벨 ${r.pills.join(',')}`);
  // 상대국(독일) 터치 팝업 스크린샷
  const de = page.locator('.mnode', { hasText: '독일' }).first().locator('.mn-card');
  if (await de.count()) {
    await de.click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${OUT}/${name}-branch-popup.png` });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
  }
}
await midState(m, 'm');
await midState(pc, 'pc');

check('콘솔 오류 0', errors.length === 0, errors.slice(0, 4).join(' | '));

const passed = results.filter(Boolean).length;
console.log(`\n=== v10.0 검증 ${passed}/${results.length} 통과 · ${IS_LIVE ? 'LIVE' : 'LOCAL'} ${URL_} ===`);
console.log('스크린샷:', OUT);
await browser.close();
if (server) server.close();
process.exit(passed === results.length ? 0 : 1);
