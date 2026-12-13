/**
 * 온라인 대전 레이아웃 겹침·잘림 측정 — 방을 만들고 2번째 기기가 참가한 뒤 보드를 잰다.
 * 사용: WD_URL=... node scripts/measure-online.mjs 390x720
 */
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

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
const [w, h] = (process.argv[2] ?? '390x720').split('x').map(Number);
const OUT = process.env.OUT ?? 'screens/layout';
fs.mkdirSync(OUT, { recursive: true });

const SEL = ['.online-banner', '.bd-top', '.bd-rank', '.bd-contract', '.bd-res', '.bd-map', '.bd-news', '.bd-advisor', '.bd-turn', '.bd-actions', '.bd-online'];
const MUST = ['.bd-top', '.bd-rank', '.bd-res', '.bd-map', '.bd-news', '.bd-turn', '.bd-actions'];

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const make = async (width, height) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  return p;
};
const goOnline = async (p, label) => {
  await p.locator('.mode-card', { hasText: '온라인 대전' }).first().click();
  await p.waitForTimeout(500);
  await p.locator('.home-cta .btn-primary').click();
  await p.waitForTimeout(1400);
  await p.locator('.rival', { hasText: label }).first().click();
  await p.waitForTimeout(300);
  if (process.env.SUPPORT) {
    const box = p.locator('.toggle-line input[type=checkbox]');
    if (await box.count()) await box.check().catch(() => {});
    await p.waitForTimeout(200);
  }
};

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
      const present = Object.keys(boxes);
      for (let i = 0; i < present.length; i += 1) {
        for (let j = i + 1; j < present.length; j += 1) {
          const a = boxes[present[i]];
          const b = boxes[present[j]];
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 0.5 && oy > 0.5) overlaps.push({ a: present[i], b: present[j], ox: +ox.toFixed(1), oy: +oy.toFixed(1) });
        }
      }
      const clipped = [];
      for (const s of Object.keys(boxes)) {
        const b = boxes[s];
        if (b.top < -0.5) clipped.push({ s, edge: 'top', by: +(-b.top).toFixed(1) });
        if (b.bottom > VH + 0.5) clipped.push({ s, edge: 'bottom', by: +(b.bottom - VH).toFixed(1) });
      }
      const app = document.querySelector('.app');
      const bd = document.querySelector('.bd.v51');
      const wide = [];
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > VW + 1 || r.left < -1)) wide.push(`${el.tagName}.${el.className}`.slice(0, 60));
      });
      return {
        VW,
        VH,
        app: app ? rect(app) : null,
        bd: bd ? rect(bd) : null,
        bdScroll: bd ? { scrollH: bd.scrollHeight, clientH: bd.clientHeight, overflowY: getComputedStyle(bd).overflowY } : null,
        boxes,
        overlaps: overlaps.filter((o) => !(o.a === '.online-banner' && o.b === '.bd-top')),
        clipped,
        doc: { scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, scrollX: window.scrollX },
        wide: wide.slice(0, 8),
        missing: MUST.filter((s) => !boxes[s]),
        text: document.querySelector('.bd-turn')?.innerText.replace(/\n/g, ' | '),
      };
    },
    { SEL, MUST },
  );

const report = (tag, m) => {
  console.log(`\n─── ${tag}  ${m.VW}×${m.VH}  app:${m.app?.h} bd:${m.bd?.h}`);
  for (const [s, b] of Object.entries(m.boxes)) {
    console.log(`  ${s.padEnd(15)} top=${String(b.top).padStart(7)} bot=${String(b.bottom).padStart(7)} h=${String(b.h).padStart(6)}`);
  }
  if (m.bdScroll) console.log(`  bd scroll: ${m.bdScroll.scrollH}/${m.bdScroll.clientH} (${m.bdScroll.overflowY})`);
  console.log(`  doc: W ${m.doc.scrollW}/${m.doc.clientW} scrollX=${m.doc.scrollX}`);
  if (m.wide.length) console.log(`  wide: ${m.wide.join(' / ')}`);
  console.log(`  overlaps: ${m.overlaps.length ? JSON.stringify(m.overlaps) : '0'}`);
  console.log(`  clipped : ${m.clipped.length ? JSON.stringify(m.clipped) : '0'}`);
  console.log(`  turn    : ${m.text}`);
  if (m.missing.length) console.log(`  missing : ${m.missing.join(', ')}`);
};

const A = await make(w, h);
await goOnline(A, '한국');
await A.getByRole('button', { name: /새 방 만들기/ }).click();
await A.waitForTimeout(1800);
const code = (await A.locator('.room-code-card b').innerText()).trim();
console.log('방 코드', code);
const B = await make(w, h);
await goOnline(B, '미국');
await B.locator('.code-input').fill(code);
await B.getByRole('button', { name: '참가', exact: true }).click();
await B.waitForTimeout(2000);
await A.getByRole('button', { name: /게임 시작/ }).click();
await A.waitForTimeout(2200);
for (const p of [A, B]) {
  for (let k = 0; k < 25; k += 1) {
    if (await p.locator('.goal-card').count()) break;
    await p.waitForTimeout(300);
  }
  if (await p.locator('.goal-card').count()) {
    await p.locator('.goal-card').first().click();
    await p.waitForTimeout(900);
  }
}
// 몇 턴 진행해 계약 예고·조언이 뜨는 상태로
await A.evaluate(() => {
  window.__flashSeen = 0;
  new MutationObserver(() => {
    if (document.querySelector('.turn-flash')) window.__flashSeen += 1;
  }).observe(document.body, { childList: true, subtree: true });
});
for (let i = 0; i < 8; i += 1) {
  for (const p of [A, B]) {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    const pass = p.locator('.bt-pass');
    if (await pass.count()) await pass.click().catch(() => {});
  }
  await A.waitForTimeout(700);
}
for (const p of [A, B]) {
  const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
  if (await rej.count()) await rej.first().click().catch(() => {});
  if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
}
await A.waitForTimeout(600);

for (const [tag, p] of [
  ['online-A', A],
  ['online-B', B],
]) {
  // 캐처 직전에 협상 창을 닫아 보드가 보이게 한다
  for (let k = 0; k < 3; k += 1) {
    const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
    await p.waitForTimeout(900);
    if (!(await p.locator('.overlay').count())) break;
  }
  const m = await measure(p);
  report(tag, m);
  await p.screenshot({ path: `${OUT}/${tag}-${w}x${h}.png` });
  console.log('  flashSeen(A)', await A.evaluate(() => window.__flashSeen ?? 0));
  if (await p.locator('.bt-room').count()) {
    const chip = await p.evaluate(() => {
      const el = document.querySelector('.bt-room');
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { text: el.textContent, w: +r.width.toFixed(1), h: +r.height.toFixed(1), ws: cs.whiteSpace, fs: cs.fontSize, lh: cs.lineHeight, flex: cs.flex };
    });
    console.log('  chip', JSON.stringify(chip));
    await p.locator('.bt-room').screenshot({ path: `${OUT}/${tag}-chip.png` });
    await p.locator('.bd-turn').screenshot({ path: `${OUT}/${tag}-turnrow.png` });
  }
  console.log('  state round', await p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v6') ?? 'null')?.round));
}

await browser.close();
server.close();
