import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
const r = await p.evaluate(() => {
  const el = document.querySelector('.country-card .cc-name');
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(el);
  const textRect = range.getBoundingClientRect();
  return {
    text: JSON.stringify(el.textContent),
    codes: Array.from(el.textContent).map(c => c.codePointAt(0)),
    family: cs.fontFamily, weight: cs.fontWeight, size: cs.fontSize,
    spacing: cs.letterSpacing, wordSpacing: cs.wordSpacing, textAlign: cs.textAlign,
    transform: cs.transform, zoom: cs.zoom,
    elWidth: rect.width, textWidth: textRect.width,
    html: el.outerHTML,
  };
});
console.log(JSON.stringify(r, null, 1));
await b.close();
