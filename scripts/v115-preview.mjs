/**
 * v11.5 검증 — 기류 예고 직전 정세 제외 · 사전 예고 입찰 준비 창 · 2.5초 결과 알림 강조 + R2·R8 레이아웃 회귀
 *
 *   OUT=screens/v115-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v115-preview.mjs
 *
 *   라이브: WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v115-live node scripts/v115-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4215);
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
const OUT = process.env.OUT ?? 'screens/v115-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v115-states/${name}.json`, 'utf8'));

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

/** 저장 상태를 불러와 이어하기 */
const loadState = async (p, name, waitMs = 900) => {
  const st = ST(name);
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
  const closeBid = p.locator('.overlay .sheet-cta button', { hasText: '닫기' });
  if (await closeBid.count()) {
    await closeBid.first().click().catch(() => {});
    await p.waitForTimeout(250);
  }
  return st;
};

/** 지도·배너·슬롯 레이아웃 측정 */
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
      return {
        cls: el.className,
        rect: rect(el),
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        bText: b?.textContent ?? '',
        bClip: clipOf(b),
        infoText: (info?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        infoClip: clipOf(info),
        goClip: clipOf(go),
        selfClip: clipOf(el),
      };
    };
    const hud = document.querySelector('.bd-res');
    const statusSlot = document.querySelector('.v114-status-slot');
    const roundSlot = document.querySelector('.v114-round-slot');
    const stage = document.querySelector('.v51-stage');
    const mapStageEl = document.querySelector('.worldmap-stage');
    const mapStage = rect(mapStageEl);
    const legendEl = document.querySelector('.v10-legend');
    const legend = rect(legendEl);
    const deckEl = document.querySelector('.v51-deck');
    const deck = rect(deckEl);
    const noteSlot = document.querySelector('.v113-note-slot');
    const kidsOf = (slot) => [...(slot?.children ?? [])].map(desc);
    const overlap = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    return {
      hud: rect(hud),
      statusSlot: statusSlot ? { ...rect(statusSlot), cls: statusSlot.className } : null,
      statusKids: kidsOf(statusSlot),
      roundSlot: roundSlot ? { ...rect(roundSlot), cls: roundSlot.className } : null,
      roundKids: kidsOf(roundSlot),
      stage: rect(stage),
      mapStage,
      legend,
      deck,
      noteSlot: rect(noteSlot),
      noteSlotPos: noteSlot ? getComputedStyle(noteSlot).position : '',
      noteSlotH: noteSlot ? +noteSlot.getBoundingClientRect().height.toFixed(1) : null,
      roundOverlapsMap: overlap(roundSlot, mapStageEl),
      statusOverlapsHud: overlap(statusSlot, hud),
      statusOverlapsRound: overlap(statusSlot, roundSlot),
      roundAboveMapGap: roundSlot && mapStage ? +(mapStage.t - roundSlot.getBoundingClientRect().bottom).toFixed(1) : null,
      mapBottomToLegend: mapStage && legend ? +(legend.t - mapStage.b).toFixed(1) : null,
      legendToDeck: legend && deck ? +(deck.t - legend.b).toFixed(1) : null,
      deckBottomVsVh: deck ? +(window.innerHeight - deck.b).toFixed(1) : null,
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

/** 입찰 준비 창(사전 예고) 측정 */
const prepInfo = (p) =>
  p.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    const prep = dlg?.querySelector('.bid-prep');
    const calc = prep?.querySelector('.bp-calc');
    const main = prep?.querySelector('.bp-main');
    const em = prep?.querySelector('em');
    const cta = dlg?.querySelector('.sheet-cta button') ?? [...(dlg?.querySelectorAll('button') ?? [])].find((b) => /닫기/.test(b.textContent ?? ''));
    const r = (el) => (el ? el.getBoundingClientRect() : null);
    const pr = r(prep);
    const dlgR = r(dlg?.querySelector('.sheet') ?? dlg);
    const clip = (el) => (el ? el.scrollWidth > el.clientWidth + 1 : false);
    return {
      open: !!dlg,
      hasPrep: !!prep,
      cls: prep?.className ?? '',
      text: (prep?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      calcText: (calc?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      mainText: (main?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      emText: em?.textContent?.trim() ?? '',
      expected: +(prep?.querySelector('.bp-expected')?.textContent ?? NaN),
      bidList: dlg?.querySelectorAll('.bid-list').length ?? 0,
      bidRows: dlg?.querySelectorAll('.bid-row').length ?? 0,
      allDash: [...(dlg?.querySelectorAll('.bid-row em') ?? [])].map((x) => x.textContent?.trim()),
      prepClip: clip(prep),
      calcClip: clip(calc),
      mainClip: clip(main),
      prepW: pr ? +pr.width.toFixed(1) : 0,
      sheetW: dlgR ? +dlgR.width.toFixed(1) : 0,
      prepInsideSheet: !!pr && !!dlgR && pr.left >= dlgR.left - 1 && pr.right <= dlgR.right + 1,
      ctaVisible: !!cta && !!cta.getBoundingClientRect().height,
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

/** 결과 알림 바 측정 */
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
      cls: note?.className ?? '',
      h: nr ? +nr.height.toFixed(1) : 0,
      w: nr ? +nr.width.toFixed(1) : 0,
      sw: note?.scrollWidth ?? 0,
      cw: note?.clientWidth ?? 0,
      fontSize: cs?.fontSize ?? '',
      fontWeight: cs?.fontWeight ?? '',
      lineH: cs ? Math.round(parseFloat(cs.lineHeight) || 0) : 0,
      animDur: cs?.animationDuration ?? '',
      shadow: cs?.boxShadow ?? '',
      borderW: cs?.borderTopWidth ?? '',
      slotH: sr ? +sr.height.toFixed(1) : 0,
      top: nr ? +nr.top.toFixed(1) : 0,
      bottom: nr ? +nr.bottom.toFixed(1) : 0,
      stageBottom: mr ? +mr.bottom.toFixed(1) : 0,
      deckTop: dr ? +dr.top.toFixed(1) : 0,
      legendTop: legend ? +legend.getBoundingClientRect().top.toFixed(1) : 0,
      overlapsMap: overlap(nr, mr),
      overlapsDeck: overlap(nr, dr),
      clippedBySlot: !!nr && !!sr && (nr.top < sr.top - 0.5 || nr.bottom > sr.bottom + 0.5),
      pointerEvents: slot ? getComputedStyle(slot).pointerEvents : '',
      vw: window.innerWidth,
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

/** 입찰 준비 수식 검증 — 예상 = max(0, 보유 − 유지비) + 생산 */
const formulaOk = (pi) => {
  const m = pi.calcText.match(/보유 (\d+) − 유지비 (\d+) \+ 생산 (\d+)/);
  if (!m) return { ok: false, why: `calcText=${pi.calcText}` };
  const stock = +m[1];
  const need = +m[2];
  const prod = +m[3];
  const expected = Math.max(0, stock - need) + prod;
  const mm = pi.mainText.match(/최소 (\d+)개/);
  const minBid = mm ? +mm[1] : NaN;
  return { ok: expected === pi.expected && minBid === +minBid && pi.expected === expected, expected, minBid, stock, need, prod, sum: expected === pi.expected };
};

const prepChecks = (tag, pi, wantOk) => {
  const f = formulaOk(pi);
  check(
    `${tag} — 입찰 준비 창: 빈 4개국 입찰 목록(.bid-list) 미렌더${pi.bidRows ? ` (bid-row ${pi.bidRows})` : ''}`,
    pi.open && pi.hasPrep && pi.bidList === 0 && pi.bidRows === 0,
    JSON.stringify({ open: pi.open, prep: pi.hasPrep, bidList: pi.bidList, rows: pi.bidRows }),
  );
  check(
    `${tag} — 다음 라운드 예상 {expected} / 최소 {minBid}개 표시 · 수식(보유−유지비+생산)과 일치 (${f.stock}−${f.need}+${f.prod}=${f.expected})`,
    f.ok && f.sum && pi.text.includes(`다음 라운드 예상`) && pi.text.includes(`${pi.expected}`) && pi.text.includes(`최소 ${f.minBid}개`),
    JSON.stringify({ f, text: pi.text }),
  );
  check(
    `${tag} — 세부 내역 '보유 ${f.stock} − 유지비 ${f.need} + 생산 ${f.prod}' 명확히 표시`,
    /보유 \d+ − 유지비 \d+ \+ 생산 \d+/.test(pi.calcText) && /다음 라운드 \d+개/.test(pi.calcText),
    pi.calcText,
  );
  const shouldOk = (wantOk ?? f.expected >= f.minBid);
  check(
    `${tag} — ${shouldOk ? '예상 충족(is-ok · 최소 수량 충족)' : '예상 부족(is-short · N개 더 필요)'} 표기`,
    shouldOk
      ? /bid-prep is-ok/.test(pi.cls) && /최소 수량 충족/.test(pi.emText)
      : /bid-prep is-short/.test(pi.cls) && new RegExp(`${f.minBid - f.expected}개 더 필요`).test(pi.emText),
    JSON.stringify({ cls: pi.cls, em: pi.emText, expected: f.expected, minBid: f.minBid }),
  );
  check(
    `${tag} — 준비 창 넘침·잘림 없음 · 시트 안에 들어오고 닫기 버튼 보임 · 가로 넘침 없음`,
    pi.prepClip === false && pi.calcClip === false && pi.mainClip === false && pi.prepInsideSheet && pi.ctaVisible && pi.ov <= 1,
    JSON.stringify({ clip: [pi.prepClip, pi.calcClip, pi.mainClip], inside: pi.prepInsideSheet, cta: pi.ctaVisible, ov: pi.ov }),
  );
};

const clickAccept = async (p) => {
  const accept = p.locator('.overlay button', { hasText: /^수락$/ }).first();
  await accept.waitFor({ timeout: 8000 });
  await accept.click();
};

/* ───────────── 모바일 390×844 ───────────── */
const m = await mk(390, 844);

/* 1) R2 레이아웃 회귀 + 입찰 준비(충족) */
{
  await loadState(m, 'state-r2-regress', 1000);
  const L = await layoutInfo(m);
  const [ev, next] = L.roundKids;
  check(
    'M390 R2 회귀 — 지도 위 2줄(세계 정세 + 다음 계약 R3) · HUD 아래 상태 슬롯 없음 · 겹침 없음',
    !!L.roundSlot && L.roundKids.length === 2 && /is-event/.test(ev.cls) && /is-next/.test(next.cls) && /is-stack/.test(L.roundSlot.cls) && !L.statusSlot && L.roundOverlapsMap === false && L.statusOverlapsRound === false && L.roundAboveMapGap >= 0 && L.roundAboveMapGap <= 8 && L.ov <= 1,
    JSON.stringify({ gap: L.roundAboveMapGap, slot: L.roundSlot?.cls, status: L.statusSlot }),
  );
  check(
    'M390 R2 회귀 — 지도·범례·도크 겹침 없음 · 도크 하단 화면 안 · 알림 슬롯 32px absolute',
    L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0 && L.noteSlotPos === 'absolute' && L.noteSlotH === 32 && L.stage.h > 0,
    JSON.stringify({ mb2l: L.mapBottomToLegend, l2d: L.legendToDeck, deckVh: L.deckBottomVsVh, noteSlot: L.noteSlotH }),
  );
  const CF = await cardFit(m);
  check('M390 R2 회귀 — 4개국 카드 프레임 안 여백 · 테두리 비잘림', cardsInside(CF), cardsBrief(CF));
  await shot(m, '01-r2-regress-mobile');

  await m.locator('.v101-bid.is-next').click();
  await m.waitForTimeout(450);
  const pi = await prepInfo(m);
  prepChecks('M390 R2 입찰 준비(충족)', pi, true);
  await shot(m, '02-bid-prep-ok-mobile');
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(200);
}

/* 2) R5 입찰 준비(부족) */
{
  await loadState(m, 'state-r5-prep-short', 1000);
  await m.locator('.v101-bid.is-next').click();
  await m.waitForTimeout(450);
  const pi = await prepInfo(m);
  prepChecks('M390 R5 입찰 준비(부족)', pi, false);
  await shot(m, '03-bid-prep-short-mobile');
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(200);
}

/* 3) R8 레이아웃 회귀 */
{
  await loadState(m, 'state-r8-regress', 1000);
  const L = await layoutInfo(m);
  const [warn] = L.statusKids;
  const [ev, next] = L.roundKids;
  check(
    'M390 R8 회귀 — HUD 아래 유지비 부족 경고 1줄(HUD 바로 아래) · 지도 위 세계 정세 + 다음 계약 R9 2줄',
    !!L.statusSlot && L.statusKids.length === 1 && /is-warn/.test(warn.cls) && /유지비/.test(warn.text) && !!L.roundSlot && L.roundKids.length === 2 && /is-event/.test(ev.cls) && /대풍년/.test(ev.text) && /is-next/.test(next.cls) && /다음 계약 R9/.test(next.text) && /is-stack/.test(L.roundSlot.cls),
    JSON.stringify({ warn: warn?.text, ev: ev?.text, next: next?.text }),
  );
  check(
    'M390 R8 회귀 — 경고·정세·계약 문구 잘림 없음 · 겹침 없음 · 가로 넘침 없음',
    warn.selfClip === false && ev.bClip === false && ev.infoClip === false && next.selfClip === false && next.bClip === false && next.infoClip === false && next.goClip === false && L.ov <= 1 && L.roundOverlapsMap === false && L.statusOverlapsHud === false && L.statusOverlapsRound === false && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0,
    JSON.stringify({ ov: L.ov, gap: L.roundAboveMapGap }),
  );
  const CF = await cardFit(m);
  check('M390 R8 회귀 — 4개국 카드 프레임 안 여백 · 테두리 비잘림(경고 배지 포함)', cardsInside(CF), cardsBrief(CF));
  await shot(m, '04-r8-regress-mobile');
}

/* 4) 2.5초 결과 알림 — 무역(수락 → tradeDone) */
{
  await loadState(m, 'state-note-trade', 800);
  const dealOpen = await m.locator('.overlay .deal-title').count();
  await clickAccept(m);
  await m.waitForSelector('.v113-note', { timeout: 5000 });
  const t0 = Date.now();
  await m.waitForTimeout(520);
  const n = await noteInfo(m);
  check(
    'M390 알림 — 무역 성사 결과 알림 표시(무역 톤) · 글자 15px 볼드 · 2.5초 애니메이션',
    dealOpen > 0 && n.count === 1 && /is-trade/.test(n.cls) && /독일과 무역 성사/.test(n.text) && n.fontSize === '15px' && n.fontWeight === '900' && n.animDur === '2.5s',
    JSON.stringify({ text: n.text, cls: n.cls, font: [n.fontSize, n.fontWeight], dur: n.animDur }),
  );
  check(
    'M390 알림 — 1줄 유지(잘림 없음) · 슬롯(32px) 안 · 지도·하단 버튼 비가림',
    n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && !n.clippedBySlot && n.overlapsMap === false && n.overlapsDeck === false && n.bottom <= n.deckTop + 0.5 && n.pointerEvents === 'none' && n.ov <= 1,
    JSON.stringify({ sw: n.sw, cw: n.cw, h: n.h, slotH: n.slotH, map: n.overlapsMap, deck: n.overlapsDeck, top: n.top, stageBottom: n.stageBottom, bottom: n.bottom, deckTop: n.deckTop }),
  );
  check(
    'M390 알림 — 선명한 배경·밝은 테두리·그림자 적용',
    /rgba\(0, 0, 0, 0\)|rgb/.test(n.shadow) && n.shadow !== 'none' && parseFloat(n.borderW) >= 1.9,
    JSON.stringify({ shadow: n.shadow.slice(0, 60), borderW: n.borderW }),
  );
  await shot(m, '05-note-trade-mobile');

  // 2.5초 연장 확인 — 0.7초(옛 무역 배너 시간)를 한참 넘긴 1.6초 시점에도 그대로 보인다
  await m.waitForTimeout(Math.max(0, 1650 - (Date.now() - t0)));
  const mid = await noteInfo(m);
  check(
    'M390 알림 — 1.65초 시점에도 그대로 표시(옛 0.7초에서 2.5초로 연장)',
    mid.count === 1 && /무역 성사/.test(mid.text),
    JSON.stringify({ at: Date.now() - t0, count: mid.count, text: mid.text }),
  );

  // 비차단 — 알림이 떠 있는 동안 다음 행동(정보 버튼)을 누르면 즉시 동작한다
  const tClick = Date.now();
  await m.locator('.v10-dock button', { hasText: '정보' }).first().click();
  await m.locator('.overlay .info-grid').waitFor({ timeout: 2000 });
  const clickMs = Date.now() - tClick;
  const sheetOpened = (await m.locator('.overlay .info-grid').count()) > 0;
  check('M390 알림 — 비차단: 알림이 떠 있는 동안 다음 행동 클릭이 즉시 동작(정보 시트 열림)', sheetOpened && clickMs < 900, `click ${clickMs}ms`);
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"], .overlay .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(200);

  // 2.5초가 지나면 사라진다
  const remain = 2750 - (Date.now() - t0);
  if (remain > 0) await m.waitForTimeout(remain);
  const gone = await noteInfo(m);
  check('M390 알림 — 2.5초 뒤 자동으로 사라짐', gone.count === 0, JSON.stringify({ at: Date.now() - t0, count: gone.count }));
}

/* 5) 결과 알림 톤 — 원조(수락 → aidDone) */
{
  await loadState(m, 'state-note-aid', 800);
  await clickAccept(m);
  await m.waitForSelector('.v113-note', { timeout: 5000 });
  await m.waitForTimeout(520);
  const n = await noteInfo(m);
  check(
    'M390 알림 — 원조 성사 결과 알림(원조 톤) · 1줄 · 지도 비가림 · 2.5초',
    n.count === 1 && /is-aid/.test(n.cls) && /원조/.test(n.text) && n.animDur === '2.5s' && n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && n.overlapsMap === false && n.overlapsDeck === false,
    JSON.stringify({ text: n.text, cls: n.cls, dur: n.animDur, h: n.h }),
  );
  await shot(m, '06-note-aid-mobile');
  await m.waitForTimeout(2600);
}

/* 6) 결과 알림 톤 — 동맹(수락 → allianceOther) */
{
  await loadState(m, 'state-note-alliance', 800);
  await clickAccept(m);
  await m.waitForSelector('.v113-note', { timeout: 5000 });
  await m.waitForTimeout(520);
  const n = await noteInfo(m);
  check(
    'M390 알림 — 동맹 체결 결과 알림(동맹 톤) · 1줄 · 지도 비가림 · 2.5초',
    n.count === 1 && /is-alliance/.test(n.cls) && /동맹/.test(n.text) && n.animDur === '2.5s' && n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && n.overlapsMap === false && n.overlapsDeck === false,
    JSON.stringify({ text: n.text, cls: n.cls, dur: n.animDur, h: n.h }),
  );
  await shot(m, '07-note-alliance-mobile');
  await m.waitForTimeout(2600);
}

/* ───────────── 모바일 360×700 ───────────── */
{
  const m360 = await mk(360, 700);
  await loadState(m360, 'state-r2-regress', 900);
  const L = await layoutInfo(m360);
  check('M360 R2 회귀 — 가로 넘침 없음 · 지도 위 2줄 · 도크 화면 안', L.ov <= 1 && L.roundKids.length === 2 && L.roundSlot && L.mapBottomToLegend >= -0.5 && L.legendToDeck >= -0.5 && L.deckBottomVsVh >= 0, JSON.stringify({ ov: L.ov, round: L.roundKids?.length, deckVh: L.deckBottomVsVh }));

  await m360.locator('.v101-bid.is-next').click();
  await m360.waitForTimeout(450);
  const pi = await prepInfo(m360);
  prepChecks('M360 R2 입찰 준비(충족)', pi, true);
  check('M360 입찰 준비 — 1줄 유지(메인·세부 내역 모두 잘림 없음)', pi.prepClip === false && pi.mainClip === false && pi.calcClip === false, JSON.stringify({ mainClip: pi.mainClip, calcClip: pi.calcClip, calc: pi.calcText }));
  await shot(m360, '08-360-bid-prep-mobile');
  await m360.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m360.waitForTimeout(200);

  await loadState(m360, 'state-note-trade', 800);
  await clickAccept(m360);
  await m360.waitForSelector('.v113-note', { timeout: 5000 });
  await m360.waitForTimeout(520);
  const n = await noteInfo(m360);
  check(
    'M360 알림 — 15px 볼드 1줄 유지(잘림 없음) · 슬롯 안 · 지도·하단 버튼 비가림 · 가로 넘침 없음',
    n.count === 1 && n.fontSize === '15px' && n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && n.overlapsMap === false && n.overlapsDeck === false && n.ov <= 1,
    JSON.stringify({ sw: n.sw, cw: n.cw, h: n.h, slotH: n.slotH, text: n.text }),
  );
  await shot(m360, '09-360-note-trade-mobile');
  await m360.context().close();
}

/* ───────────── PC 1280×800 ───────────── */
{
  const pc = await mk(1280, 800);
  await loadState(pc, 'state-r2-regress', 900);
  const L = await layoutInfo(pc);
  const CF = await cardFit(pc);
  check('PC R2 회귀 — 가로 넘침 없음 · 4개국 카드 프레임 안 여백 · 지도 위 2줄', L.ov <= 1 && L.roundKids.length === 2 && cardsInside(CF), cardsBrief(CF));
  await shot(pc, '10-pc-r2-regress');

  await pc.locator('.v101-bid.is-next').click();
  await pc.waitForTimeout(450);
  const pi = await prepInfo(pc);
  prepChecks('PC R2 입찰 준비(충족)', pi, true);
  await shot(pc, '11-pc-bid-prep');
  await pc.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await pc.waitForTimeout(200);

  await loadState(pc, 'state-r8-regress', 900);
  const L8 = await layoutInfo(pc);
  const CF8 = await cardFit(pc);
  check('PC R8 회귀 — 경고+정세·계약 2줄 · 4개국 카드 프레임 안 여백 · 가로 넘침 없음', L8.ov <= 1 && !!L8.statusSlot && L8.roundKids.length === 2 && cardsInside(CF8), cardsBrief(CF8));
  await shot(pc, '12-pc-r8-regress');

  await loadState(pc, 'state-note-trade', 800);
  await clickAccept(pc);
  await pc.waitForSelector('.v113-note', { timeout: 5000 });
  await pc.waitForTimeout(520);
  const n = await noteInfo(pc);
  check(
    'PC 알림 — 무역 성사 결과 알림 · PC 글자 16px 볼드 · 1줄 · 지도·하단 버튼 비가림 · 2.5초',
    n.count === 1 && /is-trade/.test(n.cls) && n.fontSize === '16px' && n.fontWeight === '900' && n.animDur === '2.5s' && n.sw <= n.cw + 1 && n.h <= n.slotH + 0.5 && n.overlapsMap === false && n.overlapsDeck === false,
    JSON.stringify({ text: n.text, font: n.fontSize, weight: n.fontWeight, dur: n.animDur, h: n.h, sw: n.sw, cw: n.cw, slotH: n.slotH, map: n.overlapsMap, deck: n.overlapsDeck, top: n.top, stageBottom: n.stageBottom, bottom: n.bottom, deckTop: n.deckTop }),
  );
  await shot(pc, '13-pc-note-trade');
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
