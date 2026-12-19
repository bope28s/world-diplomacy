/**
 * v11.2 검증 — 안정화(황금 항로 배지·직통 무역·순위 일치·동맹 💰+3) + 3단계 난이도 카드
 *   로컬 dist 또는 WD_URL(라이브)을 띄워 모바일(360×780 · 390×844) · PC(1920×945) 스크린샷을 저장한다.
 *
 *   OUT=screens/v112-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v112-preview.mjs
 *   WD_URL=https://world-diplomacy.vercel.app/ OUT=screens/v112-live node scripts/v112-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4202);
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
const OUT = process.env.OUT ?? 'screens/v112-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v112-states/${name}.json`, 'utf8'));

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

const overflow = (p) =>
  p.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));

/** 상태 JSON에서 starRank와 같은 순서(별 → 경제력 → 발전 → 계약 수)를 계산해 기대 순위를 만든다 */
const expectedRanks = (st) => {
  const econ = (r) => (r.money ?? 0) + (r.food ?? 0) * 2 + (r.energy ?? 0) * 3 + (r.tech ?? 0) * 3;
  const sorted = [...st.players].sort(
    (a, b) => b.stars - a.stars || econ(b.res) - econ(a.res) || b.dev - a.dev || b.stats.contracts - a.stats.contracts,
  );
  return Object.fromEntries(sorted.map((p, i) => [p.country, i + 1]));
};

const cardInfo = (p) =>
  p.evaluate(() => {
    const cards = [...document.querySelectorAll('.mnode')].map((n) => {
      const card = n.querySelector('.mn-card');
      const cr = card?.getBoundingClientRect();
      const flags = [...n.querySelectorAll('.al-flag')].map((f) => f.getAttribute('data-country') ?? '');
      const specs = [...n.querySelectorAll('.mas-item')].map((el) => el.innerText.replace(/\s+/g, ' ').trim());
      const al = n.querySelector('.mn-al');
      const alR = al?.getBoundingClientRect();
      const bcs = card ? getComputedStyle(card) : null;
      return {
        name: n.querySelector('.mn-top b')?.textContent ?? '',
        sub: n.querySelector('.mn-sub')?.textContent ?? '',
        flags,
        specs,
        rect: cr ? { l: cr.left, t: cr.top, r: cr.right, b: cr.bottom } : null,
        alRect: alR ? { l: alR.left, t: alR.top, r: alR.right, b: alR.bottom } : null,
        borderColor: bcs?.borderTopColor,
        tin: document.querySelector('.v10-turnchip')?.innerText.replace(/\s+/g, ' ') ?? '',
      };
    });
    return Object.fromEntries(cards.map((c) => [c.name, c]));
  });

const goldenInfo = (p) =>
  p.evaluate(() => {
    const pill = document.querySelector('.line-pill.is-golden');
    const pr = pill?.getBoundingClientRect();
    const stage = document.querySelector('.worldmap-stage')?.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.mnode .mn-card')].map((el) => {
      const r = el.getBoundingClientRect();
      const name = el.querySelector('.mn-top b')?.textContent ?? '';
      const al = el.querySelector('.mn-al');
      const ar = al?.getBoundingClientRect();
      return { name, r: { l: r.left, t: r.top, r: r.right, b: r.bottom }, al: ar ? { l: ar.left, t: ar.top, r: ar.right, b: ar.bottom } : null };
    });
    const hit = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    return {
      count: document.querySelectorAll('.line-pill.is-golden').length,
      tag: pill?.tagName ?? '',
      cls: pill?.className ?? '',
      text: pill?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      aria: pill?.getAttribute('aria-label') ?? '',
      bg: pill ? getComputedStyle(pill).backgroundImage : '',
      pointer: pill ? getComputedStyle(pill).pointerEvents : '',
      routeGolden: document.querySelectorAll('.route-golden').length,
      inStage: !!pr && !!stage && pr.left >= stage.left - 1 && pr.right <= stage.right + 1 && pr.top >= stage.top - 1 && pr.bottom <= stage.bottom + 1,
      overlapsCard: pr ? cards.filter((c) => hit(pr, c.r)).map((c) => c.name) : [],
      overlapsAl: pr ? cards.filter((c) => c.al && hit(pr, c.al)).map((c) => c.name) : [],
      pillRect: pr ? { l: +pr.left.toFixed(1), t: +pr.top.toFixed(1), r: +pr.right.toFixed(1), b: +pr.bottom.toFixed(1) } : null,
    };
  });

/** 홈 난이도 3칸 카드 — 문구·배치·넘침·클릭 */
const homeDifficultyCheck = async (p, label) => {
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForSelector('.home-cta', { timeout: 30000 });
  const row = p.locator('.support-row.is-three').first();
  await row.scrollIntoViewIfNeeded();
  await p.waitForTimeout(250);
  const info = await p.evaluate(() => {
    const row = document.querySelector('.support-row.is-three');
    const cards = [...(row?.querySelectorAll('.support-card') ?? [])];
    const rr = row?.getBoundingClientRect();
    return {
      count: cards.length,
      diffs: cards.map((c) => c.getAttribute('data-diff') ?? ''),
      texts: cards.map((c) => c.innerText.replace(/\s+/g, ' ').trim()),
      cards: cards.map((c) => {
        const r = c.getBoundingClientRect();
        const kids = [...c.children].map((k) => k.getBoundingClientRect());
        return {
          l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
          scrollW: c.scrollWidth, clientW: c.clientWidth, scrollH: c.scrollHeight, clientH: c.clientHeight,
          kidsInside: kids.every((k) => k.left >= r.left - 1 && k.right <= r.right + 1 && k.top >= r.top - 1 && k.bottom <= r.bottom + 1),
        };
      }),
      rowRect: rr ? { l: rr.left, r: rr.right, w: rr.width } : null,
      vw: window.innerWidth,
      cols: row ? getComputedStyle(row).gridTemplateColumns : '',
      ov: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  check(
    `${label} 홈 — 난이도 3칸 카드(쉬움·보통·어려움) 순서`,
    info.count === 3 && info.diffs.join(',') === 'easy,normal,hard',
    JSON.stringify({ count: info.count, diffs: info.diffs }),
  );
  check(
    `${label} 홈 — 쉬움/보통/어려움 문구 정확`,
    /쉬움 초보·어린이 자금 \+30% · 매 R 식량 \+1 · 발전비 −20%/.test(info.texts[0] ?? '') &&
      /보통 기본 규칙/.test(info.texts[1] ?? '') &&
      /어려움 고수 도전 시작 자금 −30% · 초기 식량 −1 · 발전비 \+20%/.test(info.texts[2] ?? ''),
    info.texts.map((t) => `[${t}]`).join(' '),
  );
  const sameRow = info.cards.every((c) => Math.abs(c.t - info.cards[0].t) <= 1);
  const fit =
    info.cards.every((c) => c.kidsInside && c.r <= info.vw + 0.5 && c.l >= -0.5 && c.scrollW <= c.clientW + 1 && c.h >= 60 && c.w >= 84) &&
    info.ov <= 1 && sameRow && info.cols.split(' ').length === 3;
  check(`${label} 홈 — 3칸 카드 한 줄 · 글자 잘림·넘침 없음(내용 모두 카드 안)`, fit, JSON.stringify({ cols: info.cols, ov: info.ov, cards: info.cards }));
  // 선택 상호작용 — 어려움 카드 클릭 → is-on/aria-checked 이동
  await p.locator('.support-card[data-diff="hard"]').click();
  await p.waitForTimeout(120);
  const sel = await p.evaluate(() => {
    const on = document.querySelector('.support-card.is-on');
    return { diff: on?.getAttribute('data-diff') ?? '', aria: on?.getAttribute('aria-checked') ?? '' };
  });
  check(`${label} 홈 — 어려움 카드 선택 시 is-on·aria-checked`, sel.diff === 'hard' && sel.aria === 'true', JSON.stringify(sel));
  // 다시 보통으로 돌려 두고 스크린샷(보통 선택 상태)
  await p.locator('.support-card[data-diff="normal"]').click();
  await p.waitForTimeout(120);
  await shot(p, `${label === 'PC' ? 'home-difficulty-pc' : 'home-difficulty-mobile'}`);
};

/* ───────────── 모바일 홈(390×844) — 난이도 3칸 카드 + 어려움 시작 E2E ───────────── */
{
  const hp = await mk(390, 844);
  await homeDifficultyCheck(hp, 'M390');
  // 어려움 선택 → 시작 → 실제 새 판이 hard로 만들어지는지
  await hp.locator('.support-card[data-diff="hard"]').click();
  await hp.waitForTimeout(100);
  await hp.locator('.home-cta .btn-primary').click();
  await hp.waitForTimeout(900);
  const started = await hp.evaluate(() => {
    const save = JSON.parse(localStorage.getItem('wd.game.v7') ?? 'null');
    const setup = JSON.parse(localStorage.getItem('wd.setup.v1') ?? 'null');
    const me = save?.players?.find((p) => p.id === 'me');
    return {
      saved: !!save,
      difficulty: me?.difficulty ?? null,
      support: me?.support ?? null,
      setupDifficulty: setup?.difficulty ?? null,
      setupSupport: setup?.support ?? null,
      phase: save?.phase ?? '',
    };
  });
  check(
    'M390 홈 — 어려움 선택 후 시작 → 새 게임이 hard(시작 자금 −30%·support false)로 생성',
    started.saved && started.difficulty === 'hard' && started.support === false && started.setupDifficulty === 'hard',
    JSON.stringify(started),
  );
  await hp.close();
}

/* ───────────── 모바일 360×780 — 지도 검증 ───────────── */
const m = await mk(360, 780);

/* 1) 내가 낀 황금 항로 — 배지 표시·버튼·클릭 시 무역 창(금빛 배너) */
{
  const st = await loadState(m, 'state-golden-me', 1400);
  const ranks = expectedRanks(st);
  const ci = await cardInfo(m);
  const subsOk = st.players.every((p) => {
    const short = { KR: '한국', US: '미국', BR: '브라질', DE: '독일' }[p.country];
    return ci[short]?.sub === `Lv.${p.dev} · ${ranks[p.country]}위`;
  });
  check(
    '모바일 지도 카드 부제(Lv.N · N위) — 상단 HUD와 같은 starRank 순위(별 동점 → 경제력)',
    subsOk && ci['독일'].sub.endsWith('1위') && ci['브라질'].sub.endsWith('2위') && ci['미국'].sub.endsWith('3위') && ci['한국'].sub.endsWith('4위'),
    Object.entries(ci).map(([n, c]) => `${n}[${c.sub}]`).join(' '),
  );
  const hudAria = await m.locator('.bd-stars').getAttribute('aria-label');
  check('상단 HUD 내 순위 = 지도 카드 순위(2위)', /2위/.test(hudAria ?? ''), String(hudAria));
  check(
    '브라질(나) 카드 — 미국(money) 동맹 💰+3 표기(옛 +1 아님) · 미국 카드에 브라질 미니 국기',
    ci['브라질'].flags.join(',') === 'US' && ci['브라질'].specs.join(',') === '+3' && ci['미국'].flags.join(',') === 'BR' && ci['한국'].flags.join(',') === 'DE',
    JSON.stringify({ br: { flags: ci['브라질'].flags, specs: ci['브라질'].specs }, us: ci['미국'].flags, kr: ci['한국'].flags }),
  );
  const g = await goldenInfo(m);
  check(
    '내가 낀 황금 항로 — 배지 표시(버튼 · 클릭 가능 · 금빛)',
    g.count === 1 && g.tag === 'BUTTON' && /is-golden/.test(g.cls) && /is-action/.test(g.cls) && /황금 항로 · 제안/.test(g.text) && g.pointer === 'auto' && /황금 항로 — 미국에게 무역 제안 창 열기/.test(g.aria) && g.routeGolden === 1,
    JSON.stringify({ tag: g.tag, cls: g.cls, text: g.text, aria: g.aria, pointer: g.pointer, route: g.routeGolden }),
  );
  check('황금 항로 배지 — 지도 안쪽 · 다른 나라 카드·동맹 칩/국기 줄 비가림', g.inStage && g.overlapsCard.length === 0 && g.overlapsAl.length === 0, JSON.stringify({ inStage: g.inStage, overlapCard: g.overlapsCard, overlapAl: g.overlapsAl, rect: g.pillRect }));
  const ov = await overflow(m);
  check('01 모바일 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
  await shot(m, '01-golden-me-mobile');

  // 배지 클릭 → 곧바로 황금 항로 상대(미국) 1:1 무역 창 + 금빛 배너
  await m.locator('.line-pill.is-golden.is-action').click();
  await m.waitForTimeout(450);
  const sheet = await m.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    const banner = dlg?.querySelector('.golden-banner');
    const h3 = dlg?.querySelector('.sheet-head h3');
    const bs = banner ? getComputedStyle(banner) : null;
    return {
      open: !!dlg,
      title: h3?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      banner: banner?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      bannerBg: bs?.backgroundImage ?? '',
      bannerColor: bs?.color ?? '',
      bannerMoneyIcon: !!dlg?.querySelector('.golden-banner svg[data-icon="money"]'),
      hasLocked: !!dlg?.querySelector('h3.is-locked'),
      target: dlg?.innerText.includes('미국') ?? false,
    };
  });
  check(
    '황금 항로 배지 클릭 → 미국과의 1:1 무역 창이 바로 열림',
    sheet.open && /미국과 무역/.test(sheet.title) && sheet.hasLocked && sheet.target,
    JSON.stringify(sheet),
  );
  check(
    '무역 창 상단 금빛 배너 — ✨ 황금 항로 · 내가 먼저 제안해 성사 시 [💰] +1',
    /✨ 황금 항로 · 내가 먼저 제안해 성사 시 \+1/.test(sheet.banner) && sheet.bannerMoneyIcon && /linear-gradient/.test(sheet.bannerBg) && /rgb\(90, 61, 0\)/.test(sheet.bannerColor),
    JSON.stringify({ banner: sheet.banner, icon: sheet.bannerMoneyIcon, bg: sheet.bannerBg, color: sheet.bannerColor }),
  );
  await shot(m, '02-golden-trade-mobile');
  // 닫기
  await m.locator('.overlay .icon-btn[aria-label="닫기"]').first().click().catch(() => {});
  await m.waitForTimeout(250);
}

/* 2) AI끼리 황금 항로 — 금빛 점선만, 배지 없음 */
{
  await loadState(m, 'state-golden-ai', 1000);
  const g = await goldenInfo(m);
  check(
    'AI끼리 황금 항로 — 지도에 금빛 점선만, 황금 항로 배지·버튼 없음',
    g.routeGolden === 1 && g.count === 0,
    JSON.stringify({ routeGolden: g.routeGolden, pillCount: g.count }),
  );
  await shot(m, '03-golden-ai-mobile');
}

/* 3) 390×844에서도 내가 낀 황금 항로 배지 — 카드 비가림 · 클릭 */
{
  await m.setViewportSize({ width: 390, height: 844 });
  await m.waitForTimeout(250);
  await loadState(m, 'state-golden-me', 1400);
  const g = await goldenInfo(m);
  const ov = await overflow(m);
  check(
    '390 모바일 — 황금 항로 배지 버튼 · 카드/동맹 칩 줄 비가림 · 가로 넘침 없음',
    g.count === 1 && g.tag === 'BUTTON' && g.inStage && g.overlapsCard.length === 0 && g.overlapsAl.length === 0 && ov.x <= 1,
    JSON.stringify({ tag: g.tag, inStage: g.inStage, overlapCard: g.overlapsCard, overlapAl: g.overlapsAl, ov }),
  );
  await shot(m, '04-golden-me-390');
  await m.setViewportSize({ width: 360, height: 780 });
}

/* ───────────── PC 1920×945 ───────────── */
const pc = await mk(1920, 945);
{
  await homeDifficultyCheck(pc, 'PC');
}
{
  const st = await loadState(pc, 'state-golden-me', 1400);
  const ranks = expectedRanks(st);
  const ci = await cardInfo(pc);
  const subsOk = st.players.every((p) => {
    const short = { KR: '한국', US: '미국', BR: '브라질', DE: '독일' }[p.country];
    return ci[short]?.sub === `Lv.${p.dev} · ${ranks[p.country]}위`;
  });
  const g = await goldenInfo(pc);
  const ov = await overflow(pc);
  check(
    'PC — 순위 일치 · 브라질 미국 동맹 💰+3 · 황금 항로 배지 버튼(카드 비가림 없음) · 넘침 없음',
    subsOk && ci['브라질'].specs.join(',') === '+3' && g.count === 1 && g.tag === 'BUTTON' && g.inStage && g.overlapsCard.length === 0 && g.overlapsAl.length === 0 && ov.x <= 1,
    JSON.stringify({ subs: Object.values(ci).map((c) => c.sub), brSpecs: ci['브라질'].specs, golden: { tag: g.tag, inStage: g.inStage, overlapCard: g.overlapsCard, overlapAl: g.overlapsAl }, ov }),
  );
  await shot(pc, '05-golden-me-pc');
  await pc.locator('.line-pill.is-golden.is-action').click();
  await pc.waitForTimeout(450);
  const banner = await pc.evaluate(() => {
    const dlg = document.querySelector('.overlay[role="dialog"]');
    return {
      title: dlg?.querySelector('.sheet-head h3')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      banner: dlg?.querySelector('.golden-banner')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
      moneyIcon: !!dlg?.querySelector('.golden-banner svg[data-icon="money"]'),
    };
  });
  check(
    'PC — 황금 항로 배지 클릭 → 미국과의 무역 창 + 금빛 배너',
    /미국과 무역/.test(banner.title) && /✨ 황금 항로 · 내가 먼저 제안해 성사 시 \+1/.test(banner.banner) && banner.moneyIcon,
    JSON.stringify(banner),
  );
  await shot(pc, '06-golden-trade-pc');
}

/* ───────────── 온라인 입장 화면(390×844) — 3단계 난이도 선택 ───────────── */
{
  const op = await mk(390, 844);
  await op.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await op.locator('.home-cta .btn-primary').click();
  await op.waitForSelector('.support-row.is-three.is-op', { timeout: 10000 });
  const info = await op.evaluate(() => {
    const row = document.querySelector('.support-row.is-three.is-op');
    const cards = [...(row?.querySelectorAll('.support-card') ?? [])];
    const rr = row?.getBoundingClientRect();
    return {
      count: cards.length,
      diffs: cards.map((c) => c.getAttribute('data-diff') ?? ''),
      texts: cards.map((c) => c.innerText.replace(/\s+/g, ' ').trim()),
      fit: cards.every((c) => {
        const r = c.getBoundingClientRect();
        return r.width >= 84 && r.right <= window.innerWidth + 0.5 && r.left >= -0.5 && c.scrollWidth <= c.clientWidth + 1 && [...c.children].every((k) => k.getBoundingClientRect().right <= r.right + 1);
      }),
      sameRow: cards.every((c) => Math.abs(c.getBoundingClientRect().top - cards[0].getBoundingClientRect().top) <= 1),
      ov: document.documentElement.scrollWidth - window.innerWidth,
      label: row?.closest('.field')?.querySelector('label')?.textContent ?? '',
    };
  });
  await op.locator('.support-row.is-three.is-op .support-card[data-diff="hard"]').click();
  await op.waitForTimeout(120);
  const sel = await op.evaluate(() => document.querySelector('.support-row.is-three.is-op .support-card.is-on')?.getAttribute('data-diff') ?? '');
  check(
    'M390 온라인 입장 — 난이도 3칸 카드(쉬움·보통·어려움) · 한 줄 · 잘림 없음 · 어려움 선택',
    info.count === 3 && info.diffs.join(',') === 'easy,normal,hard' && /난이도/.test(info.label) && /쉬움/.test(info.texts[0] ?? '') && /보통/.test(info.texts[1] ?? '') && /어려움/.test(info.texts[2] ?? '') && info.fit && info.sameRow && info.ov <= 1 && sel === 'hard',
    JSON.stringify({ ...info, sel }),
  );
  await shot(op, '07-online-difficulty-mobile');
  await op.close();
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
