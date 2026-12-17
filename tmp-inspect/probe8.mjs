import fs from 'node:fs';
import { chromium } from 'playwright-core';
const st = JSON.parse(fs.readFileSync('screens/v103-states/state-res-shortage.json', 'utf8'));
const browser = await chromium.launch({ executablePath: '/workspace/tmp-browser/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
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
  const rel = (el) => { const r = el.getBoundingClientRect(); const c = cell.getBoundingClientRect(); return { x: +(r.x - c.x).toFixed(1), y: +(r.y - c.y).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
  return {
    cell: { w: cell.getBoundingClientRect().width, h: cell.getBoundingClientRect().height },
    top: rel(cell.querySelector('.brs-top')),
    icon: rel(cell.querySelector('.brs-ic')),
    num: rel(cell.querySelector('.brs-top b')),
    short: rel(cell.querySelector('em.short')),
    upw: rel(cell.querySelector('.upw')),
    flow: rel(cell.querySelector('.brs-flow')),
  };
}), null, 1));
await browser.close();
