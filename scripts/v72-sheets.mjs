/**
 * v7.2 바텀시트 하단 잘림 검증 — 실물 안드로이드 PWA(standalone) 흉내.
 *
 * dist를 띄우고 `@media (display-mode: standalone)` 블록을 강제 적용한 뒤
 * 모든 바텀시트를 열어, 시트를 끝까지 스크롤했을 때
 *   · 마지막 글자/버튼 아래로 남는 여백(clearance)이 50px(안드로이드 내비게이션 바) 이상인지
 *   · 고정 실행 버튼(.sheet-cta)의 패딩·위치가 의도대로인지
 * 를 잰다. browser 모드도 같이 재서 회귀가 없는지 본다.
 *
 *   npx tsx scripts/v72-states.ts                          (검증용 상태 2개 생성)
 *   npx tsx scripts/make-final-state.ts > log/final-state.json
 *   node scripts/v72-sheets.mjs                            (360×700 · 390×844, standalone+browser)
 *   WD_SIZES=360x700 WD_MODES=standalone node scripts/v72-sheets.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4181);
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

const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const URL_BASE = process.env.WD_URL ?? `http://127.0.0.1:${PORT}/`;

const OUT = process.env.OUT ?? 'screens/v72';
fs.mkdirSync(OUT, { recursive: true });

const SIZES = (process.env.WD_SIZES ?? '360x700,390x844').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});
const MODES = (process.env.WD_MODES ?? 'standalone,browser').split(',');
/** 안드로이드 내비게이션 바가 덮는 높이 — 이만큼은 비워야 버튼이 안 가린다 */
const NAV = Number(process.env.WD_NAV ?? 50);

const PLAY = JSON.parse(fs.readFileSync('scripts/tmp-v72-play.json', 'utf8'));
const BID = JSON.parse(fs.readFileSync('scripts/tmp-v72-bid.json', 'utf8'));
const FINAL = JSON.parse(fs.readFileSync('log/final-state.json', 'utf8'));
FINAL.players[0].res = { money: 40, food: 10, energy: 10, tech: 10 };

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const applyStandalone = (p) =>
  p.evaluate(() => {
    const hits = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of Array.from(rules ?? [])) {
        if (rule.type === CSSRule.MEDIA_RULE && /display-mode:\s*standalone/.test(rule.conditionText)) {
          hits.push(rule.conditionText);
          rule.media.mediaText = 'all';
        }
      }
    }
    return hits;
  });

/** 시트를 끝까지 스크롤한 뒤 하단 여백·고정 버튼 상태를 잰다 */
const probe = (p, rootSel) =>
  p.evaluate((rootSel) => {
    const VH = window.innerHeight;
    const VW = window.innerWidth;
    const root = document.querySelector(rootSel);
    if (!root) return { missing: true, VH, VW };
    if (root.classList.contains('sheet')) root.scrollTop = root.scrollHeight;
    const cs = getComputedStyle(root);
    const rr = root.getBoundingClientRect();
    const out = {
      VH,
      VW,
      root: {
        cls: root.className,
        top: +rr.top.toFixed(1),
        bottom: +rr.bottom.toFixed(1),
        padBottom: cs.paddingBottom,
        scrollH: root.scrollHeight,
        clientH: root.clientHeight,
        overflowY: cs.overflowY,
      },
    };
    const cta = root.querySelector(':scope > .sheet-cta');
    if (cta) {
      const r = cta.getBoundingClientRect();
      out.cta = {
        top: +r.top.toFixed(1),
        bottom: +r.bottom.toFixed(1),
        padBottom: getComputedStyle(cta).paddingBottom,
        position: getComputedStyle(cta).position,
      };
    }
    // 고정 버튼 컨테이너 자체는 화면 끝까지 늘어나므로(그 안쪽 패딩이 안전 여백)
    // 후보에서 빼고, 그 안의 버튼·글자까지 포함해 "실제 보이는 마지막 것"을 잡는다
    let lowest = -Infinity;
    let lowestWho = '';
    for (const el of root.querySelectorAll('*')) {
      if (el.classList.contains('sheet-cta')) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 1 || r.width < 1) continue;
      if (r.bottom > lowest) {
        lowest = r.bottom;
        lowestWho = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 24)}`;
      }
    }
    let btn = -Infinity;
    let btnTx = '';
    for (const el of root.querySelectorAll('button')) {
      const r = el.getBoundingClientRect();
      if (r.height < 1) continue;
      if (r.bottom > btn) {
        btn = r.bottom;
        btnTx = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
      }
    }
    out.lowest = { bottom: +lowest.toFixed(1), who: lowestWho };
    out.lowestButton = btnTx ? { bottom: +btn.toFixed(1), text: btnTx } : null;
    out.clearance = +(VH - Math.max(lowest, btn)).toFixed(1);
    out.title = (root.querySelector('.sheet-head h3, h3')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return out;
  }, rootSel);

const results = [];
const errors = [];
let failures = 0;

for (const mode of MODES) {
  for (const { w, h } of SIZES) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
      locale: 'ko-KR',
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`[${mode} ${w}x${h}] pageerror: ${e.message.slice(0, 200)}`));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[${mode} ${w}x${h}] console: ${m.text().slice(0, 200)}`);
    });
    const wait = (ms) => p.waitForTimeout(ms);
    const tag = `${mode}-${w}x${h}`;

    const load = async (state) => {
      await p.goto(URL_BASE, { waitUntil: 'networkidle' });
      await p.evaluate((s) => {
        localStorage.clear();
        sessionStorage.clear();
        if (s) localStorage.setItem('wd.game.v7', JSON.stringify(s));
      }, state);
      await p.reload({ waitUntil: 'networkidle' });
      await wait(400);
      if (mode === 'standalone') await applyStandalone(p);
      if (state) {
        const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
        if (await resume.count()) {
          await resume.first().click();
          await wait(900);
        }
      }
    };

    const closeAll = async () => {
      for (let i = 0; i < 3 && (await p.locator('.overlay').count()); i += 1) {
        await p.keyboard.press('Escape').catch(() => {});
        await wait(220);
      }
    };

    const check = async (label, sel, trigger, shotName) => {
      await closeAll();
      if (trigger) {
        const t = p.locator(trigger).first();
        if (!(await t.count())) {
          console.log(`  · ${label}: 트리거 없음(${trigger}) — 건너뜀`);
          return;
        }
        await t.click();
        await wait(500);
      }
      const m = await probe(p, sel);
      if (m.missing) {
        console.log(`  · ${label}: ${sel} 없음`);
        failures += 1;
        return;
      }
      const limit = mode === 'standalone' ? NAV : 2;
      const ok = m.clearance >= limit - 1;
      if (!ok) failures += 1;
      results.push({
        tag,
        label,
        ok,
        clearance: m.clearance,
        sheetPad: m.root.padBottom,
        ctaPad: m.cta?.padBottom ?? null,
        ctaPosition: m.cta?.position ?? null,
        scroll: `${m.root.scrollH}/${m.root.clientH}`,
        lowest: m.lowest,
        lowestButton: m.lowestButton,
        mode,
        size: `${w}x${h}`,
      });
      console.log(
        `  ${ok ? '✅' : '❌'} ${label.padEnd(10)} clearance=${String(m.clearance).padStart(6)}px` +
          `  sheetPad=${m.root.padBottom}` +
          (m.cta ? `  ctaPad=${m.cta.padBottom} (${m.cta.position})` : '  (고정 버튼 없음)') +
          `  마지막=${m.lowest.who}`,
      );
      if (shotName) await p.screenshot({ path: `${OUT}/${shotName}-${tag}.png` });
    };

    console.log(`\n═══ [${mode}] ${w}×${h}`);

    /* ── 2라운드 상태: 무역·원조·외교·전황·자원·비밀임무·속보·성장 별 ── */
    await load(PLAY);
    await closeAll();
    await check('무역', '.sheet', '.bact.act-trade', '01-trade');
    await check('원조', '.sheet', '.bact.act-aid', '02-aid');
    await check('외교', '.sheet', '.bact.act-ally', '03-diplo');
    await check('나라 전황', '.sheet', '.bd-rank .bc', '04-country');
    await check('자원 상세', '.sheet', '.bd-res .brs', '05-res');
    await check('비밀임무', '.sheet', '.bd-goal', '06-goal');
    await check('외교 속보', '.sheet', '.bd-news', '07-news');
    await check('성장 별', '.sheet', '.bd-stars', '08-star');

    /* ── 3라운드 상태: 입찰 ── */
    await load(BID);
    await closeAll();
    await check('입찰', '.sheet', '.bd-contract.is-open', '09-bid');

    /* ── 결과 화면: 맨 아래 '새 게임 시작' ── */
    await load(FINAL);
    await closeAll();
    const pass = p.locator('.bt-pass');
    if (await pass.count()) await pass.first().click().catch(() => {});
    await p.waitForSelector('.result', { timeout: 30000 }).catch(() => {});
    await wait(2600);
    const res = await p.evaluate(() => {
      const el = document.querySelector('.result');
      if (!el) return { missing: true };
      el.scrollTop = el.scrollHeight;
      const btn = [...el.querySelectorAll('button')].pop();
      const r = btn?.getBoundingClientRect();
      return {
        padBottom: getComputedStyle(el).paddingBottom,
        btnText: (btn?.textContent ?? '').trim(),
        btnBottom: r ? +r.bottom.toFixed(1) : null,
        clearance: r ? +(innerHeight - r.bottom).toFixed(1) : null,
      };
    });
    const resOk = !res.missing && res.clearance >= (mode === 'standalone' ? NAV : 2) - 1;
    if (!resOk) failures += 1;
    results.push({ tag, label: '결과', ok: resOk, clearance: res.clearance, mode, size: `${w}x${h}` });
    console.log(
      `  ${resOk ? '✅' : '❌'} ${'결과'.padEnd(10)} clearance=${String(res.clearance).padStart(6)}px  pad=${res.padBottom}  버튼="${res.btnText}"`,
    );
    await p.screenshot({ path: `${OUT}/10-result-${tag}.png` });

    /* ── 온라인 대전 입장 화면(도크 없는 .home) ── */
    await load(null);
    await closeAll();
    await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
    await wait(200);
    await p.locator('.home-cta .btn-primary').first().click();
    await wait(900);
    const online = await p.evaluate(() => {
      const el = document.querySelector('.home');
      if (!el) return { missing: true };
      el.scrollTop = el.scrollHeight;
      const btns = [...el.querySelectorAll('button')];
      const btn = btns[btns.length - 1];
      const r = btn?.getBoundingClientRect();
      return {
        padBottom: getComputedStyle(el).paddingBottom,
        btnText: (btn?.textContent ?? '').trim(),
        clearance: r ? +(innerHeight - r.bottom).toFixed(1) : null,
      };
    });
    const onlineOk = !online.missing && online.clearance >= (mode === 'standalone' ? NAV : 2) - 1;
    if (!onlineOk) failures += 1;
    results.push({ tag, label: '온라인 입장', ok: onlineOk, clearance: online.clearance, mode, size: `${w}x${h}` });
    console.log(
      `  ${onlineOk ? '✅' : '❌'} ${'온라인 입장'.padEnd(10)} clearance=${String(online.clearance).padStart(6)}px  pad=${online.padBottom}  버튼="${online.btnText}"`,
    );
    await p.screenshot({ path: `${OUT}/11-online-${tag}.png` });

    await ctx.close();
  }
}

console.log(`\n총 점검 ${results.length}건 · 실패 ${failures}건`);
if (errors.length) {
  console.log(`콘솔/페이지 오류 ${errors.length}건:`);
  for (const e of errors.slice(0, 10)) console.log('  ' + e);
} else {
  console.log('콘솔·페이지 오류 0건 ✔');
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ results, errors }, null, 1));
await browser.close();
server.close();
process.exit(failures || errors.length ? 1 : 0);
