/**
 * v6.1 동맹 보상 검증 — 실제 플레이에서 자금 특화국(미국·중국)의 동맹 제안을 받아
 *  협상 창 문구(체결 즉시 +3)와 체결 결과(+3)를 확인한다.
 *
 *   node scripts/v61-alliance.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_URL;
const PORT = 4191;
let base = LIVE;
if (!LIVE) {
  const ROOT = path.resolve('dist');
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
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}

const OUT = process.env.WD_OUT ?? 'screens/v61';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({
  executablePath:
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const stateOf = () =>
  p.evaluate(() => {
    const raw = localStorage.getItem('wd.game.v6');
    return raw ? JSON.parse(raw) : null;
  });

await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.clear());
await p.reload({ waitUntil: 'networkidle' });
await wait(700);

// 호주로 시작, 상대에 미국·중국을 직접 넣는다
await p.locator('.country-card', { hasText: '호주' }).first().click();
await wait(300);
const want = ['미국', '중국', '브라질'];
for (const label of want) {
  const chip = p.locator('.rival', { hasText: label }).first();
  const on = await chip.evaluate((el) => el.classList.contains('is-on'));
  if (!on) await chip.click();
  await wait(150);
}
console.log('상대', JSON.stringify(await p.locator('.rival.is-on b').allInnerTexts()));
await p.locator('.home-cta .btn-primary').click();
await wait(700);
if (await p.locator('.goal-card').count()) {
  await p.locator('.goal-card').first().click();
  await wait(1500);
}

let captured = false;
for (let step = 0; step < 400 && !captured; step += 1) {
  const allyDeal = p.locator('.overlay[aria-label*="동맹 협상"]');
  if (await allyDeal.count()) {
    const txt = (await allyDeal.innerText()).replace(/\s+/g, ' ');
    console.log('동맹 제안 창', JSON.stringify(txt));
    await p.screenshot({ path: `${OUT}/v61-20-ai-alliance-offer.png` });
    const s0 = await stateOf();
    const me0 = s0.players.find((x) => x.id === s0.myId);
    const before = { money: me0.res.money, food: me0.res.food, energy: me0.res.energy, tech: me0.res.tech };
    await allyDeal.locator('.btn-primary', { hasText: '수락' }).first().click();
    await wait(1400);
    const s1 = await stateOf();
    const me1 = s1.players.find((x) => x.id === s1.myId);
    const ally = s1.players.find((x) => x.id === me1.allyId);
    console.log(
      '동맹 체결',
      JSON.stringify({
        ally: ally ? `${ally.country}` : null,
        before,
        after: { money: me1.res.money, food: me1.res.food, energy: me1.res.energy, tech: me1.res.tech },
        stars: me1.stars,
        firstAllianceDone: me1.firstAllianceDone,
      }),
    );
    await p.screenshot({ path: `${OUT}/v61-21-ai-alliance-done.png` });
    // 다음 라운드 생산 +3 확인 — 라운드가 넘어갈 때까지 진행
    const roundAt = s1.round;
    for (let k = 0; k < 120; k += 1) {
      if (await p.locator('.overlay[aria-label*="협상"]').count()) {
        await p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' }).first().click().catch(() => {});
        await wait(300);
        continue;
      }
      const s2 = await stateOf();
      if (!s2) break;
      if (s2.round > roundAt) {
        const me2 = s2.players.find((x) => x.id === s2.myId);
        console.log('다음 라운드 생산', JSON.stringify({ round: s2.round, prod: s2.production?.[s2.myId], res: me2.res }));
        await p.screenshot({ path: `${OUT}/v61-22-next-round-production.png` });
        break;
      }
      if (s2.activeId === s2.myId) {
        const pass = p.locator('.bt-pass');
        if (await pass.count()) await pass.click().catch(() => {});
        await wait(400);
      } else {
        await wait(200);
      }
    }
    captured = true;
    break;
  }
  if (await p.locator('.overlay[aria-label*="협상"]').count()) {
    await p.locator('.overlay[aria-label*="협상"] .btn-quiet', { hasText: '거절' }).first().click().catch(() => {});
    await wait(300);
    continue;
  }
  if (await p.locator('.overlay[aria-label$="입찰 결과"]').count()) {
    await p.locator('.overlay[aria-label$="입찰 결과"] .btn-primary').first().click().catch(() => {});
    await wait(250);
    continue;
  }
  const s = await stateOf();
  if (!s) {
    await wait(200);
    continue;
  }
  if (s.phase === 'finished') break;
  if (s.activeId !== s.myId) {
    await wait(200);
    continue;
  }
  const pass = p.locator('.bt-pass');
  if (await pass.count()) await pass.click().catch(() => {});
  await wait(350);
}
console.log('캡처', captured);
console.log('\n콘솔 오류', errors.length, errors.slice(0, 6));
await browser.close();
if (errors.length) process.exitCode = 1;
