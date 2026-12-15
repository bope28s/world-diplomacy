/**
 * 지도 3D 건물 크기 측정 — 건물 높이·국기/별 배지 겹침·상단 잘림을 px로 남긴다.
 *   node scripts/v83-measure.mjs            # dist 기준
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v83-measure.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const PORT = Number(process.env.PORT ?? 4299);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v83-measure';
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

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const states = (process.env.WD_STATES ?? 'tmp-v83-all8.json,tmp-v83-four5.json,tmp-v80-play.json')
  .split(',')
  .map((f) => ({ file: f.trim(), state: JSON.parse(fs.readFileSync(`scripts/${f.trim()}`, 'utf8')) }));

for (const { w, h } of (process.env.WD_SIZES ?? '360x700,390x844,1280x800')
  .split(',')
  .map((s) => s.split('x').map(Number))
  .map(([w, h]) => ({ w, h }))) {
  const tag = `${w}x${h}`;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160)));

  for (const { file, state } of states) {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.evaluate((s) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('wd.game.v7', JSON.stringify(s));
    }, state);
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForTimeout(600);
    const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
    if (await resume.count()) {
      await resume.first().click();
      await p.waitForTimeout(1200);
    }
    const data = await p.evaluate(() => {
      const inter = (a, b) => ({
        ox: Math.min(a.right, b.right) - Math.max(a.left, b.left),
        oy: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
      });
      const root = document.querySelector('.bd-map')?.getBoundingClientRect();
      const stage = document.querySelector('.worldmap-stage')?.getBoundingClientRect();
      const dots = [...document.querySelectorAll('.marker-dot')].map((d) => ({
        r: d.getBoundingClientRect(),
        flag: d.closest('.marker')?.getAttribute('aria-label') ?? '',
      }));
      const pills = [...document.querySelectorAll('.marker-score')].map((d) => d.getBoundingClientRect());
      const imgs = [...document.querySelectorAll('.building-img')].map((b) => {
        const r = b.getBoundingClientRect();
        const mb = document.querySelector(`.building[style*="left"]`);
        return {
          r,
          src: b.getAttribute('src'),
          w: Math.round(r.width),
          h: Math.round(r.height),
          topGap: root ? +(r.top - root.top).toFixed(1) : null,
          flag: mb ? '' : '',
        };
      });
      const buildings = [...document.querySelectorAll('.building')].map((el, i) => {
        const r = el.getBoundingClientRect();
        const img = el.querySelector('.building-img');
        const ir = img.getBoundingClientRect();
        return {
          left: el.style.left,
          top: el.style.top,
          box: { w: Math.round(r.width), h: Math.round(r.height) },
          img: { w: Math.round(ir.width), h: Math.round(ir.height), top: +ir.top.toFixed(1) },
        };
      });
      let dotHits = [];
      let pillMax = 0;
      let clipped = [];
      imgs.forEach((im, i) => {
        dots.forEach((d, j) => {
          const o = inter(im.r, d.r);
          if (o.ox > 0.5 && o.oy > 0.5) dotHits.push({ b: im.src, i, j, ox: +o.ox.toFixed(1), oy: +o.oy.toFixed(1) });
        });
        pills.forEach((s) => {
          const o = inter(im.r, s);
          if (o.ox > 0.5 && o.oy > 0.5) pillMax = Math.max(pillMax, +o.oy.toFixed(1));
        });
        if (root && im.r.top < root.top - 0.5) clipped.push({ src: im.src, over: +(root.top - im.r.top).toFixed(1) });
      });
      return {
        map: root ? { w: Math.round(root.width), h: Math.round(root.height) } : null,
        stage: stage ? { w: Math.round(stage.width), h: Math.round(stage.height) } : null,
        markers: dots.length,
        heights: imgs.map((i) => i.h),
        widths: imgs.map((i) => i.w),
        dotHits: dotHits.length,
        dotHitDetail: dotHits.slice(0, 6),
        pillMax,
        clipped: clipped.length,
        clipDetail: clipped,
        buildings,
      };
    });
    console.log(`\n═══ ${tag} · ${file}`);
    console.log(
      JSON.stringify(
        {
          map: data.map,
          stage: data.stage,
          markers: data.markers,
          heights: data.heights,
          widths: data.widths,
          dotHits: data.dotHits,
          dotHitDetail: data.dotHitDetail,
          pillMax: data.pillMax,
          clipped: data.clipped,
          clipDetail: data.clipDetail,
        },
        null,
        1,
      ),
    );
    if (process.env.WD_VERBOSE) console.log(JSON.stringify(data.buildings, null, 1));
    const shot = `${OUT}/${tag}-${file.replace('tmp-', '').replace('.json', '')}.png`;
    await p.evaluate(() => {
      const el = document.querySelector('.bd-map');
      el?.scrollIntoView({ block: 'center' });
    });
    await p.waitForTimeout(250);
    await p.screenshot({ path: shot });
    console.log('  shot', shot);
  }
  if (errors.length) console.log('  console errors:', errors.slice(0, 6));
  await ctx.close();
}

await browser.close();
if (!REMOTE) server.close();
