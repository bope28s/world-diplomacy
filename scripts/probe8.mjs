import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 420, height: 200 } });
await p.setContent(`<body style="font-size:28px;background:#fff;color:#000">
<div style="font-family:'Noto Color Emoji'">🇰🇷 🇺🇸 🤝 🏆</div>
<div style="font-family:'Noto Sans CJK KR','Noto Color Emoji'">대한민국 🇰🇷 기술</div>
<div>🇰🇷 기본 스택</div>
</body>`);
await p.waitForTimeout(300);
await p.screenshot({ path: 'screens/font-emoji.png' });
await b.close();
