/**
 * v11.3 검증 — −유지비 +생산 · 유지비 3종+ ⭐−2 · AI 역제안 보유량 · 다음 계약 사전 예고 · 배너 정리
 *   로컬 dist 또는 WD_URL(라이브)을 띄워 모바일(360×780 · 360×700) · PC(1920×945)를 확인한다.
 *
 *   OUT=screens/v113-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v113-preview.mjs
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v113-live node scripts/v113-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4203);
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
const OUT = process.env.OUT ?? 'screens/v113-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v113-states/${name}.json`, 'utf8'));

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
const loadState = async (p, name, waitMs = 1000) => {
  const st = ST(name);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(350);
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
  return st;
};

const overflow = (p) => p.evaluate(() => ({ x: document.documentElement.scrollWidth - window.innerWidth, y: document.documentElement.scrollHeight - window.innerHeight }));

/** 자원 바 — 각 칸의 아랫줄이 −유지비 → +생산 순서인지, 색이 유지되는지 */
const resBarInfo = (p) =>
  p.evaluate(() => {
    const cells = [...document.querySelectorAll('.v10-res .brs')].map((b) => {
      const flow = b.querySelector('.brs-flow');
      const kids = [...(flow?.children ?? [])].map((c) => ({
        cls: c.className,
        txt: c.textContent ?? '',
        color: getComputedStyle(c).color,
        left: c.getBoundingClientRect().left,
      }));
      return { aria: b.getAttribute('aria-label') ?? '', kids };
    });
    return cells;
  });

/** 상단 슬롯 + 다음 계약 배너/칩 + 겹침 정보 */
const slotInfo = (p) =>
  p.evaluate(() => {
    const slot = document.querySelector('.v101-bidslot');
    const sr = slot?.getBoundingClientRect();
    const kids = [...(slot?.children ?? [])].map((k) => {
      const r = k.getBoundingClientRect();
      const b = k.querySelector('b');
      const br = b?.getBoundingClientRect();
      const info = k.querySelector('.v101-bid-info');
      return {
        cls: k.className,
        tag: k.tagName,
        l: +r.left.toFixed(1),
        r: +r.right.toFixed(1),
        t: +r.top.toFixed(1),
        b: +r.bottom.toFixed(1),
        h: +r.height.toFixed(1),
        sw: k.scrollWidth,
        cw: k.clientWidth,
        text: (k.innerText || '').replace(/\s+/g, ' ').trim(),
        aria: k.getAttribute('aria-label') ?? '',
        bClip: b ? b.scrollWidth > b.clientWidth + 1 : false,
        bText: b?.textContent ?? '',
        icons: [...k.querySelectorAll('svg[data-icon]')].map((s) => s.getAttribute('data-icon')),
        infoText: (info?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        nameVisible: (() => {
          const n = k.querySelector('.vnc-name');
          return !!n && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
        })(),
        starVisible: (() => {
          const n = k.querySelector('.vni-star');
          return !!n && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
        })(),
      };
    });
    const overlap = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    return {
      split: slot?.className.includes('is-split') ?? false,
      slot: sr ? { l: +sr.left.toFixed(1), r: +sr.right.toFixed(1), t: +sr.top.toFixed(1), b: +sr.bottom.toFixed(1), h: +sr.height.toFixed(1), sw: slot.scrollWidth, cw: slot.clientWidth } : null,
      kids,
      kidOverlap: kids.length === 2 ? overlap(kids[0], kids[1]) : false,
      sameRow: kids.length === 2 ? Math.abs(kids[0].t - kids[1].t) <= 0.6 && Math.abs(kids[0].b - kids[1].b) <= 0.6 : null,
    };
  });

/** 통합 결과 알림 + 제거된 배너 + 지도 비가림 */
const noteInfo = (p) =>
  p.evaluate(() => {
    const note = document.querySelector('.v113-note');
    const slot = document.querySelector('.v113-note-slot');
    const stage = document.querySelector('.worldmap-stage');
    const nr = note?.getBoundingClientRect();
    const sr = slot?.getBoundingClientRect();
    const mr = stage?.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.mnode .mn-card, .building')].map((el) => el.getBoundingClientRect());
    const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return {
      count: document.querySelectorAll('.v113-note').length,
      text: note ? note.innerText.replace(/\s+/g, ' ').trim() : '',
      cls: note?.className ?? '',
      h: nr ? +nr.height.toFixed(1) : 0,
      w: nr ? +nr.width.toFixed(1) : 0,
      sw: note?.scrollWidth ?? 0,
      cw: note?.clientWidth ?? 0,
      lineH: note ? Math.round(parseFloat(getComputedStyle(note).lineHeight) || 0) : 0,
      fontSize: note ? getComputedStyle(note).fontSize : '',
      slotH: sr ? +sr.height.toFixed(1) : 0,
      slotChildren: slot?.children.length ?? 0,
      top: nr ? +nr.top.toFixed(1) : 0,
      bottom: nr ? +nr.bottom.toFixed(1) : 0,
      stageBottom: mr ? +mr.bottom.toFixed(1) : 0,
      stageTop: mr ? +mr.top.toFixed(1) : 0,
      overlapsMap: overlap(nr, mr),
      overlapsCards: cards.filter((c) => overlap(nr, c)).length,
      removedCount:
        document.querySelectorAll('.turn-flash, .persona-flash, .notice-flash, .chapter-flash, .event-flash, .toast, .v10-toast').length,
      overlayHasNote: !!document.querySelector('.map-overlay-layer .v113-note'),
    };
  });

/* ───────────── 모바일 360×780 ───────────── */
const m = await mk(360, 780);

/* 1) R1 — −유지비 +생산 순서 · 다음 계약 R3 사전 예고 메인 배너 · 클릭 → 입찰 준비 시트 */
{
  const st = await loadState(m, 'state-r1-next', 1100);
  const bar = await resBarInfo(m);
  const orderOk = bar.every((c) => c.kids.length === 2 && /minus/.test(c.kids[0].cls) && /plus/.test(c.kids[1].cls) && c.kids[0].left < c.kids[1].left);
  const colorsOk = bar.every((c) => c.kids[0].color === 'rgb(255, 176, 159)' && (c.kids[1].color === 'rgb(127, 224, 166)' || c.kids[1].color === 'rgb(127, 149, 168)'));
  const ariaOk = bar.every((c) => /유지비 −\d+ · 다음 생산 \+\d+/.test(c.aria));
  check(
    'M360 R1 — 자원 칸 아랫줄 −유지비 → +생산 순서(색·위치 유지)',
    bar.length === 4 && orderOk && colorsOk && ariaOk,
    bar.map((c) => `${c.kids.map((k) => `${k.cls}:${k.txt}`).join(' ')} | ${c.aria.slice(0, 30)}`).join(' / '),
  );
  const s = await slotInfo(m);
  const k = s.kids[0] ?? {};
  check(
    'M360 R1 — 다음 계약 R3 사전 예고 메인 배너(둥근·클릭 가능)',
    s.kids.length === 1 && /v101-bid is-next/.test(k.cls) && k.tag === 'BUTTON' && /다음 계약 R3/.test(k.text) && !s.split,
    JSON.stringify({ cls: k.cls, text: k.text }),
  );
  check(
    'M360 R1 — 필요 자원 아이콘·이름·최소 수량 + 제목 줄어듦 없음',
    k.icons?.includes('food') && /식량 4\+/.test(k.infoText) && /🚜 곡물 비축 사업/.test(k.bText) && k.bClip === false && k.sw <= k.cw + 1,
    JSON.stringify({ icons: k.icons, info: k.infoText, bText: k.bText, bClip: k.bClip, sw: k.sw, cw: k.cw }),
  );
  check('M360 R1 — 준비 › 로 계약 상세·준비 열기 안내', /준비 ›/.test(k.text) && /다음 특별 계약 R3/.test(k.aria), k.aria);
  const ov = await overflow(m);
  check('01 R1 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
  await shot(m, '01-r1-next-mobile');

  // 배너 클릭 → 입찰 시트(다음 계약 상세·입찰 준비)
  await m.locator('.v101-bid.is-next').click();
  await m.waitForTimeout(450);
  const sheet = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    const prep = dlg?.querySelector('.bid-prep');
    return {
      open: !!dlg,
      title: dlg?.querySelector('.sheet-head h3')?.innerText.trim() ?? '',
      facts: (dlg?.querySelector('.contract-facts')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      hint: dlg?.querySelector('.hint-line')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      prep: prep?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      prepCls: prep?.className ?? '',
      stock: dlg?.querySelector('.bid-prep span')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    };
  });
  check(
    'M360 R1 — 다음 계약 배너 클릭 → 입찰 시트(계약 상세·R3·입찰 준비)',
    sheet.open && /곡물 비축 사업/.test(sheet.title) && /다음 계약 R3/.test(sheet.hint) && /입찰 준비/.test(sheet.prep) && /보유/.test(sheet.stock) && /최소 4개/.test(sheet.stock) && /최소 수량 충족|더 필요/.test(sheet.prep),
    JSON.stringify(sheet),
  );
  await shot(m, '02-bid-prep-mobile');
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(250);
}

/* 2) R2 — 세계 정세 배너 + 다음 계약 R3 칩 한 줄 공존 */
{
  await loadState(m, 'state-r2-event-next', 1000);
  const s = await slotInfo(m);
  const [ev, chip] = s.kids;
  check(
    'M360 R2 — 세계 정세 배너와 다음 계약 칩이 한 줄에 공존(분할·겹침 없음)',
    s.kids.length === 2 && s.split && /v101-bid is-event/.test(ev.cls) && /v113-nextchip/.test(chip.cls) && s.sameRow && !s.kidOverlap && ev.r <= chip.l && ev.sw <= ev.cw + 1 && s.slot.sw <= s.slot.cw + 1,
    JSON.stringify({ split: s.split, sameRow: s.sameRow, overlap: s.kidOverlap, ev: [ev.l, ev.r, ev.cls], chip: [chip.l, chip.r, chip.cls], slot: s.slot }),
  );
  check(
    'M360 R2 — 세계 정세 제목 온전히 표시(가리지 않음)',
    /세계 호황/.test(ev.bText) && ev.bClip === false && /상세 ›/.test(ev.text),
    JSON.stringify({ bText: ev.bText, bClip: ev.bClip, text: ev.text }),
  );
  check(
    'M360 R2 — 다음 계약 칩: R3 · 자원 아이콘 · 최소 수량',
    /R3/.test(chip.text) && chip.icons?.includes('food') && /4\+/.test(chip.text) && chip.tag === 'BUTTON' && /다음 특별 계약 R3/.test(chip.aria),
    JSON.stringify({ text: chip.text, icons: chip.icons, aria: chip.aria }),
  );
  const ov = await overflow(m);
  check('03 R2 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
  await shot(m, '03-r2-event-next-mobile');

  // 칩 클릭 → 다음 계약 상세
  await m.locator('.v113-nextchip').click();
  await m.waitForTimeout(400);
  const hint = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, hint: dlg?.querySelector('.hint-line')?.innerText.replace(/\s+/g, ' ').trim() ?? '', prep: !!dlg?.querySelector('.bid-prep') };
  });
  check('M360 R2 — 다음 계약 칩 클릭 → 계약 상세·준비 시트', hint.open && /다음 계약 R3/.test(hint.hint) && hint.prep, JSON.stringify(hint));
  await m.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(200);

  // 세계 정세 배너 클릭 → 정세 상세(가려지지 않는다)
  await m.locator('.v101-bid.is-event').click();
  await m.waitForTimeout(350);
  const evModal = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, text: (dlg?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) };
  });
  check('M360 R2 — 세계 정세 배너 클릭 → 정세 상세 팝업', evModal.open && /세계 호황/.test(evModal.text), evModal.text);
  await m.locator('.overlay .icon-btn[aria-label="닫기"], .overlay .btn', { hasText: '확인' }).first().click().catch(() => {});
  await m.waitForTimeout(200);
}

/* 3) R4 — 정세 없음 → 다음 계약 R6 메인 배너 (긴 제목도 줄어들지 않는다) */
{
  await loadState(m, 'state-r4-next', 1000);
  const s = await slotInfo(m);
  const k = s.kids[0] ?? {};
  check(
    'M360 R4 — 다음 계약 R6 사전 예고 · 긴 제목(첨단 AI 프로젝트) 줄어듦 없음',
    /v101-bid is-next/.test(k.cls) && /다음 계약 R6/.test(k.text) && /첨단 AI 프로젝트/.test(k.bText) && k.bClip === false && /기술 4\+/.test(k.infoText) && /기술/.test(k.infoText) && k.sw <= k.cw + 1,
    JSON.stringify({ text: k.text, bText: k.bText, bClip: k.bClip, info: k.infoText, sw: k.sw, cw: k.cw }),
  );
  await shot(m, '04-r4-next-mobile');
}

/* 4) R7 — 유지비 4종 부족(⭐−2) 경고 + 다음 계약 R9 칩 한 줄 공존 */
{
  await loadState(m, 'state-r7-warn-next', 1000);
  const s = await slotInfo(m);
  const [warn, chip] = s.kids;
  check(
    'M360 R7 — 유지비 경고(⭐−2) + 다음 계약 R9 칩 한 줄 공존(겹침 없음)',
    s.kids.length === 2 && s.split && /v101-bid is-warn/.test(warn.cls) && /v113-nextchip/.test(chip.cls) && s.sameRow && !s.kidOverlap && /⭐−2/.test(warn.text) && !/⭐−1/.test(warn.text) && /R9/.test(chip.text) && chip.icons?.includes('food'),
    JSON.stringify({ warn: warn.text, chip: chip.text, sameRow: s.sameRow, overlap: s.kidOverlap }),
  );
  const badges = await m.evaluate(() => ({
    shortBadges: document.querySelectorAll('.v10-res .brs .upw.is-short').length,
    flows: [...document.querySelectorAll('.v10-res .brs')].map((b) => [...b.querySelectorAll('.brs-flow > i')].map((i) => i.textContent).join(' ')),
  }));
  check(
    'M360 R7 — HUD 부족 배지 4칸 · 각 칸 −유지비 +생산 순서',
    badges.shortBadges === 4 && badges.flows.every((f) => /^−\d+ \+\d+$/.test(f)),
    JSON.stringify(badges),
  );
  await shot(m, '05-r7-warn-next-mobile');
}

/* 5) R3 — 입찰 라운드는 입찰 배너만(다음 계약 예고 없음) */
{
  await loadState(m, 'state-r3-open', 700);
  // 입찰 공고 팝업(내 차례 1회)은 닫고 상단 배너만 본다
  const closeBid = m.locator('.overlay .sheet-cta button', { hasText: '닫기' });
  if (await closeBid.count()) {
    await closeBid.first().click().catch(() => {});
    await m.waitForTimeout(250);
  }
  const s = await slotInfo(m);
  const k = s.kids[0] ?? {};
  check(
    'M360 R3 — 입찰 라운드: 입찰 배너 우선(다음 계약 예고·칩 없음)',
    s.kids.length === 1 && /v101-bid is-open/.test(k.cls) && !/is-next/.test(k.cls) && !(await m.locator('.v113-nextchip').count()),
    JSON.stringify({ kids: s.kids.map((x) => x.cls), text: k.text }),
  );
}

/* 6) 협상 응답 창 — 내가 내줄 자원 부족 시 [수락] 비활성 + 자원 부족 */
{
  await loadState(m, 'state-deal-short', 800);
  const deal = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    const short = dlg?.querySelector('.deal-short');
    const btns = [...(dlg?.querySelectorAll('.sheet-cta button') ?? [])].map((b) => ({
      text: b.innerText.trim(),
      disabled: b.disabled === true,
      hasDisabledAttr: b.hasAttribute('disabled'),
    }));
    return {
      open: !!dlg,
      title: dlg?.querySelector('.deal-title')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      short: short?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      shortVisible: !!short && short.getBoundingClientRect().height > 0,
      btns,
    };
  });
  const accept = deal.btns.find((b) => b.text === '수락') ?? {};
  check(
    'M360 협상 창 — 자원 부족 시 [수락] 비활성 + 자원 부족 안내',
    deal.open && deal.shortVisible && /자원 부족/.test(deal.short) && /자금 3\/7/.test(deal.short) && accept.disabled && accept.hasDisabledAttr && deal.btns.some((b) => b.text === '거절' && !b.disabled),
    JSON.stringify(deal),
  );
  await shot(m, '06-deal-short-mobile');
}

/* 7) 통합 결과 알림 — 한 번에 1줄, 지도 바깥(지도·카드·건물 비가림), 제거 배너 없음 */
{
  await loadState(m, 'state-r4-next', 900);
  const before = await m.evaluate(() => ({
    news: document.querySelector('.v10-news .bn-text')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    removed: document.querySelectorAll('.turn-flash, .persona-flash, .notice-flash, .chapter-flash, .event-flash, .toast, .v10-toast').length,
  }));
  check('M360 통합 알림 — 시작 상태에 제거 배너 0개 · 속보 바 초기', before.removed === 0, JSON.stringify(before));
  await m.locator('.bact.act-pass').click();
  await m.waitForTimeout(160);
  const n = await noteInfo(m);
  check(
    'M360 통합 알림 — 턴 넘김 결과가 지도 바깥 1줄 슬롯에 표시',
    n.count === 1 && n.slotChildren === 1 && /차례를 넘겼습니다/.test(n.text) && n.cls.includes('v113-note') && n.slotH <= 26 && n.h <= 24 && n.sw <= n.cw + 1,
    JSON.stringify({ text: n.text, h: n.h, slotH: n.slotH, sw: n.sw, cw: n.cw, cls: n.cls }),
  );
  check(
    'M360 통합 알림 — 지도·나라 카드·건물을 가리지 않는다(지도 바깥·지도 아래 속보 바 위)',
    !n.overlapsMap && n.overlapsCards === 0 && n.top >= n.stageBottom - 0.5 && !n.overlayHasNote && n.slotChildren === 1,
    JSON.stringify({ overlapsMap: n.overlapsMap, overlapsCards: n.overlapsCards, top: n.top, stageBottom: n.stageBottom, overlayHasNote: n.overlayHasNote }),
  );
  await shot(m, '07-note-mobile');
  const newsAfter = await m.evaluate(() => document.querySelector('.v10-news .bn-text')?.innerText.replace(/\s+/g, ' ').trim() ?? '');
  check('M360 속보 바 — 턴 넘김 결과가 즉시 최신으로 표시', /패스/.test(newsAfter), newsAfter);
  await m.waitForTimeout(2300);
  const after = await noteInfo(m);
  check(
    'M360 통합 알림 — 잠시 뒤 사라지고, AI 턴 결과도 속보 바에 최신으로 보인다',
    after.count === 0 && after.removedCount === 0,
    JSON.stringify({ count: after.count, removed: after.removedCount }),
  );
  const newsLater = await m.evaluate(() => document.querySelector('.v10-news .bn-text')?.innerText.replace(/\s+/g, ' ').trim() ?? '');
  check('M360 속보 바 — AI 턴 진행 뒤 최신 소식으로 갱신', newsLater.length > 0 && newsLater !== '아직 속보가 없습니다.' && !/^한국 패스$/.test(newsLater) && !/한국 패스/.test(newsLater), newsLater);
}

/* ───────────── 모바일 360×700 (짧은 화면) ───────────── */
{
  const sm = await mk(360, 700);
  await loadState(sm, 'state-r2-event-next', 900);
  const s = await slotInfo(sm);
  const lay = await sm.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      const b = el?.getBoundingClientRect();
      return b ? { t: +b.top.toFixed(1), b: +b.bottom.toFixed(1), h: +b.height.toFixed(1) } : null;
    };
    const ns = document.querySelector('.v113-note-slot');
    return { stage: r('.worldmap-stage'), noteSlot: r('.v113-note-slot'), notePos: ns ? getComputedStyle(ns).position : '', legend: r('.v10-legend'), deck: r('.v51-deck'), vh: window.innerHeight, ov: document.documentElement.scrollWidth - window.innerWidth };
  });
  check(
    'M360×700 — 세계 정세 + 다음 계약 칩 한 줄 · 넘침 없음 · 통합 알림 슬롯은 범례 위 absolute(지도 크기 불변) · 범례·도크 겹침 없음',
    s.kids.length === 2 && s.split && s.sameRow && !s.kidOverlap && lay.ov <= 1 && lay.stage.b <= lay.legend.t + 0.5 && lay.notePos === 'absolute' && lay.noteSlot.h === 24 && lay.noteSlot.t >= lay.stage.b - 12 && lay.legend.b <= lay.deck.t + 0.5 && lay.deck.b <= lay.vh,
    JSON.stringify({ s: { sameRow: s.sameRow, overlap: s.kidOverlap }, lay }),
  );
  await shot(sm, '08-r2-event-next-360x700');
  await sm.close();
}

/* ───────────── PC 1920×945 ───────────── */
const pc = await mk(1920, 945);
{
  await loadState(pc, 'state-r2-event-next', 900);
  const s = await slotInfo(pc);
  const [ev, chip] = s.kids;
  check(
    'PC R2 — 세계 정세 + 다음 계약 칩(PC에서는 자원 이름까지) 한 줄 공존',
    s.kids.length === 2 && s.split && s.sameRow && !s.kidOverlap && /세계 호황/.test(ev.text) && /R3/.test(chip.text) && /식량/.test(chip.text) && chip.nameVisible && /4\+/.test(chip.text),
    JSON.stringify({ chip: chip.text, nameVisible: chip.nameVisible, ev: ev.text }),
  );
  await shot(pc, '09-r2-event-next-pc');
}
{
  await loadState(pc, 'state-r4-next', 900);
  const s = await slotInfo(pc);
  const k = s.kids[0] ?? {};
  check(
    'PC R4 — 다음 계약 R6 배너: 제목·자원·최소 수량·보상 별까지 표시',
    /v101-bid is-next/.test(k.cls) && /다음 계약 R6/.test(k.text) && /첨단 AI 프로젝트/.test(k.bText) && k.bClip === false && /기술 4\+/.test(k.infoText) && k.starVisible && /\+\s*3|\+3/.test(k.infoText),
    JSON.stringify({ text: k.text, info: k.infoText, starVisible: k.starVisible, bClip: k.bClip }),
  );
  await shot(pc, '10-r4-next-pc');
  // 클릭 → 입찰 준비 시트
  await pc.locator('.v101-bid.is-next').click();
  await pc.waitForTimeout(400);
  const prep = await pc.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return { open: !!dlg, prep: dlg?.querySelector('.bid-prep')?.innerText.replace(/\s+/g, ' ').trim() ?? '' };
  });
  check('PC R4 — 다음 계약 배너 클릭 → 입찰 준비 시트', prep.open && /입찰 준비/.test(prep.prep), JSON.stringify(prep));
  await pc.waitForTimeout(100);
  await pc.locator('.overlay .sheet-head .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await pc.waitForTimeout(200);
}
{
  await loadState(pc, 'state-deal-short', 800);
  const deal = await pc.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    const accept = [...(dlg?.querySelectorAll('.sheet-cta button') ?? [])].find((b) => b.innerText.trim() === '수락');
    return { short: !!dlg?.querySelector('.deal-short'), acceptDisabled: accept?.disabled === true };
  });
  check('PC 협상 창 — 자원 부족 안내 + [수락] 비활성', deal.short && deal.acceptDisabled, JSON.stringify(deal));
  await shot(pc, '11-deal-short-pc');
}

check('콘솔·페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  for (const f of failed) console.log('  ✗', f.name);
  process.exit(1);
}
console.log(`스크린샷 ${path.resolve(OUT)}`);
