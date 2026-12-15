/**
 * v9.1 라이브·로컬 UI 검증 — 지도 연출 · AI 지도자 대사 · 시작 브리핑 · 챕터 · 행동 미리보기 · 결과 역사.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/v91-states.ts     # 검증 상태 생성(먼저)
 *   node scripts/v91-verify.mjs                                  # dist 로컬 서버
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v91-verify.mjs
 *
 * 360×700(모바일) · 1280×800(PC)에서
 *  · R1 세계 정세 브리핑 2~3줄 → 1탭 닫힘 → 같은 판에서는 다시 뜨지 않음
 *  · 상단 챕터 표시(CH.I/II/III)와 R3→R4 전환 배너 CHAPTER II
 *  · 발전 시 지도 성장 링이 뜨는 동안에도 메뉴(☰)가 열린다(비차단) · 연출 레이어 pointer-events none
 *  · 무역/동맹/원조/즉시 협상 창의 AI 지도자 대사, 발전·시장·원조·입찰의 행동 전/후 미리보기
 *  · 마지막 턴 패스 → 결과 화면의 ⭐ 추이 차트(4개국)·세계의 역사 3~5줄·결과 복사
 *  · 잘림 0(가로 스크롤·하단 버튼)·콘솔 오류 0
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const PORT = Number(process.env.PORT ?? 4199);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v91-live';
const LABEL = process.env.LABEL ?? (REMOTE ? 'live' : 'local');
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
if (!REMOTE) await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = REMOTE || `http://127.0.0.1:${PORT}/`;
console.log(`[v91] ${LABEL} — ${BASE}`);

const read = (f) => JSON.parse(fs.readFileSync(`scripts/${f}`, 'utf8'));
const STATES = {
  r1: read('tmp-v91-r1.json'),
  r3: read('tmp-v91-r3bid.json'),
  r4: read('tmp-v91-r4.json'),
  r8: read('tmp-v91-r8.json'),
  deal: read('tmp-v91-deal.json'),
  ally: read('tmp-v91-ally.json'),
  final: read('tmp-v91-final.json'),
};

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  // 이 실행 환경은 chromium 공유 라이브러리를 따로 풀어 두었다 — 없으면 실행이 안 된다
  env: {
    ...process.env,
    LD_LIBRARY_PATH: [
      '/workspace/tmp-browser/libs/lib',
      '/workspace/.cache/chlibs/root/usr/lib/x86_64-linux-gnu',
      '/workspace/.cache/chlibs/root/lib/x86_64-linux-gnu',
      process.env.LD_LIBRARY_PATH,
    ]
      .filter(Boolean)
      .join(':'),
  },
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const results = [];
const errors = [];
let failures = 0;
const push = (tag, name, ok, detail = '') => {
  results.push({ tag, name, ok, detail });
  if (!ok) failures += 1;
  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

for (const { w, h } of (process.env.WD_SIZES ?? '360x700,1280x800')
  .split(',')
  .map((s) => s.split('x').map(Number))
  .map(([w, h]) => ({ w, h }))) {
  const tag = `${w}x${h}`;
  console.log(`\n═══ ${tag} — ${LABEL}`);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const shot = async (name) => {
    await p.screenshot({ path: `${OUT}/${tag}-${name}.png` });
    console.log('    shot', `${tag}-${name}.png`);
  };
  const load = async (state, clear = true) => {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    if (clear) {
      await p.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
    }
    await p.evaluate((s) => localStorage.setItem('wd.game.v7', JSON.stringify(s)), state);
    await p.reload({ waitUntil: 'networkidle' });
    await wait(450);
    const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
    if (await resume.count()) {
      await resume.first().click();
      await wait(900);
    }
  };
  const safeClick = async (loc) => {
    await loc.click({ timeout: 1600 }).catch(async () => {
      await loc.evaluate((el) => el.click()).catch(() => {});
    });
  };
  /** 진행을 막는 확인 팝업을 닫는다 — 응답이 필요한 협상창은 '거절'로 끝낸다 */
  const closeOverlays = async () => {
    for (let i = 0; i < 4; i += 1) {
      if (!(await p.locator('.overlay').count())) return;
      let clicked = false;
      for (const text of ['나중에', '거절', '확인', '모두 보기', '건너뛰기']) {
        const btn = p.locator('.overlay .btn', { hasText: text });
        if (await btn.count()) {
          await safeClick(btn.first());
          clicked = true;
          break;
        }
      }
      if (!clicked) await p.keyboard.press('Escape').catch(() => {});
      await wait(220);
    }
  };
  /** 잘림·겹침 기본 점검 */
  const layoutCheck = async (phase) => {
    const m = await p.evaluate(() => {
      const out = { sw: document.documentElement.scrollWidth, iw: window.innerWidth, actions: null, top: null };
      const a = document.querySelector('.bd-actions');
      const t = document.querySelector('.bd-top');
      if (a) {
        const b = a.getBoundingClientRect();
        out.actions = { bottom: Math.round(b.bottom), top: Math.round(b.top), h: Math.round(b.height) };
      }
      if (t) {
        const b = t.getBoundingClientRect();
        out.top = { top: Math.round(b.top), left: Math.round(b.left), right: Math.round(b.right) };
      }
      return out;
    });
    push(tag, `[${phase}] 가로 잘림 없음`, m.sw <= m.iw + 1, `scrollWidth ${m.sw} / ${m.iw}`);
    if (m.actions) {
      push(tag, `[${phase}] 행동 버튼이 화면 안`, m.actions.bottom <= h + 1 && m.actions.top >= -1, JSON.stringify(m.actions));
    }
  };

  /* ── 0. 새 게임 실제 흐름 — 비밀임무 선택 뒤 R1 브리핑이 뜬다 ── */
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await p.reload({ waitUntil: 'networkidle' });
  await wait(400);
  await p.locator('.home-cta .btn-primary').first().click();
  await wait(900);
  if (await p.locator('.goal-card').count()) {
    await safeClick(p.locator('.goal-card').first());
    await wait(1400);
  }
  push(tag, '새 게임 — 비밀임무 선택 후 R1 브리핑', (await p.locator('.world-brief').count()) > 0);
  await shot('00-newgame-brief');
  await closeOverlays();
  const nb = p.locator('.wb-x');
  if (await nb.count()) await safeClick(nb.first());
  await wait(150);

  /* ── 1. R1 세계 정세 브리핑 ── */
  await load(STATES.r1);
  await wait(500);
  const brief = await p.evaluate(() => {
    const el = document.querySelector('.world-brief');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const map = document.querySelector('.bd-map')?.getBoundingClientRect();
    return {
      lines: [...el.querySelectorAll('.wb-lines li')].map((l) => l.textContent?.trim() ?? ''),
      title: el.querySelector('.wb-head b')?.textContent ?? '',
      inside: map ? b.top >= map.top - 2 && b.bottom <= map.bottom + 2 && b.left >= map.left - 2 && b.right <= map.right + 2 : false,
      h: Math.round(b.height),
    };
  });
  push(tag, '시작 브리핑 표시', !!brief, brief ? `${brief.lines.length}줄` : '없음');
  if (brief) {
    push(tag, '브리핑 2~3줄', brief.lines.length >= 2 && brief.lines.length <= 3, `${brief.lines.length}줄`);
    push(tag, '브리핑 — 특화 구도 문장', brief.lines.some((l) => /특화 구도/.test(l)), brief.lines[1] ?? '');
    push(tag, '브리핑 — 지도 안에 들어감(잘림 없음)', brief.inside, `높이 ${brief.h}px`);
  }
  await shot('01-brief');
  await layoutCheck('R1');
  await p.locator('.wb-ok').click();
  await wait(200);
  push(tag, '브리핑 1탭 닫힘', (await p.locator('.world-brief').count()) === 0);
  push(
    tag,
    '브리핑 — 닫힘을 같은 판에 기억',
    await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('wd.brief.'))),
  );
  await shot('02-map');
  // 다시 열어도 뜨지 않는다
  await p.reload({ waitUntil: 'networkidle' });
  await wait(500);
  const resume2 = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume2.count()) {
    await resume2.first().click();
    await wait(900);
  }
  push(tag, '브리핑 — 재접속 때 반복 없음', (await p.locator('.world-brief').count()) === 0);

  /* ── 2. 챕터 표시 ── */
  const chText = async () =>
    (await p.locator('.bd-round .bd-ch').first().textContent().catch(() => ''))?.replace(/\s+/g, '');
  push(tag, '챕터 표시 R1 = CH.I', (await chText()) === 'CH.I', `${await chText()}`);
  await load(STATES.r4);
  push(tag, '챕터 표시 R4 = CH.II', (await chText()) === 'CH.II', `${await chText()}`);
  await load(STATES.r8);
  push(tag, '챕터 표시 R8 = CH.III', (await chText()) === 'CH.III', `${await chText()}`);

  /* ── 3. 지도 연출(발전) — 비차단 ── */
  await load(STATES.r1);
  await closeOverlays();
  const briefX = p.locator('.wb-x');
  if (await briefX.count()) await briefX.first().click();
  await wait(200);
  // 캡처용 — 성장 링을 정지 상태로 보이게 한다(검증 판정은 DOM 존재로 한다)
  await p.addStyleTag({ content: '.fx-dev-ring{animation:none!important;opacity:1!important;transform:translate(-50%,-70%) scale(1.3)!important}' });
  const devBtn = p.locator('.bact.act-dev').first();
  push(tag, '발전 버튼 활성', await devBtn.isEnabled());
  await devBtn.click();
  await wait(420);
  const devPreview = await p.evaluate(() => {
    const el = document.querySelector('.after-preview');
    if (!el) return null;
    return {
      rows: [...el.querySelectorAll('.ap-row')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      upkeep: el.querySelector('.ap-upkeep')?.textContent?.trim() ?? '',
    };
  });
  push(tag, '발전 미리보기 표시', !!devPreview, devPreview ? devPreview.rows.join(' | ') : '없음');
  if (devPreview) {
    push(tag, '발전 미리보기 — 자원 변화(→) 표시', devPreview.rows.some((r) => /\d+\s*→\s*\d+/.test(r)), devPreview.rows.join(' | '));
    push(tag, '발전 미리보기 — 유지비 충족 여부', /충족|부족/.test(devPreview.upkeep), devPreview.upkeep);
  }
  await shot('03-dev-preview');
  await p.locator('.sheet-cta .btn-primary').first().click();
  const ring = await p.waitForSelector('.fx-dev-ring', { timeout: 1600 }).catch(() => null);
  push(tag, '지도 — 발전 성장 링 연출', !!ring);
  await shot('04-map-fx');
  const during = await p.evaluate(() => {
    const l = document.querySelector('.mapfx-layer');
    const r = document.querySelector('.fx-dev-ring');
    return {
      layer: l ? getComputedStyle(l).pointerEvents : 'none',
      ring: r ? getComputedStyle(r).pointerEvents : 'none',
      ringAlive: !!r,
      turn: document.querySelector('.bd-turn .bt-text b')?.textContent?.trim() ?? '',
      deal: !!document.querySelector('.overlay'),
    };
  });
  push(tag, '연출 레이어는 클릭을 받지 않음(pointer-events none)', during.layer === 'none' && during.ring === 'none', `layer=${during.layer} · ring=${during.ring}`);
  // 연출이 화면에 떠 있는 그 순간에도 턴은 이미 넘어가 있다 = 다음 진행을 붙잡지 않는다
  push(
    tag,
    '연출 중에도 턴이 즉시 넘어감(비차단)',
    during.ringAlive && !/내 차례/.test(during.turn),
    `ring=${during.ringAlive} · 턴=${during.turn} · 협상창=${during.deal}`,
  );
  await shot('05-fx-nonblocking');
  await closeOverlays();
  await p.keyboard.press('Escape').catch(() => {});
  await wait(300);

  /* ── 4. AI 지도자 대사 — 무역/동맹/원조/즉시 협상 ── */
  await load(STATES.r1);
  await closeOverlays();
  const bx = p.locator('.wb-x');
  if (await bx.count()) await bx.first().click();
  await wait(200);
  await p.locator('.bact.act-trade').first().click();
  await wait(450);
  const tradePersona = await p.evaluate(() =>
    [...document.querySelectorAll('.persona-line')].map((e) => ({
      country: e.getAttribute('data-country'),
      label: e.querySelector('.pl-body b em')?.textContent ?? '',
      text: e.querySelector('.pl-text')?.textContent?.trim() ?? '',
    })),
  );
  push(tag, '무역 협상 — AI 지도자 대사', tradePersona.length >= 1, tradePersona[0]?.text?.slice(0, 60) ?? '없음');
  push(
    tag,
    'AI 대사 — 성향 라벨 표시',
    tradePersona.every((x) => /경제형|발전형|경쟁형|외교형|균형형/.test(x.label)),
    tradePersona.map((x) => x.label).join(' '),
  );
  await shot('06-trade-persona');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(300);

  await p.locator('.bact.act-ally').first().click();
  await wait(400);
  const allyPersona = await p.locator('.persona-line').count();
  push(tag, '외교 창 — 상대별 AI 대사', allyPersona >= 3, `${allyPersona}개`);
  await shot('07-alliance-persona');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(250);

  await load(STATES.ally);
  await closeOverlays();
  await p.locator('.bact.act-aid').first().click();
  await wait(400);
  const aid = await p.evaluate(() => ({
    persona: document.querySelector('.persona-line .pl-text')?.textContent?.trim() ?? '',
    preview: [...document.querySelectorAll('.after-preview .ap-row')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
    upkeep: document.querySelector('.after-preview .ap-upkeep')?.textContent?.trim() ?? '',
  }));
  push(tag, '원조 창 — AI 대사', aid.persona.length > 0, aid.persona.slice(0, 50));
  push(tag, '원조 미리보기 — 자원 변화', aid.preview.some((r) => /\d+\s*→\s*\d+/.test(r)), aid.preview.join(' | '));
  await shot('08-aid-preview');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(250);

  await load(STATES.deal);
  await wait(350);
  const dealPersona = await p.evaluate(() => ({
    open: !!document.querySelector('.overlay'),
    text: document.querySelector('.overlay .persona-line .pl-text')?.textContent?.trim() ?? '',
    label: document.querySelector('.overlay .persona-line .pl-body b em')?.textContent ?? '',
  }));
  push(tag, '즉시 협상 — AI 제안 대사', dealPersona.open && dealPersona.text.length > 0, dealPersona.text.slice(0, 50));
  await shot('09-deal-persona');

  /* ── 5. 시장·입찰 미리보기 ── */
  await load(STATES.r1);
  await closeOverlays();
  const bx2 = p.locator('.wb-x');
  if (await bx2.count()) await bx2.first().click();
  await p.locator('.bact.act-trade').first().click();
  await wait(350);
  await p.locator('.tabs button', { hasText: '국제시장' }).first().click();
  await wait(250);
  await p.locator('.mg-row .stp button').last().click();
  await wait(200);
  const market = await p.evaluate(() => ({
    rows: [...document.querySelectorAll('.after-preview .ap-row')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
    upkeep: document.querySelector('.after-preview .ap-upkeep')?.textContent?.trim() ?? '',
  }));
  push(tag, '시장 미리보기 — 자원 변화', market.rows.some((r) => /\d+\s*→\s*\d+/.test(r)), market.rows.join(' | '));
  push(tag, '시장 미리보기 — 유지비', /충족|부족/.test(market.upkeep), market.upkeep);
  await shot('10-market-preview');
  await p.keyboard.press('Escape').catch(() => {});
  await wait(200);

  await load(STATES.r3);
  await closeOverlays();
  const bidOpenBtn = p.locator('.bd-contract').first();
  push(tag, 'R3 입찰 버튼 표시', (await bidOpenBtn.count()) > 0);
  if (await bidOpenBtn.count()) {
    await bidOpenBtn.click();
    await wait(400);
    const bid = await p.evaluate(() => ({
      rows: [...document.querySelectorAll('.after-preview .ap-row')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      upkeep: document.querySelector('.after-preview .ap-upkeep')?.textContent?.trim() ?? '',
    }));
    push(tag, '입찰 미리보기 — 자원 변화', bid.rows.some((r) => /\d+\s*→\s*\d+/.test(r)), bid.rows.join(' | '));
    push(tag, '입찰 미리보기 — 유지비', /충족|부족/.test(bid.upkeep), bid.upkeep);
    await shot('11-bid-preview');
    await p.keyboard.press('Escape').catch(() => {});
    await wait(250);
  }

  /* ── 6. 챕터 전환 배너 (R3 → R4) ── */
  await load(STATES.r3);
  await closeOverlays();
  let chapterSeen = '';
  for (let i = 0; i < 24 && !/CHAPTER II/.test(chapterSeen); i += 1) {
    const flash = await p.locator('.chapter-flash').first().textContent().catch(() => '');
    if (flash) chapterSeen = flash.replace(/\s+/g, ' ');
    if (/CHAPTER II/.test(chapterSeen)) break;
    const pass = p.locator('.bt-pass');
    if (await pass.count()) await safeClick(pass.first());
    else await closeOverlays();
    await wait(450);
  }
  push(tag, 'R3→R4 챕터 전환 배너', /CHAPTER II/.test(chapterSeen), chapterSeen || '없음');
  if (/CHAPTER II/.test(chapterSeen)) {
    const fb = await p.locator('.chapter-flash').first().boundingBox().catch(() => null);
    push(
      tag,
      '챕터 배너 — 모달 제목과 겹치지 않게 위쪽',
      !!fb && fb.y + fb.height < 170,
      fb ? `y ${Math.round(fb.y)}~${Math.round(fb.y + fb.height)}` : '없음',
    );
    await shot('12-chapter-flash');
  }
  await closeOverlays();
  await layoutCheck('R4');

  /* ── 7. 결과 화면 — ⭐ 추이·세계의 역사·공유 ── */
  await load(STATES.final);
  await closeOverlays();
  const pass = p.locator('.bt-pass');
  push(tag, '마지막 턴 패스 버튼', (await pass.count()) > 0);
  if (await pass.count()) await safeClick(pass.first());
  await p.waitForSelector('.result', { timeout: 40000 }).catch(() => {});
  await wait(3000);
  const res = await p.evaluate(() => {
    const chart = document.querySelector('.star-chart');
    const polylines = [...document.querySelectorAll('.star-chart polyline')];
    return {
      result: !!document.querySelector('.result'),
      chart: !!chart,
      series: polylines.length,
      points: polylines.map((e) => (e.getAttribute('points') ?? '').trim().split(/\s+/).length),
      axis: [...document.querySelectorAll('.star-chart .sc-axis')].map((e) => e.textContent?.trim()),
      legend: [...document.querySelectorAll('.star-chart .sc-legend span')].map((e) => e.textContent?.replace(/\s+/g, ' ').trim()),
      history: [...document.querySelectorAll('.world-history .wh-r')].map((e) => e.textContent?.trim()),
      histText: [...document.querySelectorAll('.world-history .wh-row')].map((e) => e.textContent?.replace(/\s+/g, ' ').trim()),
      share: document.querySelector('.share-btn')?.textContent?.trim() ?? '',
      chartH: chart ? Math.round(chart.getBoundingClientRect().height) : 0,
    };
  });
  push(tag, '결과 화면 도달', res.result);
  push(tag, '⭐ 추이 차트 — 4개국 선', res.series === 4, `${res.series}개`);
  push(tag, '⭐ 추이 차트 — 라운드 10점', res.points.every((n) => n >= 9), res.points.join(','));
  push(tag, '⭐ 추이 차트 — 범례 4개국', res.legend.length === 4, res.legend.join(' / '));
  push(tag, '세계의 역사 타임라인 3~5줄', res.history.length >= 3 && res.history.length <= 5, `${res.history.length}줄`);
  push(tag, '결과 복사 버튼', /결과 복사/.test(res.share));
  // 차트 위치로 스크롤해 캡처
  await p.locator('.star-chart').scrollIntoViewIfNeeded().catch(() => {});
  await wait(300);
  await shot('13-result-chart');
  await p.locator('.share-btn').click();
  await wait(300);
  const shareLabel = (await p.locator('.share-btn').textContent().catch(() => ''))?.trim() ?? '';
  push(tag, '결과 복사 실행', /복사됨/.test(shareLabel), shareLabel);
  await p.locator('.world-history').scrollIntoViewIfNeeded().catch(() => {});
  await wait(250);
  await shot('14-result-history');
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  push(tag, '결과 화면 가로 잘림 없음', overflow);

  await ctx.close();
}

await browser.close();
server.close();

const okCount = results.filter((r) => r.ok).length;
console.log(`\n── v9.1 ${LABEL} 검증: ${okCount}/${results.length} 통과 · 콘솔 오류 ${errors.length}건`);
if (errors.length) {
  for (const e of errors.slice(0, 10)) console.log('  !', e);
}
push('all', '콘솔 오류 0건', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(`${OUT}/v91-verify-${LABEL}.json`, JSON.stringify({ results, errors }, null, 1));
if (failures || errors.length) process.exit(1);
