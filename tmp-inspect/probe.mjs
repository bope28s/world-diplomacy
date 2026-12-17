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
const out = await p.evaluate(() => {
  const c = document.querySelector('.v10-res .brs.is-short');
  const badge = c.querySelector('.upw');
  const par = c.parentElement;
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
  const chain = [];
  let el = c;
  while (el && el !== document.documentElement) { const cs = getComputedStyle(el); chain.push({ tag: el.tagName, cls: (el.className||'').toString().slice(0,40), overflow: cs.overflow, radius: cs.borderRadius, pad: cs.padding, pos: cs.position }); el = el.parentElement; }
  return { cell: r(c), badge: r(badge), badgeCS: { top: getComputedStyle(badge).top, position: getComputedStyle(badge).position, font: getComputedStyle(badge).fontSize, lineHeight: getComputedStyle(badge).lineHeight }, chain: chain.slice(0,4) };
});
console.log(JSON.stringify(out, null, 1));
await p.screenshot({ path: 'tmp-inspect/bar-probe.png', clip: { x: 0, y: 40, width: 360, height: 80 } });
await browser.close();
