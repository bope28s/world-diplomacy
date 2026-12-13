import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 520, height: 320 } });
await p.setContent(`<body style="background:#fff;color:#000;font-size:32px">
<div style="font-family:'Noto Sans CJK KR';font-weight:400">대한민국 기술 특화 7개국</div>
<div style="font-family:'Noto Sans CJK KR';font-weight:700">대한민국 기술 특화 7개국</div>
<div style="font-family:'Noto Sans CJK KR';font-weight:800">대한민국 기술 특화 7개국</div>
<div style="font-family:sans-serif;font-weight:900">대한민국 기술 특화 7개국</div>
</body>`);
await p.waitForTimeout(300);
await p.screenshot({ path: 'screens/font-test2.png' });
await b.close();
