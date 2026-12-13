import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const which = process.argv[2] || 'r5';
const state = JSON.parse(readFileSync(`raw/state-${which}.json`, 'utf8'));
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript((s) => { try { localStorage.setItem('wd.game.v1', JSON.stringify(s)); } catch {} }, state);
const p = await ctx.newPage();
p.on('crash', () => console.log('CRASH EVENT'));
p.on('pageerror', e => console.log('pageerror', e.message.slice(0,150)));
await p.goto('http://127.0.0.1:4180/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(3000);
console.log(which, 'alive?', !p.isClosed());
const btn = p.getByRole('button', { name: /이어하기/ });
if (await btn.count()) { await btn.first().click(); await p.waitForTimeout(2500); }
console.log(which, 'after resume alive?', !p.isClosed(), 'dialogs', await p.locator('[role="dialog"]').count().catch(()=>-1));
await p.screenshot({ path: `screens/state-${which}.png` }).catch(()=>{});
await b.close();
