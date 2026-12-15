/**
 * 안드로이드 PWA(display-mode: standalone) 상·하단 잘림 측정.
 *
 * 실물 안드로이드에서 홈 화면에 추가한 PWA는 화면이 상태바·내비게이션 바 아래까지
 * 그려지는데 env(safe-area-inset-*)가 0px으로 보고된다. 이 스크립트는 그 상태를
 * 흉내 낸다 — CDP로 display-mode를 standalone으로 바꾸고, env()는 0(기본값)으로 둔다.
 *
 * 사용: node scripts/measure-standalone.mjs [WxH ...]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4191);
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
const URL = process.env.WD_URL ?? `http://127.0.0.1:${PORT}/`;

const VIEWPORTS = (process.argv.slice(2).length ? process.argv.slice(2) : ['360x760', '390x844']).map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});
const MODES = (process.env.WD_MODES ?? 'standalone,browser').split(',');

/**
 * Chromium은 display-mode 미디어 조건을 CDP로 흥내낼 수 없다(DevTools에도 없다).
 * 그래서 실제 CSS 파일에서 `@media (display-mode: standalone)` 블록을 찾아
 * mediaText를 'all'로 바꿔 “standalone일 때의 계산값”을 그대로 측정한다.
 * 조건문·선택자·값은 모두 빌드된 실제 CSS 그대로다.
 */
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
const OUT = process.env.OUT ?? 'screens/standalone';
// 상태바(≈24~30px)와 내비게이션 바(≈24~40px)를 넘기는 최소 확보 여백
const MIN_TOP = Number(process.env.MIN_TOP ?? 36);
const MIN_BOTTOM = Number(process.env.MIN_BOTTOM ?? 40);
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const measure = (p, sel) =>
  p.evaluate(
    ({ sel, MIN_TOP, MIN_BOTTOM }) => {
      const VW = window.innerWidth;
      const VH = window.innerHeight;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          top: +r.top.toFixed(1),
          bottom: +r.bottom.toFixed(1),
          left: +r.left.toFixed(1),
          right: +r.right.toFixed(1),
          h: +r.height.toFixed(1),
        };
      };
      const boxes = {};
      const els = {};
      for (const [name, q] of Object.entries(sel)) {
        els[name] = document.querySelector(q);
        boxes[name] = rect(els[name]);
      }
      const CONTAINERS = new Set(['app', 'bd']);
      const overlaps = [];
      const names = Object.keys(boxes).filter((n) => boxes[n] && !CONTAINERS.has(n));
      for (let i = 0; i < names.length; i += 1) {
        for (let j = i + 1; j < names.length; j += 1) {
          const ea = els[names[i]];
          const eb = els[names[j]];
          // 부모-자식(포함 관계)은 겹침이 아니다
          if (ea.contains(eb) || eb.contains(ea)) continue;
          const a = boxes[names[i]];
          const b = boxes[names[j]];
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 0.5 && oy > 0.5) overlaps.push({ a: names[i], b: names[j], ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
        }
      }
      const clipped = [];
      for (const [name, b] of Object.entries(boxes)) {
        if (!b) continue;
        if (b.top < -0.5) clipped.push({ el: name, edge: 'top', by: +(-b.top).toFixed(1) });
        if (b.bottom > VH + 0.5) clipped.push({ el: name, edge: 'bottom', by: +(b.bottom - VH).toFixed(1) });
      }
      const envProbe = getComputedStyle(document.documentElement);
      return {
        VW,
        VH,
        standalone: matchMedia('(display-mode: standalone)').matches,
        envTop: envProbe.getPropertyValue('--probe') || '',
        boxes,
        overlaps,
        clipped,
        doc: {
          scrollH: document.documentElement.scrollHeight,
          clientH: document.documentElement.clientHeight,
          scrollY: window.scrollY,
        },
        appH: document.querySelector('.app')?.getBoundingClientRect().height ?? null,
        ctaOpaque: (() => {
          const cta = document.querySelector('.home-cta');
          return cta ? getComputedStyle(cta).backgroundColor + ' / ' + getComputedStyle(cta).backgroundImage.slice(0, 60) : null;
        })(),
        MINS: { top: MIN_TOP, bottom: MIN_BOTTOM },
      };
    },
    { sel, MIN_TOP, MIN_BOTTOM },
  );

let problems = 0;
const row = (name, b) => (b ? `${name.padEnd(22)} top=${String(b.top).padStart(7)} bot=${String(b.bottom).padStart(7)} h=${String(b.h).padStart(6)}` : `${name.padEnd(22)} —`);

for (const mode of MODES) {
  for (const { w, h } of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
      locale: 'ko-KR',
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const p = await ctx.newPage();
    await p.goto(URL, { waitUntil: 'networkidle' });
    await p.evaluate(() => localStorage.clear());
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    let mediaHits = [];
    if (mode === 'standalone') mediaHits = await applyStandalone(p);

    const media = await p.evaluate(() => ({
      standalone: matchMedia('(display-mode: standalone)').matches,
      browser: matchMedia('(display-mode: browser)').matches,
      envTop: (() => {
        const d = document.createElement('div');
        d.style.cssText = 'position:fixed;top:env(safe-area-inset-top,0px);height:0;';
        document.body.appendChild(d);
        const v = d.getBoundingClientRect().top;
        d.remove();
        return v;
      })(),
      homePadTop: getComputedStyle(document.querySelector('.home')).paddingTop,
      homePadBottom: getComputedStyle(document.querySelector('.home')).paddingBottom,
    }));
    if (mode === 'standalone') console.log(`  [media] 강제 적용된 standalone 블록: ${JSON.stringify(mediaHits)}`);

    // ── 홈 화면 ──
    const homeSel = {
      hero: '.home-hero',
      eyebrow: '.home-hero .eyebrow',
      grid: '.country-grid',
      lastCard: '.country-grid .country-card:last-child',
      cta: '.home-cta',
      ctaPrimary: '.home-cta .btn-primary',
      foot: '.home-foot',
      app: '.app',
    };
    const home = await measure(p, homeSel);
    const heroGap = home.boxes.eyebrow ? home.boxes.eyebrow.top : null;
    const ctaGap = home.boxes.ctaPrimary ? home.VH - home.boxes.ctaPrimary.bottom : null;
    console.log(`\n═══ [${mode}] 홈 ${w}×${h}  (standalone=${media.standalone}, env-top=${media.envTop}, app=${home.appH}, .home pad=${media.homePadTop}/${media.homePadBottom})`);
    for (const [n, b] of Object.entries(home.boxes)) console.log('  ' + row(n, b));
    console.log(`  doc: scrollH=${home.doc.scrollH} clientH=${home.doc.clientH}`);
    console.log(`  상단 여백(hero eyebrow): ${heroGap}px  · 하단 여백(주 CTA): ${ctaGap}px`);
    console.log(`  overlaps: ${home.overlaps.length ? JSON.stringify(home.overlaps) : '0'}`);
    console.log(`  clipped : ${home.clipped.length ? JSON.stringify(home.clipped) : '0'} (스크롤 내용은 정상)`);
    // 홈은 스크롤 화면이므로 스크롤 내용 잘림은 정상. 고정 하단 도크와 상단 여백만 본다.
    const dockOver = home.boxes.ctaPrimary && home.boxes.ctaPrimary.bottom > home.VH + 0.5;
    const dockUnder = home.boxes.cta && home.boxes.cta.bottom > home.VH + 0.5;
    const homeBad =
      (mode === 'standalone' && heroGap < MIN_TOP) ||
      (mode === 'standalone' && ctaGap < MIN_BOTTOM) ||
      dockOver ||
      dockUnder;
    if (homeBad) problems += 1;
    console.log(`  → ${homeBad ? '❌ 기준 미달/잘림' : '✅ 통과'}`);
    await p.screenshot({ path: `${OUT}/home-${mode}-${w}x${h}.png` });

    // ── 게임 화면 ──
    await p.evaluate(() => localStorage.clear());
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForTimeout(300);
    if (mode === 'standalone') await applyStandalone(p);
    await p.locator('.home-cta .btn-primary').click();
    await p.waitForTimeout(600);
    await p.locator('.goal-card').first().click();
    await p.waitForTimeout(2600);
    for (let i = 0; i < 8; i += 1) {
      const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
      if (await rej.count()) {
        await rej.first().click().catch(() => {});
        await p.waitForTimeout(200);
      }
      const closeBtn = p.locator('.overlay .icon-btn');
      if (await closeBtn.count()) await closeBtn.first().click().catch(() => {});
      if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
      const pass = p.locator('.bt-pass');
      if (await pass.count()) await pass.click().catch(() => {});
      await p.waitForTimeout(350);
    }
    for (let i = 0; i < 4 && (await p.locator('.overlay').count()); i += 1) {
      const no = p.locator('.overlay button', { hasText: '거절' });
      if (await no.count()) await no.first().click().catch(() => {});
      else await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(400);
    }
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    await p.waitForTimeout(400);
    // 마지막 스크린샷 직전에도 팝업이 없도록 한 번 더
    for (let i = 0; i < 3 && (await p.locator('.overlay').count()); i += 1) {
      await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(250);
    }

    const gameSel = {
      top: '.bd-top',
      id: '.bd-id',
      rank: '.bd-rank',
      res: '.bd-res',
      map: '.bd-map',
      news: '.bd-news',
      advisor: '.bd-advisor',
      turn: '.bd-turn',
      actions: '.bd-actions',
      lastAct: '.bd-actions .bact:last-child',
      bd: '.bd.v51',
      app: '.app',
    };
    const game = await measure(p, gameSel);
    const topGap = game.boxes.top ? game.boxes.top.top : null;
    const deckGap = game.boxes.actions ? game.VH - game.boxes.actions.bottom : null;
    console.log(`\n═══ [${mode}] 게임 ${w}×${h}  (standalone=${media.standalone}, app=${game.appH}, .bd pad=${await p.evaluate(() => { const el = document.querySelector('.bd.v51'); const s = getComputedStyle(el); return s.paddingTop + '/' + s.paddingBottom; })})`);
    for (const [n, b] of Object.entries(game.boxes)) console.log('  ' + row(n, b));
    console.log(`  bd scroll: ${await p.evaluate(() => { const el = document.querySelector('.bd.v51'); return el ? `${el.scrollHeight}/${el.clientHeight} (${getComputedStyle(el).overflowY})` : '—'; })}`);
    console.log(`  상단 여백(.bd-top): ${topGap}px  · 하단 여백(.bd-actions): ${deckGap}px`);
    console.log(`  overlaps: ${game.overlaps.length ? JSON.stringify(game.overlaps) : '0'}`);
    console.log(`  clipped : ${game.clipped.length ? JSON.stringify(game.clipped) : '0'}`);
    const gameBad =
      (mode === 'standalone' && topGap < MIN_TOP) || (mode === 'standalone' && deckGap < MIN_BOTTOM) || game.clipped.length || game.overlaps.length;
    if (gameBad) problems += 1;
    console.log(`  → ${gameBad ? '❌ 기준 미달/잘림/겹침' : '✅ 통과'}`);
    await p.screenshot({ path: `${OUT}/game-${mode}-${w}x${h}.png` });
    await ctx.close();
  }
}

console.log(`\n총 문제 화면: ${problems}`);
await browser.close();
server.close();
