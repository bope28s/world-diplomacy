/**
 * v10.3 검증 — 지도 나라 클릭 = 그 나라 1:1 전용 메뉴(무역·동맹/배신·원조)
 *   + 비동맹 [원조] 비활성 + 도크 발전 비활성/부제 + 외교 부제 [동맹 n/2]
 *   + 8개국 소개 문구 + 한국 Lv.1~5 새 건물.
 *
 *   로컬: CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib \
 *         TMPDIR=/workspace/tmp-browser node scripts/v103-verify.mjs
 *   라이브: WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v103-live node scripts/v103-verify.mjs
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
const IS_LIVE = !!process.env.WD_URL;
const OUT = process.env.OUT ?? (IS_LIVE ? 'screens/v103-live' : 'screens/v103-local');
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v103-states/${name}.json`, 'utf8'));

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
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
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

const loadState = async (p, name) => {
  const st = ST(name);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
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
  await p.waitForTimeout(400);
  await tidy(p);
  return st;
};

const bodyClip = (p) =>
  p.evaluate(() => ({ x: document.documentElement.scrollWidth - window.innerWidth, y: document.documentElement.scrollHeight - window.innerHeight }));

const m = await mk(360, 700);

/* 1) 도크 — 발전 자원 부족(어두운 비활성·[자원 부족]) · 외교 [동맹 0/2] */
{
  await loadState(m, 'state-dock-poor');
  const dock = await m.evaluate(() => {
    const btns = [...document.querySelectorAll('.v10-dock .v10-act')];
    const info = (b) => {
      const em = b.querySelector('.bact-tx em');
      return {
        label: b.querySelector('.bact-tx b')?.textContent?.trim() ?? '',
        sub: em?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        clip: em ? em.scrollWidth - em.clientWidth : 0,
        cls: b.className,
        bg: getComputedStyle(b).backgroundImage,
      };
    };
    return {
      labels: btns.map((b) => info(b).label),
      subs: btns.map((b) => info(b).sub),
      clips: btns.map((b) => info(b).clip),
      dev: info(btns[0]),
      ally: info(btns[2]),
      turnDisabled: btns[4].disabled,
    };
  });
  check('도크 6버튼 — 발전·무역·외교·원조·턴 넘김·정보', JSON.stringify(dock.labels) === JSON.stringify(['발전', '무역', '외교', '원조', '턴 넘김', '정보']), JSON.stringify(dock.labels));
  check('발전 부제 — [자원 부족](짧게, ... 잘림 없음)', dock.dev.sub === '자원 부족', dock.dev.sub);
  check('발전 버튼 — 자원 부족이면 밝은 파랑(primary) 아님 · is-off', /is-off/.test(dock.dev.cls) && !/is-primary/.test(dock.dev.cls), dock.dev.cls);
  check('발전 버튼 — 어두운 톤(파랑 그라데이션 제거)', !/47,\s*120,\s*255|2f78ff/i.test(dock.dev.bg), dock.dev.bg);
  check('외교 부제 — [동맹 0/2](0일 때도 자연스럽게)', dock.ally.sub === '동맹 0/2', dock.ally.sub);
  check('도크 부제 6개 모두 ... 잘림 없음', dock.clips.every((v) => v <= 0), JSON.stringify(dock.clips));
  check('도크 — 가로 넘침 없음', (await bodyClip(m)).x <= 0);
  await m.screenshot({ path: `${OUT}/m-dock-poor.png` });
  // 발전 버튼을 눌러 부족 내역을 볼 수 있는지(비활성처럼 보여도 열린다)
  await m.locator('.v10-dock .act-dev').click();
  await m.waitForTimeout(400);
  const devSheet = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="국가 발전"]');
    const cost = ov?.querySelector('.dev-cost');
    return { open: !!ov, cost: cost?.textContent?.replace(/\s+/g, ' ').trim() ?? '', bad: !!ov?.querySelector('.dev-cost em.bad') };
  });
  check('발전 버튼 — 눌러서 부족 내역 확인 가능(시트 열림)', devSheet.open && devSheet.bad && /비용/.test(devSheet.cost), devSheet.cost.slice(0, 40));
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 1b) v10.4 자원 칸 [부족] 배지 — 실제 유지비 부족칸은 빨간 알약, 주의칸은 노란 글자 */
{
  await loadState(m, 'state-res-shortage');
  const res = await m.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const cells = [...document.querySelectorAll('.v10-res .brs')];
    return {
      cells: cells.map((c) => {
        const badge = c.querySelector('.upw');
        const num = c.querySelector('.brs-top b');
        const cs = badge ? getComputedStyle(badge) : null;
        return {
          aria: c.getAttribute('aria-label') ?? '',
          short: /is-short/.test(c.className),
          text: badge?.textContent?.trim() ?? '',
          badge: rect(badge),
          num: rect(num),
          cell: rect(c),
          bg: cs?.backgroundImage ?? '',
          color: cs?.color ?? '',
          radius: cs?.borderRadius ?? '',
          pos: cs?.position ?? '',
          font: cs ? parseFloat(cs.fontSize) : 0,
        };
      }),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  const shortCells = res.cells.filter((c) => c.short);
  check('v10.4 배지 — 부족 칸 2곳(자금·식량)', shortCells.length === 2, JSON.stringify(shortCells.map((c) => c.aria.slice(0, 4))));
  check('v10.4 배지 — 부족 칸에 [부족]·주의 칸에 [주의]', res.cells.filter((c) => c.text === '부족').length === 2 && res.cells.filter((c) => c.text === '주의').length === 2, JSON.stringify(res.cells.map((c) => c.text)));
  const bad = res.cells.filter((c) => c.text === '부족');
  check(
    'v10.4 배지 — 빨간 톤(채운 알약)·흰 글자·오른쪽 위 절대 위치',
    bad.every((c) => /linear-gradient/.test(c.bg) && /rgb\(255, 255, 255\)/.test(c.color) && c.pos === 'absolute' && parseFloat(c.radius) >= 3),
    bad.map((c) => `${c.bg.slice(0, 24)}/${c.color}/${c.radius}`).join(' | '),
  );
  check('v10.4 배지 — 글자 11px 이상(눈에 보이는 크기)', bad.every((c) => c.font >= 11), bad.map((c) => c.font).join(','));
  check(
    'v10.4 배지 — 칸 오른쪽 위 모서리(칸 밖으로 안 나감)',
    bad.every((c) => c.badge.x >= c.cell.x && c.badge.x + c.badge.w <= c.cell.x + c.cell.w + 1 && c.badge.y >= c.cell.y - 1 && c.badge.y <= c.cell.y + 6),
    bad.map((c) => JSON.stringify(c.badge)).join(' | '),
  );
  check(
    'v10.4 배지 — 보유 숫자(b)를 가리지 않음',
    bad.every((c) => {
      const ox = Math.min(c.badge.x + c.badge.w, c.num.x + c.num.w) - Math.max(c.badge.x, c.num.x);
      const oy = Math.min(c.badge.y + c.badge.h, c.num.y + c.num.h) - Math.max(c.badge.y, c.num.y);
      return !(ox > 1 && oy > 1);
    }),
    bad.map((c) => `badge ${JSON.stringify(c.badge)} num ${JSON.stringify(c.num)}`).join(' | '),
  );
  check('v10.4 배지 — [주의]와 같은 오른쪽 위에 나란히', (() => {
    const warn = res.cells.find((c) => c.text === '주의');
    const rel = (c) => ({ x: c.badge.x - c.cell.x, y: c.badge.y - c.cell.y });
    return !!warn && bad.every((c) => Math.abs(rel(c).x - rel(warn).x) <= 8 && Math.abs(rel(c).y - rel(warn).y) <= 4);
  })());
  check('v10.4 배지 — 가로 넘침 없음', res.overflowX <= 0, String(res.overflowX));
  await m.screenshot({ path: `${OUT}/m-res-shortage.png` });
  // 자원 상세 시트도 그대로 열린다(배지를 눌러 확인하는 흐름)
  await m.locator('.v10-res .brs.is-short').first().click();
  await m.waitForTimeout(350);
  check('v10.4 배지 — 부족 칸을 누르면 자원 상세가 열린다', (await m.locator('.overlay').count()) > 0);
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 2) 지도 팝업 — 비동맹(중국) [원조] 비활성 + [동맹 필요] */
{
  await loadState(m, 'state-allies');
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(350);
  const pop = await m.evaluate(() => {
    const el = document.querySelector('.map-pop');
    if (!el) return null;
    const aid = el.querySelector('.mp-btn.is-aid');
    return {
      head: el.querySelector('.mp-head')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      btns: [...el.querySelectorAll('.mp-btn')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      aidDisabled: aid?.disabled ?? null,
      aidNote: aid?.querySelector('.mp-note')?.textContent?.trim() ?? '',
      aidAria: aid?.getAttribute('aria-label') ?? '',
      opacity: aid ? getComputedStyle(aid).opacity : '',
    };
  });
  check('비동맹 팝업 — [무역 · 동맹 · 원조 · 정보]', !!pop && JSON.stringify(pop.btns) === JSON.stringify(['무역', '동맹', '원조동맹 필요', '정보']), JSON.stringify(pop?.btns));
  check('비동맹 팝업 — [원조] disabled', pop?.aidDisabled === true);
  check('비동맹 팝업 — [동맹 필요] 힌트', pop?.aidNote === '동맹 필요' && /동맹이 필요합니다/.test(pop?.aidAria ?? ''), `${pop?.aidNote} / ${pop?.aidAria}`);
  await m.screenshot({ path: `${OUT}/m-popup-aid-disabled.png` });
  await m.locator('.map-pop .mp-btn.is-aid').click({ force: true }).catch(() => {});
  await m.waitForTimeout(300);
  check('비동맹 팝업 — 비활성 [원조]는 눌러도 시트가 열리지 않음', (await m.locator('.overlay').count()) === 0);
  await m.keyboard.press('Escape');
  await m.waitForTimeout(200);
}

/* 3) 지도 → 무역: [중국과 무역] 1:1 전용 */
{
  await loadState(m, 'state-allies');
  await m.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-trade').click();
  await m.waitForTimeout(450);
  const t = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="무역"]');
    const txt = ov?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      open: !!ov,
      title: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      sub: ov?.querySelector('.sheet-head p')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      tabs: !!ov?.querySelector('.tabs'),
      rival: !!ov?.querySelector('.rival-row'),
      recCards: ov?.querySelectorAll('.rec-card').length ?? -1,
      board: !!ov?.querySelector('.trade-board'),
      btn: ov?.querySelector('.sheet-cta .btn-primary')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      disabled: ov?.querySelector('.sheet-cta .btn-primary')?.disabled ?? null,
      persona: !!ov?.querySelector('.persona-line'),
      txt: txt.slice(0, 80),
    };
  });
  check('지도→무역 — 제목 [중국과 무역]', t.open && t.title === '중국과 무역', t.title);
  check('지도→무역 — 탭(국가무역·국제시장) 숨김', !t.tabs);
  check('지도→무역 — 상대 선택 칩 숨김', !t.rival);
  check('지도→무역 — 그 나라 추천 거래만', t.recCards <= 1, String(t.recCards));
  check('지도→무역 — 내가 주는 것 ↔ 내가 받는 것 보드 + [무역 제안 · 1턴]', t.board && t.btn === '무역 제안 · 1턴' && t.persona, `${t.btn} / persona ${t.persona}`);
  await m.screenshot({ path: `${OUT}/m-trade-locked.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 4) 지도 → 동맹: [사우디와 동맹] 1:1 전용 */
{
  await loadState(m, 'state-allies');
  await m.locator('.mnode[aria-label*="사우디"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-ally').click();
  await m.waitForTimeout(450);
  const a = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    return {
      open: !!ov,
      title: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      focus: ov?.querySelector('.ally-focus.is-offer')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      slots: !!ov?.querySelector('.ally-slots'),
      targets: !!ov?.querySelector('.target-list'),
      persona: !!ov?.querySelector('.persona-line'),
      btn: ov?.querySelector('.ally-focus .btn-primary')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    };
  });
  check('지도→동맹 — 제목 [사우디와 동맹]', a.open && a.title === '사우디와 동맹', a.title);
  check('지도→동맹 — 동맹 제안 카드만(동맹 자리·타국 목록 숨김)', a.focus.length > 10 && !a.slots && !a.targets, `focus ${a.focus.slice(0, 30)}`);
  check('지도→동맹 — AI 한 마디 + [동맹 제안 · 1턴]', a.persona && a.btn === '동맹 제안 · 1턴', a.btn);
  await m.screenshot({ path: `${OUT}/m-alliance-offer-locked.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 5) 지도 → 배신: [독일 배신] 1:1 전용 */
{
  await loadState(m, 'state-allies');
  await m.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await m.waitForTimeout(300);
  await m.locator('.map-pop .mp-btn.is-betray').click();
  await m.waitForTimeout(450);
  const b = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    return {
      open: !!ov,
      title: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      focus: ov?.querySelector('.ally-focus.is-betray')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      slots: !!ov?.querySelector('.ally-slots'),
      targets: !!ov?.querySelector('.target-list'),
      btns: [...(ov?.querySelectorAll('.ally-focus .btn') ?? [])].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
  check('지도→배신 — 제목 [독일 배신]', b.open && b.title === '독일 배신', b.title);
  check('지도→배신 — 배신 확인 카드만(동맹 자리·타국 목록 숨김)', !!b.focus && !b.slots && !b.targets && /탈취/.test(b.focus), b.focus.slice(0, 40));
  check('지도→배신 — [취소 / 배신 · 1턴]', b.btns.includes('취소') && b.btns.some((x) => /배신 · 1턴/.test(x)), JSON.stringify(b.btns));
  await m.screenshot({ path: `${OUT}/m-alliance-betray-locked.png` });
  // 취소하면 1:1 시트가 닫힌다(전체 목록으로 돌아가지 않는다)
  await m.locator('.ally-focus .btn-quiet', { hasText: '취소' }).click();
  await m.waitForTimeout(300);
  check('지도→배신 — [취소]는 시트 닫기', (await m.locator('.overlay[aria-label="외교"]').count()) === 0);
}

/* 6) 지도 → 원조: [독일에게 원조] 1:1 전용(동맹국) */
{
  await loadState(m, 'state-allies');
  await m.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await m.waitForTimeout(300);
  const aidBtn = await m.evaluate(() => {
    const aid = document.querySelector('.map-pop .mp-btn.is-aid');
    return { disabled: aid?.disabled ?? null, note: aid?.querySelector('.mp-note')?.textContent ?? '' };
  });
  check('동맹국 팝업 — [원조] 활성(힌트 없음)', aidBtn.disabled === false && aidBtn.note === '', JSON.stringify(aidBtn));
  await m.locator('.map-pop .mp-btn.is-aid').click();
  await m.waitForTimeout(450);
  const aid = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="원조"]');
    return {
      open: !!ov,
      title: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      rival: !!ov?.querySelector('.rival-row'),
      seg: !!ov?.querySelector('.aid-seg'),
      counts: !!ov?.querySelector('.aid-counts'),
      board: !!ov?.querySelector('.aid-board'),
      summary: ov?.querySelector('.aid-summary')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      btn: ov?.querySelector('.sheet-cta .btn-primary')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      disabled: ov?.querySelector('.sheet-cta .btn-primary')?.disabled ?? null,
      warn: ov?.querySelector('.hint-line.is-warn')?.textContent?.trim() ?? '',
      persona: ov?.querySelector('.persona-line')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    };
  });
  check('지도→원조 — 제목 [독일에게 원조]', aid.open && aid.title === '독일에게 원조', aid.title);
  check('지도→원조 — 대상 칩·제안/요청 전환 숨김', !aid.rival && !aid.seg && !aid.counts);
  check('지도→원조 — 수량 + 가치/별 미리보기 + AI 한 마디', aid.board && /가치/.test(aid.summary) && aid.persona.length > 4, `${aid.summary.slice(0, 40)} / ${aid.persona.slice(0, 24)}`);
  check('지도→원조 — [원조 제안 · 1턴] 바로 가능(막힘 사유 없음)', aid.btn === '원조 제안 · 1턴' && aid.disabled === false && aid.warn === '', `${aid.btn} / warn=${aid.warn}`);
  await m.screenshot({ path: `${OUT}/m-aid-locked.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 7) 하단 도크 — 전체 메뉴 그대로(무역 탭·상대 칩 / 외교 전체 목록) */
{
  await loadState(m, 'state-allies');
  await m.locator('.v10-dock .act-trade').click();
  await m.waitForTimeout(400);
  const dt = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="무역"]');
    return {
      title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '',
      tabs: [...(ov?.querySelectorAll('.tabs button') ?? [])].map((b) => b.textContent.trim()),
      rival: !!ov?.querySelector('.rival-row'),
      recCards: ov?.querySelectorAll('.rec-card').length ?? -1,
      simple: !!ov?.querySelector('.sd-card'),
    };
  });
  check(
    '도크 무역 — 제목 [무역] · 탭 그대로(잠금 아님)',
    dt.title === '무역' && dt.tabs.join('|') === '국가무역|국제시장' && !/is-locked/.test(dt.title),
    JSON.stringify(dt),
  );
  check('도크 무역 — 추천 거래 전체 · 상대 칩 또는 간편 카드', dt.recCards >= 2 && (dt.rival || dt.simple), `${dt.recCards} / rival ${dt.rival} simple ${dt.simple}`);
  await m.screenshot({ path: `${OUT}/m-dock-trade.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  await m.locator('.v10-dock .act-ally').click();
  await m.waitForTimeout(400);
  const da = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    return {
      title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '',
      slots: !!ov?.querySelector('.ally-slots'),
      targets: ov?.querySelectorAll('.target-card').length ?? -1,
      betray: [...(ov?.querySelectorAll('.ally-slots .btn-danger') ?? [])].some((b) => /배신/.test(b.textContent)),
      focus: !!ov?.querySelector('.ally-focus'),
    };
  });
  check('도크 외교 — 제목 [동맹 · 배신]', da.title === '동맹 · 배신', da.title);
  check('도크 외교 — 동맹 자리·타국 목록 전체 그대로', da.slots && da.targets >= 3 && da.betray && !da.focus, JSON.stringify(da));
  await m.screenshot({ path: `${OUT}/m-dock-alliance.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  await m.locator('.v10-dock .act-aid').click();
  await m.waitForTimeout(400);
  const daid = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="원조"]');
    return { title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '', rival: !!ov?.querySelector('.rival-row'), seg: !!ov?.querySelector('.aid-seg') };
  });
  check('도크 원조 — 제목 [원조] · 대상 칩·모드 전환 그대로', daid.title === '원조' && daid.rival && daid.seg, JSON.stringify(daid));
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* 8) 홈 — 8개국 소개·고유 능력 문구 */
{
  await m.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await m.reload({ waitUntil: 'networkidle' });
  await m.waitForSelector('.home-cta', { timeout: 30000 });
  const home = await m.evaluate(() => {
    const d = document.querySelector('.country-detail');
    const btns = [...document.querySelectorAll('.country-grid.is-pick .country-card')];
    return {
      tagline: d?.querySelector('.cd-head em')?.textContent?.trim() ?? '',
      ability: d?.querySelector('.cd-ability b')?.textContent?.trim() ?? '',
      detail: d?.querySelector('.cd-ability-detail')?.textContent?.trim() ?? '',
      pick: btns.length,
      clip: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check('홈 — 8개국 선택 카드', home.pick === 8, String(home.pick));
  check(
    '홈 — 소개 한 줄·고유 능력·설명이 자연스럽게 보인다',
    home.tagline.length > 6 && home.ability.length > 3 && home.detail.length > 10,
    `${home.tagline} / ${home.ability} / ${home.detail.slice(0, 30)}`,
  );
  {
    const auIcons = await m.evaluate(() => {
      const cards = [...document.querySelectorAll('.country-grid.is-pick .country-card')];
      cards[7].click();
      return null;
    });
    void auIcons;
    await m.waitForTimeout(200);
    const rt = await m.evaluate(() => {
      const d = document.querySelector('.country-detail .cd-ability-detail');
      return {
        svgs: d?.querySelectorAll('svg.ri').length ?? 0,
        raw: /[\u{1F4B0}\u{1F33E}\u{26A1}\u{1F52C}]/u.test(d?.textContent ?? ''),
        txt: d?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40) ?? '',
      };
    });
    check('홈 — 능력 설명의 자원 표시도 SVG 아이콘(날 이모지 0)', rt.svgs >= 4 && !rt.raw, `${rt.svgs} / raw ${rt.raw} / ${rt.txt}`);
    await m.locator('.country-grid.is-pick .country-card').nth(0).click();
    await m.waitForTimeout(150);
  }
  check('홈 — 가로 넘침 없음', home.clip <= 0, String(home.clip));
  await m.screenshot({ path: `${OUT}/m-home-top.png` });
  await m.locator('.country-detail').scrollIntoViewIfNeeded();
  await m.waitForTimeout(250);
  await m.screenshot({ path: `${OUT}/m-home.png` });
  // 다른 나라도 문구가 넘치지 않는지
  const all = [];
  for (let i = 0; i < 8; i += 1) {
    await m.locator('.country-grid.is-pick .country-card').nth(i).click();
    await m.waitForTimeout(150);
    all.push(
      await m.evaluate(() => {
        const d = document.querySelector('.country-detail');
        return {
          tag: d?.querySelector('.cd-head em')?.textContent?.trim() ?? '',
          ab: d?.querySelector('.cd-ability b')?.textContent?.trim() ?? '',
          clip: document.documentElement.scrollWidth - window.innerWidth,
        };
      }),
    );
  }
  check('홈 — 8개국 모두 문구가 넘치지 않음', all.every((x) => x.clip <= 0 && x.tag.length > 6), JSON.stringify(all.map((x) => x.tag)));
  await m.locator('.country-detail').scrollIntoViewIfNeeded();
  await m.waitForTimeout(250);
  await m.screenshot({ path: `${OUT}/m-home-countries.png` });
}

/* 9) 한국 Lv.1~5 건물 — 지도(Lv.2) + 발전 시트(Lv.2→3, Lv.4→5) */
{
  await loadState(m, 'state-kr-lv2');
  const b = await m.evaluate(() => {
    const el = [...document.querySelectorAll('.building')].find((x) => (x.getAttribute('aria-label') ?? '').includes('대한민국'));
    const img = el?.querySelector('img');
    return { src: img?.getAttribute('src') ?? '', loaded: !!img && img.complete && img.naturalWidth > 0 };
  });
  check('지도 — 한국 Lv.2 새 건물(kr-2) 로드', /kr-2\.webp/.test(b.src) && b.loaded, b.src);
  await m.screenshot({ path: `${OUT}/m-kr-map-lv2.png` });
  await m.locator('.v10-dock .act-dev').click();
  await m.waitForTimeout(450);
  const d2 = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="국가 발전"]');
    const imgs = [...(ov?.querySelectorAll('.dev-grow img') ?? [])];
    return { imgs: imgs.map((i) => i.getAttribute('src')), loaded: imgs.every((i) => i.complete && i.naturalWidth > 0) };
  });
  check(
    '발전 시트 — Lv.2→Lv.3 새 건물(kr-2→kr-3)',
    JSON.stringify(d2.imgs) === JSON.stringify(['/buildings/kr-2.webp', '/buildings/kr-3.webp']) && d2.loaded,
    JSON.stringify(d2.imgs),
  );
  await m.screenshot({ path: `${OUT}/m-kr-dev-lv2-3.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);

  await loadState(m, 'state-levels');
  await m.locator('.v10-dock .act-dev').click();
  await m.waitForTimeout(450);
  const d4 = await m.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="국가 발전"]');
    const imgs = [...(ov?.querySelectorAll('.dev-grow img') ?? [])];
    return { imgs: imgs.map((i) => i.getAttribute('src')), loaded: imgs.every((i) => i.complete && i.naturalWidth > 0) };
  });
  check(
    '발전 시트 — Lv.4→Lv.5 새 건물(kr-4→kr-5)',
    JSON.stringify(d4.imgs) === JSON.stringify(['/buildings/kr-4.webp', '/buildings/kr-5.webp']) && d4.loaded,
    JSON.stringify(d4.imgs),
  );
  await m.screenshot({ path: `${OUT}/m-kr-dev-lv4-5.png` });
  await m.keyboard.press('Escape');
  await m.waitForTimeout(250);
}

/* ═════════════ PC 1280×800 ═════════════ */
const pc = await mk(1280, 800);
{
  await pc.screenshot({ path: `${OUT}/pc-home.png` });

  // 도크 발전 비활성 + 외교 부제
  await loadState(pc, 'state-dock-poor');
  const pcDock = await pc.evaluate(() => {
    const btns = [...document.querySelectorAll('.v10-dock .v10-act')];
    const em = (i) => btns[i]?.querySelector('.bact-tx em');
    return {
      dev: em(0)?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      devCls: btns[0]?.className ?? '',
      ally: em(2)?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      clips: [0, 1, 2, 3, 4, 5].map((i) => (em(i) ? em(i).scrollWidth - em(i).clientWidth : 0)),
    };
  });
  check('PC 도크 — 발전 [자원 부족]·비활성 톤 · 외교 [동맹 0/2]', pcDock.dev === '자원 부족' && /is-off/.test(pcDock.devCls) && pcDock.ally === '동맹 0/2', JSON.stringify(pcDock));
  check('PC 도크 — 부제 잘림 없음', pcDock.clips.every((v) => v <= 0), JSON.stringify(pcDock.clips));
  await pc.screenshot({ path: `${OUT}/pc-dock-poor.png` });

  // 비동맹 팝업 — [원조] 비활성
  await loadState(pc, 'state-allies');
  await pc.locator('.mnode[aria-label*="중국"] .mn-card').click();
  await pc.waitForTimeout(350);
  const pcAid = await pc.evaluate(() => {
    const aid = document.querySelector('.map-pop .mp-btn.is-aid');
    return { disabled: aid?.disabled ?? null, note: aid?.querySelector('.mp-note')?.textContent ?? '' };
  });
  check('PC 비동맹 팝업 — [원조] 비활성 + [동맹 필요]', pcAid.disabled === true && pcAid.note === '동맹 필요', JSON.stringify(pcAid));
  await pc.screenshot({ path: `${OUT}/pc-popup-aid-disabled.png` });

  // 지도 → 무역 1:1
  await pc.locator('.map-pop .mp-btn.is-trade').click();
  await pc.waitForTimeout(450);
  const pcTrade = await pc.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="무역"]');
    return {
      title: ov?.querySelector('.sheet-head h3')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      tabs: !!ov?.querySelector('.tabs'),
      rival: !!ov?.querySelector('.rival-row'),
    };
  });
  check('PC 지도→무역 — [중국과 무역] · 탭·상대 칩 숨김', pcTrade.title === '중국과 무역' && !pcTrade.tabs && !pcTrade.rival, JSON.stringify(pcTrade));
  await pc.screenshot({ path: `${OUT}/pc-trade-locked.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);

  // 지도 → 동맹/배신 1:1
  await pc.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await pc.waitForTimeout(300);
  await pc.locator('.map-pop .mp-btn.is-betray').click();
  await pc.waitForTimeout(450);
  const pcBetray = await pc.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    return { title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '', slots: !!ov?.querySelector('.ally-slots'), focus: !!ov?.querySelector('.ally-focus.is-betray') };
  });
  check('PC 지도→배신 — [독일 배신] 카드만', pcBetray.title === '독일 배신' && pcBetray.focus && !pcBetray.slots, JSON.stringify(pcBetray));
  await pc.screenshot({ path: `${OUT}/pc-alliance-betray-locked.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);

  // 지도 → 원조 1:1
  await pc.locator('.mnode[aria-label*="독일"] .mn-card').click();
  await pc.waitForTimeout(300);
  await pc.locator('.map-pop .mp-btn.is-aid').click();
  await pc.waitForTimeout(450);
  const pcAidSheet = await pc.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="원조"]');
    return { title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '', rival: !!ov?.querySelector('.rival-row'), seg: !!ov?.querySelector('.aid-seg') };
  });
  check('PC 지도→원조 — [독일에게 원조] · 칩·전환 숨김', pcAidSheet.title === '독일에게 원조' && !pcAidSheet.rival && !pcAidSheet.seg, JSON.stringify(pcAidSheet));
  await pc.screenshot({ path: `${OUT}/pc-aid-locked.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);

  // 도크 외교 — 전체 목록 · 제목 [동맹 · 배신]
  await pc.locator('.v10-dock .act-ally').click();
  await pc.waitForTimeout(400);
  const pcAlliance = await pc.evaluate(() => {
    const ov = document.querySelector('.overlay[aria-label="외교"]');
    return { title: ov?.querySelector('.sheet-head h3')?.textContent?.trim() ?? '', slots: !!ov?.querySelector('.ally-slots'), targets: ov?.querySelectorAll('.target-card').length ?? -1 };
  });
  check('PC 도크 외교 — [동맹 · 배신] 전체 목록', pcAlliance.title === '동맹 · 배신' && pcAlliance.slots && pcAlliance.targets >= 3, JSON.stringify(pcAlliance));
  await pc.screenshot({ path: `${OUT}/pc-dock-alliance.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);

  // 한국 Lv.2 건물 + 발전 Lv.2→3 · Lv.4→5
  await loadState(pc, 'state-kr-lv2');
  await pc.screenshot({ path: `${OUT}/pc-kr-map-lv2.png` });
  await pc.locator('.v10-dock .act-dev').click();
  await pc.waitForTimeout(450);
  await pc.screenshot({ path: `${OUT}/pc-kr-dev-lv2-3.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);
  await loadState(pc, 'state-levels');
  await pc.locator('.v10-dock .act-dev').click();
  await pc.waitForTimeout(450);
  await pc.screenshot({ path: `${OUT}/pc-kr-dev-lv4-5.png` });
  await pc.keyboard.press('Escape');
  await pc.waitForTimeout(250);
}

check('콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} 통과${failed ? ` · ${failed} 실패` : ''}${IS_LIVE ? ' · LIVE' : ' · LOCAL'}`);
process.exit(failed ? 1 : 0);
