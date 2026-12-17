/**
 * v10.1 라이브/로컬 검증 — 6버튼 2줄 도크 · 상단 이벤트 배너 · 팝업 확대 · 건물 클릭 ·
 * 황금 항로 배지 겹침 보정 · AI 대사 고정 · 1종 시장 UI.
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v101-live \
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v101-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4198);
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
const OUT = process.env.OUT ?? (IS_LIVE ? 'screens/v101-live' : 'screens/v101-local');
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v101-states/${name}.json`, 'utf8'));
const TIPS = JSON.parse(fs.readFileSync('screens/v101-states/tips.json', 'utf8'));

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
  for (let i = 0; i < 4; i += 1) {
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

const loadState = async (p, name) => {
  const st = ST(name);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(450);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForTimeout(800);
  await tidy(p);
  await p.waitForTimeout(450);
  await tidy(p);
};

const boardMetrics = (p) =>
  p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const rect = (s) => { const el = q(s); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const dockBtns = [...document.querySelectorAll('.v10-dock .v10-act')];
    const slot = rect('.v101-bidslot');
    const stage = rect('.worldmap-stage');
    const dock = rect('.v10-dock');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      overflowY: document.documentElement.scrollHeight - window.innerHeight,
      labels: dockBtns.map((b) => b.querySelector('.bact-tx b')?.textContent?.trim() ?? ''),
      dockCount: dockBtns.length,
      dockCols: new Set(dockBtns.map((b) => Math.round(b.getBoundingClientRect().x))).size,
      dockRows: new Set(dockBtns.map((b) => Math.round(b.getBoundingClientRect().y))).size,
      dockBtnH: Math.round(dockBtns[0]?.getBoundingClientRect().height ?? 0),
      cols: getComputedStyle(q('.v10-dock')).gridTemplateColumns.split(' ').length,
      subClipped: dockBtns.map((b) => { const em = b.querySelector('.bact-tx em'); return em ? em.scrollWidth - em.clientWidth : 0; }),
      subWrap: dockBtns.map((b) => { const em = b.querySelector('.bact-tx em'); if (!em) return 0; const lh = parseFloat(getComputedStyle(em).lineHeight) || 14; return Math.round(em.getBoundingClientRect().height / (lh * 0.9)); }),
      slot, stage, dock,
      stageRatio: stage ? stage.h / window.innerHeight : 0,
      slotH: slot?.h ?? null,
      banner: q('.v101-bid') ? { cls: q('.v101-bid').className, text: q('.v101-bid').textContent.replace(/\s+/g, ' ').trim(), h: Math.round(q('.v101-bid').getBoundingClientRect().height), sw: q('.v101-bid').scrollWidth, cw: q('.v101-bid').clientWidth } : null,
      idle: !!q('.v101-bid-idle'),
      turnchip: q('.v10-turnchip')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    };
  });

const clearOfOverlay = (p) =>
  p.evaluate(() => {
    const bot = document.querySelector('.v10-map-bottom')?.getBoundingClientRect();
    if (!bot) return { ok: true, worst: -999 };
    const cards = [...document.querySelectorAll('.mn-card')].map((el) => el.getBoundingClientRect());
    const worst = Math.max(...cards.map((c) => c.bottom - bot.top));
    return { ok: worst <= 1, worst: Math.round(worst) };
  });

const clipInfo = (p) =>
  p.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      return { t: el.textContent.replace(/\s+/g, ' ').trim(), clip: el.scrollWidth - el.clientWidth };
    };
    return { adv: pick('.v10-advisor .adv-line'), tip: pick('.mini-tip .mt-text'), news: pick('.v10-news .bn-text'), bid: pick('.v101-bid') };
  });
const clipCheck = (label, ci, opts = {}) => {
  const parts = [];
  for (const key of ['adv', 'tip', 'news']) {
    if (!ci[key]) continue;
    parts.push(`${key} "${ci[key].t}"${ci[key].clip > 1 ? ` [잘림 ${ci[key].clip}px]` : ''}`);
    if (ci[key].clip > 1) check(`${label} — ${key} 문구 잘림 없음`, false, `${ci[key].t} (${ci[key].clip}px)`);
  }
  if (ci.bid) {
    parts.push(`bid "${ci.bid.t}"${ci.bid.clip > 1 ? ` [잘림 ${ci.bid.clip}px]` : ''}`);
    if (ci.bid.clip > 1) check(`${label} — 상단 배너 잘림 없음`, false, `${ci.bid.t} (${ci.bid.clip}px)`);
  }
  if (!opts.silent) console.log(`   · ${label} 문구: ${parts.join(' | ')}`);
  return parts.every((x) => !x.includes('잘림'));
};

const popupMetrics = (p) =>
  p.evaluate(() => {
    const el = document.querySelector('.map-pop');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const st = document.querySelector('.worldmap-stage').getBoundingClientRect();
    const btns = [...el.querySelectorAll('.mp-btn')].map((x) => { const r = x.getBoundingClientRect(); return { t: x.textContent.trim(), h: Math.round(r.height), fs: parseFloat(getComputedStyle(x).fontSize) }; });
    const head = el.querySelector('.mp-head b');
    return {
      text: el.textContent.replace(/\s+/g, ' ').trim(),
      btns,
      headFs: head ? parseFloat(getComputedStyle(head).fontSize) : 0,
      padding: getComputedStyle(el).padding,
      w: Math.round(b.width), h: Math.round(b.height),
      inside: b.x >= st.x - 2 && b.right <= st.right + 2 && b.y >= st.y - 2 && b.bottom <= st.bottom + 2,
    };
  });

/* ─────────── 1) 모바일 360×700 ─────────── */
const m = await mk(360, 700);
const homeText = await m.locator('body').innerText();
check('홈 — v10.1 표기', /v10\.1 ·/.test(homeText));
await m.screenshot({ path: `${OUT}/m-home.png` });

/* R1 — 평상시 */
await loadState(m, 'state-r1');
await m.screenshot({ path: `${OUT}/m-board-r1.png` });
const clipAll = [];
clipAll.push(clipCheck('R1', await clipInfo(m)));
let B = await boardMetrics(m);
check('모바일 R1 — 넘침 없음', B.overflowX === 0 && B.overflowY === 0, `x${B.overflowX} y${B.overflowY}`);
check('모바일 R1 — 하단 도크 6버튼 2줄', B.dockCount === 6 && B.cols === 3 && B.dockRows === 2, `${B.dockCount}개 · ${B.cols}열 ${B.dockRows}행`);
check(
  '모바일 R1 — 라벨 순서(발전·무역·동맹 / 원조·턴 넘김·정보)',
  JSON.stringify(B.labels) === JSON.stringify(['발전', '무역', '동맹', '원조', '턴 넘김', '정보']),
  JSON.stringify(B.labels),
);
check('모바일 R1 — 도크 부제 한 줄(넘침 0)', B.subClipped.every((v) => v <= 0) && B.subWrap.every((v) => v <= 1), `clipped ${JSON.stringify(B.subClipped)} wrap ${JSON.stringify(B.subWrap)}`);
check('모바일 R1 — 상단 배너 빈 슬롯(고정 높이)', B.idle === true && B.slotH === 36, `slot ${B.slotH}px`);
check('모바일 R1 — 지도가 버튼과 겹치지 않음', !!B.stage && !!B.dock && B.stage.bottom <= B.dock.y + 1, `stage ${B.stage?.h}px · ${Math.round(B.stageRatio * 100)}%`);
check('모바일 R1 — 지도 높이 45% 이상', B.stageRatio >= 0.45, `${Math.round(B.stageRatio * 100)}%`);
const tipClip = await m.evaluate((tips) => {
  const el = document.querySelector('.mini-tip .mt-text');
  if (!el) return null;
  const orig = el.textContent;
  const out = [];
  for (const [k, t] of Object.entries(tips)) {
    el.textContent = t;
    out.push({ k, clip: el.scrollWidth - el.clientWidth });
  }
  el.textContent = orig;
  return out;
}, TIPS);
check('팁 8종 — 360px에서 모두 잘림 없음', !!tipClip && tipClip.every((x) => x.clip <= 1), tipClip ? tipClip.map((x) => `${x.k}:${x.clip}`).join(' ') : '팁 없음');

/* 자원바 2단 — 보유량 / +생산 −유지비 */
const rbOf = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll('.v10-res .brs')].map((b) => {
      const r = b.getBoundingClientRect();
      const flow = b.querySelector('.brs-flow');
      const plus = b.querySelector('.brs-flow .plus');
      const minus = b.querySelector('.brs-flow .minus');
      return {
        h: Math.round(r.height),
        w: Math.round(r.width),
        top: b.querySelector('.brs-top')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        flow: flow?.textContent.replace(/\s+/g, ' ').trim() ?? '',
        plus: plus?.textContent?.trim() ?? '',
        minus: minus?.textContent?.trim() ?? '',
        plusColor: plus ? getComputedStyle(plus).color : '',
        minusColor: minus ? getComputedStyle(minus).color : '',
        overflow: b.scrollWidth - b.clientWidth,
        flowOverflow: flow ? flow.scrollWidth - flow.clientWidth : 0,
        dir: getComputedStyle(b).flexDirection,
        after: !!b.querySelector('.brs-flow .after, .brs-flow .arrow'),
      };
    }),
  );
let RB = await rbOf(m);
check('자원바 — 2단 60px(세로 flex)', RB.length === 4 && RB.every((x) => x.h >= 56 && x.h <= 64 && x.dir === 'column'), RB.map((x) => `${x.w}×${x.h}`).join(' '));
check('자원바 — 윗줄 보유량 / 아랫줄 +생산 −유지비', RB.every((x) => /^\+\d+$/.test(x.plus) && /^−\d+$/.test(x.minus) && x.flow === `${x.plus}${x.minus}` && x.top.length > 0), RB.map((x) => `${x.top} | ${x.flow}`).join(' / '));
check('자원바 — 가로 넘침 없음', RB.every((x) => x.overflow <= 0 && x.flowOverflow <= 0), RB.map((x) => `${x.overflow}/${x.flowOverflow}`).join(' '));
check('자원바 — 생산 초록·유지비 주황', RB.every((x) => /127, 224, 166/.test(x.plusColor) && /255, 176, 159/.test(x.minusColor)), RB.map((x) => `${x.plusColor} / ${x.minusColor}`).join(' '));
check('자원바 — 예상 잔여(→) 표시 없음', RB.every((x) => !x.after && !/→/.test(x.flow)));

/* 건물 클릭 → 팝업 */
const bldClick = await (async () => {
  const el = m.locator('.building').first();
  const r = await el.boundingBox();
  await m.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await m.waitForTimeout(400);
  return true;
})();
let POP = await popupMetrics(m);
check('건물 클릭 — 건물을 눌러도 나라 선택 팝업', !!POP && POP.btns.length >= 2, POP ? POP.text.slice(0, 40) : '없음');
check('팝업 확대 — 버튼 높이 40px+·폰트 14px+', !!POP && POP.btns.every((x) => x.h >= 40 && x.fs >= 14), POP ? POP.btns.map((x) => `${x.t}:${x.h}px/${x.fs}`).join(' ') : '');
check('팝업 확대 — 제목 15px+·여백 10px 12px·너비 222+', !!POP && POP.headFs >= 15 && POP.padding.startsWith('10px 12px') && POP.w >= 222, POP ? `head ${POP.headFs}px · ${POP.padding} · ${POP.w}×${POP.h}` : '');
check('팝업 확대 — 지도 경계 안쪽', !!POP && POP.inside === true, POP ? `w${POP.w} h${POP.h}` : '');
await m.screenshot({ path: `${OUT}/m-popup-building.png` });
// 빈 바다 클릭 → 닫힘
const stRect = await m.locator('.worldmap-stage').boundingBox();
await m.mouse.click(stRect.x + 6, stRect.y + stRect.height / 2);
await m.waitForTimeout(250);
check('빈 바다 클릭 — 팝업 닫힘', (await m.locator('.map-pop').count()) === 0);

/* R10 — 마지막 라운드는 +0 (생산 없음), −유지비는 유지 */
{
  const st10 = ST('state-mid');
  st10.round = 10;
  st10.event = null;
  st10.contract = { ...st10.contract, resolved: true, round: 9, submitted: [], bids: {} };
  st10.goldenRoute = st10.goldenRoute ?? null;
  await m.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
  }, st10);
  await m.reload({ waitUntil: 'networkidle' });
  await m.waitForTimeout(450);
  const resume = m.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await m.waitForTimeout(800);
  await tidy(m);
  await m.waitForTimeout(450);
  await tidy(m);
  const RB10 = await rbOf(m);
  check('R10 자원바 — 생산 +0 · 유지비 −n 표시', RB10.length === 4 && RB10.every((x) => x.plus === '+0' && /^−\d+$/.test(x.minus)), RB10.map((x) => x.flow).join(' / '));
  clipAll.push(clipCheck('R10', await clipInfo(m)));
  await m.screenshot({ path: `${OUT}/m-board-r10.png` });
}

/* 중반 — 황금 항로 배지 겹침 · 노드 팝업 */
await loadState(m, 'state-mid');
await m.screenshot({ path: `${OUT}/m-board-mid.png` });
clipAll.push(clipCheck('mid', await clipInfo(m)));
const gold = await m.evaluate(() => {
  const pill = document.querySelector('.line-pill.is-golden');
  if (!pill) return null;
  const pb = pill.getBoundingClientRect();
  const st = document.querySelector('.worldmap-stage').getBoundingClientRect();
  const keep = [...document.querySelectorAll('.building, .mn-card, .bld-branch')].map((el) => el.getBoundingClientRect());
  const overlaps = keep.filter((r) => !(pb.right <= r.left + 1 || pb.left >= r.right - 1 || pb.bottom <= r.top + 1 || pb.top >= r.bottom - 1)).length;
  return {
    text: pill.textContent.trim(),
    visible: pb.width > 10 && pb.x >= st.x - 2 && pb.right <= st.right + 2 && pb.y >= st.y && pb.bottom <= st.bottom,
    overlaps,
    box: { x: Math.round(pb.x), y: Math.round(pb.y), w: Math.round(pb.width), h: Math.round(pb.height) },
  };
});
check('황금 항로 배지 — 지도 안에 표시', !!gold && gold.visible && gold.text.includes('황금 항로'), gold ? `${gold.text} @ ${JSON.stringify(gold.box)}` : '없음');
check('황금 항로 배지 — 건물·이름 카드와 겹침 0', !!gold && gold.overlaps === 0, gold ? `겹침 ${gold.overlaps}` : '');
const ovM = await clearOfOverlay(m);
check('모바일 중반 — 이름 카드가 하단 띠 위에', ovM.ok, `최대 침범 ${ovM.worst}px`);
const dockMid = await m.evaluate(() =>
  [...document.querySelectorAll('.v10-dock .v10-act')].map((b) => {
    const em = b.querySelector('.bact-tx em');
    const lh = em ? parseFloat(getComputedStyle(em).lineHeight) || 14 : 14;
    return { t: b.querySelector('.bact-tx b')?.textContent?.trim(), sub: em?.textContent?.replace(/\s+/g, ' ').trim(), clip: em ? em.scrollWidth - em.clientWidth : 0, rows: em ? Math.round(em.getBoundingClientRect().height / lh) : 0 };
  }),
);
check('모바일 중반 — 발전 부족 표시 한 줄(넘침 0)', dockMid.every((x) => x.clip <= 0 && x.rows <= 1), dockMid.map((x) => `${x.t}:${x.sub}(${x.clip}/${x.rows})`).join(' / '));

const otherNode = m.locator('.mnode:not(.is-me) .mn-card').first();
await otherNode.click();
await m.waitForTimeout(400);
POP = await popupMetrics(m);
check('나라 이름표 클릭 — 상대국 팝업 4버튼', !!POP && POP.btns.length === 4 && ['무역', '동맹', '원조', '정보'].every((t) => POP.btns.some((b) => b.t.includes(t))), POP ? POP.btns.map((x) => x.t).join(',') : '없음');
await m.screenshot({ path: `${OUT}/m-popup-node.png` });
await m.evaluate(() => document.activeElement?.blur());
const stR2 = await m.locator('.worldmap-stage').boundingBox();
await m.mouse.click(stR2.x + 6, stR2.y + stR2.height / 2);
await m.waitForTimeout(200);

/* R3 — 입찰 배너 */
await loadState(m, 'state-r3');
await m.screenshot({ path: `${OUT}/m-board-r3.png` });
clipAll.push(clipCheck('R3', await clipInfo(m)));
B = await boardMetrics(m);
check('R3 상단 배너 — 특별 계약 입찰 강조', !!B.banner && /is-open/.test(B.banner.cls) && /입찰 중/.test(B.banner.text) && /입찰 ›/.test(B.banner.text), B.banner?.text ?? '없음');
await m.locator('.v101-bid.is-open').click();
await m.waitForTimeout(500);
const bidSheet = await m.evaluate(() => ({ open: !!document.querySelector('.overlay'), text: document.querySelector('.overlay')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) ?? '' }));
check('R3 배너 클릭 — 바로 입찰 창 열림', bidSheet.open && /입찰|특별 계약/.test(bidSheet.text), bidSheet.text.slice(0, 70));
await m.screenshot({ path: `${OUT}/m-r3-bid-sheet.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);

/* R5 — 세계 정세 배너 */
await loadState(m, 'state-r5');
await m.screenshot({ path: `${OUT}/m-board-r5.png` });
clipAll.push(clipCheck('R5', await clipInfo(m)));
B = await boardMetrics(m);
check('R5 상단 배너 — 세계 정세 1줄 요약', !!B.banner && /is-event/.test(B.banner.cls) && /세계 호황/.test(B.banner.text) && /무역 성사 시 양국/.test(B.banner.text), B.banner?.text ?? '없음');
await m.locator('.v101-bid.is-event').click();
await m.waitForTimeout(450);
const evModal = await m.evaluate(() => ({ open: !!document.querySelector('.overlay'), text: document.querySelector('.overlay')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 160) ?? '' }));
check('R5 배너 클릭 — 세계 정세 상세 팝업', evModal.open && /세계 호황/.test(evModal.text) && /무역 성사 시/.test(evModal.text), evModal.text.slice(0, 80));
await m.screenshot({ path: `${OUT}/m-r5-event-modal.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(250);

/* 유지비 부족 — 경고 배너 */
await loadState(m, 'state-r2-short');
await m.screenshot({ path: `${OUT}/m-board-warn.png` });
clipAll.push(clipCheck('warn', await clipInfo(m)));
B = await boardMetrics(m);
check('평상시 R4 — 유지비 부족 경고 배너', !!B.banner && /is-warn/.test(B.banner.cls) && /유지비/.test(B.banner.text), B.banner?.text ?? '없음');

/* 시장 UI + 탭 + 대사 고정 */
await loadState(m, 'state-mid');
await m.locator('.v10-dock .act-trade').click();
await m.waitForTimeout(500);
const tabsInfo = await m.evaluate(() => {
  const tabs = [...document.querySelectorAll('.tabs.v101-tabs button')];
  return tabs.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), fs: parseFloat(getComputedStyle(b).fontSize), on: b.classList.contains('is-on') }; });
});
check('무역 탭 — [국가무역 | 국제시장] 같은 너비·큼직', tabsInfo.length === 2 && tabsInfo[0].t === '국가무역' && tabsInfo[1].t === '국제시장' && Math.abs(tabsInfo[0].w - tabsInfo[1].w) <= 1 && tabsInfo.every((x) => x.fs >= 15 && x.h >= 36), JSON.stringify(tabsInfo));
// 대사 고정 — 수량 조절 후에도 같은 문장
const persona0 = await m.evaluate(() => document.querySelector('.overlay .persona-line .pl-text')?.textContent?.trim() ?? '');
let persona1 = persona0;
if (persona0) {
  const step = m.locator('.overlay .sd-step button:not([disabled])').first();
  if (await step.count()) {
    await step.click();
    await m.waitForTimeout(250);
    persona1 = await m.evaluate(() => document.querySelector('.overlay .persona-line .pl-text')?.textContent?.trim() ?? '');
    await step.click();
    await m.waitForTimeout(200);
  }
}
check('AI 대사 고정 — 수량 +/- 리렌더에도 같은 문장', persona0.length > 0 && persona0 === persona1, `${persona0.slice(0, 28)} → ${persona1.slice(0, 28)}`);
await m.screenshot({ path: `${OUT}/m-trade-tabs.png` });

await m.locator('.tabs.v101-tabs button', { hasText: '국제시장' }).click();
await m.waitForTimeout(400);
const market0 = await m.evaluate(() => {
  const cards = [...document.querySelectorAll('.v101-mres-btn')];
  const modes = [...document.querySelectorAll('.v101-market-mode button')].map((b) => ({ t: b.textContent.trim(), on: b.classList.contains('on'), h: Math.round(b.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(b).fontSize) }));
  const qty = document.querySelector('.v101-mqty-ctl b')?.textContent?.trim() ?? '';
  const exec = document.querySelector('.sheet-cta .btn-primary')?.textContent?.trim() ?? '';
  return {
    cards: cards.map((c) => ({ t: c.textContent.replace(/\s+/g, ' ').trim(), on: c.classList.contains('is-on'), h: Math.round(c.getBoundingClientRect().height) })),
    modes, qty, exec,
    hasMax: [...document.querySelectorAll('.v101-mqty-ctl button')].some((b) => b.textContent.trim() === '최대'),
    clipped: cards.map((c) => c.scrollWidth - c.clientWidth),
  };
});
check('국제시장 — [사기|팔기] 모드 버튼 큼직', market0.modes.length === 2 && market0.modes[0].on && market0.modes.every((x) => x.h >= 40 && x.fs >= 14), JSON.stringify(market0.modes));
check('국제시장 — 3개 자원 중 1개 선택', market0.cards.length === 3 && market0.cards.filter((c) => c.on).length === 1, market0.cards.map((c) => c.t).join(' / '));
check('국제시장 — 수량 스텝퍼 + 최대 원탭', market0.hasMax && market0.qty === '1', `수량 ${market0.qty} · 최대 ${market0.hasMax}`);
check('국제시장 — 실행 버튼 1턴 표기', /사기/.test(market0.exec) && /1턴/.test(market0.exec), market0.exec);
check('국제시장 — 자원 카드 넘침 없음', market0.clipped.every((v) => v <= 0), JSON.stringify(market0.clipped));
await m.screenshot({ path: `${OUT}/m-market-buy.png` });

// 에너지 선택 → 최대 → 표시 수량이 한도(3)와 같아야
await m.locator('.v101-mres-btn', { hasText: '에너지' }).click();
await m.waitForTimeout(200);
await m.locator('.v101-mqty-max').click();
await m.waitForTimeout(250);
const market1 = await m.evaluate(() => ({
  on: document.querySelector('.v101-mres-btn.is-on b')?.textContent?.trim() ?? '',
  qty: document.querySelector('.v101-mqty-ctl b')?.textContent?.trim() ?? '',
  exec: document.querySelector('.sheet-cta .btn-primary')?.textContent?.trim() ?? '',
}));
check('국제시장 — 자원 1개 선택·최대 원탭 동작', market1.on === '에너지' && market1.qty === '3' && /에너지/.test(market1.exec), JSON.stringify(market1));
await m.screenshot({ path: `${OUT}/m-market-max.png` });

// 팔기 모드
await m.locator('.v101-market-mode button', { hasText: '팔기' }).click();
await m.waitForTimeout(250);
const market2 = await m.evaluate(() => ({
  modeOn: document.querySelector('.v101-market-mode button.on')?.textContent?.trim() ?? '',
  exec: document.querySelector('.sheet-cta .btn-primary')?.textContent?.trim() ?? '',
  cards: [...document.querySelectorAll('.v101-mres-btn')].map((c) => c.textContent.replace(/\s+/g, ' ').trim()),
}));
check('국제시장 — 팔기 모드 전환', market2.modeOn === '팔기' && /팔기/.test(market2.exec), `${market2.modeOn} · ${market2.exec}`);
await m.screenshot({ path: `${OUT}/m-market-sell.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);

/* 정보 모달 — 현황 6메뉴만 */
await m.locator('.v10-dock .act-info').click();
await m.waitForTimeout(400);
const info = await m.evaluate(() => ({
  open: !!document.querySelector('.overlay'),
  btns: [...document.querySelectorAll('.info-grid.is-status button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
  hasPass: !!document.querySelector('.overlay .btn-primary'),
}));
check(
  '정보 모달 — 현황 6메뉴만(중복 행동 제거)',
  info.btns.length === 6 && !info.hasPass && ['속보', '공개상', '비밀임무', '자원 상세', '내 나라 전황', '특별 계약'].every((t) => info.btns.some((b) => b.includes(t))),
  info.btns.join(' / '),
);
await m.screenshot({ path: `${OUT}/m-info-menu.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(250);

/* ─────────── 2) PC 1280×800 ─────────── */
const pc = await mk(1280, 800);
await loadState(pc, 'state-mid');
await pc.screenshot({ path: `${OUT}/pc-board.png` });
clipAll.push(clipCheck('PC', await clipInfo(pc)));
check('문구 잘림 없음 — 모든 상태(참모·팁·속보·배너)', clipAll.every(Boolean));
const PB = await boardMetrics(pc);
check('PC — 넘침 없음', PB.overflowX === 0 && PB.overflowY === 0, `x${PB.overflowX} y${PB.overflowY}`);
check('PC — 하단 도크 6버튼 2줄', PB.dockCount === 6 && PB.cols === 3 && PB.dockRows === 2, `${PB.dockCount}개 ${PB.cols}×${PB.dockRows}`);
check('PC — 지도 크기 확보', !!PB.stage && PB.stage.h >= 380, `stage ${PB.stage?.w}×${PB.stage?.h}`);
const ovP = await clearOfOverlay(pc);
check('PC — 이름 카드가 하단 띠 위에', ovP.ok, `최대 침범 ${ovP.worst}px`);
const pcBld = pc.locator('.building').first();
const pbr = await pcBld.boundingBox();
await pc.mouse.click(pbr.x + pbr.width / 2, pbr.y + pbr.height / 2);
await pc.waitForTimeout(400);
const pPop = await popupMetrics(pc);
check('PC — 건물 클릭 팝업·확대 크기', !!pPop && pPop.btns.length >= 2 && pPop.btns.every((x) => x.h >= 42 && x.fs >= 15), pPop ? pPop.btns.map((x) => `${x.t}:${x.h}/${x.fs}`).join(' ') : '없음');
await pc.screenshot({ path: `${OUT}/pc-popup.png` });
await pc.keyboard.press('Escape');
await pc.waitForTimeout(200);
await pc.locator('.v10-dock .act-trade').click();
await pc.waitForTimeout(450);
await pc.locator('.tabs.v101-tabs button', { hasText: '국제시장' }).click();
await pc.waitForTimeout(350);
await pc.screenshot({ path: `${OUT}/pc-market.png` });
await pc.keyboard.press('Escape');
await pc.waitForTimeout(200);

check('콘솔 오류 0', errors.length === 0, errors.slice(0, 4).join(' | '));

const passed = results.filter(Boolean).length;
console.log(`\n=== v10.1 검증 ${passed}/${results.length} 통과 · ${IS_LIVE ? 'LIVE' : 'LOCAL'} ${URL_} ===`);
console.log('스크린샷:', OUT);
await browser.close();
if (server) server.close();
process.exit(passed === results.length ? 0 : 1);
