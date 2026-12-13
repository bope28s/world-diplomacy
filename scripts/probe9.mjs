import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 460, height: 220 } });
await p.setContent(`<style>
@font-face{font-family:'EmojiMono';src:url('http://127.0.0.1:4173/emoji-mono.woff2') format('woff2');unicode-range:U+1F000-1FAFF,U+1F1E6-1F1FF,U+2600-27BF,U+2B00-2BFF,U+FE0F,U+2190-21FF;}
</style>
<body style="font-size:28px;background:#fff;color:#000;font-family:'Noto Sans CJK KR','EmojiMono'">
<div>대한민국 🇰🇷 기술 🤝 🏆</div>
<div>미국 자금 특화 🇺🇸 ⚡ 🔬</div>
</body>`);
await p.waitForTimeout(500);
await p.screenshot({ path: 'screens/font-emoji2.png' });
await b.close();
