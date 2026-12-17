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
const SEL = 'html .bd.v51 .v10-res .brs .upw.is-short';
const variants = {
  p0: `${SEL}{padding-top:0px;padding-bottom:0px;height:13px;top:2px}`,
  p1: `${SEL}{padding-top:1px;padding-bottom:0px;height:14px;top:1px}`,
  p2: `${SEL}{padding-top:2px;padding-bottom:0px;height:15px;top:0px}`,
  lh: `${SEL}{display:block;line-height:13px;height:13px;padding:0 3px;top:2px}`,
};
for (const [name, css] of Object.entries(variants)) {
  await p.evaluate((c) => {
    let el = document.getElementById('probe-style');
    if (!el) { el = document.createElement('style'); el.id = 'probe-style'; document.head.appendChild(el); }
    el.textContent = c;
  }, css);
  await p.waitForTimeout(250);
  const box = await p.evaluate((sel) => {
    const i = document.querySelector('.v10-res .brs.is-short .upw');
    const r = i.getBoundingClientRect();
    const cs = getComputedStyle(i);
    return { y: r.y, h: r.height, padTop: cs.paddingTop, fs: cs.fontSize, display: cs.display };
  }, SEL);
  await p.locator('.v10-res .brs').first().screenshot({ path: `tmp-inspect/x-${name}.png` });
  console.log(name, JSON.stringify(box));
}
await browser.close();
