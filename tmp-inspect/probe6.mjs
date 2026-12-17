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
const variants = {
  A: '.upw.is-short{padding-top:3px;padding-bottom:0;height:14px;top:1px}',
  B: '.upw.is-short{padding-top:2px;padding-bottom:0;height:13px}',
  C: '.upw.is-short{align-items:flex-end;padding-bottom:1px;height:13px}',
  D: '.upw.is-short{padding-top:2px;padding-bottom:0;height:14px;top:1px}',
};
for (const [name, css] of Object.entries(variants)) {
  await p.evaluate((c) => {
    let el = document.getElementById('probe-style');
    if (!el) { el = document.createElement('style'); el.id = 'probe-style'; document.head.appendChild(el); }
    el.textContent = c;
  }, css);
  await p.waitForTimeout(200);
  const box = await p.evaluate(() => {
    const c = document.querySelector('.v10-res .brs.is-short');
    const i = c.querySelector('.upw');
    const r = i.getBoundingClientRect(); const cr = c.getBoundingClientRect();
    return { pillTop: r.y, pillH: r.height, cellTop: cr.y, cellRight: cr.right, pillRight: r.right };
  });
  await p.locator('.v10-res .brs').first().screenshot({ path: `tmp-inspect/w-${name}.png` });
  console.log(name, JSON.stringify(box));
}
await browser.close();
