import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
const name = p.locator('.country-card .cc-name').first();
const box = await name.boundingBox();
console.log('box', JSON.stringify(box));
await p.screenshot({ path: 'screens/crop-full.png', clip: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 } });
await name.screenshot({ path: 'screens/crop-el.png' });
const info = await p.evaluate(() => {
  const el = document.querySelector('.country-card .cc-name');
  const r = document.createRange(); r.selectNodeContents(el);
  const rects = Array.from(r.getClientRects()).map(x => ({x: x.x, w: x.width}));
  return { rects, w: el.getBoundingClientRect().width, text: el.textContent };
});
console.log(JSON.stringify(info));
await b.close();
