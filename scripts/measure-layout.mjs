/**
 * 레이아웃 겹침·잘림 전수 측정 — 로컬 dist를 여러 뷰포트로 열어 수치로 확인한다.
 * 사용: node scripts/measure-layout.mjs [WxH, ...]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4188);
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

const VIEWPORTS = (process.argv.slice(2).length ? process.argv.slice(2) : ['360x680', '390x720', '390x844']).map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w, h };
});
const OUT = process.env.OUT ?? 'screens/layout';
fs.mkdirSync(OUT, { recursive: true });

const SEL = ['.bd-top', '.bd-rank', '.bd-contract', '.bd-res', '.bd-map', '.bd-news', '.bd-advisor', '.bd-turn', '.bd-actions'];
const MUST = ['.bd-top', '.bd-rank', '.bd-res', '.bd-map', '.bd-news', '.bd-turn', '.bd-actions'];

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const state = (p) =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });

const measure = (p) =>
  p.evaluate(
    ({ SEL, MUST }) => {
      const VW = window.innerWidth;
      const VH = window.innerHeight;
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), left: +r.left.toFixed(1), right: +r.right.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
      };
      const boxes = {};
      for (const s of SEL) {
        const el = document.querySelector(s);
        if (el) boxes[s] = rect(el);
      }
      const overlaps = [];
      const present = SEL.filter((s) => boxes[s]);
      for (let i = 0; i < present.length; i += 1) {
        for (let j = i + 1; j < present.length; j += 1) {
          const a = boxes[present[i]];
          const b = boxes[present[j]];
          // 같은 축(세로 스택)에서 실제로 겹치는 면적만
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 0.5 && oy > 0.5) {
            overlaps.push({ a: present[i], b: present[j], ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
          }
        }
      }
      const clipped = [];
      for (const s of Object.keys(boxes)) {
        const b = boxes[s];
        if (b.top < -0.5) clipped.push({ s, edge: 'top', by: +(-b.top).toFixed(1) });
        if (b.bottom > VH + 0.5) clipped.push({ s, edge: 'bottom', by: +(b.bottom - VH).toFixed(1) });
        if (b.left < -0.5) clipped.push({ s, edge: 'left', by: +(-b.left).toFixed(1) });
        if (b.right > VW + 0.5) clipped.push({ s, edge: 'right', by: +(b.right - VW).toFixed(1) });
      }
      const app = document.querySelector('.app');
      const bd = document.querySelector('.bd.v51');
      const wide = [];
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > VW + 1 || r.left < -1)) wide.push(`${el.tagName}.${el.className}`.slice(0, 70));
      });
      const doc = { scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, scrollX: window.scrollX, scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollY: window.scrollY };
      return {
        VW,
        VH,
        app: app ? rect(app) : null,
        bd: bd ? rect(bd) : null,
        bdScroll: bd ? { scrollH: bd.scrollHeight, clientH: bd.clientHeight, overflowY: getComputedStyle(bd).overflowY } : null,
        boxes,
        overlaps,
        clipped,
        doc,
        wide: wide.slice(0, 10),
        missing: MUST.filter((s) => !boxes[s]),
        banner: !!document.querySelector('.online-banner'),
      };
    },
    { SEL, MUST },
  );

const report = (tag, m) => {
  console.log(`\n─── ${tag}  ${m.VW}×${m.VH}  app:${m.app?.h} bd:${m.bd?.h} vh:${m.app?.h}`);
  for (const [s, b] of Object.entries(m.boxes)) {
    console.log(`  ${s.padEnd(13)} top=${String(b.top).padStart(7)} bot=${String(b.bottom).padStart(7)} h=${String(b.h).padStart(6)}`);
  }
  if (m.bdScroll) console.log(`  bd scroll: ${m.bdScroll.scrollH} / ${m.bdScroll.clientH} (${m.bdScroll.overflowY})`);
  console.log(`  doc: ${m.doc.scrollH}/${m.doc.clientH} scrollY=${m.doc.scrollY} · W ${m.doc.scrollW}/${m.doc.clientW} scrollX=${m.doc.scrollX}`);
  if (m.wide?.length) console.log(`  wide: ${m.wide.join(' / ')}`);
  console.log(`  overlaps: ${m.overlaps.length ? JSON.stringify(m.overlaps) : '0'}`);
  console.log(`  clipped : ${m.clipped.length ? JSON.stringify(m.clipped) : '0'}`);
  if (m.missing.length) console.log(`  missing : ${m.missing.join(', ')}`);
};

let totalBad = 0;
for (const { w, h } of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.locator('.home-cta .btn-primary').click();
  await p.waitForTimeout(600);
  await p.locator('.goal-card').first().click();
  await p.waitForTimeout(2400);
  // R2 예고 배너가 뜨도록 몇 턴 진행
  for (let i = 0; i < 10; i += 1) {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) {
      await rej.first().click().catch(() => {});
      await p.waitForTimeout(250);
    }
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    const pass = p.locator('.bt-pass');
    if (await pass.count()) await pass.click().catch(() => {});
    await p.waitForTimeout(400);
  }
  {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    await p.waitForTimeout(300);
  }
  const m = await measure(p);
  report('offline', m);
  await p.screenshot({ path: `${OUT}/offline-${w}x${h}.png` });
  totalBad += m.overlaps.length + m.clipped.length;
  console.log(`  saved round=${(await state(p))?.round}`);
  await ctx.close();
}

console.log(`\nTOTAL problems: ${totalBad}`);
await browser.close();
server.close();
