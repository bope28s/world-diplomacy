import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
const res = await p.evaluate(() => {
  const span = document.createElement('span');
  span.textContent = '대한민국';
  span.style.fontSize = '40px';
  span.style.position = 'absolute';
  document.body.appendChild(span);
  const test = (fam) => { span.style.fontFamily = fam; return span.getBoundingClientRect().width; };
  const out = {
    notoCJK: test("'Noto Sans CJK KR'"),
    notoKR: test("'Noto Sans KR'"),
    wqy: test("'WenQuanYi Zen Hei'"),
    sansSerif: test('sans-serif'),
    emoji: test("'Noto Color Emoji'"),
    default: test(''),
  };
  span.remove();
  return out;
});
console.log(JSON.stringify(res));
await b.close();
