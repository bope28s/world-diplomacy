import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const state = JSON.parse(readFileSync('raw/state-r4.json', 'utf8'));
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript((s) => { try { localStorage.setItem('wd.game.v1', JSON.stringify(s)); } catch {} }, state);
const p = await ctx.newPage();
p.on('crash', () => console.log('CRASH EVENT'));
p.on('pageerror', e => console.log('pageerror', e.message.slice(0,200)));
await p.goto('http://127.0.0.1:4180/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
await p.getByRole('button', { name: /이어하기/ }).click().catch(e=>console.log('resume err', e.message.slice(0,80)));
await p.waitForTimeout(1200);
console.log('resumed, alive', !p.isClosed(), 'round', await p.locator('.round-badge b').innerText().catch(()=>'?'));
// 모달 닫기
const st = p.getByRole('button', { name: '시작하기' });
if (await st.count()) { await st.first().click(); await p.waitForTimeout(400); }
console.log('before end, alive', !p.isClosed());
const end = p.locator('.action-bar .btn-end');
console.log('end enabled', await end.isEnabled().catch(()=>false));
await end.click().catch(e=>console.log('end err', e.message.slice(0,80)));
await p.waitForTimeout(1500);
console.log('after end, alive', !p.isClosed(), 'round', await p.locator('.round-badge b').innerText().catch(()=>'?'), 'dialogs', await p.locator('[role="dialog"]').count().catch(()=>-1));
await p.screenshot({ path: 'screens/trans-after.png' }).catch(()=>{});
await b.close();
