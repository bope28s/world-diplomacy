/**
 * v7.3 UI 검증 — 인라인 SVG 국기 · 시트 그립바 1개 · 원조 동맹국 한정/3R 쿨타임 · R10 유지비.
 *
 *   node scripts/v73-verify.mjs                       # dist를 로컬 서버로 띄워 검증(모바일+PC)
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v73-verify.mjs   # 라이브 검증
 *   WD_URL=... LIVE=1 node scripts/v73-verify.mjs     # 라이브 + 10라운드 완주
 *
 * 모바일 360×700 · PC 1280×800 두 뷰포트에서
 *   · 나라 이름이 나오는 모든 곳에 <svg class="cflag">가 그려지고 크기가 0이 아닌지
 *   · 이모지 국기 글자(KR/US…)가 남아 있지 않은지
 *   · 바텀시트마다 .sheet-grip이 정확히 1개인지
 *   · 원조 시트의 동맹국 한정 안내·비활성 표시·재원조 라운드 표기
 *   · R9 상태의 자원 상세에 다음 라운드 R10 유지비 ⚡4·🔬4
 *   · 결과 화면의 국기 SVG
 * 를 재고 스크린샷을 남긴다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const LIVE = process.env.LIVE === '1';
const PORT = Number(process.env.PORT ?? 4193);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v73';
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

let server = null;
if (!REMOTE) {
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
}
const BASE = REMOTE || `http://127.0.0.1:${PORT}/`;
const PLAY = JSON.parse(fs.readFileSync('scripts/tmp-v72-play.json', 'utf8'));
const BID = JSON.parse(fs.readFileSync('scripts/tmp-v72-bid.json', 'utf8'));
const ALLY = JSON.parse(fs.readFileSync('scripts/tmp-v73-ally.json', 'utf8'));
const R9 = JSON.parse(fs.readFileSync('scripts/tmp-v73-r9.json', 'utf8'));
const FINAL = JSON.parse(fs.readFileSync('log/final-state.json', 'utf8'));
FINAL.players[0].res = { money: 40, food: 10, energy: 10, tech: 10 };

const SIZES = (process.env.WD_SIZES ?? '360x700,1280x800').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});

const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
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

/** 국기 SVG·이모지 잔재·그립바 수를 한 번에 잰다 */
const probe = (p, sel) =>
  p.evaluate((sel) => {
    const root = sel ? document.querySelector(sel) : document;
    if (!root) return { missing: true };
    const svgs = [...root.querySelectorAll('svg.cflag')];
    const boxes = svgs.map((s) => {
      const r = s.getBoundingClientRect();
      return { w: +r.width.toFixed(1), h: +r.height.toFixed(1), kids: s.childElementCount };
    });
    const tiny = boxes.filter((b) => b.w < 9 || b.h < 6).length;
    const empty = boxes.filter((b) => b.kids === 0).length;
    // 국기 자리(.cc-flag 등)에 이모지가 남아 'KR' 같은 글자가 되는지
    const holders = [...root.querySelectorAll('.cc-flag,.bc-flag,.marker-flag,.rflag,.pflag,.tc-flag,.rec-flag,.cs-flag')];
    const letters = holders.filter((h) => /^[A-Z]{2}$/.test((h.textContent ?? '').trim())).length;
    return {
      missing: false,
      flags: svgs.length,
      tiny,
      empty,
      letters,
      grips: root.querySelectorAll('.sheet-grip').length,
      // 엔진 문장에 남은 국기 이모지(있으면 Windows에서 KR 글자로 보인다)
      emoji: (root.innerText ?? '').match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu)?.length ?? 0,
      text: (root.innerText ?? '').replace(/\s+/g, ' ').slice(0, 4000),
    };
  }, sel);

for (const { w, h } of SIZES) {
  const tag = `${w}x${h}`;
  console.log(`\n═══ ${tag} — ${BASE}`);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await p.locator('.overlay').count()); i += 1) {
      await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
  };

  const load = async (state) => {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.evaluate((s) => {
      localStorage.clear();
      sessionStorage.clear();
      if (s) localStorage.setItem('wd.game.v7', JSON.stringify(s));
    }, state);
    await p.reload({ waitUntil: 'networkidle' });
    await wait(450);
    if (state) {
      const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
      if (await resume.count()) {
        await resume.first().click();
        await wait(1000);
      }
    }
  };

  /* ── 홈: 나라 카드 8개 국기 ── */
  await load(null);
  const home = await probe(p, '.home');
  push(tag, '홈 — 나라 카드 국기 SVG 8개', home.flags >= 8, `svg ${home.flags} · 작은 국기 ${home.tiny} · 빈 svg ${home.empty}`);
  push(tag, '홈 — 이모지 글자(KR…) 없음', home.letters === 0, `글자 ${home.letters}`);
  await p.screenshot({ path: `${OUT}/${tag}-01-home.png` });

  /* ── 게임: 2×2 카드·지도 마커 국기 ── */
  await load(PLAY);
  await closeAll();
  const board = await probe(p, '.bd');
  const cards = await p.locator('.bd-rank .bc-flag svg.cflag').count();
  const marks = await p.locator('.bd-map .marker-flag svg.cflag').count();
  push(tag, '게임 — 2×2 카드 국기 4개', cards === 4, `${cards}개`);
  push(tag, '게임 — 지도 마커 국기 4개', marks === 4, `${marks}개`);
  push(tag, '게임 — 속보에 이모지 국기 없음', board.emoji === 0, `이모지 ${board.emoji}`);
  await p.screenshot({ path: `${OUT}/${tag}-02-board.png` });

  /* ── 나라 전황 시트: 그립바 1개 + 국기 ── */
  await p.locator('.bd-rank .bc').nth(1).click();
  await wait(500);
  const cs = await probe(p, '.sheet');
  push(tag, '나라 전황 — 그립바 1개', cs.grips === 1, `${cs.grips}개`);
  push(tag, '나라 전황 — 국기 SVG', cs.flags >= 1, `${cs.flags}개`);
  await p.screenshot({ path: `${OUT}/${tag}-03-country.png` });
  await closeAll();

  /* ── 원조 시트(동맹 없음): 안내 + 비활성 ── */
  await p.locator('.bact.act-aid').click();
  await wait(500);
  const aid0 = await probe(p, '.sheet');
  const aidBtn = p.locator('.bact.act-aid em');
  const aidBtnText = (await aidBtn.count()) ? (await aidBtn.first().innerText()).trim() : '';
  push(tag, '원조(동맹 0) — 안내 문구', /동맹국이 없습니다/.test(aid0.text), 'aid-need-ally');
  const dis = await p.locator('.sheet .rival-row .rival[disabled]').count();
  const all = await p.locator('.sheet .rival-row .rival').count();
  push(tag, '원조(동맹 0) — 미동맹국 전부 비활성', dis === all && all > 0, `${dis}/${all}`);
  push(tag, '원조(동맹 0) — 실행 버튼 잠김', await p.locator('.sheet .sheet-cta .btn-primary').first().isDisabled());
  push(tag, '원조 — 시트 그립바 1개', aid0.grips === 1, `${aid0.grips}개`);
  if (w < 600) push(tag, '원조 버튼 — "동맹 필요" 표시', /동맹 필요/.test(aidBtnText), aidBtnText);
  await p.screenshot({ path: `${OUT}/${tag}-04-aid-none.png` });
  await closeAll();

  /* ── 원조 시트(동맹 2): 쿨타임 표기·동맹국만 활성 ── */
  await load(ALLY);
  await closeAll();
  await p.locator('.bact.act-aid').click();
  await wait(500);
  const aid1 = await probe(p, '.sheet');
  const enabled = await p.locator('.sheet .rival-row .rival:not([disabled])').count();
  push(tag, '원조(동맹 2) — 동맹국만 선택 가능', enabled === 2, `활성 ${enabled}`);
  push(tag, '원조 — 동맹국 한정·3R 쿨타임 표기', /동맹국만 · 같은 나라 3라운드 뒤/.test(aid1.text), '');
  push(tag, '원조 — 재원조 가능 라운드 표기(R5~)', /R5~/.test(aid1.text), '');
  await p.screenshot({ path: `${OUT}/${tag}-05-aid-ally.png` });
  await closeAll();

  /* ── 자원 상세(R9): 다음 라운드 R10 유지비 ⚡4·🔬4 + 그립바 1개 ── */
  await load(R9);
  await closeAll();
  await p.locator('.bd-res .brs').first().click();
  await wait(450);
  const res = await probe(p, '.sheet');
  push(tag, '자원 상세 — 그립바 1개', res.grips === 1, `${res.grips}개`);
  push(tag, '자원 상세 — 다음 라운드 R10 ⚡4·🔬4', /⚡4/.test(res.text) && /🔬4/.test(res.text), '');
  await p.screenshot({ path: `${OUT}/${tag}-06-res-r10.png` });
  await closeAll();

  /* ── 비밀임무 시트 그립바 1개 ── */
  await p.locator('.bd-goal').click();
  await wait(450);
  const goal = await probe(p, '.sheet');
  push(tag, '비밀임무 — 그립바 1개', goal.grips === 1, `${goal.grips}개`);
  await p.screenshot({ path: `${OUT}/${tag}-07-goal.png` });
  await closeAll();

  /* ── 입찰 시트 그립바 1개 + 국기 ── */
  await load(BID);
  await closeAll();
  await p.locator('.bd-contract.is-open').click();
  await wait(450);
  const bid = await probe(p, '.sheet');
  push(tag, '입찰 — 그립바 1개', bid.grips === 1, `${bid.grips}개`);
  push(tag, '입찰 — 국기 SVG 4개', bid.flags >= 4, `${bid.flags}개`);
  await p.screenshot({ path: `${OUT}/${tag}-08-bid.png` });
  await closeAll();

  /* ── 결과 화면: 국기 SVG ── */
  await load(FINAL);
  await closeAll();
  const pass = p.locator('.bt-pass');
  if (await pass.count()) await pass.first().click().catch(() => {});
  await p.waitForSelector('.result', { timeout: 40000 }).catch(() => {});
  await wait(3200);
  const result = await probe(p, '.result');
  const rflags = await p.locator('.result .rflag svg.cflag').count();
  push(tag, '결과 — 순위 국기 SVG 4개', rflags === 4, `${rflags}개`);
  push(tag, '결과 — 이모지 글자 없음', result.letters === 0 && result.emoji === 0, `글자 ${result.letters}·이모지 ${result.emoji}`);
  await p.screenshot({ path: `${OUT}/${tag}-09-result.png`, fullPage: false });

  /* ── 온라인 입장 화면 국기 ── */
  await load(null);
  await closeAll();
  await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await wait(200);
  await p.locator('.home-cta .btn-primary').first().click();
  await wait(1200);
  const online = await probe(p, '.home');
  push(tag, '온라인 입장 — 국기 SVG', online.flags >= 8, `${online.flags}개`);
  await p.screenshot({ path: `${OUT}/${tag}-10-online.png` });

  await ctx.close();
}

/* ── 라이브 10라운드 완주(요청 시) ── */
let playthrough = null;
if (LIVE) {
  console.log('\n═══ 라이브 10라운드 완주');
  const ctx = await browser.newContext({
    viewport: { width: 400, height: 820 },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(`[play] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[play] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const st = () =>
    p.evaluate(() => {
      const raw = localStorage.getItem('wd.game.v7');
      return raw ? JSON.parse(raw) : null;
    });
  const closeSheet = async () => {
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    await wait(180);
  };
  const dismissDeal = async () => {
    const box = p.locator('.overlay[aria-label*="협상"]');
    if (!(await box.count())) return false;
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    await wait(320);
    return true;
  };
  const dismissBid = async () => {
    const btn = p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary');
    if (await btn.count()) {
      await btn.first().click().catch(() => {});
      await wait(280);
      return true;
    }
    return false;
  };
  /**
   * 어떤 팝업이 떠 있어도 진행을 막지 않게 정리한다.
   *  · 즉시 협상 → 거절 / · 입찰 결과 → 확인 / · 입찰 공고 등 → Esc
   */
  const handleOverlay = async () => {
    if (!(await p.locator('.overlay').count())) return false;
    if (await dismissDeal()) return true;
    if (await dismissBid()) return true;
    await p.keyboard.press('Escape').catch(() => {});
    await wait(260);
    return true;
  };

  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await wait(700);
  await p.locator('.home-cta .btn-primary').click();
  await wait(600);
  await p.locator('.goal-card').first().click();
  await wait(2200);

  let guard = 0;
  let acts = 0;
  const rounds = [];
  let lastRound = 0;
  const stalls = [];
  while (guard < 400) {
    guard += 1;
    if (await p.locator('.result').count()) break;
    if (await handleOverlay()) continue;
    const s = await st();
    if (!s) {
      await wait(220);
      continue;
    }
    if (s.phase === 'finished') break;
    if (s.phase === 'goal') {
      if (await p.locator('.goal-card').count()) await p.locator('.goal-card').first().click();
      await wait(400);
      continue;
    }
    if (s.round !== lastRound) {
      lastRound = s.round;
      rounds.push(s.round);
    }
    if (s.activeId !== s.myId) {
      await wait(180);
      continue;
    }
    const c = s.contract;
    const mine = s.players.find((x) => x.id === s.myId);
    if (c && c.round === s.round && !c.submitted.includes(s.myId) && mine.res[c.resource] >= c.minBid) {
      if (await p.locator('.bd-contract').count()) {
        await p.locator('.bd-contract').click();
        await wait(280);
        const btn = p.locator('.sheet .btn-primary', { hasText: '비공개 입찰' });
        if ((await btn.count()) && !(await btn.first().isDisabled())) {
          await btn.first().click().catch(() => {});
          acts += 1;
          await wait(800);
          await dismissBid();
          await closeSheet();
          continue;
        }
        await closeSheet();
      }
    }
    const dev = p.locator('.bact.act-dev');
    if ((await dev.count()) && !(await dev.isDisabled())) {
      await dev.click();
      await wait(240);
      const go = p.locator('.modal .btn-primary', { hasText: '발전하기' });
      if (await go.count()) {
        await go.first().click();
        acts += 1;
        await wait(650);
        await dismissBid();
        continue;
      }
      await closeSheet();
    }
    const passBtn = p.locator('.bt-pass');
    if (await passBtn.count()) {
      await passBtn.click().catch(() => {});
      acts += 1;
      await wait(420);
    } else {
      stalls.push(`R${s.round} 내 차례인데 패스 버튼 없음`);
      await wait(180);
    }
  }
  await wait(600);
  const finished = (await p.locator('.result').count()) > 0;
  const hero = finished ? await p.locator('.result-hero h1').first().innerText().catch(() => '') : '';
  const rflags = await p.locator('.result .rflag svg.cflag').count();
  playthrough = { rounds, acts, finished, hero, rflags, stalls: stalls.slice(0, 5) };
  push('live', '10라운드 완주', finished, `라운드 ${rounds.join(',')} · 행동 ${acts} · ${hero.trim()}`);
  push('live', '결과 화면 국기 SVG 4개', rflags === 4, `${rflags}개`);
  await p.screenshot({ path: `${OUT}/live-result.png` });
  await ctx.close();
}

console.log(`\n총 점검 ${results.length}건 · 실패 ${failures}건 · 콘솔 오류 ${errors.length}건`);
if (errors.length) for (const e of errors.slice(0, 8)) console.log('  ' + e);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ base: BASE, results, errors, playthrough }, null, 1));

await browser.close();
if (server) server.close();
process.exit(failures || errors.length ? 1 : 0);
