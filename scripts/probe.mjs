import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
const info = await p.evaluate(() => {
  const el = document.querySelector('.country-card .cc-name');
  const cs = getComputedStyle(el);
  return { family: cs.fontFamily, spacing: cs.letterSpacing, size: cs.fontSize, wordSpacing: cs.wordSpacing, textJustify: cs.textJustify };
});
console.log(JSON.stringify(info));
const fonts = await p.evaluate(() => document.fonts ? Array.from(document.fonts).map(f=>f.family+':'+f.status) : []);
console.log('fonts', JSON.stringify(fonts));
await b.close();
