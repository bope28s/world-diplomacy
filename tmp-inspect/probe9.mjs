import fs from 'node:fs';
import { chromium } from 'playwright-core';
const st = JSON.parse(fs.readFileSync('screens/v103-states/state-res-shortage.json', 'utf8'));
const browser = await chromium.launch({ executablePath: '/workspace/tmp-browser/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 3, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
await p.goto('https://world-diplomacy.vercel.app/', { waitUntil: 'networkidle' });
await p.evaluate((s) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('wd.game.v7', JSON.stringify(s)); }, st);
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(600);
const resume = p.locator('.home-cta button', { hasText: '이어하기' });
if (await resume.count()) await resume.first().click();
await p.waitForTimeout(900);
for (let i=0;i<5;i++){ const b = p.locator('.brief-card button', { hasText: '확인' }); if (await b.count()) { await b.first().click(); await p.waitForTimeout(300);} else break; }
const SEL = 'html .bd.v51 .v10-res .brs .upw.is-short';
const variants = {
  v1: `${SEL}{box-sizing:border-box;top:1px;height:15px;padding:2px 3px 0;display:block;line-height:11px;text-align:center}`,
  v2: `${SEL}{box-sizing:border-box;top:1px;height:16px;padding:2px 3px 0;display:block;line-height:13px;text-align:center}`,
  v3: `${SEL}{box-sizing:border-box;top:2px;height:14px;padding:2px 3px 0;display:block;line-height:11px;text-align:center}`,
};
for (const [name, css] of Object.entries(variants)) {
  await p.evaluate((c) => {
    let el = document.getElementById('probe-style');
    if (!el) { el = document.createElement('style'); el.id = 'probe-style'; document.head.appendChild(el); }
    el.textContent = c;
  }, css);
  await p.waitForTimeout(250);
  await p.locator('.v10-res .brs').first().screenshot({ path: `tmp-inspect/y-${name}.png` });
  const r = await p.evaluate(() => {
    const i = document.querySelector('.v10-res .brs.is-short .upw');
    const c = document.querySelector('.v10-res .brs.is-short');
    const ir = i.getBoundingClientRect(); const cr = c.getBoundingClientRect();
    return { top: +(ir.y - cr.y).toFixed(1), h: ir.height };
  });
  console.log(name, JSON.stringify(r));
}
await browser.close();
