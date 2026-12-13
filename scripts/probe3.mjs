import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 500, height: 260 } });
await p.setContent(`<body style="background:#fff;color:#000;font-size:32px">
<div style="font-family:'Noto Sans CJK KR'">대한민국 기술 특화 7개국</div>
<div style="font-family:'Noto Sans KR'">대한민국 기술 특화 7개국</div>
<div style="font-family:sans-serif">대한민국 기술 특화 7개국</div>
</body>`);
await p.waitForTimeout(300);
await p.screenshot({ path: 'screens/font-test.png' });
const vals = await p.evaluate(() => Array.from(document.querySelectorAll('div')).map(d => ({ fam: getComputedStyle(d).fontFamily, w: d.getBoundingClientRect().width, spacing: getComputedStyle(d).letterSpacing })));
console.log(JSON.stringify(vals));
await b.close();
