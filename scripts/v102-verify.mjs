/**
 * v10.2 검증 — R1 세계 정세 우선 순서 · 심플 무역/역제안 모달 · 자원 아이콘 4종 SVG ·
 *              외교 메뉴/배신 전환 · 지도 팝업 직접 연결 · Lv.1~5 건물 40종.
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v102-live \
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v102-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4199);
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
const OUT = process.env.OUT ?? (IS_LIVE ? 'screens/v102-live' : 'screens/v102-local');
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v102-states/${name}.json`, 'utf8'));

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
  for (let i = 0; i < 6; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(300);
      continue;
    }
    if (await p.locator('.overlay').count()) {
      const rej = p.locator('.overlay .btn-quiet', { hasText: '거절' });
      if (await rej.count()) {
        await rej.first().click().catch(() => {});
        await p.waitForTimeout(350);
        continue;
      }
      await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(250);
      continue;
    }
    break;
  }
};

/** 상태를 저장하고 이어하기 — tidy=false면 브리핑·협상 창을 그대로 둔다 */
const loadState = async (p, name, { clean = true } = {}) => {
  const st = ST(name);
  // 먼저 홈으로 내려 게임 화면의 자동 저장 타이머를 멈춘 뒤 상태를 갈아 끼운다
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(350);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(450);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForTimeout(750);
  if (clean) {
    await tidy(p);
    await p.waitForTimeout(400);
    await tidy(p);
  }
  return st;
};

const rawEmoji = (s) => /[💰🌾⚡🔬]/u.test(s);
const bodyClip = (p) =>
  p.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));

/* ═════════════ 모바일 360×700 ═════════════ */
const m = await mk(360, 700);
{
  const home = await m.locator('body').innerText();
  check('홈 — v10.2 표기', /v10\.2 ·/.test(home));
  await m.screenshot({ path: `${OUT}/m-home.png` });
}

/* 1) R1 첫 화면 — 세계 정세 브리핑이 가장 먼저 */
{
  const st = await loadState(m, 'state-r1', { clean: false });
  await m.waitForSelector('.brief-card', { timeout: 5000 }).catch(() => {});
  const briefOpen = (await m.locator('.brief-card').count()) > 0;
  const overlayLabel = await m.evaluate(() => document.querySelector('.overlay')?.getAttribute('aria-label') ?? '');
  check('R1 첫 화면 — 세계 정세 브리핑이 먼저', briefOpen && overlayLabel === '세계 정세', `overlay="${overlayLabel}"`);
  check('R1 브리핑 — [확인] 전에는 봤음 저장 없음', !(await m.evaluate((seed) => !!localStorage.getItem(`wd.brief.${seed}`), st.seed)));
  await m.screenshot({ path: `${OUT}/m-r1-brief.png` });
  await m.locator('.brief-card button', { hasText: '확인' }).click();
  await m.waitForTimeout(350);
  check('R1 브리핑 — [확인] 1탭으로 닫힘', (await m.locator('.brief-card').count()) === 0);
  check('R1 브리핑 — 닫은 뒤 봤음 저장', await m.evaluate((seed) => !!localStorage.getItem(`wd.brief.${seed}`), st.seed));
  const dock = await m.evaluate(() => {
    const btns = [...document.querySelectorAll('.v10-dock .v10-act')];
    return {
      labels: btns.map((b) => b.querySelector('.bact-tx b')?.textContent?.trim() ?? ''),
      subs: btns.map((b) => b.querySelector('.bact-tx em')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      clipped: btns.map((b) => { const em = b.querySelector('.bact-tx em'); return em ? em.scrollWidth - em.clientWidth : 0; }),
      dip: btns.find((b) => b.classList.contains('act-ally'))?.getAttribute('aria-label') ?? '',
    };
  });
  check('도크 6버튼 — 발전·무역·외교·원조·턴 넘김·정보', JSON.stringify(dock.labels) === JSON.stringify(['발전', '무역', '외교', '원조', '턴 넘김', '정보']), JSON.stringify(dock.labels));
  check('도크 외교 — 부제에 "배신" 명시·한 줄', /배신/.test(dock.subs[2]) && dock.clipped.every((v) => v <= 0) && /외교/.test(dock.dip), `${dock.subs[2]} / clip ${JSON.stringify(dock.clipped)}`);
  check('R1 보드 — 가로 넘침 없음', (await bodyClip(m)).x <= 0);
  await m.screenshot({ path: `${OUT}/m-r1-board.png` });
}

/* 2) R1 + 협상이 이미 걸려 있어도 브리핑이 먼저, [확인] 뒤 협상 창 */
{
  await loadState(m, 'state-r1-deal', { clean: false });
  await m.waitForTimeout(900); // AI 타이머·이벤트가 와도 브리핑이 덮이지 않는지
  const before = await m.evaluate(() => ({
    brief: !!document.querySelector('.brief-card'),
    deal: !!document.querySelector('.overlay[aria-label="무역 제안"], .overlay[aria-label="역제안"]'),
    overlays: [...document.querySelectorAll('.overlay')].map((o) => o.getAttribute('aria-label')),
  }));
  check('R1 협상 상태 — 브리핑이 협상보다 먼저', before.brief && !before.deal && before.overlays.length === 1, JSON.stringify(before));
  await m.screenshot({ path: `${OUT}/m-r1-deal-brief-first.png` });
  await m.locator('.brief-card button', { hasText: '확인' }).click();
  await m.waitForTimeout(450);
  const after = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="무역 제안"]');
    if (!ov) return null;
    const btns = [...ov.querySelectorAll('.sheet-cta .btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim());
    const txt = ov.textContent.replace(/\s+/g, ' ').trim();
    return {
      title: ov.querySelector('.deal-title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      persona: ov.querySelector('.persona-line .pl-text')?.textContent?.trim() ?? '',
      terms: [...ov.querySelectorAll('.deal-terms > div')].map((d) => d.textContent.replace(/\s+/g, ' ').trim()),
      btns,
      txt,
      svgs: ov.querySelectorAll('svg.ri').length,
      raw: /[💰🌾⚡🔬]/u.test(txt),
      dealNote: !!ov.querySelector('.deal-note'),
    };
  });
  check('R1 협상 상태 — [확인] 뒤에 무역 제안 모달', !!after, after ? after.title : '없음');
  check('무역 제안 모달 — [상대국 무역 제안] 제목', !!after && /독일 무역 제안/.test(after.title), after?.title ?? '');
  check('무역 제안 모달 — AI 한 마디 말풍선', !!after && after.persona.length > 4, after?.persona?.slice(0, 30) ?? '');
  check('무역 제안 모달 — [상대가 주는 것 ↔ 내가 주는 것]', !!after && after.terms.length === 2 && /주는 것/.test(after.terms[0]) && /내가 주는 것/.test(after.terms[1]), JSON.stringify(after?.terms));
  check('무역 제안 모달 — [거절 / 역제안 / 수락]', !!after && ['거절', '역제안', '수락'].every((t) => after.btns.includes(t)), JSON.stringify(after?.btns));
  check('무역 제안 모달 — 영문·장황 설명 없음', !!after && !/INSTANT|Instant|응답 무료|수락 즉시 교환|자원을 교환하자는/.test(after.txt), '');
  check('무역 제안 모달 — 자원 아이콘 SVG 통일(날 이모지 0)', !!after && after.svgs >= 4 && !after.raw && !after.dealNote, after ? `svg ${after.svgs}` : '');
  await m.screenshot({ path: `${OUT}/m-deal-offer.png` });
  await m.locator('.overlay[aria-label="무역 제안"] .btn-quiet', { hasText: '거절' }).click();
  await m.waitForTimeout(350);
  check('무역 제안 모달 — 거절하면 닫힘', (await m.locator('.overlay[aria-label="무역 제안"]').count()) === 0);
}

/* 3) AI 역제안 모달 — 코멘트 1줄 + 자원 토큰 SVG */
{
  await loadState(m, 'state-deal-counter', { clean: false });
  await m.waitForSelector('.overlay[aria-label="역제안"]', { timeout: 6000 }).catch(() => {});
  const counter = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="역제안"]');
    if (!ov) return null;
    const txt = ov.textContent.replace(/\s+/g, ' ').trim();
    const note = ov.querySelector('.deal-note');
    return {
      title: ov.querySelector('.deal-title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      note: note?.textContent?.trim() ?? '',
      noteIcon: note?.querySelector('svg.ri[data-icon="energy"]') != null,
      btns: [...ov.querySelectorAll('.sheet-cta .btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      raw: /[💰🌾⚡🔬]/u.test(txt),
      txt,
    };
  });
  check('역제안 모달 — [중국 역제안] 제목', !!counter && /중국 역제안/.test(counter.title), counter?.title ?? '');
  check('역제안 모달 — 코멘트 1줄 "1개 더 얹어 주시면 수락하겠습니다."', !!counter && /1개 더 얹어 주시면 수락하겠습니다\./.test(counter.note), counter?.note ?? '');
  check('역제안 모달 — 코멘트 속 ⚡도 SVG 기술 아이콘', !!counter && counter.noteIcon && !counter.raw, counter ? `rawEmoji=${counter.raw}` : '');
  check('역제안 모달 — 거절·수락 버튼', !!counter && counter.btns.includes('거절') && counter.btns.includes('수락'), JSON.stringify(counter?.btns));
  await m.screenshot({ path: `${OUT}/m-deal-counter.png` });
  await m.locator('.overlay .btn-quiet', { hasText: '거절' }).first().click();
  await m.waitForTimeout(300);
}

/* 4) 동맹국 팝업 [배신] → 배신 확인 패널 · 비동맹 팝업 [동맹] → 동맹 제안 확인 · 도크 외교 */
{
  await loadState(m, 'state-allies');
  const dockAlly = await m.evaluate(() => document.querySelector('.v10-dock .act-ally .bact-tx em')?.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  check('동맹국 상태 — 도크 외교 부제 "1/2 · 배신"', /1\/2/.test(dockAlly) && /배신/.test(dockAlly), dockAlly);
  await m.screenshot({ path: `${OUT}/m-board-allies.png` });

  // 동맹국(독일) 팝업 → [배신]
  await m.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await m.waitForTimeout(350);
  const popAlly = await m.evaluate(() => {
    const el = document.querySelector('.map-pop');
    if (!el) return null;
    return {
      head: el.querySelector('.mp-head')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      btns: [...el.querySelectorAll('.mp-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      betrayCls: el.querySelector('.mp-btn.is-betray')?.className ?? '',
      allyBtn: !!el.querySelector('.mp-btn.is-ally'),
    };
  });
  check('동맹국 팝업 — [동맹] 대신 [배신] 버튼', !!popAlly && popAlly.btns.includes('배신') && !popAlly.btns.includes('동맹') && /is-betray/.test(popAlly.betrayCls) && !popAlly.allyBtn, JSON.stringify(popAlly?.btns));
  check('동맹국 팝업 — 무역·배신·원조·정보 4버튼', !!popAlly && JSON.stringify(popAlly.btns) === JSON.stringify(['무역', '배신', '원조', '정보']), JSON.stringify(popAlly?.btns));
  await m.screenshot({ path: `${OUT}/m-popup-ally-betray.png` });
  await m.locator('.map-pop .mp-btn.is-betray').click();
  await m.waitForTimeout(450);
  const betrayPanel = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    const f = ov?.querySelector('.ally-focus.is-betray');
    return {
      open: !!ov,
      focus: !!f,
      title: f?.querySelector('.af-title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      text: f?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      btns: [...(f?.querySelectorAll('.btn') ?? [])].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
  check('동맹국 팝업 [배신] — 바로 그 나라 배신 확인 패널', !!betrayPanel.open && betrayPanel.focus && /독일 배신\?/.test(betrayPanel.title), betrayPanel.title);
  check('배신 확인 — 탈취·재동맹 금지·[취소 / 배신 · 1턴]', /재동맹 금지/.test(betrayPanel.text) && betrayPanel.btns.includes('취소') && betrayPanel.btns.some((t) => /배신 · 1턴/.test(t)), JSON.stringify(betrayPanel.btns));
  await m.screenshot({ path: `${OUT}/m-alliance-betray.png` });
  await m.locator('.ally-focus .btn-quiet', { hasText: '취소' }).click();
  await m.waitForTimeout(250);
  check('배신 확인 — 취소하면 패널 닫힘', (await m.locator('.ally-focus').count()) === 0);
  await m.keyboard.press('Escape');
  await m.waitForTimeout(300);

  // 비동맹(중국) 팝업 → [동맹] → 동맹 제안 확인 패널
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(350);
  const popNon = await m.evaluate(() => {
    const el = document.querySelector('.map-pop');
    if (!el) return null;
    return {
      btns: [...el.querySelectorAll('.mp-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      allyCls: el.querySelector('.mp-btn.is-ally')?.className ?? '',
      betrayBtn: !!el.querySelector('.mp-btn.is-betray'),
    };
  });
  check('비동맹 팝업 — [동맹] 버튼(배신 없음)', !!popNon && popNon.btns.includes('동맹') && !popNon.btns.includes('배신') && /is-ally/.test(popNon.allyCls) && !popNon.betrayBtn, JSON.stringify(popNon?.btns));
  await m.screenshot({ path: `${OUT}/m-popup-ally-offer.png` });
  await m.locator('.map-pop .mp-btn.is-ally').click();
  await m.waitForTimeout(450);
  const offerPanel = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    const f = ov?.querySelector('.ally-focus.is-offer');
    return {
      open: !!ov,
      focus: !!f,
      title: f?.querySelector('.af-title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      btns: [...(f?.querySelectorAll('.btn') ?? [])].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
  check('비동맹 팝업 [동맹] — 바로 그 나라 동맹 제안 확인 패널', !!offerPanel.open && offerPanel.focus && /중국과 동맹 제안/.test(offerPanel.title), offerPanel.title);
  check('동맹 제안 확인 — 재동맹 금지 조건 반영(중국 R8부터)', offerPanel.btns.includes('취소') && offerPanel.btns.some((t) => /R8부터 가능/.test(t)), JSON.stringify(offerPanel.btns));
  await m.screenshot({ path: `${OUT}/m-alliance-offer.png` });
  await m.locator('.overlay .icon-btn[aria-label="닫기"]').click();
  await m.waitForTimeout(300);

  // 조건이 맞는 비동맹(사우디) — 바로 [동맹 제안 · 1턴]
  await m.locator('.mnode[aria-label*="사우디"] .mn-card').click();
  await m.waitForTimeout(350);
  const popSa = await m.evaluate(() => [...document.querySelectorAll('.map-pop .mp-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
  check('사우디 팝업 — [동맹] 버튼', JSON.stringify(popSa) === JSON.stringify(['무역', '동맹', '원조', '정보']), JSON.stringify(popSa));
  await m.locator('.map-pop .mp-btn.is-ally').click();
  await m.waitForTimeout(450);
  const saPanel = await m.evaluate(() => {
    const f = document.querySelector('.overlay[aria-label="외교"] .ally-focus.is-offer');
    const btn = f?.querySelector('.sheet-cta .btn-primary, .row .btn-primary');
    return { title: f?.querySelector('.af-title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '', btn: btn?.textContent?.replace(/\s+/g, ' ').trim() ?? '', disabled: btn?.disabled ?? null };
  });
  check('동맹 제안 확인 — 조건 맞으면 [동맹 제안 · 1턴] 활성', /^사우디와 동맹 제안$/.test(saPanel.title) && saPanel.btn === '동맹 제안 · 1턴' && saPanel.disabled === false, JSON.stringify(saPanel));
  await m.screenshot({ path: `${OUT}/m-alliance-offer-sa.png` });
  await m.locator('.overlay .icon-btn[aria-label="닫기"]').click();
  await m.waitForTimeout(300);

  // 도크 외교 — 전체 목록(동맹·배신 모두)
  await m.locator('.v10-dock .act-ally').click();
  await m.waitForTimeout(400);
  const allSheet = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    const txt = ov?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      open: !!ov,
      focus: !!ov?.querySelector('.ally-focus'),
      title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '',
      hasBetray: [...(ov?.querySelectorAll('.ally-card .btn-danger') ?? [])].some((b) => /배신/.test(b.textContent)),
      hasOffer: [...(ov?.querySelectorAll('.target-card .btn') ?? [])].some((b) => /동맹 제안/.test(b.textContent)),
      slice: txt.slice(0, 120),
    };
  });
  check('도크 외교 — 전체 목록(동맹 제안 + 기존 동맹 배신)', !!allSheet.open && !allSheet.focus && /외교 · 동맹 · 배신/.test(allSheet.title) && allSheet.hasBetray && allSheet.hasOffer, allSheet.title);
  await m.screenshot({ path: `${OUT}/m-alliance-from-dock.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(300);
}

/* 5) 지도 팝업 직접 연결 — 무역(그 나라 국가무역)·원조(그 나라, 불가 사유 포함)·정보(그 나라 전황) */
{
  await loadState(m, 'state-allies');
  // 무역
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-trade').click();
  await m.waitForTimeout(450);
  const trade = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="무역"]');
    return {
      open: !!ov,
      tab: ov?.querySelector('.tabs button.is-on')?.textContent?.trim() ?? '',
      target: ov?.querySelector('.rival.is-on b')?.textContent?.trim() ?? '',
      manual: !!ov?.querySelector('.trade-board'),
    };
  });
  check('팝업 [무역] — 바로 그 나라(중국) 국가무역 화면', trade.open && trade.tab === '국가무역' && trade.target === '중국' && trade.manual, JSON.stringify(trade));
  await m.screenshot({ path: `${OUT}/m-popup-trade-target.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(300);

  // 원조 — 비동맹(중국)은 그 나라로 열고 불가 사유 표시
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-aid').click();
  await m.waitForTimeout(450);
  const aid = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="원조"]');
    const txt = ov?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      open: !!ov,
      target: ov?.querySelector('.rival.is-on b')?.textContent?.trim() ?? '',
      warn: ov?.querySelector('.hint-line.is-warn')?.textContent?.trim() ?? '',
      execDisabled: ov?.querySelector('.sheet-cta .btn-primary')?.disabled ?? null,
      txt: txt.slice(0, 60),
    };
  });
  check('팝업 [원조] — 그 나라로 원조 화면(불가 사유 표시)', aid.open && aid.target === '중국' && /동맹국이 아닙니다/.test(aid.warn) && aid.execDisabled === true, `${aid.target} / ${aid.warn.slice(0, 40)}`);
  await m.locator('.hint-line.is-warn').first().scrollIntoViewIfNeeded().catch(() => {});
  await m.waitForTimeout(200);
  await m.screenshot({ path: `${OUT}/m-popup-aid-blocked.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(300);

  // 정보 — 그 나라 CountrySheet
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-info').click();
  await m.waitForTimeout(450);
  const info = await m.evaluate(() => {
    const ov = document.querySelector('.overlay');
    const txt = ov?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return { label: ov?.getAttribute('aria-label') ?? '', head: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '', raw: /[💰🌾⚡🔬]/u.test(txt), svgs: ov?.querySelectorAll('svg.ri').length ?? 0 };
  });
  check('팝업 [정보] — 그 나라 전황 시트', /중국 전황/.test(info.label) && /중국/.test(info.head), `${info.label} / ${info.head}`);
  check('나라 전황 — 자원 표시 모두 SVG(날 이모지 0)', !info.raw && info.svgs >= 4, `svg ${info.svgs}`);
  await m.screenshot({ path: `${OUT}/m-popup-info-sheet.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 6) Lv.1~5 건물 — 지도 Lv.1~4 + 발전 시트 Lv.4→5 */
{
  await loadState(m, 'state-levels');
  const blds = await m.evaluate(() =>
    [...document.querySelectorAll('.building')].map((b) => {
      const label = b.getAttribute('aria-label') ?? '';
      const img = b.querySelector('img');
      return { label: label.split(' ')[0], src: img?.getAttribute('src') ?? '', loaded: !!img && img.complete && img.naturalWidth > 0 };
    }),
  );
  const srcOf = (name) => blds.find((b) => b.label.includes(name))?.src ?? '';
  check('건물 Lv.1~4 — 지도에 단계별 다른 이미지', /kr-4\.webp/.test(srcOf('대한민국')) && /de-1\.webp/.test(srcOf('독일')) && /cn-2\.webp/.test(srcOf('중국')) && /sa-3\.webp/.test(srcOf('사우디')), JSON.stringify(blds.map((b) => `${b.label}:${b.src.split('/').pop()}`)));
  check('건물 4장 — 모두 정상 로드', blds.length === 4 && blds.every((b) => b.loaded), JSON.stringify(blds.map((b) => b.loaded)));
  await m.screenshot({ path: `${OUT}/m-buildings-lv1-4.png` });
  await m.locator('.v10-dock .act-dev').click();
  await m.waitForTimeout(450);
  const dev = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="국가 발전"]');
    const imgs = [...(ov?.querySelectorAll('.dev-grow img') ?? [])].map((i) => ({ src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0 }));
    return { imgs, labels: [...(ov?.querySelectorAll('.dev-grow span') ?? [])].map((s) => s.textContent.trim()) };
  });
  check('발전 시트 — 지금 Lv.4(kr-4) → 다음 Lv.5(kr-5) 건물 변화', dev.imgs.length === 2 && /kr-4\.webp/.test(dev.imgs[0].src) && /kr-5\.webp/.test(dev.imgs[1].src) && dev.imgs.every((i) => i.loaded), JSON.stringify(dev.imgs.map((i) => i.src)));
  await m.screenshot({ path: `${OUT}/m-dev-lv4-to-5.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 7) 자원 아이콘 4종 통일 — 세계 정세 배너/모달 · 속보 · 홈 규칙 · AI 계약 입찰 */
{
  await loadState(m, 'state-r5');
  const banner = await m.evaluate(() => {
    const el = document.querySelector('.v101-bid.is-event');
    if (!el) return null;
    return { txt: el.textContent.replace(/\s+/g, ' ').trim(), svgs: [...el.querySelectorAll('svg.ri')].map((s) => s.getAttribute('data-icon')), raw: /[💰🌾⚡🔬]/u.test(el.textContent) };
  });
  check('R5 세계 정세 배너 — 💰가 SVG 아이콘으로', !!banner && /세계 호황/.test(banner.txt) && banner.svgs.includes('money') && !banner.raw, JSON.stringify(banner?.svgs));
  await m.locator('.v101-bid.is-event').click();
  await m.waitForTimeout(400);
  const evm = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="세계 정세"]');
    const txt = ov?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return { open: !!ov, txt, raw: /[💰🌾⚡🔬]/u.test(txt), money: !!ov?.querySelector('svg.ri[data-icon="money"]') };
  });
  check('세계 정세 상세 — 자원 표시 SVG 통일', evm.open && /무역 성사 시 양국/.test(evm.txt) && evm.money && !evm.raw, evm.txt.slice(0, 60));
  await m.screenshot({ path: `${OUT}/m-event-modal-icons.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  await m.locator('.bd-news').click();
  await m.waitForTimeout(400);
  const news = await m.evaluate(() => {
    const list = document.querySelector('.news-list');
    const txt = list?.textContent ?? '';
    return { rows: list?.querySelectorAll('.news-row').length ?? 0, raw: /[💰🌾⚡🔬]/u.test(txt), icons: [...(list?.querySelectorAll('svg.ri') ?? [])].map((s) => s.getAttribute('data-icon')) };
  });
  check('속보 목록 — 자원 표시 SVG 통일(날 이모지 0)', news.rows >= 2 && !news.raw && news.icons.length >= 2, `rows ${news.rows} · icons ${JSON.stringify([...new Set(news.icons)])}`);
  await m.screenshot({ path: `${OUT}/m-news-icons.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  // 홈 규칙 모달
  await m.evaluate(() => localStorage.clear());
  await m.reload({ waitUntil: 'networkidle' });
  await m.waitForSelector('.home-cta', { timeout: 30000 });
  await m.locator('.home-foot button', { hasText: '규칙' }).click();
  await m.waitForTimeout(400);
  const rules = await m.evaluate(() => {
    const modal = document.querySelector('.overlay[aria-label="게임 규칙"] .rules-list');
    const txt = modal?.textContent ?? '';
    return { raw: /[💰🌾⚡🔬]/u.test(txt), svgs: [...(modal?.querySelectorAll('svg.ri') ?? [])].map((s) => s.getAttribute('data-icon')) };
  });
  check('홈 게임 규칙 — 자원 표시 SVG 통일(4종)', !rules.raw && ['money', 'food', 'energy', 'tech'].every((k) => rules.svgs.includes(k)), JSON.stringify([...new Set(rules.svgs)]));
  await m.screenshot({ path: `${OUT}/m-help-icons.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  // 첨단 AI 프로젝트 입찰 — 🔬→기술 톱니
  await loadState(m, 'state-bid-ai');
  const bidBanner = await m.evaluate(() => {
    const el = document.querySelector('.v101-bid.is-open');
    if (!el) return null;
    return { txt: el.textContent.replace(/\s+/g, ' ').trim(), tech: !!el.querySelector('svg.ri[data-icon="tech"]'), raw: /[💰🌾⚡🔬]/u.test(el.textContent) };
  });
  check('R3 첨단 AI 프로젝트 배너 — 기술 톱니 SVG', !!bidBanner && /첨단 AI 프로젝트/.test(bidBanner.txt) && bidBanner.tech && !bidBanner.raw, bidBanner?.txt.slice(0, 50) ?? '');
  await m.locator('.v101-bid.is-open').click();
  await m.waitForTimeout(450);
  const bidSheet = await m.evaluate(() => {
    const ov = document.querySelector('.overlay');
    const icon = ov?.querySelector('.sheet-head svg.ri');
    return { open: !!ov, icon: icon?.getAttribute('data-icon') ?? '', w: Math.round(icon?.getBoundingClientRect().width ?? 0), raw: /[💰🌾⚡🔬]/u.test(ov?.textContent ?? '') };
  });
  check('입찰 창 상단 — 같은 기술 톱니 SVG(34px)', bidSheet.open && bidSheet.icon === 'tech' && bidSheet.w >= 30 && !bidSheet.raw, JSON.stringify(bidSheet));
  await m.screenshot({ path: `${OUT}/m-bid-ai-sheet.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* ═════════════ PC 1280×800 ═════════════ */
const pc = await mk(1280, 800);
{
  await pc.screenshot({ path: `${OUT}/pc-home.png` });

  // R1 브리핑
  await loadState(pc, 'state-r1', { clean: false });
  await pc.waitForSelector('.brief-card', { timeout: 5000 }).catch(() => {});
  check('PC R1 — 세계 정세 브리핑 먼저', (await pc.locator('.brief-card').count()) > 0);
  await pc.screenshot({ path: `${OUT}/pc-r1-brief.png` });
  await pc.locator('.brief-card button', { hasText: '확인' }).click();
  await pc.waitForTimeout(400);
  const pcClip = await bodyClip(pc);
  check('PC R1 — 가로 넘침 없음', pcClip.x <= 0, JSON.stringify(pcClip));
  await pc.screenshot({ path: `${OUT}/pc-board-r1.png` });

  // 심플 역제안 모달
  await loadState(pc, 'state-deal-counter', { clean: false });
  await pc.waitForSelector('.overlay[aria-label="역제안"]', { timeout: 6000 }).catch(() => {});
  check('PC 역제안 모달 — 표시', (await pc.locator('.overlay[aria-label="역제안"]').count()) > 0);
  await pc.screenshot({ path: `${OUT}/pc-deal-counter.png` });
  await pc.locator('.overlay .btn-quiet', { hasText: '거절' }).first().click();
  await pc.waitForTimeout(300);

  // 동맹국 팝업 [배신] · 확인 패널 · 도크 외교
  await loadState(pc, 'state-allies');
  await pc.screenshot({ path: `${OUT}/pc-board-allies.png` });
  await pc.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await pc.waitForTimeout(350);
  const pcPop = await pc.evaluate(() => [...document.querySelectorAll('.map-pop .mp-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
  check('PC 동맹국 팝업 — [무역, 배신, 원조, 정보]', JSON.stringify(pcPop) === JSON.stringify(['무역', '배신', '원조', '정보']), JSON.stringify(pcPop));
  await pc.screenshot({ path: `${OUT}/pc-popup-betray.png` });
  await pc.locator('.map-pop .mp-btn.is-betray').click();
  await pc.waitForTimeout(450);
  check('PC 배신 확인 패널', (await pc.locator('.ally-focus.is-betray').count()) > 0);
  await pc.screenshot({ path: `${OUT}/pc-alliance-betray.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(300);

  // 건물 Lv.1~4 + 발전 시트 Lv.4→5
  await loadState(pc, 'state-levels');
  await pc.screenshot({ path: `${OUT}/pc-buildings-lv1-4.png` });
  await pc.locator('.v10-dock .act-dev').click();
  await pc.waitForTimeout(450);
  await pc.screenshot({ path: `${OUT}/pc-dev-lv4-to-5.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);

  // 자원 아이콘
  await loadState(pc, 'state-r5');
  await pc.locator('.v101-bid.is-event').click();
  await pc.waitForTimeout(400);
  await pc.screenshot({ path: `${OUT}/pc-event-modal-icons.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);
}

check('콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} 통과${failed ? ` · ${failed} 실패` : ''}${IS_LIVE ? ' · LIVE' : ' · LOCAL'}`);
process.exit(failed ? 1 : 0);
