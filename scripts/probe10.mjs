import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 500, height: 300 } });
await p.setContent(`<style>
@font-face{font-family:'EmojiMono';src:url('http://127.0.0.1:4173/emoji-mono.woff2') format('woff2');unicode-range:U+1F000-1FAFF,U+2600-27BF,U+2B00-2BFF,U+FE0F;}
</style>
<body style="font-size:26px;background:#fff;color:#000">
<div style="font-family:'Noto Sans CJK KR';font-weight:800">대한민국 기술 특화</div>
<div style="font-family:'Noto Sans CJK KR','EmojiMono';font-weight:800">대한민국 기술 특화 💰</div>
<div style="font-family:'Noto Sans CJK KR','EmojiMono';font-weight:400">대한민국 기술 특화 💰</div>
<div style="font-family:'EmojiMono','Noto Sans CJK KR';font-weight:800">대한민국 기술 특화 💰</div>
</body>`);
await p.waitForTimeout(400);
await p.screenshot({ path: 'screens/font-test3.png' });
await b.close();
