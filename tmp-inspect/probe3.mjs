import fs from 'node:fs';
import { chromium } from 'playwright-core';
const st = JSON.parse(fs.readFileSync('screens/v103-states/state-res-shortage.json', 'utf8'));
const browser = await chromium.launch({ executablePath: '/workspace/tmp-browser/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 1, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
await p.goto('https://world-diplomacy.vercel.app/', { waitUntil: 'networkidle' });
await p.evaluate((s) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('wd.game.v7', JSON.stringify(s)); }, st);
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(600);
const resume = p.locator('.home-cta button', { hasText: '이어하기' });
if (await resume.count()) await resume.first().click();
await p.waitForTimeout(900);
for (let i=0;i<5;i++){ const b = p.locator('.brief-card button', { hasText: '확인' }); if (await b.count()) { await b.first().click(); await p.waitForTimeout(300);} else break; }
console.log(JSON.stringify(await p.evaluate(() => {
  const cell = document.querySelector('.v10-res .brs.is-short');
  const badge = cell.querySelector('.upw');
  const br = badge.getBoundingClientRect();
  const cs = getComputedStyle(cell);
  const desc = (el) => el ? `${el.tagName}.${(el.className||'').toString().split(' ').slice(0,3).join('.')}` : 'null';
  return {
    badge: { x: br.x, y: br.y, w: br.width, h: br.height },
    cellClip: cs.clipPath, cellOverflow: cs.overflow, cellRadius: cs.borderRadius,
    atTop: desc(document.elementFromPoint(br.x + br.width / 2, br.y + 1)),
    atTopMinus2: desc(document.elementFromPoint(br.x + br.width / 2, br.y - 2)),
    atMid: desc(document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2)),
    cellRect: (() => { const r = cell.getBoundingClientRect(); return { y: r.y, h: r.height }; })(),
  };
}, null), null, 1));
await browser.close();
