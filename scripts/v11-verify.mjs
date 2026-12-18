/**
 * v11.0 라이브/로컬 검증 — 화면 배선·연출 확인 + 모바일(360×700)·PC(1920×945) 스크린샷.
 *
 * 로컬 dist:
 *   OUT=screens/v11 CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser node scripts/v11-verify.mjs
 * 배포본:
 *   WD_URL=https://world-diplomacy.vercel.app OUT=screens/v11-live ... node scripts/v11-verify.mjs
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
const OUT = process.env.OUT ?? 'screens/v11';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v11-states/${name}.json`, 'utf8'));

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

/** 확인 팝업·브리핑을 닫아 판이 흐르게 한다 */
const tidy = async (p) => {
  for (let i = 0; i < 8; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(250);
      continue;
    }
    if (await p.locator('.overlay').count()) {
      // [닫기]를 먼저, 없으면 [확인]/[모두 보기] — 입찰 공고의 [입찰] 버튼은 누르지 않는다
      const close = p.locator('.overlay .btn').filter({ hasText: /^닫기$/ }).first();
      if (await close.count()) {
        await close.click({ timeout: 1500 }).catch(() => {});
        await p.waitForTimeout(250);
        continue;
      }
      const ok = p.locator('.overlay .btn').filter({ hasText: /확인|모두 보기|건너뛰기/ }).first();
      if (await ok.count()) {
        await ok.click({ timeout: 1500 }).catch(() => {});
        await p.waitForTimeout(250);
        continue;
      }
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
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(450);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForTimeout(700);
  await tidy(p);
  await p.waitForTimeout(300);
  await tidy(p);
  return st;
};

const overflow = (p) =>
  p.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));

/* ───────────── 모바일 360×700 ───────────── */
const m = await mk(360, 700);

/* 1) 홈 — v11.0 표기 */
{
  const txt = await m.locator('.home-foot span').first().innerText();
  check('홈 버전 표기 v11.1', /v11\.1/.test(txt), txt);
  await shot(m, '01-home-mobile');
}

/* 2) R1 세계 정세 브리핑 — 쉬운 2줄 */
{
  await m.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await m.reload({ waitUntil: 'networkidle' });
  await m.waitForSelector('.home-cta', { timeout: 30000 });
  await m.locator('.home-cta .btn-primary').first().click();
  await m.waitForTimeout(900);
  const goal = m.locator('.goal-card').first();
  if (await goal.count()) {
    await goal.click();
    await m.waitForTimeout(900);
  }
  const brief = m.locator('.brief-card');
  check('R1 브리핑 카드', (await brief.count()) > 0);
  if (await brief.count()) {
    const lines = await m.locator('.brief-lines li').allInnerTexts();
    check('브리핑 2줄', lines.length === 2, JSON.stringify(lines));
    check('브리핑 — ⭐+2 · ⭐+1', /⭐\+2/.test(lines[0] ?? '') && /⭐\+1/.test(lines[0] ?? ''), lines[0]);
    check('브리핑 — 3·6·9 계약', /3·6·9/.test(lines[1] ?? ''), lines[1]);
    await shot(m, '02-brief-mobile');
    await m.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
    await m.waitForTimeout(500);
  }
  const ov = await overflow(m);
  check('모바일 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
}

/* 3) 살아 있는 지도 — 따뜻한 바다 · 금빛 동맹 · 단골 항로 · 배신 빗금 */
{
  await loadState(m, 'state-living-warm');
  await tidy(m);
  const standing = await m.locator('.route.route-standing').count();
  check('단골 교역 항로 표시', standing >= 2, `${standing}개 선`);
  // v11.1 — 무한 상선 애니메이션 제거(교역 순간 단발만), 동맹은 연결선 대신 팀 컬러
  const ships = await m.locator('.ship.is-standing').count();
  const indef = await m.evaluate(() => document.querySelectorAll('animateMotion[repeatCount="indefinite"]').length);
  check('상선 무한 애니메이션 제거', ships === 0 && indef === 0, `ships ${ships} · indefinite ${indef}`);
  const teamCards = await m.locator('.mnode.is-team').count();
  const longRings = await m.locator('path.territory-ally-ring.is-long').count();
  check('동맹 팀 컬러·3R+ 금빛 링', teamCards >= 2 && longRings >= 1, `team ${teamCards} · gold-ring ${longRings}`);
  const hatch = await m.locator('path.territory-hatch').count();
  check('배신 영토 빗금', hatch >= 1, `${hatch}개 영토`);
  const spec = await m.locator('.mn-allyspec .mas-item').count();
  check('내 핀 옆 동맹 특화 표식', spec >= 1, `${spec}개`);
  // v11.1 최종 — 카드 부제 통일(모든 나라 Lv.N · N위) · 카드 안 동맹국 미니 국기 · 배신 아이콘 칩
  const living = await m.evaluate(() =>
    [...document.querySelectorAll('.mnode')].map((n) => ({
      name: n.querySelector('.mn-top b')?.textContent ?? '',
      sub: n.querySelector('.mn-sub')?.textContent ?? '',
      flagCount: n.querySelectorAll('.al-flag').length,
      flagSvgs: n.querySelectorAll('.al-flag svg.cflag').length,
      specInRow: n.querySelectorAll('.mn-al .mn-allyspec .mas-item').length,
      betray: n.querySelector('.al-betray')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
      betrayIcon: n.querySelectorAll('.al-betray svg path').length,
      text: n.querySelector('.mn-card')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    })),
  );
  const byName = Object.fromEntries(living.map((c) => [c.name, c]));
  check(
    '카드 부제 통일 — 모든 나라 `Lv.N · N위`(동맹·배신·차례 글자 없음)',
    living.length === 4 && living.every((c) => /^Lv\.\d+ · \d+위$/.test(c.sub) && !/동맹|배신|차례/.test(c.sub)) && living.every((c) => !/동맹|배신/.test(c.text)),
    living.map((c) => `${c.name}[${c.sub}]`).join(' '),
  );
  check(
    '동맹국 카드 미니 국기 — 국가별 수(KR 2·DE 1·CN 1·SA 2) · 내 카드는 특화 칩과 같은 줄',
    byName['한국']?.flagCount === 2 &&
      byName['독일']?.flagCount === 1 &&
      byName['중국']?.flagCount === 1 &&
      byName['사우디']?.flagCount === 2 &&
      living.every((c) => c.flagCount === c.flagSvgs) &&
      byName['한국']?.specInRow === 2,
    living.map((c) => `${c.name}:국기${c.flagCount}/svg${c.flagSvgs}/칩${c.specInRow}`).join(' '),
  );
  const betrayCards = living.filter((c) => c.betray);
  check(
    '배신 아이콘 칩 — 글자 배신 없이 깨진 하트 SVG + 해제 라운드',
    betrayCards.length >= 1 && betrayCards.every((c) => /^R\d+$/.test(c.betray) && c.betrayIcon === 2 && !/배신/.test(c.text)),
    betrayCards.map((c) => `${c.name}[${c.betray}/${c.betrayIcon}조각]`).join(' ') || '칩 없음',
  );
  const warm = await m.evaluate(() => getComputedStyle(document.querySelector('.worldmap-stage')).getPropertyValue('--sea0').trim());
  check('바다 색온도(호황=따뜻함)', warm.toLowerCase() === '#8ad9cf', warm);
  await shot(m, '03-living-warm-mobile');
  const ov = await overflow(m);
  check('살아 있는 지도 — 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));

  await loadState(m, 'state-living-cold');
  await tidy(m);
  const cold = await m.evaluate(() => getComputedStyle(document.querySelector('.worldmap-stage')).getPropertyValue('--sea0').trim());
  check('바다 색온도(불황=차가움)', cold.toLowerCase() === '#5c8fa9', cold);
  check('정세에 따라 바다가 달라진다', warm !== cold, `${warm} → ${cold}`);
  await shot(m, '04-living-cold-mobile');
}

/* 4) R9 막판 브리핑 + AI 수 읽기 힌트 */
{
  await loadState(m, 'state-endgame');
  await tidy(m);
  const end = m.locator('.v11-endgame');
  check('막판 브리핑 표시', (await end.count()) > 0);
  if (await end.count()) {
    const t = (await end.innerText()).replace(/\s+/g, ' ').trim();
    check('막판 브리핑 — 1위·별 차', /1위/.test(t) && /(별 차|선두)/.test(t), t);
  }
  const intent = m.locator('.v11-intent');
  check('AI 수 읽기 힌트 표시', (await intent.count()) > 0);
  if (await intent.count()) {
    const t = (await intent.innerText()).replace(/\s+/g, ' ').trim();
    check('수 읽기 — 1줄 문구', t.length > 6 && t.length < 80, t);
  }
  await shot(m, '05-endgame-mobile');
}

/* 5) 입찰 결과 순차 공개(0.4초) + 수주 강조 */
{
  await loadState(m, 'state-bid-result');
  await tidy(m);
  const pass = m.locator('.bact.act-pass');
  for (let i = 0; i < 4 && (await pass.isDisabled().catch(() => true)); i += 1) {
    await tidy(m);
    await m.waitForTimeout(300);
  }
  await pass.click({ timeout: 5000 }).catch(() => {});
  await m.waitForTimeout(500);
  // 정산 대기열(유지비 등 확인 팝업)을 닫아 가며 입찰 결과 팝업까지 간다
  const modal = m.locator('.overlay .bid-result-list');
  for (let i = 0; i < 8 && !(await modal.count()); i += 1) {
    const ok = m.locator('.overlay .btn').filter({ hasText: /^확인$/ }).first();
    if (await ok.count()) await ok.click({ timeout: 1500 }).catch(() => {});
    await m.waitForTimeout(400);
  }
  check('입찰 결과 모달', (await modal.count()) > 0);
  if (await modal.count()) {
    const openedEarly = await m.locator('.bid-row.is-open').count();
    await shot(m, '06-bid-reveal-mobile');
    await m.waitForTimeout(2400);
    const openedLate = await m.locator('.bid-row.is-open').count();
    check('순차 공개 — 시간이 지나면 더 열린다', openedLate > openedEarly, `${openedEarly} → ${openedLate}`);
    const winner = await m.locator('.bid-row.is-winner').count();
    check('수주 행 강조', winner === 1, `${winner}행`);
    await shot(m, '07-bid-winner-mobile');
  } else {
    check('순차 공개 — 시간이 지나면 더 열린다', false, '모달 없음');
    check('수주 행 강조', false, '모달 없음');
  }
}

/* 6) 결과 화면 — 결정적 순간 */
{
  await loadState(m, 'state-r10-final');
  await tidy(m);
  {
    const pass = m.locator('.bact.act-pass');
    for (let i = 0; i < 4 && (await pass.isDisabled().catch(() => true)); i += 1) {
      await tidy(m);
      await m.waitForTimeout(300);
    }
    await pass.click({ timeout: 5000 }).catch(() => {});
  }
  await m.waitForTimeout(1000);
  await m.locator('.result-skip').click({ timeout: 3000 }).catch(() => {});
  await m.waitForTimeout(1200);
  await tidy(m);
  const dec = m.locator('.decisive .dc-row');
  check('결정적 순간 타임라인', (await dec.count()) >= 2);
  if (await dec.count()) {
    const rows = await m.locator('.decisive .dc-row').allInnerTexts();
    check('결정적 순간 2~3줄', rows.length >= 2 && rows.length <= 3, JSON.stringify(rows.map((x) => x.replace(/\s+/g, ' ')))); 
    check('결정적 순간 — 마지막은 최종', /라운드 최종/.test(rows[rows.length - 1] ?? ''), rows[rows.length - 1]);
  }
  await shot(m, '08-result-mobile');
  if (await m.locator('.decisive').count()) {
    await m.locator('.decisive').scrollIntoViewIfNeeded().catch(() => {});
    await m.waitForTimeout(300);
    await m.locator('.decisive').screenshot({ path: `${OUT}/08b-decisive.png` }).catch(() => {});
    console.log('shot 08b-decisive');
  }
  const ov = await overflow(m);
  check('결과 — 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
}

/* ───────────── PC 1920×945 ───────────── */
const pc = await mk(1920, 945);
{
  await loadState(pc, 'state-living-warm');
  await tidy(pc);
  const standing = await pc.locator('.route.route-standing').count();
  check('PC — 단골 항로 표시', standing >= 2, `${standing}개`);
  const pcMap = await pc.evaluate(() => ({
    subs: [...document.querySelectorAll('.mnode .mn-sub')].map((e) => e.textContent ?? ''),
    flags: document.querySelectorAll('.mnode .al-flag .cflag').length,
    betray: document.querySelectorAll('.mnode .al-betray svg').length,
  }));
  check(
    'PC — 카드 부제 Lv.N · N위 통일 · 미니 국기 6개 · 배신 아이콘 칩',
    pcMap.subs.length === 4 && pcMap.subs.every((t) => /^Lv\.\d+ · \d+위$/.test(t)) && pcMap.flags === 6 && pcMap.betray >= 1,
    JSON.stringify(pcMap),
  );
  const ov = await overflow(pc);
  check('PC — 넘침 없음', ov.x <= 1 && ov.y <= 2, JSON.stringify(ov));
  await shot(pc, '09-living-pc');
}
{
  await loadState(pc, 'state-endgame');
  await tidy(pc);
  await shot(pc, '10-endgame-pc');
}
{
  await loadState(pc, 'state-r10-final');
  await tidy(pc);
  {
    const pass = pc.locator('.bact.act-pass');
    for (let i = 0; i < 4 && (await pass.isDisabled().catch(() => true)); i += 1) {
      await tidy(pc);
      await pc.waitForTimeout(300);
    }
    await pass.click({ timeout: 5000 }).catch(() => {});
  }
  await pc.waitForTimeout(1000);
  await pc.locator('.result-skip').click({ timeout: 3000 }).catch(() => {});
  await pc.waitForTimeout(1200);
  await shot(pc, '11-result-pc');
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
