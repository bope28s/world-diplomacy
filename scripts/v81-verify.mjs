/**
 * v8.1 UI 검증 — 독일 유지비 표시(3 vs 공통 4) · 남아공 Lv.3 성장형 ⚡/🔬 선택 · 원조 요청 보유량/대기 문구 ·
 * 결과 화면 '미달성' · 홈 문구 정리 · standalone 여백.
 *
 *   npx tsx scripts/v81-states.ts            # 검증용 상태 4개 생성(먼저)
 *   node scripts/v81-verify.mjs              # dist 로컬 서버(모바일 360×700 + PC 1280×800)
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v81-verify.mjs   # 라이브
 *   WD_STANDALONE=1 ...                      # standalone(홈 화면 추가) 여백까지 측정
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const PORT = Number(process.env.PORT ?? 4194);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v81';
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

const SIZES = (process.env.WD_SIZES ?? '360x700,1280x800').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});
const DE = JSON.parse(fs.readFileSync('scripts/tmp-v81-de.json', 'utf8'));
const ZA = JSON.parse(fs.readFileSync('scripts/tmp-v81-za.json', 'utf8'));
const AID = JSON.parse(fs.readFileSync('scripts/tmp-v81-aid.json', 'utf8'));
const AIDOPEN = JSON.parse(fs.readFileSync('scripts/tmp-v81-aidopen.json', 'utf8'));
const LAST = JSON.parse(fs.readFileSync('scripts/tmp-v81-last.json', 'utf8'));

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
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

/** standalone(홈 화면 추가) 흉내 — 실제 CSS의 display-mode 조건을 all로 바꾼다 */
const applyStandalone = (p) =>
  p.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(rules ?? [])) {
        if (rule.type === CSSRule.MEDIA_RULE && /display-mode:\s*standalone/.test(rule.conditionText)) {
          rule.media.mediaText = 'all';
        }
      }
    }
  });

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
  const overlays = () => p.locator('.overlay').count();
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await overlays()); i += 1) {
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
    await wait(500);
    if (state && state.phase !== 'finished') {
      const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
      if (await resume.count()) {
        await resume.first().click();
        await wait(1100);
      }
    }
    await wait(300);
  };
  const state = () =>
    p.evaluate(() => {
      const raw = localStorage.getItem('wd.game.v7');
      return raw ? JSON.parse(raw) : null;
    });
  const clickText = async (sel, text) => {
    const el = p.locator(sel, { hasText: text }).first();
    if (await el.count()) {
      await el.click({ timeout: 4000 }).catch(() => {});
      await wait(350);
      return true;
    }
    return false;
  };

  /* ── 홈: 체크박스 제거·짧은 소개·메뉴 안내 ── */
  await load(null);
  await p.screenshot({ path: `${OUT}/${tag}-01-home.png` });
  push(tag, '홈 — 행동 추천 체크박스 없음', (await p.locator('.toggle-line').count()) === 0, `${await p.locator('.toggle-line').count()}개`);
  const homeText = await p.locator('.home').innerText();
  push(tag, '홈 — 참고 안내는 메뉴 안내로', /메뉴/.test(homeText), '');
  push(tag, '홈 — v8.1 표기', /v8\.1/.test(homeText), '');

  /* ── 독일 Lv.2 유지비: 이번 R9 🔬2 (공통 3) · 다음 R10 🔬3 (공통 4) ── */
  await load(DE);
  await closeAll();
  await p.locator('.bd-stars').click();
  await wait(450);
  const starText = await p.locator('.overlay').first().innerText();
  const roundRow = await p
    .locator('.sb-row', { hasText: '이번 라운드 유지비' })
    .first()
    .innerText()
    .catch(() => '');
  push(tag, '독일 — 별 내역에 이번 유지비 🔬2 (공통 3)', /🔬2/.test(roundRow), roundRow.replace(/\n/g, ' | '));
  push(tag, '독일 — 다음 라운드 🔬3 (공통 4)', /다음 라운드/.test(roundRow) && /🔬3/.test(roundRow), '');
  push(tag, '독일 — 다음 라운드에 🔬4 없음', !/🔬4/.test(roundRow), '');
  push(tag, '독일 — 별 내역 열림', /유지비/.test(starText), '');
  await p.screenshot({ path: `${OUT}/${tag}-02-de-star.png` });
  await closeAll();

  // 나라 전황 시트 — 4종 유지비가 모두 보인다
  await p.locator('.bc').filter({ hasText: '독일' }).first().click();
  await wait(450);
  const csText = await p.locator('.overlay').first().innerText();
  const csNote = await p.locator('.cs-note').first().innerText().catch(() => '');
  push(tag, '독일 — 전황 유지비 4종 표시', /💰3/.test(csNote) && /🌾3/.test(csNote) && /⚡2/.test(csNote) && /🔬2/.test(csNote), csNote);
  push(tag, '독일 — 전황 시트 열림', /유지비/.test(csText), '');
  await p.screenshot({ path: `${OUT}/${tag}-03-de-country.png` });
  await closeAll();

  /* ── 남아공 Lv.3 — 경제 성장형에서 ⚡/🔬 선택, 영향력형에서는 숨김 ── */
  await load(ZA);
  await closeAll();
  const zaBefore = await state();
  const zaMeBefore = zaBefore.players.find((x) => x.id === zaBefore.myId);
  await p.locator('.brs-dev').click();
  await wait(500);
  const pickCount = await p.locator('.seg button', { hasText: '생산' }).count().catch(() => 0);
  void pickCount;
  const zaSeg = p.locator('.seg button', { hasText: '기술 +1' });
  push(tag, '남아공 — 성장형에서 ⚡/🔬 선택 보임', (await zaSeg.count()) === 1, `${await zaSeg.count()}개`);
  await p.screenshot({ path: `${OUT}/${tag}-04-za-growth.png` });
  await zaSeg.first().click();
  await wait(200);
  const growthCard = await p.locator('.branch-card.is-on').first().innerText();
  push(tag, '남아공 — 고른 🔬이 성장형 카드에 반영', /🔬/.test(growthCard) && /생산 \+1/.test(growthCard), growthCard.replace(/\n/g, ' | '));
  await p.locator('.branch-card', { hasText: '국제 영향력형' }).first().click();
  await wait(250);
  push(tag, '남아공 — 영향력형에서는 선택 숨김', (await p.locator('.seg button', { hasText: '기술 +1' }).count()) === 0, '');
  await p.screenshot({ path: `${OUT}/${tag}-05-za-influence.png` });
  await p.locator('.branch-card', { hasText: '경제 성장형' }).first().click();
  await wait(250);
  await p.locator('.sheet-cta .btn-primary').last().click();
  await wait(1000);
  const zaAfter = await state();
  const zaMeAfter = zaAfter.players.find((x) => x.id === zaAfter.myId);
  push(tag, '남아공 — Lv.3 도달', zaMeAfter.dev === 3, `Lv${zaMeBefore.dev}→Lv${zaMeAfter.dev}`);
  push(tag, '남아공 — 성장형 저장', zaMeAfter.branchChoice === 'growth', String(zaMeAfter.branchChoice));
  push(tag, '남아공 — 고른 🔬 생산 +1 저장', (zaMeAfter.pendingBonus.tech ?? 0) === 1, JSON.stringify(zaMeAfter.pendingBonus));
  await p.screenshot({ path: `${OUT}/${tag}-06-za-done.png` });
  await closeAll();

  /* ── 원조 요청 시트 — 상대 보유량 표시 ── */
  await load(AIDOPEN);
  await closeAll();
  const meRes = AIDOPEN.players.find((x) => x.id === AIDOPEN.myId).res;
  await p.locator('.bact.act-aid').click({ timeout: 5000 }).catch(() => {});
  await wait(500);
  await clickText('.aid-seg button', '원조 요청');
  await wait(350);
  const aidHead = await p.locator('.tb-head').first().innerText();
  const allyId = AIDOPEN.players.find((x) => x.id !== AIDOPEN.myId && x.id === AIDOPEN.players.find((y) => y.id === AIDOPEN.myId).allyIds?.[0]);
  const ally = allyId ?? AIDOPEN.players.find((x) => x.id !== AIDOPEN.myId);
  const allyRes = ally.res;
  const showsAlly = `💰${allyRes.money} 🌾${allyRes.food} ⚡${allyRes.energy} 🔬${allyRes.tech}`;
  const showsMine = `💰${meRes.money} 🌾${meRes.food} ⚡${meRes.energy} 🔬${meRes.tech}`;
  push(tag, '원조 요청 — 상대 보유량 표시', aidHead.includes(showsAlly) || aidHead.replace(/\s+/g, ' ').includes(showsAlly), aidHead.replace(/\n/g, ' | '));
  push(tag, '원조 요청 — 내 보유량이 아니라 상대 보유', !aidHead.replace(/\s+/g, ' ').includes(`내 보유 ${showsMine}`), showsMine);
  await p.screenshot({ path: `${OUT}/${tag}-07-aid-request.png` });
  await closeAll();

  /* ── 남의 원조 응답 대기 — '동맹 협상'이 아니라 '원조 협상' ── */
  await load(AID);
  await wait(600);
  const turnText = await p.locator('.bd-turn').first().innerText();
  push(tag, '대기 문구 — 원조 협상', /원조 협상/.test(turnText), turnText.replace(/\n/g, ' | '));
  push(tag, '대기 문구 — 동맹 협상 아님', !/동맹 협상/.test(turnText), '');
  await p.screenshot({ path: `${OUT}/${tag}-08-aid-wait.png` });

  /* ── 결과 화면 — R10 마지막 턴 패스 → '미달성' · 중복 통계 없음 ── */
  await load(LAST);
  await closeAll();
  await p.locator('.bt-pass').click({ timeout: 5000 }).catch(() => {});
  await wait(600);
  for (let i = 0; i < 6 && !(await p.locator('.result').count()); i += 1) {
    await closeAll();
    await p.locator('.overlay .btn-primary').last().click({ timeout: 3000 }).catch(() => {});
    await wait(600);
  }
  await wait(2600);
  const resText = await p.locator('.result').first().innerText();
  push(tag, '결과 — 미달성 문구', /미달성/.test(resText), '');
  push(tag, '결과 — 옛 문구 실패 없음', !/실패/.test(resText), '');
  push(tag, '결과 — 중복 통계(result-stats) 없음', (await p.locator('.result-stats').count()) === 0, `${await p.locator('.result-stats').count()}개`);
  push(tag, '결과 — 활동 내역 칩 유지', (await p.locator('.title-chip').count()) >= 3, `${await p.locator('.title-chip').count()}개`);
  await p.screenshot({ path: `${OUT}/${tag}-09-result.png`, fullPage: true });
  await closeAll();

  /* ── 메뉴 — 참고 안내 켜고 끄기 ── */
  await load(ZA);
  await closeAll();
  const menuBtn = p.locator('.bd-menu, button[aria-label*="메뉴"]').first();
  if (await menuBtn.count()) {
    await menuBtn.click({ timeout: 4000 }).catch(() => {});
    await wait(400);
  }
  if (await overlays()) {
    const toggle = p.locator('.overlay .toggle-line input');
    const has = await toggle.count();
    if (has) {
      const before = await toggle.first().isChecked();
      await toggle.first().click();
      await wait(250);
      const afterState = await state();
      const adv = afterState.players.find((x) => x.id === afterState.myId).advisor;
      push(tag, '메뉴 — 참고 안내 토글 저장', adv === !before, `before=${before} after=${adv}`);
      await p.screenshot({ path: `${OUT}/${tag}-10-menu.png` });
      await toggle.first().click();
      await wait(200);
    } else {
      push(tag, '메뉴 — 참고 안내 토글 존재', false, 'toggle-line 없음');
    }
  } else {
    console.log('  (메뉴 버튼을 찾지 못해 토글 검사 생략)');
  }
  await closeAll();

  /* ── standalone 여백 ── */
  if (process.env.WD_STANDALONE === '1') {
    await load(DE);
    await closeAll();
    await applyStandalone(p);
    await wait(300);
    const box = await p.evaluate(() => {
      const b = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1) };
      };
      return { VH: window.innerHeight, top: b('.bd-top'), rank: b('.bd-rank'), dock: b('.bd-actions'), turn: b('.bd-turn') };
    });
    push(tag, 'standalone — 상단 헤더 잘리지 않음', !!box.top && box.top.top >= 0, JSON.stringify(box.top));
    push(tag, 'standalone — 나라 카드 잘리지 않음', !!box.rank && box.rank.top >= (box.top?.bottom ?? 0) - 0.5, JSON.stringify(box.rank));
    push(tag, 'standalone — 하단 버튼 잘리지 않음', !!box.dock && box.dock.bottom <= box.VH + 0.5, `${JSON.stringify(box.dock)} / VH ${box.VH}`);
    await p.screenshot({ path: `${OUT}/${tag}-11-standalone.png` });
  }

  await ctx.close();
}

await browser.close();
if (!REMOTE) server.close();

console.log('\n════════ 결과');
console.log(`검사 ${results.length}건 · 실패 ${failures}건`);
if (errors.length) {
  console.log(`콘솔 오류 ${errors.length}건:`);
  for (const e of [...new Set(errors)].slice(0, 10)) console.log('  •', e);
} else {
  console.log('콘솔 오류 0건 ✔');
}
const failed = results.filter((r) => !r.ok);
if (failed.length) {
  for (const f of failed) console.log(`  ✗ [${f.tag}] ${f.name} ${f.detail}`);
  process.exit(1);
}
if (errors.length) process.exit(1);
console.log('v8.1 UI 검증 통과 ✔');
