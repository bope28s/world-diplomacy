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
const variants = {
  flex: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: '13px', lineHeight: '1', padding: '0 3px', top: '2px', right: '2.5px' },
  flex14: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: '14px', lineHeight: '1', padding: '0 3px', top: '1.5px', right: '2.5px' },
};
for (const [name, css] of Object.entries(variants)) {
  await p.evaluate((c) => {
    document.querySelectorAll('.v10-res .brs .upw.is-short').forEach((el) => Object.assign(el.style, c));
  }, css);
  await p.waitForTimeout(150);
  await p.locator('.v10-res').screenshot({ path: `tmp-inspect/res-${name}.png` });
}
await browser.close();
