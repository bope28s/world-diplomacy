/**
 * v11.6 검증 — 내 차례 한눈에(지도 프레임·턴 칩·전환 알림) · 상대 턴 예약(최대 2 자동 실행·안전 취소)
 *
 *   OUT=screens/v116-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v116-preview.mjs
 *
 *   라이브: WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v116-live node scripts/v116-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4216);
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
  URL_ = `http://127.0.0.1:${PORT}/`;
}
const OUT = process.env.OUT ?? 'screens/v116-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v116-states/${name}.json`, 'utf8'));

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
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
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.home-cta', { timeout: 30000 });
  return page;
};

const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

/** 저장 상태를 불러와 이어하기 — 상대(AI) 차례면 AI 타이머(380ms)가 도므로 곧바로 돌아온다 */
const loadState = async (p, name) => {
  const st = ST(name);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(120);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForSelector('.bd.v51', { timeout: 15000 });
  for (let i = 0; i < 3; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(80);
    } else break;
  }
  return st;
};

const savedState = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v7')));

/** 상대 턴 vs 내 차례 시각 강조 측정 */
const turnLook = (p) =>
  p.evaluate(() => {
    const bd = document.querySelector('.bd.v51');
    const chip = document.querySelector('.v10-turnchip');
    const stage = document.querySelector('.worldmap-stage');
    const map = document.querySelector('.v10-map');
    const cs = chip ? getComputedStyle(chip) : null;
    const ss = stage ? getComputedStyle(stage) : null;
    const ms = map ? getComputedStyle(map) : null;
    const chipB = chip?.querySelector('b');
    const cbs = chipB ? getComputedStyle(chipB) : null;
    return {
      myTurn: !!bd?.classList.contains('is-my-turn'),
      chipCls: chip?.className ?? '',
      chipText: (chip?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      chipBgImg: cs?.backgroundImage ?? '',
      chipBgColor: cs?.backgroundColor ?? '',
      chipColor: cs?.color ?? '',
      chipShadow: cs?.boxShadow ?? '',
      chipBorder: cs?.borderTopColor ?? '',
      chipBW: cs?.borderTopWidth ?? '',
      chipBold: cbs?.fontWeight ?? '',
      chipBColor: cbs?.color ?? '',
      stageShadow: ss?.boxShadow ?? '',
      stageBorder: ss?.borderColor ?? '',
      mapShadow: ms?.boxShadow ?? '',
    };
  });

/** 통합 결과 알림 바 측정 (v11.5 noteInfo와 같은 기준) */
const noteInfo = (p) =>
  p.evaluate(() => {
    const note = document.querySelector('.v113-note');
    const slot = document.querySelector('.v113-note-slot');
    const stage = document.querySelector('.worldmap-stage');
    const deck = document.querySelector('.v51-deck');
    const legend = document.querySelector('.v10-legend');
    const nr = note?.getBoundingClientRect();
    const sr = slot?.getBoundingClientRect();
    const mr = stage?.getBoundingClientRect();
    const dr = deck?.getBoundingClientRect();
    const cs = note ? getComputedStyle(note) : null;
    const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      count: document.querySelectorAll('.v113-note').length,
      text: note ? note.innerText.replace(/\s+/g, ' ').trim() : '',
      textContent: (note?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      cls: note?.className ?? '',
      icons: note ? note.querySelectorAll('.rt-i').length : 0,
      h: nr ? +nr.height.toFixed(1) : 0,
      w: nr ? +nr.width.toFixed(1) : 0,
      sw: note?.scrollWidth ?? 0,
      cw: note?.clientWidth ?? 0,
      fontSize: cs?.fontSize ?? '',
      fontWeight: cs?.fontWeight ?? '',
      animDur: cs?.animationDuration ?? '',
      shadow: cs?.boxShadow ?? '',
      borderW: cs?.borderTopWidth ?? '',
      bgImg: cs?.backgroundImage ?? '',
      slotH: sr ? +sr.height.toFixed(1) : 0,
      top: nr ? +nr.top.toFixed(1) : 0,
      bottom: nr ? +nr.bottom.toFixed(1) : 0,
      stageBottom: mr ? +mr.bottom.toFixed(1) : 0,
      deckTop: dr ? +dr.top.toFixed(1) : 0,
      overlapsMap: overlap(nr, mr),
      overlapsDeck: overlap(nr, dr),
      clippedBySlot: !!nr && !!sr && (nr.top < sr.top - 0.5 || nr.bottom > sr.bottom + 0.5),
      pointerEvents: slot ? getComputedStyle(slot).pointerEvents : '',
      vw: window.innerWidth,
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

/** 예약 칩·슬롯·레이아웃 측정 */
const layoutInfo = (p) =>
  p.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
    };
    const overlap = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    const clip = (el) => (el ? el.scrollWidth > el.clientWidth + 1 : false);
    const slot = document.querySelector('.v116-reserve-slot');
    const chips = [...document.querySelectorAll('.v116-reserve-chip')].map((c) => {
      const label = c.querySelector('.vrc-label');
      const x = c.querySelector('.vrc-x');
      const no = c.querySelector('.vrc-no');
      return {
        text: c.innerText.replace(/\s+/g, ' ').trim(),
        cls: c.className,
        rect: rect(c),
        clipSelf: clip(c),
        clipLabel: clip(label),
        clipNo: clip(no),
        labelText: label?.textContent ?? '',
        noText: (no?.textContent ?? '').trim(),
        xLabel: x?.getAttribute('aria-label') ?? '',
        xW: x ? +x.getBoundingClientRect().width.toFixed(1) : 0,
        xH: x ? +x.getBoundingClientRect().height.toFixed(1) : 0,
      };
    });
    const stage = document.querySelector('.worldmap-stage');
    const map = document.querySelector('.v10-map');
    const legend = document.querySelector('.v10-legend');
    const deck = document.querySelector('.v51-deck');
    const dock = document.querySelector('.v10-dock');
    const statusSlot = document.querySelector('.v114-status-slot');
    const roundSlot = document.querySelector('.v114-round-slot');
    const sr = rect(stage);
    const sl = rect(slot);
    const lr = rect(legend);
    const dr = rect(deck);
    const mr = rect(map);
    const dkr = rect(dock);
    return {
      slot: sl,
      slotPos: slot ? getComputedStyle(slot).position : '',
      slotH: sl ? sl.h : 0,
      chips,
      chipCount: chips.length,
      slotOverlapsMap: overlap(slot, map),
      slotOverlapsLegend: overlap(slot, legend),
      slotOverlapsDock: overlap(slot, dock),
      slotOverlapsDeck: overlap(slot, deck),
      chipOverlapEach: chips.length === 2 && overlap(chips[0].rect, chips[1].rect),
      chipsInsideStageRow: !!sl && chips.every((c) => c.rect.l >= sl.l - 0.5 && c.rect.r <= sl.r + 0.5),
      mapBottomToLegend: sr && lr ? +(lr.t - sr.b).toFixed(1) : null,
      legendToDeck: lr && dr ? +(dr.t - lr.b).toFixed(1) : null,
      mapToDeckGap: mr && dr ? +(dr.t - mr.b).toFixed(1) : null,
      deckToDock: dr && dkr ? +(dkr.t - dr.b).toFixed(1) : null,
      deckBottomVsVh: dr ? +(window.innerHeight - dr.b).toFixed(1) : null,
      stage: sr,
      map: mr,
      statusSlot: statusSlot ? rect(statusSlot) : null,
      roundSlot: roundSlot ? rect(roundSlot) : null,
      roundOverlapsMap: overlap(roundSlot, stage),
      statusOverlapsMap: overlap(statusSlot, stage),
      vh: window.innerHeight,
      vw: window.innerWidth,
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

const CARD_MIN_MARGIN = 6;
const cardFit = (p) =>
  p.evaluate(() => {
    const stage = document.querySelector('.worldmap-stage').getBoundingClientRect();
    const cards = [...document.querySelectorAll('.mnode .mn-card')].map((c) => {
      const b = c.getBoundingClientRect();
      const badges = [...c.querySelectorAll('.mn-badge')].map((x) => x.getBoundingClientRect());
      const l = Math.min(b.left, ...badges.map((x) => x.left));
      const r = Math.max(b.right, ...badges.map((x) => x.right));
      const t = Math.min(b.top, ...badges.map((x) => x.top));
      const bo = Math.max(b.bottom, ...badges.map((x) => x.bottom));
      return {
        name: (c.querySelector('.mn-top b')?.textContent ?? '').trim(),
        w: +b.width.toFixed(1),
        l: +(l - stage.left).toFixed(1),
        r: +(stage.right - r).toFixed(1),
        t: +(t - stage.top).toFixed(1),
        b: +(stage.bottom - bo).toFixed(1),
      };
    });
    return { stage: { w: +stage.width.toFixed(1), h: +stage.height.toFixed(1) }, cards };
  });
const cardsInside = (ci, margin = CARD_MIN_MARGIN) =>
  ci.cards.length === 4 && ci.cards.every((c) => c.l >= margin && c.r >= margin && c.t >= margin && c.b >= margin);
const cardsBrief = (ci) => JSON.stringify({ stage: ci.stage, cards: ci.cards.map((c) => `${c.name}:${c.w}[L${c.l}/R${c.r}/T${c.t}/B${c.b}]`) });

/** 열린 시트(모달) 정보 */
const sheetInfo = (p) =>
  p.evaluate(() => {
    const sheet = document.querySelector('.overlay .sheet, .overlay .modal');
    const ctaBtns = [...(sheet?.querySelectorAll('.sheet-cta button') ?? [])].map((b) => ({ t: b.textContent.trim(), disabled: b.disabled }));
    const tabs = [...(sheet?.querySelectorAll('.tabs button') ?? [])].map((b) => ({ t: b.textContent.trim(), on: b.classList.contains('is-on') }));
    const open = !!sheet;
    const sr = sheet ? sheet.getBoundingClientRect() : null;
    return {
      open,
      title: (sheet?.querySelector('.sheet-head h3')?.textContent ?? sheet?.querySelector('h3')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      text: (sheet?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      cta: ctaBtns,
      tabs,
      reserveNote: /상대 턴 예약 · 내 차례에 자동 실행 · 최대 2개/.test(sheet?.innerText ?? ''),
      reserveFull: /예약이 가득 찼어요 \(2\/2\)/.test(sheet?.innerText ?? ''),
      ov: document.documentElement.scrollWidth - window.innerWidth,
      sheetW: sr ? +sr.width.toFixed(1) : 0,
    };
  });

const closeSheet = async (p) => {
  await p.keyboard.press('Escape');
  await p.waitForTimeout(120);
};

const expectTurnNote = async (p, label) => {
  const t0 = Date.now();
  await p.waitForFunction(
    (needle) => {
      const n = document.querySelector('.v113-note');
      return !!n && n.textContent.includes(needle);
    },
    label,
    { timeout: 9000 },
  );
  return Date.now();
};

/* ───────────── 모바일 390×844 ───────────── */
const m = await mk(390, 844);
{
  const home = await m.evaluate(() => document.body.innerText);
  check('홈 버전 표기 — v11.6', /v11\.6 ·/.test(home), (home.match(/v\d+\.\d+ ·[^\n]{0,30}/) ?? [''])[0]);
}

/* 1) 상대 턴 → 내 차례 전환: 지도 프레임 파란 강조 · 턴 칩 · 🎯 내 차례! (행동 2회) 2.5초 */
{
  await loadState(m, 'state-opp-turn');
  const opp = await turnLook(m);
  await shot(m, '01-opp-turn-mobile');
  const tNote = await expectTurnNote(m, '내 차례!');
  const mine = await turnLook(m);
  check(
    'M390 상대 턴 — 지도 프레임 강조 없음(차분한 회색 테두리) · 턴 칩 회색 · is-my-turn 아님',
    !opp.myTurn && !/is-mine/.test(opp.chipCls) && /독일 차례/.test(opp.chipText) && /다음 한국/.test(opp.chipText) && /rgba\(204, 214, 224, 0\.34\)/.test(opp.stageBorder) && !/74, 168, 255/.test(opp.stageShadow) && /rgba\(66, 76, 88, 0\.92\)/.test(opp.chipBgColor) && opp.chipBgImg === 'none',
    JSON.stringify({ chip: opp.chipText, border: opp.stageBorder, bg: opp.chipBgColor }),
  );
  check(
    'M390 내 차례 — 지도 프레임 선명한 파란 테두리·글로우(box-shadow) · is-my-turn',
    mine.myTurn && /rgb\(143, 203, 255\)/.test(mine.stageBorder) && /rgb\(74, 168, 255\) 0px 0px 0px 3px inset/.test(mine.stageShadow) && mine.stageShadow !== opp.stageShadow,
    JSON.stringify({ border: mine.stageBorder, shadow: mine.stageShadow.slice(0, 90) }),
  );
  check(
    'M390 내 차례 — 턴 칩이 파랑 강조 배지(내 차례 1/2)로 바뀌고 상대 턴 회색과 확연히 다름',
    /is-mine/.test(mine.chipCls) && mine.chipText === '내 차례 1/2' && /linear-gradient/.test(mine.chipBgImg) && /255, 255, 255/.test(mine.chipColor) && mine.chipBgImg !== opp.chipBgImg && /rgb\(75, 152, 255\)/.test(mine.chipBgImg) && /46, 125, 255/.test(mine.chipShadow),
    JSON.stringify({ cls: mine.chipCls, text: mine.chipText, bg: mine.chipBgImg, color: mine.chipColor }),
  );
  await m.waitForTimeout(420);
  const n = await noteInfo(m);
  check(
    'M390 전환 알림 — 🎯 내 차례! (행동 2회) 강조(turn) 톤 · 15px 볼드 · 2.5초 애니메이션',
    n.count === 1 && /is-turn/.test(n.cls) && /^🎯 내 차례! \(행동 2회\)$/.test(n.textContent) && n.fontSize === '15px' && n.fontWeight === '900' && n.animDur === '2.5s' && /linear-gradient/.test(n.bgImg),
    JSON.stringify({ text: n.textContent, cls: n.cls, font: n.fontSize, dur: n.animDur }),
  );
  check(
    'M390 전환 알림 — 1줄 유지(잘림 없음) · 슬롯 안 · 지도·하단 버튼 비가림(비차단 pointer-events none)',
    n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && !n.clippedBySlot && n.overlapsMap === false && n.overlapsDeck === false && n.bottom <= n.deckTop + 0.5 && n.pointerEvents === 'none' && n.ov <= 1,
    JSON.stringify({ sw: n.sw, cw: n.cw, h: n.h, slotH: n.slotH, map: n.overlapsMap, deck: n.overlapsDeck }),
  );
  await shot(m, '02-my-turn-note-mobile');
  // 2.5초 연장 — 1.65초 시점에도 그대로
  await m.waitForTimeout(Math.max(0, 1650 - (Date.now() - tNote)));
  const mid = await noteInfo(m);
  check('M390 전환 알림 — 1.65초 시점에도 그대로 표시(2.5초 유지)', mid.count === 1 && /내 차례!/.test(mid.textContent), JSON.stringify({ at: Date.now() - tNote, count: mid.count }));
  const remain = 2750 - (Date.now() - tNote);
  if (remain > 0) await m.waitForTimeout(remain);
  const gone = await noteInfo(m);
  check('M390 전환 알림 — 2.5초 뒤 자동으로 사라짐', gone.count === 0, JSON.stringify({ at: Date.now() - tNote, count: gone.count }));
}

/* 2) 두 번째 행동 차례 전환 — 행동 1회 · 칩 내 차례 2/2 */
{
  await loadState(m, 'state-opp-turn2');
  const tNote = await expectTurnNote(m, '내 차례!');
  const mine = await turnLook(m);
  const n = await noteInfo(m);
  check(
    'M390 두 번째 행동 전환 — 🎯 내 차례! (행동 1회) · 칩 내 차례 2/2',
    /^🎯 내 차례! \(행동 2회\)$/.test(n.textContent) === false && /^🎯 내 차례! \(행동 1회\)$/.test(n.textContent) && mine.chipText === '내 차례 2/2' && mine.myTurn,
    JSON.stringify({ note: n.textContent, chip: mine.chipText }),
  );
  await shot(m, '03-my-turn2-note-mobile');
  void tNote;
  await m.waitForTimeout(3200);
}

/* 3) 상대 턴 시트 라벨 — 예약하기 + 예약 안내(발전·외교·원조) */
{
  await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(220);
  const dev = await sheetInfo(m);
  check(
    'M390 예약 시트(발전) — 상대 턴엔 "발전 Lv.2 예약하기" + "상대 턴 예약 · 내 차례에 자동 실행 · 최대 2개"',
    dev.open && /국가 발전 Lv\.1 → Lv\.2/.test(dev.title) && dev.cta.some((b) => b.t === '발전 Lv.2 예약하기' && !b.disabled) && dev.reserveNote && !/발전 · 1턴/.test(dev.text),
    JSON.stringify({ title: dev.title, cta: dev.cta, note: dev.reserveNote }),
  );
  await shot(m, '04-dev-reserve-sheet-mobile');
  await closeSheet(m);

  await m.locator('.v10-dock button', { hasText: '외교' }).first().click();
  await m.waitForTimeout(220);
  const ally = await sheetInfo(m);
  check(
    'M390 예약 시트(외교) — 상대 턴엔 동맹 제안 버튼이 "동맹 제안 예약하기"',
    ally.open && /동맹 제안 예약하기/.test(ally.text) && ally.reserveNote && !/동맹 제안 · 1턴/.test(ally.text),
    JSON.stringify({ cta: ally.cta }),
  );
  await closeSheet(m);

  await m.locator('.v10-dock button', { hasText: '원조' }).first().click();
  await m.waitForTimeout(220);
  const aid = await sheetInfo(m);
  check(
    'M390 예약 시트(원조) — 상대 턴엔 "원조 제안 예약하기"(동맹국 없음이라 비활성) + 예약 안내',
    aid.open && aid.cta.some((b) => b.t === '원조 제안 예약하기' && b.disabled) && aid.reserveNote && /동맹국만 원조 가능/.test(aid.text),
    JSON.stringify({ cta: aid.cta }),
  );
  await closeSheet(m);

  await m.locator('.v10-dock button', { hasText: '무역' }).first().click();
  await m.waitForTimeout(220);
  const trade = await sheetInfo(m);
  check(
    'M390 예약 시트(무역) — 상대 턴엔 "무역 제안 예약하기" + 예약 안내',
    trade.open && /무역 제안 예약하기/.test(trade.text) && !/무역 제안 · 1턴/.test(trade.text) && trade.reserveNote,
    JSON.stringify({ cta: trade.cta }),
  );
  await closeSheet(m);
}

/* 4) 예약 2개 → 자동 실행(1개) → 조건 변동 자동 취소 */
{
  await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(160);
  await m.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m.waitForTimeout(140);
  const after1 = await layoutInfo(m);
  const note1 = await noteInfo(m);
  check(
    'M390 예약 1 — 칩 "📌 예약 1: 발전 Lv.2 ✕" 표시 + 예약 안내 알림 · 시트 닫힘',
    !(await sheetInfo(m)).open && after1.chipCount === 1 && after1.chips[0].text === '📌 예약 1: 발전 Lv.2 ✕' && /is-turn/.test(note1.cls) && /📌 예약 1\/2: 발전 Lv\.2/.test(note1.textContent),
    JSON.stringify({ chips: after1.chips.map((c) => c.text), note: note1.textContent }),
  );

  // 곧바로 다시 발전 시트를 열어(열려 있는 동안 AI가 멈춘다) 두 번째 예약
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(120);
  const dev2 = await sheetInfo(m);
  check('M390 예약 2 — 다시 연 발전 시트도 예약 모드 유지', dev2.open && dev2.cta.some((b) => b.t === '발전 Lv.2 예약하기' && !b.disabled), JSON.stringify(dev2.cta));
  await m.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m.waitForTimeout(140);
  const two = await layoutInfo(m);
  check(
    'M390 예약 2 — 칩 2개(📌 예약 1·2: 발전 Lv.2 ✕) 한 줄 · 최대 2개',
    two.chipCount === 2 && /예약 1: 발전 Lv\.2/.test(two.chips[0].text) && /예약 2: 발전 Lv\.2/.test(two.chips[1].text),
    JSON.stringify({ chips: two.chips.map((c) => c.text) }),
  );
  check(
    'M390 예약 칩 — 2개 모두 잘림 없음 · 1줄 안 · 겹침 없음 · 지도·범례·버튼 비가림 · 가로 넘침 없음',
    two.chips.every((c) => c.clipSelf === false && c.clipLabel === false) && two.chipsInsideStageRow && !two.chipOverlapEach && two.slotOverlapsMap === false && two.slotOverlapsLegend === false && two.slotOverlapsDock === false && two.slotOverlapsDeck === false && two.ov <= 1,
    JSON.stringify({ slotH: two.slotH, clip: two.chips.map((c) => [c.clipSelf, c.clipLabel]), inside: two.chipsInsideStageRow, overlap: two.chipOverlapEach, ov: two.ov }),
  );
  check(
    'M390 예약 칩 — ✕ 버튼 보이고 개별 취소 aria-label 있음 · map/legend/deck 간격 유지 · 카드 프레임 안 여백',
    two.chips.every((c) => c.xW >= 16 && c.xH >= 16 && /취소$/.test(c.xLabel)) && two.mapBottomToLegend >= -0.5 && two.legendToDeck >= -0.5 && two.deckBottomVsVh >= 0 && cardsInside(await cardFit(m)),
    JSON.stringify({ x: two.chips.map((c) => [c.xW, c.xH, c.xLabel]), gaps: [two.mapBottomToLegend, two.legendToDeck, two.deckBottomVsVh] }),
  );
  await shot(m, '05-two-chips-mobile');

  // 내 차례 도래 → 1번 예약 자동 실행
  const tRun = Date.now();
  await m.waitForFunction(() => {
    const n = document.querySelector('.v113-note');
    return !!n && /예약 실행/.test(n.textContent);
  }, { timeout: 8000 });
  const runMs = Date.now() - tRun;
  await m.waitForTimeout(180);
  const runNote = await noteInfo(m);
  const runLayout = await layoutInfo(m);
  const runState = await savedState(m);
  const runMe = runState.players.find((p) => p.id === runState.myId);
  const init = ST('state-opp-turn');
  const initMe = init.players.find((p) => p.id === init.myId);
  check(
    'M390 자동 실행 — "⚡ 예약 실행: 발전 Lv.2" 강조 톤 알림 · 2.5초 · 에너지 아이콘(SVG)',
    /is-turn/.test(runNote.cls) && /예약 실행: 발전 Lv\.2/.test(runNote.textContent) && runNote.icons >= 1 && runNote.animDur === '2.5s' && runNote.sw <= runNote.cw + 1,
    JSON.stringify({ text: runNote.textContent, cls: runNote.cls, icons: runNote.icons, dur: runNote.animDur }),
  );
  check(
    'M390 자동 실행 — 실제로 발전 Lv.1→2 적용(자금·에너지·기술 차감 · 별 +1) · 예약 1개만 소비(칩 1개 남음)',
    runMe.dev === initMe.dev + 1 && runMe.stars === initMe.stars + 1 && runMe.res.money < initMe.res.money && runMe.res.energy < initMe.res.energy && runMe.res.tech < initMe.res.tech && runLayout.chipCount === 1 && /예약 1: 발전 Lv\.2/.test(runLayout.chips[0].text),
    JSON.stringify({ dev: [initMe.dev, runMe.dev], stars: [initMe.stars, runMe.stars], res: [initMe.res, runMe.res], chips: runLayout.chips.map((c) => c.text), ms: runMs }),
  );
  await shot(m, '06-reserve-exec-mobile');

  // 다음 내 차례(두 번째) → 남은 예약은 목표 레벨이 달라져 자동 취소
  await m.waitForFunction(() => {
    const n = document.querySelector('.v113-note');
    return !!n && /조건 변동으로 예약이 취소됐어요/.test(n.textContent);
  }, { timeout: 9000 });
  await m.waitForTimeout(180);
  const cancelNote = await noteInfo(m);
  const cancelLayout = await layoutInfo(m);
  const cancelState = await savedState(m);
  const cancelMe = cancelState.players.find((p) => p.id === cancelState.myId);
  check(
    'M390 자동 취소 — "⚠️ 조건 변동으로 예약이 취소됐어요" 경고(bad) 톤 · 대기열 비움 · 두 번째 발전은 실행 안 됨',
    /is-bad/.test(cancelNote.cls) && /조건 변동으로 예약이 취소됐어요/.test(cancelNote.textContent) && cancelLayout.chipCount === 0 && cancelMe.dev === initMe.dev + 1 && cancelMe.res.money === runMe.res.money,
    JSON.stringify({ text: cancelNote.textContent, cls: cancelNote.cls, chips: cancelLayout.chipCount, dev: cancelMe.dev }),
  );
  await shot(m, '07-reserve-cancel-mobile');
  await m.waitForTimeout(2600);
}

/* 5) 시장 예약 — 국제시장 탭에서 "식량 1개 매수 예약하기" → 칩 → 내 차례 매수 실행 */
{
  const init = await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '무역' }).first().click();
  await m.waitForTimeout(200);
  await m.locator('.overlay .tabs button', { hasText: '국제시장' }).click();
  await m.waitForTimeout(160);
  const mk = await sheetInfo(m);
  check(
    'M390 시장 예약 시트 — 상대 턴엔 "식량 1개 매수 예약하기" + 예약 안내',
    mk.open && mk.cta.some((b) => b.t === '식량 1개 매수 예약하기' && !b.disabled) && mk.reserveNote && !/사기 · 1턴/.test(mk.text),
    JSON.stringify({ cta: mk.cta }),
  );
  await shot(m, '08-market-reserve-sheet-mobile');
  await m.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m.waitForTimeout(160);
  const chip = await layoutInfo(m);
  check('M390 시장 예약 — 칩 "📌 예약 1: 식량 1 매수 ✕"', chip.chipCount === 1 && /예약 1: 식량 1 매수/.test(chip.chips[0].text), JSON.stringify(chip.chips.map((c) => c.text)));
  await m.waitForFunction(() => {
    const n = document.querySelector('.v113-note');
    return !!n && /예약 실행/.test(n.textContent);
  }, { timeout: 8000 });
  await m.waitForTimeout(180);
  const n = await noteInfo(m);
  const st = await savedState(m);
  const me = st.players.find((p) => p.id === st.myId);
  const im = init.players.find((p) => p.id === init.myId);
  check(
    'M390 시장 예약 자동 실행 — "⚡ 예약 실행: 식량 1 매수" · 식량 +1 · 자금 차감(단가×1)',
    /is-turn/.test(n.cls) && /예약 실행: 식량 1 매수/.test(n.textContent) && me.res.food === im.res.food + 1 && me.res.money < im.res.money,
    JSON.stringify({ text: n.textContent, food: [im.res.food, me.res.food], money: [im.res.money, me.res.money] }),
  );
  await shot(m, '09-market-exec-mobile');
  await m.waitForTimeout(2600);
}

/* 6) 예약 칩 ✕ 개별 취소 → 내 차례가 되어도 실행되지 않고 🎯 내 차례! 알림 */
{
  await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(160);
  await m.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m.waitForTimeout(140);
  const before = await layoutInfo(m);
  await m.locator('.v116-reserve-chip .vrc-x').first().click();
  await m.waitForTimeout(120);
  const after = await layoutInfo(m);
  check('M390 예약 취소(✕) — 칩이 사라지고 슬롯도 사라진다(DOM 없음)', before.chipCount === 1 && after.chipCount === 0 && !after.slot, JSON.stringify({ before: before.chipCount, after: after.chipCount, slot: after.slot }));
  await expectTurnNote(m, '내 차례!');
  await m.waitForTimeout(420);
  const n = await noteInfo(m);
  const st = await savedState(m);
  const me = st.players.find((p) => p.id === st.myId);
  const init = ST('state-opp-turn');
  const im = init.players.find((p) => p.id === init.myId);
  check(
    'M390 예약 취소 후 — 내 차례엔 🎯 내 차례! (행동 2회) 알림 · 발전은 실행되지 않음(Lv.1 그대로)',
    /^🎯 내 차례! \(행동 2회\)$/.test(n.textContent) && me.dev === im.dev,
    JSON.stringify({ note: n.textContent, dev: me.dev }),
  );
  await shot(m, '10-reserve-removed-my-turn-mobile');
  await m.waitForTimeout(2800);
}

/* ───────────── 모바일 360×700 ───────────── */
{
  const m360 = await mk(360, 700);
  await loadState(m360, 'state-opp-turn');
  await expectTurnNote(m360, '내 차례!');
  await m360.waitForTimeout(420);
  const n = await noteInfo(m360);
  const look = await turnLook(m360);
  const L = await layoutInfo(m360);
  check(
    'M360 전환 알림 — 🎯 내 차례! (행동 2회) 1줄 유지(잘림 없음) · 슬롯 안 · 지도·버튼 비가림 · 가로 넘침 없음',
    /^🎯 내 차례! \(행동 2회\)$/.test(n.textContent) && n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && !n.clippedBySlot && n.overlapsMap === false && n.overlapsDeck === false && n.ov <= 1 && look.myTurn && /is-mine/.test(look.chipCls),
    JSON.stringify({ sw: n.sw, cw: n.cw, h: n.h, slotH: n.slotH, ov: n.ov }),
  );
  check('M360 내 차례 — 지도 파란 강조·턴 칩 유지 · 카드 프레임 안 여백 · 도크 화면 안', look.myTurn && /rgb\(74, 168, 255\)/.test(look.stageShadow) && cardsInside(await cardFit(m360)) && L.deckBottomVsVh >= 0, cardsBrief(await cardFit(m360)));
  await shot(m360, '11-360-my-turn-note-mobile');
  await m360.waitForTimeout(2800);

  // 360에서 예약 칩 2개(발전 ×2)
  await loadState(m360, 'state-opp-turn');
  await m360.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m360.waitForTimeout(140);
  await m360.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m360.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m360.waitForTimeout(120);
  await m360.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m360.waitForTimeout(140);
  const two = await layoutInfo(m360);
  const CF = await cardFit(m360);
  check(
    'M360 예약 칩 2개 — 한 줄 · 잘림 없음 · 겹침 없음 · 지도·범례·버튼 비가림 · 가로 넘침 없음',
    two.chipCount === 2 && two.chips.every((c) => c.clipSelf === false && c.clipLabel === false) && two.chipsInsideStageRow && !two.chipOverlapEach && two.slotOverlapsMap === false && two.slotOverlapsLegend === false && two.slotOverlapsDock === false && two.ov <= 1,
    JSON.stringify({ slotH: two.slotH, clip: two.chips.map((c) => [c.clipSelf, c.clipLabel]), ov: two.ov }),
  );
  check(
    'M360 예약 칩 2개 — 카드 프레임 안 여백 유지 · 도크·범례 겹침 없음 · 화면 안',
    cardsInside(CF) && two.mapBottomToLegend >= -0.5 && two.legendToDeck >= -0.5 && two.deckBottomVsVh >= 0,
    cardsBrief(CF),
  );
  await shot(m360, '12-360-two-chips-mobile');
  await m360.context().close();
}

/* ───────────── PC 1280×800 ───────────── */
{
  const pc = await mk(1280, 800);
  await loadState(pc, 'state-opp-turn');
  const opp = await turnLook(pc);
  await expectTurnNote(pc, '내 차례!');
  const mine = await turnLook(pc);
  await pc.waitForTimeout(420);
  const n = await noteInfo(pc);
  check(
    'PC 내 차례 — 지도 파란 강조·턴 칩 강조 · 🎯 내 차례! (행동 2회) PC 16px 볼드 · 2.5초 · 지도·버튼 비가림',
    mine.myTurn && /is-mine/.test(mine.chipCls) && mine.chipText === '내 차례 1/2' && /rgb\(74, 168, 255\)/.test(mine.stageShadow) && !/is-mine/.test(opp.chipCls) && /^🎯 내 차례! \(행동 2회\)$/.test(n.textContent) && n.fontSize === '16px' && n.fontWeight === '900' && n.animDur === '2.5s' && n.sw <= n.cw + 1 && n.overlapsMap === false && n.overlapsDeck === false,
    JSON.stringify({ chip: mine.chipText, chipClsMine: mine.chipCls, opp: { chip: opp.chipText, cls: opp.chipCls, border: opp.stageBorder, shadow: opp.stageShadow.slice(0, 60) }, mine: { myTurn: mine.myTurn, shadow: mine.stageShadow.slice(0, 80), border: mine.stageBorder }, note: n.textContent, font: n.fontSize, dur: n.animDur, sw: n.sw, cw: n.cw, map: n.overlapsMap, deck: n.overlapsDeck }),
  );
  await shot(pc, '13-pc-my-turn-mobile');
  await pc.waitForTimeout(2800);

  // PC에서 예약 시트·칩 2개
  await loadState(pc, 'state-opp-turn');
  await pc.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await pc.waitForTimeout(180);
  const dev = await sheetInfo(pc);
  check('PC 예약 시트 — "발전 Lv.2 예약하기" · 예약 안내', dev.open && dev.cta.some((b) => b.t === '발전 Lv.2 예약하기' && !b.disabled) && dev.reserveNote, JSON.stringify(dev.cta));
  await shot(pc, '14-pc-dev-reserve-sheet-mobile');
  await pc.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await pc.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await pc.waitForTimeout(140);
  await pc.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await pc.waitForTimeout(160);
  const two = await layoutInfo(pc);
  const CF = await cardFit(pc);
  check(
    'PC 예약 칩 2개 — 한 줄 · 잘림 없음 · 겹침 없음 · 지도·범례·버튼 비가림 · 카드 프레임 안 여백 · 가로 넘침 없음',
    two.chipCount === 2 && two.chips.every((c) => c.clipSelf === false && c.clipLabel === false) && two.chipsInsideStageRow && !two.chipOverlapEach && two.slotOverlapsMap === false && two.slotOverlapsLegend === false && two.slotOverlapsDock === false && two.ov <= 1 && cardsInside(CF) && two.deckBottomVsVh >= 0,
    cardsBrief(CF),
  );
  await shot(pc, '15-pc-two-chips-mobile');
  await pc.context().close();
}

check('콘솔·페이지 오류 없음(최종)', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  for (const f of failed) console.log('  ✗', f.name);
  process.exit(1);
}
console.log(`스크린샷 ${path.resolve(OUT)}`);
