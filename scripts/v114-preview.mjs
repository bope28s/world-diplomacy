/**
 * v11.4 배너 배치 시안 검증 — 자원 HUD 아래 '내 상태·경고'(유지비 부족 1줄) ↔ 지도 바로 위 '라운드 사건'
 *   로컬 dist를 띄워 모바일(390×844) 시안 4장을 촬영하고 배치·잘림·넘침·가림을 확인한다.
 *
 *   OUT=screens/v114-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v114-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4204);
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
const OUT = process.env.OUT ?? 'screens/v114-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v114-states/${name}.json`, 'utf8'));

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

/** 저장 상태를 불러와 이어하기 (patch로 상태 일부를 바꿔 넣을 수 있다) */
const loadState = async (p, name, waitMs = 900, patch = null) => {
  const st = patch ? patch(ST(name)) : ST(name);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForSelector('.bd.v51', { timeout: 15000 });
  await p.waitForTimeout(waitMs);
  for (let i = 0; i < 3; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(250);
    } else break;
  }
  // 입찰 공고 팝업(내 차례 1회)은 닫고 배너만 본다
  const closeBid = p.locator('.overlay .sheet-cta button', { hasText: '닫기' });
  if (await closeBid.count()) {
    await closeBid.first().click().catch(() => {});
    await p.waitForTimeout(250);
  }
  return st;
};

/** 배너 슬롯·레이아웃 측정 — 위치/겹침/잘림 */
const layoutInfo = (p) =>
  p.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
    };
    const desc = (el) => {
      if (!el) return null;
      const b = el.querySelector('b');
      const info = el.querySelector('.v101-bid-info');
      const go = el.querySelector('.v101-bid-go');
      const clipOf = (x) => (x ? x.scrollWidth > x.clientWidth + 1 : false);
      const outOfBox = (x, box) => {
        if (!x || !box) return false;
        const a = x.getBoundingClientRect();
        const c = box.getBoundingClientRect();
        return a.right > c.right + 0.5 || a.left < c.left - 0.5;
      };
      return {
        tag: el.tagName,
        cls: el.className,
        rect: rect(el),
        sw: el.scrollWidth,
        cw: el.clientWidth,
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        aria: el.getAttribute('aria-label') ?? '',
        bText: b?.textContent ?? '',
        bClip: clipOf(b),
        infoText: (info?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        infoClip: clipOf(info),
        goText: go?.textContent?.trim() ?? '',
        goClip: clipOf(go),
        selfClip: clipOf(el),
        childOut: outOfBox(b, el) || outOfBox(info, el) || outOfBox(go, el),
        icons: [...el.querySelectorAll('svg[data-icon]')].map((s) => s.getAttribute('data-icon')),
      };
    };
    const hud = document.querySelector('.bd-res');
    const statusSlot = document.querySelector('.v114-status-slot');
    const roundSlot = document.querySelector('.v114-round-slot');
    const stage = document.querySelector('.v51-stage');
    const mapStageEl = document.querySelector('.worldmap-stage');
    const mapStage = rect(mapStageEl);
    const mapWrap = document.querySelector('.v51-map-wrap');
    const legendEl = document.querySelector('.v10-legend');
    const legend = rect(legendEl);
    const deckEl = document.querySelector('.v51-deck');
    const deck = rect(deckEl);
    const noteSlot = document.querySelector('.v113-note-slot');
    const turnChip = document.querySelector('.v10-map-top .v10-turnchip');
    const news = document.querySelector('.v10-news');
    const kidsOf = (slot) => [...(slot?.children ?? [])].map(desc);
    const overlap = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    const roundKids = kidsOf(roundSlot);
    return {
      hud: rect(hud),
      statusSlot: statusSlot ? { ...rect(statusSlot), cls: statusSlot.className } : null,
      statusKids: kidsOf(statusSlot),
      roundSlot: roundSlot ? { ...rect(roundSlot), cls: roundSlot.className } : null,
      roundKids,
      roundRowGap: roundKids.length === 2 ? +(roundKids[1].rect.t - roundKids[0].rect.b).toFixed(1) : null,
      stage: rect(stage),
      mapWrap: rect(mapWrap),
      mapStage,
      legend,
      deck,
      noteSlot: rect(noteSlot),
      noteSlotPos: noteSlot ? getComputedStyle(noteSlot).position : '',
      hasTurnChip: !!turnChip,
      hasNews: !!news,
      idleCount: document.querySelectorAll('.v101-bid-idle').length,
      statusOverlapsHud: overlap(statusSlot, hud),
      roundOverlapsMap: overlap(roundSlot, mapStageEl),
      statusOverlapsRound: overlap(statusSlot, roundSlot),
      roundAboveMapGap: roundSlot && mapStage ? +(mapStage.t - roundSlot.getBoundingClientRect().bottom).toFixed(1) : null,
      statusBelowHudGap: statusSlot && hud ? +(statusSlot.getBoundingClientRect().top - hud.getBoundingClientRect().bottom).toFixed(1) : null,
      hudToStageGap: hud && stage ? +(stage.getBoundingClientRect().top - hud.getBoundingClientRect().bottom).toFixed(1) : null,
      mapBottomToLegend: mapStage && legend ? +(legend.t - mapStage.b).toFixed(1) : null,
      legendToDeck: legend && deck ? +(deck.t - legend.b).toFixed(1) : null,
      deckBottomVsVh: deck ? +(window.innerHeight - deck.b).toFixed(1) : null,
      noteSlotH: noteSlot ? +noteSlot.getBoundingClientRect().height.toFixed(1) : null,
      vh: window.innerHeight,
      vw: window.innerWidth,
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

/** v11.4 — 4개국 카드가 지도 프레임(.worldmap-stage) 안쪽 여백과 함께 온전히 보이는지(테두리·경고 배지 포함) */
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
const cardsBrief = (ci) =>
  JSON.stringify({ stage: ci.stage, cards: ci.cards.map((c) => `${c.name}:${c.w}[L${c.l}/R${c.r}/T${c.t}/B${c.b}]`) });

/* ───────────── 모바일 390×844 ───────────── */
const m = await mk(390, 844);

/* 1) R1 — 사건 없음 + 유지비 충분 (기본 화면) */
{
  await loadState(m, 'state-r1-clean', 1000);
  const L = await layoutInfo(m);
  check(
    'M390 R1 — 자원 HUD 아래 상태 슬롯 없음(높이 0) · 지도 위 라운드 사건 없음 · 빈 박스 0',
    !L.statusSlot && !L.roundSlot && L.idleCount === 0,
    JSON.stringify({ status: !!L.statusSlot, round: !!L.roundSlot, idle: L.idleCount }),
  );
  check(
    'M390 R1 — 상태 슬롯이 없으면 지도 스테이지가 HUD 바로 아래에서 시작(지도가 위로 올라옴)',
    L.hudToStageGap !== null && L.hudToStageGap <= 8,
    JSON.stringify({ hudToStageGap: L.hudToStageGap }),
  );
  check(
    'M390 R1 — 기존 유지 항목(좌상단 차례 칩·하단 속보 바·통합 알림 슬롯) 그대로',
    L.hasTurnChip && L.hasNews && !!L.noteSlot && L.noteSlotH === 24 && L.noteSlotPos === 'absolute',
    JSON.stringify({ turn: L.hasTurnChip, news: L.hasNews, noteSlot: L.noteSlot, notePos: L.noteSlotPos }),
  );
  check(
    'M390 R1 — 지도·범례·도크 겹침 없음 · 가로 넘침 없음 · 지도 프레임 온전(높이 300px 이상)',
    L.ov <= 1 && L.roundOverlapsMap === false && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0 && L.mapStage.h > 300,
    JSON.stringify({ ov: L.ov, map: L.mapStage, legend: L.legend, deck: L.deck }),
  );
  await shot(m, '01-r1-clean-mobile');
  const CF1 = await cardFit(m);
  check(
    'M390 R1 — 4개국 카드(한국 `나` 뱃지 포함) 모두 지도 프레임 안쪽 여백 확보 · 테두리 비잘림',
    cardsInside(CF1),
    cardsBrief(CF1),
  );
}

/* 2) R2 — 지도 위: 세계 정세 + 다음 계약 R3 풀 문장 2줄 */
{
  await loadState(m, 'state-r2-event-next', 1000);
  const L = await layoutInfo(m);
  const [ev, next] = L.roundKids;
  check(
    'M390 R2 — 자원 HUD 아래 상태 슬롯 없음(유지비 부족 없음 → 접힘)',
    !L.statusSlot && L.idleCount === 0,
    JSON.stringify({ status: !!L.statusSlot }),
  );
  check(
    'M390 R2 — 지도 바로 위(바깥) 라운드 사건: 세계 정세(윗줄) + 다음 계약 예고(아랫줄) 2줄 풀 문장',
    !!L.roundSlot && L.roundKids.length === 2 && /v101-bid is-event/.test(ev.cls) && /v101-bid is-next/.test(next.cls) && /is-stack/.test(L.roundSlot.cls) && ev.rect.b <= next.rect.t + 0.5 && Math.abs(next.rect.t - ev.rect.b - 4) <= 1 && L.roundRowGap !== null && L.roundAboveMapGap !== null && L.roundAboveMapGap >= 0 && L.roundAboveMapGap <= 8 && Math.abs(ev.rect.w - next.rect.w) <= 0.5,
    JSON.stringify({ gap: L.roundAboveMapGap, rowGap: L.roundRowGap, ev: ev.rect, next: next.rect, cls: L.roundSlot.cls }),
  );
  check(
    'M390 R2 — 세계 정세 윗줄: 제목·상세 설명 온전히 표시(잘림 없음)',
    /세계 호황/.test(ev.bText) && /무역 성사 시 양국/.test(ev.infoText) && /매도가/.test(ev.infoText) && ev.bClip === false && ev.infoClip === false && ev.goClip === false && ev.selfClip === false && ev.childOut === false && /›/.test(ev.goText) && /상세 보기/.test(ev.aria),
    JSON.stringify({ bText: ev.bText, infoText: ev.infoText, clip: [ev.bClip, ev.infoClip, ev.goClip, ev.selfClip, ev.childOut], text: ev.text }),
  );
  check(
    'M390 R2 — 다음 계약 아랫줄 풀 문장: 🏆 다음 계약 R3 · 계약명 · 🌽 식량 4+ · 잘림 없음',
    /다음 계약 R3/.test(next.text) && /\bR3\b/.test(next.text) && next.icons.includes('food') && /식량 4\+/.test(next.text) && /곡물 비축 사업|첨단 AI 프로젝트|세계 식량 공급|에너지 인프라|재난 복구 사업|우주 개발 프로젝트|글로벌 금융 펀드|세계 보건 지원|대륙 철도 건설|관광 르네상스|반도체 동맹|그린 뉴딜/.test(next.text) && next.bClip === false && next.infoClip === false && next.goClip === false && next.selfClip === false && next.childOut === false && /준비 ›/.test(next.goText) && /다음 특별 계약 R3/.test(next.aria),
    JSON.stringify({ text: next.text, icons: next.icons, clip: [next.bClip, next.infoClip, next.goClip, next.selfClip, next.childOut], aria: next.aria }),
  );
  check(
    'M390 R2 — 배너가 지도를 가리지 않음 · 가로 넘침 없음 · 지도·범례·도크 겹침 없음',
    L.roundOverlapsMap === false && L.ov <= 1 && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0,
    JSON.stringify({ ov: L.ov, gap: L.roundAboveMapGap, map: L.mapStage }),
  );
  await shot(m, '02-r2-event-next-mobile');
  const CF2 = await cardFit(m);
  check(
    'M390 R2 — 세계 정세 2줄 배너로 지도가 줄어도 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    cardsInside(CF2),
    cardsBrief(CF2),
  );

  // 다음 계약 줄 클릭 → 입찰 시트(계약 상세·준비)
  await m.locator('.v101-bid.is-next').click();
  await m.waitForTimeout(400);
  const sheet = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, hint: dlg?.querySelector('.hint-line')?.innerText.replace(/\s+/g, ' ').trim() ?? '', prep: !!dlg?.querySelector('.bid-prep') };
  });
  check('M390 R2 — 다음 계약 줄 클릭 → 입찰 준비 시트(다음 계약 R3)', sheet.open && /다음 계약 R3/.test(sheet.hint) && sheet.prep, JSON.stringify(sheet));
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(200);

  // 세계 정세 줄 클릭 → 정세 상세 팝업
  await m.locator('.v101-bid.is-event').click();
  await m.waitForTimeout(350);
  const evModal = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, text: (dlg?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 140) };
  });
  check('M390 R2 — 세계 정세 줄 클릭 → 정세 상세 팝업', evModal.open && /세계 호황/.test(evModal.text), evModal.text);
  await m.locator('.overlay .icon-btn[aria-label="닫기"], .overlay .btn', { hasText: '확인' }).first().click().catch(() => {});
  await m.waitForTimeout(200);
}

/* 3) R4 — HUD 아래 유지비 부족 경고 / 지도 위 정세 기류 예고 */
{
  await loadState(m, 'state-r4-trend-warn', 1000);
  const L = await layoutInfo(m);
  const [warn] = L.statusKids;
  const [trend] = L.roundKids;
  check(
    'M390 R4 — 자원 HUD 바로 아래 내 상태·경고 슬롯: 유지비 부족 경고 1줄(2종 → ⭐−1)',
    !!L.statusSlot && L.statusKids.length === 1 && /v101-bid is-warn/.test(warn.cls) && /유지비/.test(warn.text) && /부족/.test(warn.text) && /⭐−1/.test(warn.text) && !/⭐−2/.test(warn.text) && warn.selfClip === false && warn.bClip === false && warn.infoClip === false && warn.goClip === false && warn.childOut === false && L.statusBelowHudGap !== null && L.statusBelowHudGap >= 0 && L.statusBelowHudGap <= 8,
    JSON.stringify({ gap: L.statusBelowHudGap, text: warn.text, clip: [warn.bClip, warn.infoClip, warn.goClip, warn.selfClip, warn.childOut] }),
  );
  check(
    'M390 R4 — 지도 바로 위 라운드 사건: 📡 정세 기류 예고 1줄(기류 있을 때만) · 다음 계약 줄 없음',
    !!L.roundSlot && L.roundKids.length === 1 && /v101-bid is-trend is-good/.test(trend.cls) && /📡/.test(trend.text) && /세계 호황/.test(trend.text) && !/is-stack/.test(L.roundSlot.cls) && L.roundAboveMapGap !== null && L.roundAboveMapGap >= 0 && L.roundAboveMapGap <= 8,
    JSON.stringify({ gap: L.roundAboveMapGap, text: trend.text, cls: trend.cls }),
  );
  check(
    'M390 R4 — 기류 예고 문구 잘림 없음 · 가로 넘침 없음 · 지도 가림 없음 · 겹침 없음',
    trend.bClip === false && trend.goClip === false && trend.selfClip === false && trend.childOut === false && /정세 ›/.test(trend.goText) && L.ov <= 1 && L.roundOverlapsMap === false && L.statusOverlapsHud === false && L.statusOverlapsRound === false && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0,
    JSON.stringify({ ov: L.ov, textW: trend.sw, cw: trend.cw, text: trend.text }),
  );
  await shot(m, '03-r4-trend-warn-mobile');
  const CF4 = await cardFit(m);
  check(
    'M390 R4 — 경고(HUD 아래)+기류(지도 위)에서도 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    cardsInside(CF4),
    cardsBrief(CF4),
  );

  // 기류 예고 클릭 → 정세 시트(기류 설명)
  await m.locator('.v101-bid.is-trend').click();
  await m.waitForTimeout(350);
  const trModal = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, text: (dlg?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 180) };
  });
  check('M390 R4 — 기류 예고 클릭 → 정세 시트(기류 예고·다음 정세 안내)', trModal.open && /기류 예고/.test(trModal.text) && /세계 호황/.test(trModal.text) && /R5에 실제/.test(trModal.text), trModal.text);
  await m.locator('.overlay .icon-btn[aria-label="닫기"], .overlay .btn', { hasText: '확인' }).first().click().catch(() => {});
  await m.waitForTimeout(200);

  // 유지비 경고 클릭 → 자원 상세 시트
  await m.locator('.v114-status-slot .v101-bid.is-warn').click();
  await m.waitForTimeout(350);
  const resSheet = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, text: (dlg?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) };
  });
  check('M390 R4 — 유지비 부족 경고 클릭 → 자원 상세 시트', resSheet.open && /자원/.test(resSheet.text), resSheet.text);
  await m.locator('.overlay .icon-btn[aria-label="닫기"], .overlay .sheet-head .icon-btn').first().click().catch(() => {});
  await m.waitForTimeout(200);
}

/* 4) R8 — HUD 아래 유지비 부족 경고 / 지도 위 세계 정세 + R9 계약 예고 2줄 */
{
  await loadState(m, 'state-r8-event-warn', 1000);
  const L = await layoutInfo(m);
  const [warn] = L.statusKids;
  const [ev, next] = L.roundKids;
  check(
    'M390 R8 — 자원 HUD 바로 아래 내 상태·경고 슬롯: 유지비 부족 경고 1줄(2종 → ⭐−1)',
    !!L.statusSlot && L.statusKids.length === 1 && /v101-bid is-warn/.test(warn.cls) && /유지비/.test(warn.text) && /⭐−1/.test(warn.text) && warn.selfClip === false && warn.infoClip === false && warn.goClip === false && warn.childOut === false && L.statusBelowHudGap !== null && L.statusBelowHudGap >= 0 && L.statusBelowHudGap <= 8,
    JSON.stringify({ gap: L.statusBelowHudGap, text: warn.text, clip: [warn.infoClip, warn.goClip, warn.selfClip, warn.childOut] }),
  );
  check(
    'M390 R8 — 지도 바로 위 라운드 사건: 세계 정세(대풍년) + 다음 계약 R9 풀 문장 2줄 · 한 줄도 빠짐없이 표시',
    !!L.roundSlot && L.roundKids.length === 2 && /v101-bid is-event is-good/.test(ev.cls) && /대풍년/.test(ev.text) && /모든 나라/.test(ev.infoText) && ev.bClip === false && ev.infoClip === false && ev.goClip === false && ev.selfClip === false && ev.childOut === false && /v101-bid is-next/.test(next.cls) && /다음 계약 R9/.test(next.text) && /R9/.test(next.text) && /\d+\+/.test(next.text) && next.bClip === false && next.infoClip === false && next.goClip === false && next.selfClip === false && next.childOut === false && /is-stack/.test(L.roundSlot.cls) && L.roundRowGap !== null && Math.abs(L.roundRowGap - 4) <= 1 && L.roundAboveMapGap !== null && L.roundAboveMapGap >= 0 && L.roundAboveMapGap <= 8,
    JSON.stringify({ gap: L.roundAboveMapGap, rowGap: L.roundRowGap, ev: ev.text, evInfo: ev.infoText, next: next.text, clip: [ev.bClip, ev.infoClip, next.bClip, next.infoClip, next.goClip] }),
  );
  check(
    'M390 R8 — 경고·정세·계약 문구 잘림 없음 · 가로 넘침 없음 · 지도 가림 없음 · 범례·도크 겹침 없음',
    warn.selfClip === false && ev.bClip === false && ev.infoClip === false && next.selfClip === false && L.ov <= 1 && L.roundOverlapsMap === false && L.statusOverlapsHud === false && L.statusOverlapsRound === false && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0,
    JSON.stringify({ ov: L.ov, map: L.mapStage, legend: L.legend, deck: L.deck, next: next.text }),
  );
  await shot(m, '04-r8-event-warn-mobile');
  const CF8 = await cardFit(m);
  check(
    'M390 R8 — 경고+정세·계약 2줄에서도 4개국 카드 프레임 안 여백 · 테두리 비잘림(경고 배지 포함)',
    cardsInside(CF8),
    cardsBrief(CF8),
  );
}

/* 5) R7 — 정세 기류 예고(나쁨 톤)만 · HUD 아래 비움 */
{
  await loadState(m, 'state-r7-trend-only', 900);
  const L = await layoutInfo(m);
  const [trend] = L.roundKids;
  check(
    'M390 R7 — 정세 기류 예고(나쁨 톤 · 세계 불황)만 · HUD 아래 비움(상태 슬롯 없음)',
    !L.statusSlot && !!L.roundSlot && L.roundKids.length === 1 && /v101-bid is-trend is-bad/.test(trend.cls) && /📡/.test(trend.text) && /세계 불황/.test(trend.text) && trend.bClip === false && trend.infoClip === false && trend.goClip === false && trend.selfClip === false && trend.childOut === false && L.ov <= 1,
    JSON.stringify({ text: trend.text, cls: trend.cls, clip: [trend.bClip, trend.goClip, trend.selfClip, trend.childOut] }),
  );
  await shot(m, '05-r7-trend-only-mobile');
  const CF7 = await cardFit(m);
  check('M390 R7 — 4개국 카드 프레임 안 여백 · 테두리 비잘림', cardsInside(CF7), cardsBrief(CF7));
}

/* 6) R3 — 특별 계약 입찰 1줄 · R10 — 라운드 사건 비움 */
{
  await loadState(m, 'state-r3-open', 900);
  const L3 = await layoutInfo(m);
  const [bid] = L3.roundKids;
  check(
    'M390 R3 — 지도 바로 위 라운드 사건: 특별 계약 입찰 1줄만(다음 계약 줄 없음) · 지도 가림 없음',
    !!L3.roundSlot && L3.roundKids.length === 1 && /v101-bid is-open/.test(bid.cls) && /입찰 중/.test(bid.text) && !/is-stack/.test(L3.roundSlot.cls) && bid.bClip === false && bid.infoClip === false && bid.goClip === false && bid.selfClip === false && bid.childOut === false && L3.roundOverlapsMap === false && L3.roundAboveMapGap >= 0 && L3.roundAboveMapGap <= 8 && L3.ov <= 1,
    JSON.stringify({ text: bid.text, cls: bid.cls, gap: L3.roundAboveMapGap }),
  );
  await shot(m, '06-r3-bid-mobile');
  const CF3 = await cardFit(m);
  check('M390 R3 — 입찰 배너에서도 4개국 카드 프레임 안 여백 · 테두리 비잘림', cardsInside(CF3), cardsBrief(CF3));

  await loadState(m, 'state-r10-clean', 900);
  const L10 = await layoutInfo(m);
  check(
    'M390 R10 — 지도 위 라운드 사건 비움 · HUD 아래 비움 · 빈 박스 없음',
    !L10.roundSlot && !L10.statusSlot && L10.idleCount === 0 && L10.hudToStageGap !== null && L10.hudToStageGap <= 8 && L10.ov <= 1,
    JSON.stringify({ round: !!L10.roundSlot, status: !!L10.statusSlot, gap: L10.hudToStageGap }),
  );
  await shot(m, '07-r10-clean-mobile');
  const CF10 = await cardFit(m);
  check('M390 R10 — 4개국 카드 프레임 안 여백 · 테두리 비잘림', cardsInside(CF10), cardsBrief(CF10));
}

/* 7) 모든 세계 정세 10종 · 특별 계약 12종 문구가 390px 2줄 배너에서 잘림 없이 들어가는지 */
{
  const events = JSON.parse(fs.readFileSync('screens/v114-states/fit-events.json', 'utf8'));
  const contracts = JSON.parse(fs.readFileSync('screens/v114-states/fit-contracts.json', 'utf8'));
  const badEv = [];
  for (const e of events) {
    await loadState(m, 'state-r2-event-next', 500, (st) => ({ ...st, event: e }));
    const L = await layoutInfo(m);
    const [ev] = L.roundKids;
    const okEv = !!ev && ev.selfClip === false && ev.bClip === false && ev.infoClip === false && ev.goClip === false && ev.childOut === false && L.ov <= 1;
    if (!okEv) badEv.push(`${e.id}:${ev?.text ?? 'none'} sw=${ev?.sw}/${ev?.cw}`);
  }
  check(`M390 전수 — 세계 정세 10종 모두 윗줄 1줄 잘림 없음(10/10)`, badEv.length === 0, badEv.join(' | ') || `${events.length}/${events.length}`);

  const trends = JSON.parse(fs.readFileSync('screens/v114-states/fit-trends.json', 'utf8'));
  await loadState(m, 'state-r4-trend-warn', 600);
  const trendFit = await m.evaluate((texts) => {
    const btn = document.querySelector('.v114-round-slot .v101-bid.is-trend');
    if (!btn) return [{ t: 'none', ok: false }];
    const b = btn.querySelector('b');
    const go = btn.querySelector('.v101-bid-go');
    const out = [];
    for (const t of texts) {
      const short = t.replace(/\s*기류가 강해졌습니다\.$/, ' 기류');
      b.textContent = '📡 ' + short;
      const r = btn.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const gr = go.getBoundingClientRect();
      out.push({ t, short, ok: btn.scrollWidth <= btn.clientWidth + 1 && br.right <= gr.left - 2 && gr.right <= r.right + 0.5, sw: btn.scrollWidth, cw: btn.clientWidth });
    }
    return out;
  }, trends);
  const badTr = trendFit.filter((x) => !x.ok);
  check(
    `M390 전수 — 정세 기류 예고 8종 모두 1줄 잘림 없음(${trendFit.length}/${trendFit.length})`,
    badTr.length === 0,
    badTr.map((x) => `${x.short} sw=${x.sw}/${x.cw}`).join(' | ') || `${trendFit.length}/${trendFit.length}`,
  );

  const badCo = [];
  for (const c of contracts) {
    await loadState(m, 'state-r2-event-next', 500, (st) => ({
      ...st,
      round: c.round - 1,
      contract: { id: c.id, round: c.round, title: c.title, icon: c.icon, resource: c.resource, minBid: c.minBid, reward: c.reward, detail: c.detail, bids: {}, submitted: [], resolved: false },
    }));
    const L = await layoutInfo(m);
    const [, next] = L.roundKids;
    const okCo = !!next && /v101-bid is-next/.test(next.cls) && next.selfClip === false && next.bClip === false && next.infoClip === false && next.goClip === false && next.childOut === false && L.ov <= 1;
    if (!okCo) badCo.push(`${c.id}@R${c.round}:${next?.text ?? `none(kids=${L.roundKids.length},slot=${L.roundSlot?.cls ?? 'null'})`} sw=${next?.sw}/${next?.cw}`);
  }
  check(`M390 전수 — 특별 계약 12종 × R3·R6·R9 모두 아랫줄 1줄 잘림 없음(${contracts.length}/${contracts.length})`, badCo.length === 0, badCo.slice(0, 4).join(' | ') || `${contracts.length}/${contracts.length}`);
}

/* 8) 360×700 — 좁은 모바일에서도 4개국 카드가 지도 프레임 안에 온전히(테두리 비잘림) */
{
  const m360 = await mk(360, 700);
  await loadState(m360, 'state-r1-clean', 900);
  const L = await layoutInfo(m360);
  const CF = await cardFit(m360);
  check(
    'M360 R1 — 가로 넘침 없음 · 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    L.ov <= 1 && cardsInside(CF),
    cardsBrief(CF),
  );
  await shot(m360, '08-360-r1-mobile');
  await loadState(m360, 'state-r8-event-warn', 900);
  const L8 = await layoutInfo(m360);
  const CF8 = await cardFit(m360);
  check(
    'M360 R8 — 경고(HUD 아래)+정세·계약 2줄(지도 위)에서도 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    L8.ov <= 1 && !!L8.statusSlot && L8.roundKids.length === 2 && cardsInside(CF8),
    cardsBrief(CF8),
  );
  await shot(m360, '09-360-r8-mobile');
  await m360.context().close();
}

/* 9) PC 1280×800 — 넓은 화면에서도 4개국 카드 프레임 안 여백 + 2줄 스택 */
{
  const pc = await mk(1280, 800);
  await loadState(pc, 'state-r2-event-next', 900);
  const L = await layoutInfo(pc);
  const CF = await cardFit(pc);
  check(
    'PC R2 — 가로 넘침 없음 · 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    L.ov <= 1 && cardsInside(CF),
    cardsBrief(CF),
  );
  await shot(pc, '10-pc-r2-event-next');
  await loadState(pc, 'state-r8-event-warn', 900);
  const CF8 = await cardFit(pc);
  check(
    'PC R8 — 경고+정세·계약 2줄에서도 4개국 카드 프레임 안 여백 · 테두리 비잘림',
    cardsInside(CF8),
    cardsBrief(CF8),
  );
  await shot(pc, '11-pc-r8-event-warn');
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
