/**
 * 내 차례 알림 검증 — 오프라인에서 턴을 넘겨 플래시·펄스·소리를 확인하고 캡처한다.
 * 사용: node scripts/turn-alert.mjs [WxH]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4193);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const LIVE = process.env.WD_URL;
const [w, h] = (process.argv[2] ?? '390x844').split('x').map(Number);
const OUT = 'screens/turn-alert';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
await p.goto(LIVE ?? `http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(500);
await p.locator('.home-cta .btn-primary').click();
await p.waitForTimeout(600);
await p.locator('.goal-card').first().click();
await p.waitForTimeout(2400);
if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});

const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('wd.game.v6') ?? 'null'));
const dismiss = async () => {
  const rej = p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' });
  if (await rej.count()) await rej.first().click().catch(() => {});
  if (await p.locator('.overlay').count()) await p.keyboard.press('Escape').catch(() => {});
};

let captured = false;
for (let i = 0; i < 14 && !captured; i += 1) {
  await dismiss();
  const st = await state();
  const pass = p.locator('.bt-pass');
  if (!(await pass.count())) {
    await p.waitForTimeout(500);
    continue;
  }
  const before = await p.locator('.bd.v51.is-my-turn').count();
  // 턴을 넘기면 다음 내 차례로 돌아오는 순간 플래시가 뜬다
  await pass.click().catch(() => {});
  for (let k = 0; k < 24; k += 1) {
    await p.waitForTimeout(120);
    if (await p.locator('.turn-flash').count()) {
      const m = await p.evaluate(() => {
        const el = document.querySelector('.turn-flash');
        const deck = document.querySelector('.v51-deck');
        const r = el.getBoundingClientRect();
        return {
          text: el.textContent?.trim(),
          cls: el.className,
          rect: { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) },
          pe: getComputedStyle(el).pointerEvents,
          z: getComputedStyle(el).zIndex,
          isMyTurn: !!document.querySelector('.bd.v51.is-my-turn'),
          deckAnim: getComputedStyle(deck).animationName,
          deckShadow: getComputedStyle(deck).boxShadow.slice(0, 60),
        };
      });
      console.log('flash', JSON.stringify(m), 'prevMyTurnClass', before, 'round', st?.round);
      await p.screenshot({ path: `${OUT}/flash-${w}x${h}.png` });
      await p.locator('.turn-flash').screenshot({ path: `${OUT}/flash-el-${w}x${h}.png` }).catch(() => {});
      captured = true;
      // 내 차례 상태에서 덱 펄스가 실제로 도는지
      for (let q = 0; q < 10; q += 1) {
        const pulse = await p.evaluate(() => {
          const deck = document.querySelector('.v51-deck');
          const bd = document.querySelector('.bd.v51');
          return {
            cls: bd?.className,
            my: !!document.querySelector('.bd.v51.is-my-turn'),
            anim: deck ? getComputedStyle(deck).animationName : null,
            shadow: deck ? getComputedStyle(deck).boxShadow.slice(0, 70) : null,
            flash: !!document.querySelector('.turn-flash'),
          };
        });
        if (pulse.my) {
          console.log('pulse', JSON.stringify(pulse));
          await p.screenshot({ path: `${OUT}/pulse-${w}x${h}.png` });
          break;
        }
        await dismiss();
        await p.waitForTimeout(250);
      }
      // 1.4초 뒤 사라졌는지
      await p.waitForTimeout(1500);
      console.log('after 1.5s flash present:', await p.locator('.turn-flash').count());
      break;
    }
  }
}
console.log('captured:', captured, 'errors:', errors);
await browser.close();
server.close();
