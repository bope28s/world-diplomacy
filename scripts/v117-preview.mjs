/**
 * v11.7 검증 — 예약제 보강(같은 라운드 다음 1턴만 · 최대 1 · 발전 비용 증가 감시 · 중요 사건 큐 · 구체적 취소 사유 · 온라인 저장 확인)
 *
 *   OUT=screens/v117-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v117-preview.mjs
 *
 *   라이브: WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v117-live node scripts/v117-preview.mjs
 *
 * 검증 항목
 *  ① 같은 라운드 내 1개 예약 칩(`📌 예약: … ✕`) · 2개째 예약 차단(시트 가득 참 1/1 · 도크 토스트)
 *  ② 이번 라운드 차례 소진 시 예약 비활성 + `다음 라운드 시작 후 예약 가능`(도크·시트)
 *  ③ 온라인 실기기 흐름(실제 Supabase 방 상태 주입):
 *     - 중요 사건(배신)이 대기열에 들어오면 예약 자동 실행을 멈추고 사건을 먼저 확인
 *     - 발전 비용 증가(세계 불황 +50%) 시 `⚠️ 예약 취소 — 발전 비용 증가 (💰8→12)` 구체적 사유
 *     - 온라인 저장 실패·롤백 시 예약을 조기 삭제하지 않고 저장 실패로 해제 안내(중복 재실행 없음)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4217);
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
const OUT = process.env.OUT ?? 'screens/v117-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v117-states/${name}.json`, 'utf8'));

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];
/** 일부러 막은 요청(①저장 실패 재현)의 네트워크 오류는 콘솔 오류 집계에서 뺀다 */
let expectNetFail = false;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});

const mk = async (w, h) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (expectNetFail && /Failed to load resource|ERR_FAILED|Failed to fetch/.test(m.text())) return;
    errors.push(`console: ${m.text().slice(0, 160)}`);
  });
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

/** 도크 영역만 잘라 빠르게 캡처(로컬 AI 타이머 380ms 안에) */
const shotDock = async (p, name, box) => {
  await p.screenshot({ path: `${OUT}/${name}.png`, clip: box });
  console.log('shot', name, '(dock clip)');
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
  await p.waitForTimeout(100);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForSelector('.bd.v51', { timeout: 15000 });
  if (await p.locator('.brief-card').count()) {
    await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
    await p.waitForTimeout(60);
  }
  return st;
};

const savedState = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v7')));

/** 통합 결과 알림 바 측정 */
const noteInfo = (p) =>
  p.evaluate(() => {
    const note = document.querySelector('.v113-note');
    const slot = document.querySelector('.v113-note-slot');
    const cs = note ? getComputedStyle(note) : null;
    const nr = note?.getBoundingClientRect();
    const sr = slot?.getBoundingClientRect();
    return {
      count: document.querySelectorAll('.v113-note').length,
      text: note ? note.innerText.replace(/\s+/g, ' ').trim() : '',
      textContent: (note?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      cls: note?.className ?? '',
      icons: note ? note.querySelectorAll('.rt-i').length : 0,
      h: nr ? +nr.height.toFixed(1) : 0,
      sw: note?.scrollWidth ?? 0,
      cw: note?.clientWidth ?? 0,
      fontSize: cs?.fontSize ?? '',
      fontWeight: cs?.fontWeight ?? '',
      animDur: cs?.animationDuration ?? '',
      slotH: sr ? +sr.height.toFixed(1) : 0,
      clippedBySlot: !!nr && !!sr && (nr.top < sr.top - 0.5 || nr.bottom > sr.bottom + 0.5),
    };
  });

/** 예약 칩·슬롯·도크 안내 측정 */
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
        noText: (no?.textContent ?? '').trim(),
        xLabel: x?.getAttribute('aria-label') ?? '',
        xW: x ? +x.getBoundingClientRect().width.toFixed(1) : 0,
        xH: x ? +x.getBoundingClientRect().height.toFixed(1) : 0,
      };
    });
    const waitEl = document.querySelector('.v117-reserve-wait');
    const pass = [...document.querySelectorAll('.v10-dock .bact')].find((b) => (b.textContent ?? '').includes('턴 넘김'));
    const stage = document.querySelector('.worldmap-stage');
    const map = document.querySelector('.v10-map');
    const legend = document.querySelector('.v10-legend');
    const deck = document.querySelector('.v51-deck');
    const dock = document.querySelector('.v10-dock');
    const sr = rect(slot);
    const wr = rect(waitEl);
    const lr = rect(legend);
    const dr = rect(deck);
    const mr = rect(map);
    const dkr = rect(dock);
    const deckRect = deck?.getBoundingClientRect();
    return {
      slot: sr,
      slotH: sr ? sr.h : 0,
      chips,
      chipCount: chips.length,
      waitText: (waitEl?.textContent ?? '').trim(),
      waitRect: wr,
      waitInsideSlot: !!wr && !!sr && wr.l >= sr.l - 0.5 && wr.r <= sr.r + 0.5,
      passEm: (pass?.querySelector('em')?.textContent ?? '').trim(),
      slotOverlapsMap: overlap(slot, map),
      slotOverlapsLegend: overlap(slot, legend),
      slotOverlapsDock: overlap(slot, dock),
      slotOverlapsDeck: overlap(slot, deck),
      chipsInsideStageRow: !!sr && chips.every((c) => c.rect.l >= sr.l - 0.5 && c.rect.r <= sr.r + 0.5),
      mapBottomToLegend: sr && lr ? +(lr.t - sr.b).toFixed(1) : null,
      legendToDeck: lr && dr ? +(dr.t - lr.b).toFixed(1) : null,
      deckBottomVsVh: dr ? +(window.innerHeight - dr.b).toFixed(1) : null,
      deckBox: deckRect ? { x: Math.max(0, deckRect.x), y: Math.max(0, deckRect.y), width: deckRect.width, height: deckRect.height } : null,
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
    const sr = sheet ? sheet.getBoundingClientRect() : null;
    const txt = (sheet?.innerText ?? '').replace(/\s+/g, ' ').trim();
    return {
      open: !!sheet,
      title: (sheet?.querySelector('.sheet-head h3')?.textContent ?? sheet?.querySelector('h3')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      text: txt,
      cta: ctaBtns,
      reserveNote: /상대 턴 예약 · 내 차례에 자동 실행 · 최대 1개/.test(sheet?.innerText ?? ''),
      reserveFull: /예약이 가득 찼어요 \(1\/1\)/.test(sheet?.innerText ?? ''),
      reserveNext: /다음 라운드 시작 후 예약 가능/.test(sheet?.innerText ?? ''),
      ov: document.documentElement.scrollWidth - window.innerWidth,
      sheetW: sr ? +sr.width.toFixed(1) : 0,
      sheetH: sr ? +sr.height.toFixed(1) : 0,
    };
  });

const closeSheet = async (p) => {
  await p.keyboard.press('Escape');
  await p.waitForTimeout(100);
};

const waitNote = async (p, needle, timeout = 9000) => {
  await p.waitForFunction(
    (n) => {
      const el = document.querySelector('.v113-note');
      return !!el && (el.textContent ?? '').includes(n);
    },
    needle,
    { timeout },
  );
};

/* ───────────── 모바일 390×844 — 로컬(vs AI) ───────────── */
const m = await mk(390, 844);
{
  const home = await m.evaluate(() => document.body.innerText);
  check('홈 버전 표기 — v11.7', /v11\.7 ·/.test(home), (home.match(/v\d+\.\d+ ·[^\n]{0,30}/) ?? [''])[0]);
}

/* 1) 같은 라운드 1개 예약 칩 · 2개째 차단(시트 가득 참 1/1) · 자동 실행 1회 */
{
  await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(140);
  const devSheet = await sheetInfo(m);
  check(
    'M390 예약 시트 — "발전 Lv.2 예약하기" + "상대 턴 예약 · 내 차례에 자동 실행 · 최대 1개"',
    devSheet.open && devSheet.cta.some((b) => b.t === '발전 Lv.2 예약하기' && !b.disabled) && devSheet.reserveNote && /국가 발전 Lv\.1 → Lv\.2/.test(devSheet.title),
    JSON.stringify({ title: devSheet.title, cta: devSheet.cta, note: devSheet.reserveNote }),
  );
  const tBook = Date.now();
  await m.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m.waitForTimeout(80);
  const one = await layoutInfo(m);
  const n1 = await noteInfo(m);
  check(
    'M390 1개 예약 칩 — "📌 예약: 발전 Lv.2 ✕" (1개 전용 표기) + 예약 안내 알림 · 시트 닫힘',
    !(await sheetInfo(m)).open &&
      one.chipCount === 1 &&
      one.chips[0].text === '📌 예약: 발전 Lv.2 ✕' &&
      one.chips[0].noText === '📌 예약:' &&
      /is-turn/.test(n1.cls) &&
      /^📌 예약: 발전 Lv\.2$/.test(n1.textContent) &&
      one.chips.every((c) => c.clipSelf === false && c.clipLabel === false) &&
      one.chipsInsideStageRow &&
      one.slotOverlapsMap === false &&
      one.slotOverlapsLegend === false &&
      one.slotOverlapsDock === false &&
      one.ov <= 1,
    JSON.stringify({ chips: one.chips.map((c) => c.text), no: one.chips[0].noText, note: n1.textContent, ov: one.ov }),
  );
  if (one.deckBox) await shotDock(m, '01-reserve-chip-mobile', one.deckBox);

  // 곧바로 다시 발전 시트를 열어(열려 있는 동안 AI가 멈춘다) — 2개째 예약은 가득 참(1/1)으로 차단
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m.waitForTimeout(120);
  const full = await sheetInfo(m);
  check(
    'M390 2개째 예약 차단(시트) — "발전 Lv.2 예약하기" 비활성 + "예약이 가득 찼어요 (1/1)" · 최대 1개',
    full.open && full.cta.some((b) => b.t === '발전 Lv.2 예약하기' && b.disabled) && full.reserveFull && !/최대 2개/.test(full.text),
    JSON.stringify({ cta: full.cta, full: full.reserveFull }),
  );
  await shot(m, '02-full-sheet-mobile');
  await closeSheet(m);

  await waitNote(m, '예약 실행');
  await m.waitForTimeout(180);
  const runNote = await noteInfo(m);
  const runMe = (await savedState(m)).players.find((p) => p.id === ST('state-opp-turn').myId);
  const init = ST('state-opp-turn');
  const initMe = init.players.find((p) => p.id === init.myId);
  const afterRun = await layoutInfo(m);
  check(
    'M390 자동 실행 — "⚡ 예약 실행: 발전 Lv.2" 강조(turn) 톤 · 발전 Lv.1→2 · 예약 소비(칩 0)',
    /is-turn/.test(runNote.cls) && /^예약 실행: 발전 Lv\.2$/.test(runNote.textContent) && runMe.dev === initMe.dev + 1 && afterRun.chipCount === 0,
    JSON.stringify({ note: runNote.textContent, dev: [initMe.dev, runMe.dev], chips: afterRun.chipCount }),
  );
  await shot(m, '03-reserve-exec-mobile');
  await m.waitForTimeout(2600);
  void tBook;
}

/* 2) 도크에서 2개째 예약 시도 → "예약은 최대 1개까지예요" 경고로 차단 */
{
  await loadState(m, 'state-opp-turn');
  await m.locator('.v10-dock button', { hasText: '턴 넘김' }).first().click();
  await m.waitForTimeout(50);
  const chip = await layoutInfo(m);
  await m.locator('.v10-dock button', { hasText: '턴 넘김' }).first().click();
  await m.waitForTimeout(60);
  const n2 = await noteInfo(m);
  check(
    'M390 도크 2개째 예약 차단 — "예약은 최대 1개까지예요 — 기존 예약을 취소해 주세요" 경고(bad) · 칩은 "📌 예약: 턴 넘김 ✕" 1개 그대로',
    chip.chipCount === 1 && chip.chips[0].text === '📌 예약: 턴 넘김 ✕' && /is-bad/.test(n2.cls) && /예약은 최대 1개까지예요 — 기존 예약을 취소해 주세요/.test(n2.textContent),
    JSON.stringify({ chips: chip.chips.map((c) => c.text), note: n2.textContent, cls: n2.cls }),
  );
  await waitNote(m, '예약 실행: 턴 넘김');
  await m.waitForTimeout(160);
  const st = await savedState(m);
  const meId = ST('state-opp-turn').myId;
  check('M390 도크 예약(턴 넘김) 실행 — 내 차례를 넘기고 차례가 다음 나라로 넘어간다', st.activeId !== meId, JSON.stringify({ activeId: st.activeId, turnIndex: st.turnIndex }));
  await m.waitForTimeout(2600);
}

/* 3) 이번 라운드 차례 소진 — 도크·시트 예약 비활성 + "다음 라운드 시작 후 예약 가능" */
{
  await loadState(m, 'state-round-done');
  const dock = await layoutInfo(m);
  if (dock.deckBox) await shotDock(m, '04-round-done-dock-mobile', dock.deckBox);
  await m.locator('.v10-dock button', { hasText: '발전' }).first().click(); // AI 정지(시트 열림)
  await m.waitForTimeout(120);
  const s = await sheetInfo(m);
  check(
    'M390 차례 소진(도크) — "다음 라운드 시작 후 예약 가능" 안내 · 턴 넘김 부제 "다음 라운드" · 예약 칩 없음',
    dock.waitText === '다음 라운드 시작 후 예약 가능' && dock.waitInsideSlot && dock.passEm === '다음 라운드' && dock.chipCount === 0 && dock.slotOverlapsMap === false && dock.slotOverlapsDock === false && dock.ov <= 1 && dock.deckBottomVsVh >= 0,
    JSON.stringify({ wait: dock.waitText, passEm: dock.passEm, ov: dock.ov, deckBottom: dock.deckBottomVsVh }),
  );
  check(
    'M390 차례 소진(시트) — 실행 버튼 비활성 + "다음 라운드 시작 후 예약 가능" 안내(예약하기 라벨 없음)',
    s.open && s.cta.some((b) => /발전/.test(b.t) && b.disabled) && !s.cta.some((b) => /예약하기/.test(b.t)) && s.reserveNext && !/예약하기/.test(s.text),
    JSON.stringify({ cta: s.cta, next: s.reserveNext }),
  );
  await shot(m, '05-round-done-sheet-mobile');
}

/* ───────────── 모바일 360×700 ───────────── */
{
  const m360 = await mk(360, 700);
  await loadState(m360, 'state-round-done');
  const dock = await layoutInfo(m360);
  if (dock.deckBox) await shotDock(m360, '06-360-round-done-dock-mobile', dock.deckBox);
  await m360.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m360.waitForTimeout(120);
  const s = await sheetInfo(m360);
  check(
    'M360 차례 소진 — 도크 "다음 라운드 시작 후 예약 가능" 잘림 없음 · 시트 비활성 + 안내 · 가로 넘침 없음',
    dock.waitText === '다음 라운드 시작 후 예약 가능' && dock.waitInsideSlot && dock.passEm === '다음 라운드' && dock.ov <= 1 && s.open && s.cta.some((b) => /발전/.test(b.t) && b.disabled) && s.reserveNext && s.ov <= 1 && dock.deckBottomVsVh >= 0,
    JSON.stringify({ wait: dock.waitText, passEm: dock.passEm, ov: dock.ov, sheetOv: s.ov, deckBottom: dock.deckBottomVsVh }),
  );
  await shot(m360, '07-360-round-done-sheet-mobile');

  // 360 예약 칩 1개
  await loadState(m360, 'state-opp-turn');
  await m360.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await m360.waitForTimeout(140);
  await m360.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await m360.waitForTimeout(120);
  const one = await layoutInfo(m360);
  const CF = await cardFit(m360);
  check(
    'M360 1개 예약 칩 — 잘림 없음 · 한 줄 안 · 지도·범례·버튼 비가림 · 카드 프레임 안 여백 · 화면 안',
    one.chipCount === 1 && one.chips.every((c) => c.clipSelf === false && c.clipLabel === false) && one.chipsInsideStageRow && one.slotOverlapsMap === false && one.slotOverlapsLegend === false && one.slotOverlapsDock === false && one.ov <= 1 && cardsInside(CF) && one.deckBottomVsVh >= 0,
    cardsBrief(CF),
  );
  if (one.deckBox) await shotDock(m360, '08-360-chip-mobile', one.deckBox);
  await m360.context().close();
}

/* ───────────── PC 1280×800 ───────────── */
{
  const pc = await mk(1280, 800);
  await loadState(pc, 'state-opp-turn');
  await pc.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await pc.waitForTimeout(180);
  const devSheet = await sheetInfo(pc);
  check('PC 예약 시트 — "발전 Lv.2 예약하기" · 예약 안내(최대 1개)', devSheet.open && devSheet.cta.some((b) => b.t === '발전 Lv.2 예약하기' && !b.disabled) && devSheet.reserveNote, JSON.stringify(devSheet.cta));
  const tBook = Date.now();
  await pc.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).click();
  await pc.waitForTimeout(70);
  const one = await layoutInfo(pc);
  const CF = await cardFit(pc);
  if (one.deckBox) await shotDock(pc, '09-pc-chip-mobile', one.deckBox);
  check(
    'PC 1개 예약 칩 — 잘림 없음 · 지도·범례·버튼 비가림 · 카드 프레임 안 여백 · 가로 넘침 없음',
    one.chipCount === 1 && one.chips[0].text === '📌 예약: 발전 Lv.2 ✕' && one.chips.every((c) => c.clipSelf === false && c.clipLabel === false) && one.chipsInsideStageRow && one.slotOverlapsMap === false && one.slotOverlapsLegend === false && one.slotOverlapsDock === false && one.ov <= 1 && cardsInside(CF) && one.deckBottomVsVh >= 0,
    JSON.stringify({ chips: one.chips.map((c) => c.text), ms: Date.now() - tBook }),
  );
  // 다시 열어 가득 참(PC)
  await pc.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await pc.waitForTimeout(140);
  const full = await sheetInfo(pc);
  check('PC 2개째 예약 차단 — 시트 가득 참(1/1) + 버튼 비활성', full.open && full.cta.some((b) => b.t === '발전 Lv.2 예약하기' && b.disabled) && full.reserveFull, JSON.stringify(full.cta));
  await shot(pc, '10-pc-full-sheet-mobile');
  await closeSheet(pc);
  await pc.waitForTimeout(200);

  await loadState(pc, 'state-round-done');
  const dock = await layoutInfo(pc);
  if (dock.deckBox) await shotDock(pc, '11-pc-round-done-dock-mobile', dock.deckBox);
  await pc.locator('.v10-dock button', { hasText: '발전' }).first().click();
  await pc.waitForTimeout(140);
  const s = await sheetInfo(pc);
  check(
    'PC 차례 소진 — 도크 "다음 라운드 시작 후 예약 가능" · 시트 비활성 + 안내 · 가로 넘침 없음',
    dock.waitText === '다음 라운드 시작 후 예약 가능' && dock.waitInsideSlot && dock.passEm === '다음 라운드' && dock.ov <= 1 && s.open && s.cta.some((b) => /발전/.test(b.t) && b.disabled) && s.reserveNext && s.ov <= 1 && dock.deckBottomVsVh >= 0,
    JSON.stringify({ wait: dock.waitText, passEm: dock.passEm, ov: dock.ov }),
  );
  await shot(pc, '12-pc-round-done-sheet-mobile');
  await pc.context().close();
}

/* ───────────── 온라인(실제 방) — ③중요 사건 대기 · ①발전 비용 증가 · ②저장 실패 롤백 ───────────── */
{
  const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
  const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
  const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
  const fetchRow = async (code) => {
    const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&select=code,version,status,state`, { headers: H });
    const j = await r.json();
    return Array.isArray(j) ? j[0] : null;
  };
  /** 방 상태를 그 자리에서 고쳐 저장한다(낙관적 잠금 version) */
  const patchRow = async (code, mutate) => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const row = await fetchRow(code);
      const state = structuredClone(row.state);
      mutate(state);
      const r = await fetch(`${SB}/rest/v1/diplomacy_rooms?code=eq.${code}&version=eq.${row.version}`, {
        method: 'PATCH',
        headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ state, version: row.version + 1, updated_at: new Date().toISOString() }),
      });
      if (r.ok) return state;
      await new Promise((res) => setTimeout(res, 200));
    }
    throw new Error('방 상태 패치 실패');
  };

  const a = await mk(390, 844);
  await a.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await a.locator('.btn-primary', { hasText: '온라인 대전 시작' }).first().click();
  await a.locator('.btn-primary', { hasText: '새 방 만들기' }).first().click();
  await a.waitForSelector('.room-code-card b', { timeout: 25000 });
  const code = (await a.locator('.room-code-card b').first().textContent())?.trim();
  console.log('[online room]', code);

  // 두 번째 좌석은 REST로 합류시킨다(상대 사람 차례를 만들기 위함 — 브라우저 2대 불필요)
  const seatB = { id: 'p-bbbb11', name: '친구', country: 'DE', difficulty: 'normal', support: false, advisor: false, joinedAt: Date.now() };
  await patchRow(code, (st) => {
    if (!st.seats.some((s) => s.id === seatB.id)) st.seats = [...st.seats, seatB];
  });
  for (let i = 0; i < 20; i += 1) {
    if ((await a.locator('.pick').count()) >= 2) break;
    await a.waitForTimeout(300);
  }
  const seatA = (await fetchRow(code)).state.seats[0];
  const aId = seatA.id;
  const bId = seatB.id;
  await a.locator('.btn-primary', { hasText: '게임 시작' }).first().click();
  await a.waitForTimeout(1200);

  /** v117 상태(state-opp-turn)를 온라인 좌석 id로 바꿔 끼운 R4 상태 */
  const craft = () => {
    let json = JSON.stringify(ST('state-opp-turn'))
      .replaceAll('ai-1', aId)
      .replaceAll('ai-2', bId)
      .replaceAll('ai-3', 'aix-3')
      .replaceAll('ai-4', 'aix-4');
    const g = JSON.parse(json);
    g.turnSerial = 500;
    g.myId = aId;
    g.relations = Object.fromEntries(
      Object.entries(g.relations ?? {}).map(([k, v]) => [k.split('|').sort().join('|'), v]),
    );
    const ap = g.players.find((p) => p.id === aId);
    ap.isAI = false;
    ap.name = '나';
    ap.advisor = false;
    const bp = g.players.find((p) => p.id === bId);
    bp.isAI = false;
    bp.aiStandIn = undefined;
    bp.name = '친구';
    bp.advisor = false;
    return g;
  };

  // ① 방 상태에 R4 판을 끼워 넣는다 — 지금은 상대(친구) 차례, 내 차례가 이번 라운드에 남아 있다
  await patchRow(code, (st) => {
    st.status = 'playing';
    st.game = craft();
  });
  await a.waitForFunction(
    () => {
      const bd = document.querySelector('.bd.v51');
      const pass = [...document.querySelectorAll('.v10-dock .bact')].find((b) => (b.textContent ?? '').includes('턴 넘김'));
      return !!bd && (pass?.querySelector('em')?.textContent?.trim() ?? '') === '예약 가능';
    },
    null,
    { timeout: 15000 },
  );
  await a.waitForTimeout(250);
  const dockA = await layoutInfo(a);
  check(
    '온라인 준비 — R4 · 상대 차례 · 예약 가능(같은 라운드 내 내 차례 남음) · 예약 칩 없음',
    dockA.chipCount === 0 && dockA.passEm === '예약 가능',
    JSON.stringify({ passEm: dockA.passEm, wait: dockA.waitText }),
  );

  // 내 차례에 붙일 배신 사건(중요 사건 대기열)
  const betrayEv = {
    id: `ev-betray-${aId}-4`,
    seq: 5,
    round: 4,
    kind: 'betrayed',
    audience: aId,
    text: '배신당했습니다',
    data: { byId: bId, toId: aId, resource: 'money', amount: 1 },
  };

  /* ③ 중요 사건이 대기열에 있으면 예약 자동 실행을 멈추고 사건을 먼저 확인 */
  {
    await a.locator('.v10-dock button', { hasText: '발전' }).first().click();
    await a.waitForTimeout(180);
    const s = await sheetInfo(a);
    const bookBtn = a.locator('.overlay .sheet-cta button', { hasText: '예약하기' });
    await bookBtn.click();
    await a.waitForTimeout(220);
    const chip = await layoutInfo(a);
    check('온라인 ③ 예약 — 칩 "📌 예약: 발전 Lv.2 ✕"', chip.chipCount === 1 && chip.chips[0].text === '📌 예약: 발전 Lv.2 ✕' && s.open, JSON.stringify({ chips: chip.chips.map((c) => c.text) }));

    // 내 차례 + 배신 사건을 방 상태에 넣는다 → 사건 팝업이 먼저 뜨고 예약은 기다려야 한다
    await patchRow(code, (st) => {
      const g = st.game;
      g.turnSerial += 1;
      g.turnIndex = 1;
      g.activeId = aId;
      g.events = [...(g.events ?? []), betrayEv];
      g.eventSeq = Math.max(g.eventSeq ?? 0, betrayEv.seq);
    });
    await a.waitForSelector('.overlay .modal', { timeout: 12000 });
    await a.waitForTimeout(500);
    const modalTxt = await a.evaluate(() => (document.querySelector('.overlay .modal')?.innerText ?? '').replace(/\s+/g, ' ').trim());
    const waiting = await layoutInfo(a);
    const waitState = (await fetchRow(code)).state.game;
    check(
      '온라인 ③ 중요 사건 우선 — 내 차례가 와도 배신 팝업을 확인하기 전엔 예약이 실행되지 않는다(칩 유지 · 발전 그대로)',
      /배신/.test(modalTxt) && waiting.chipCount === 1 && waitState.players.find((p) => p.id === aId).dev === 1,
      JSON.stringify({ modal: modalTxt.slice(0, 40), chips: waiting.chipCount, dev: waitState.players.find((p) => p.id === aId).dev }),
    );
    await shot(a, '13-online-major-event-wait-mobile');

    // 팝업 확인 → 그제서야 예약 실행(발전 Lv.1→2, 서버 저장까지)
    await a.locator('.overlay .modal button', { hasText: '확인' }).first().click();
    await waitNote(a, '예약 실행: 발전 Lv.2');
    await a.waitForTimeout(900);
    const runNote = await noteInfo(a);
    const afterRun = await layoutInfo(a);
    let runState = null;
    for (let i = 0; i < 20; i += 1) {
      runState = (await fetchRow(code)).state.game;
      if (runState.players.find((p) => p.id === aId).dev === 2) break;
      await a.waitForTimeout(300);
    }
    check(
      '온라인 ③ 확인 뒤 자동 실행 — "⚡ 예약 실행: 발전 Lv.2" · 서버에 발전 Lv.2 저장 · 칩 비움',
      /^예약 실행: 발전 Lv\.2$/.test(runNote.textContent) && afterRun.chipCount === 0 && runState.players.find((p) => p.id === aId).dev === 2,
      JSON.stringify({ note: runNote.textContent, chips: afterRun.chipCount, dev: runState.players.find((p) => p.id === aId).dev }),
    );
    await shot(a, '14-online-reserve-exec-mobile');
    await a.waitForTimeout(2600);
  }

  /** 발전 Lv.2까지 올라간 R4 상태(상대 차례) — ①·② 단계를 깨끗한 상태에서 시작한다 */
  const craftAfterDev = (serial) => {
    const g = craft();
    g.turnSerial = serial;
    g.events = [];
    g.eventSeq = 0;
    g.pendingDeal = null;
    const ap = g.players.find((p) => p.id === aId);
    ap.dev = 2;
    ap.stars = 8;
    ap.res = { money: 19, food: 14, energy: 10, tech: 10 };
    return g;
  };

  /* ① 발전 비용 증가(세계 불황 +50%) — 구체적 사유로 자동 취소 */
  {
    // 다시 상대 차례(이번 라운드 내 내 차례 남음)로
    await patchRow(code, (st) => {
      st.game = craftAfterDev(510);
    });
    await a.waitForFunction(
      () => {
        const chip = [...document.querySelectorAll('.v10-dock .bact')].find((b) => (b.textContent ?? '').includes('턴 넘김'));
        return (chip?.querySelector('em')?.textContent?.trim() ?? '') === '예약 가능';
      },
      null,
      { timeout: 12000 },
    );
    await a.waitForTimeout(300);
    const dock2 = await layoutInfo(a);
    check('온라인 ① 상대 차례 복귀 — 예약 가능 상태(같은 라운드)', dock2.passEm === '예약 가능', JSON.stringify({ passEm: dock2.passEm }));

    await a.locator('.v10-dock button', { hasText: '발전' }).first().click();
    await a.waitForTimeout(200);
    const sheet = await sheetInfo(a);
    await a.locator('.overlay .sheet-cta button', { hasText: '예약하기' }).first().click();
    await a.waitForTimeout(220);
    const chip = await layoutInfo(a);
    check(
      '온라인 ① Lv.3 예약 — 칩 "📌 예약: 경제 성장형 ✕"(발전 Lv.2→3) · 시트 닫힘',
      chip.chipCount === 1 && /예약: (경제 성장형|국제 영향력형)/.test(chip.chips[0].text) && sheet.open,
      JSON.stringify({ chips: chip.chips.map((c) => c.text), title: sheet.title }),
    );

    // 세계 불황(발전 자금 +50%) 정세와 함께 내 차례 도래 → 비용 8→12 증가로 자동 취소
    const RECESSION = {
      id: 'recession',
      title: '세계 불황',
      icon: '📉',
      detail: '발전 자금 +50% · 교역·시장이 유리',
      tone: 'bad',
      devCostRate: 1.5,
    };
    await patchRow(code, (st) => {
      const g = st.game;
      g.turnSerial += 1;
      g.turnIndex = 1;
      g.activeId = aId;
      g.event = RECESSION;
    });
    await waitNote(a, '예약 취소', 12000);
    await a.waitForTimeout(200);
    const cancelNote = await noteInfo(a);
    const cancelLayout = await layoutInfo(a);
    const stg = (await fetchRow(code)).state.game;
    const ap = stg.players.find((p) => p.id === aId);
    check(
      '온라인 ① 발전 비용 증가 자동 취소 — "⚠️ 예약 취소 — 발전 비용 증가 (8→12)" 구체적 사유 · 경고(bad) 톤 · 자금 아이콘 SVG',
      /is-bad/.test(cancelNote.cls) &&
        /^⚠️ 예약 취소 — 발전 비용 증가 \(8→12\)$/.test(cancelNote.textContent) &&
        cancelNote.icons >= 1 &&
        cancelNote.animDur === '2.5s' &&
        cancelNote.sw <= cancelNote.cw + 1,
      JSON.stringify({ text: cancelNote.textContent, cls: cancelNote.cls, icons: cancelNote.icons, dur: cancelNote.animDur, sw: cancelNote.sw, cw: cancelNote.cw }),
    );
    check(
      '온라인 ① 취소 결과 — 예약 칩 비움 · 발전은 실행되지 않음(Lv.2 그대로) · 서버 상태 그대로',
      cancelLayout.chipCount === 0 && ap.dev === 2,
      JSON.stringify({ chips: cancelLayout.chipCount, dev: ap.dev }),
    );
    await shot(a, '15-online-dev-cost-cancel-mobile');
    await a.waitForTimeout(2600);
  }

  /* ② 온라인 저장 실패·롤백 — 예약을 조기 삭제하지 않고, 저장 실패로 해제 안내(중복 재실행 없음) */
  {
    await patchRow(code, (st) => {
      st.game = craftAfterDev(520);
    });
    await a.waitForFunction(
      () => {
        const chip = [...document.querySelectorAll('.v10-dock .bact')].find((b) => (b.textContent ?? '').includes('턴 넘김'));
        return (chip?.querySelector('em')?.textContent?.trim() ?? '') === '예약 가능';
      },
      null,
      { timeout: 12000 },
    );
    await a.waitForTimeout(250);
    await a.locator('.v10-dock button', { hasText: '턴 넘김' }).first().click(); // 도크에서 예약(턴 넘김)
    await a.waitForTimeout(220);
    const chip = await layoutInfo(a);
    check('온라인 ② 저장 실패 준비 — 칩 "📌 예약: 턴 넘김 ✕"', chip.chipCount === 1 && chip.chips[0].text === '📌 예약: 턴 넘김 ✕', JSON.stringify(chip.chips.map((c) => c.text)));

    // 이 기기의 저장(PATCH)만 실패시킨다
    let blocking = true;
    expectNetFail = true;
    await a.route('**/rest/v1/diplomacy_rooms**', async (route) => {
      if (blocking && route.request().method() === 'PATCH') {
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    // 내 차례 도래 → 예약 자동 실행 → 저장 실패 → 서버 상태로 롤백
    await patchRow(code, (st) => {
      const g = st.game;
      g.turnSerial += 1;
      g.turnIndex = 1;
      g.activeId = aId;
    });
    await waitNote(a, '저장 실패로 예약을 해제했어요', 14000);
    await a.waitForTimeout(200);
    const failNote = await noteInfo(a);
    const failLayout = await layoutInfo(a);
    const serverGame = (await fetchRow(code)).state.game;
    const ap = serverGame.players.find((p) => p.id === aId);
    const rollbackBanner = await a.evaluate(() => (document.querySelector('.net-alert')?.textContent ?? '').trim());
    check(
      '온라인 ② 저장 실패 — "⚠️ 예약 취소 — 저장 실패로 예약을 해제했어요" 경고(bad) 톤 · 칩 비움 · 서버 상태로 롤백(차례 그대로)',
      /is-bad/.test(failNote.cls) && /^⚠️ 예약 취소 — 저장 실패로 예약을 해제했어요$/.test(failNote.textContent) && failLayout.chipCount === 0 && serverGame.activeId === aId && serverGame.turnIndex === 1 && ap.dev === 2,
      JSON.stringify({ note: failNote.textContent, cls: failNote.cls, chips: failLayout.chipCount, activeId: serverGame.activeId, turnIndex: serverGame.turnIndex, dev: ap.dev, banner: rollbackBanner.slice(0, 40) }),
    );
    await shot(a, '16-online-save-fail-release-mobile');

    // 중복 재실행 루프가 없는지 — 1.4초 뒤에도 칩 0 · 서버 상태 그대로 · 예약 실행 알림 없음
    await a.waitForTimeout(1400);
    const later = await noteInfo(a);
    const laterState = (await fetchRow(code)).state.game;
    check(
      '온라인 ② 중복 재실행 없음 — 1.4초 뒤에도 예약 없음 · 서버 상태 그대로 · 예약 실행 알림 없음',
      (await layoutInfo(a)).chipCount === 0 && laterState.turnIndex === 1 && laterState.activeId === aId && !/예약 실행/.test(later.textContent),
      JSON.stringify({ note: later.textContent, turnIndex: laterState.turnIndex }),
    );
    blocking = false;
    await a.unroute('**/rest/v1/diplomacy_rooms**').catch(() => {});
    expectNetFail = false;
    await a.context().close();
  }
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
