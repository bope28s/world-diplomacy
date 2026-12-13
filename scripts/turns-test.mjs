import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox','--disable-dev-shm-usage','--enable-logging=stderr','--v=0'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript(() => { try { localStorage.setItem('wd.muted','1'); } catch {} });
const p = await ctx.newPage();
p.on('crash', () => console.log('CRASH'));
p.on('pageerror', e => console.log('pageerror', e.message.slice(0,120)));
await p.goto('http://127.0.0.1:4180/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(2000);
await p.getByRole('button', { name: /로 시작$/ }).click();
await p.waitForTimeout(600);
await p.locator('.goal-card').first().click();
await p.waitForTimeout(600);
const dismiss = async (label) => {
  for (let i = 0; i < 6; i++) {
    const start = p.getByRole('button', { name: '시작하기' });
    if (await start.count()) { await start.first().click().catch(()=>{}); await p.waitForTimeout(250); continue; }
    const rej = p.getByRole('button', { name: '거절' });
    if (await rej.count()) { await rej.first().click().catch(()=>{}); await p.waitForTimeout(250); continue; }
    const free = p.getByRole('button', { name: /자유무역/ });
    if (await free.count()) { await free.first().click().catch(()=>{}); await p.waitForTimeout(400); const out = p.getByRole('button', { name: '회담장 나가기' }); if (await out.count()) await out.first().click().catch(()=>{}); continue; }
    const ap = p.getByRole('button', { name: /찬성/ });
    if (await ap.count()) { await ap.first().click().catch(()=>{}); await p.waitForTimeout(400); continue; }
    break;
  }
};
for (let i = 1; i <= 14; i++) {
  await dismiss();
  const round = await p.locator('.round-badge b').innerText().catch(()=> '?');
  console.log('turn', i, 'round', round.replace(/\s+/g,' '));
  const end = p.locator('.action-bar .btn-end');
  const enabled = await end.isEnabled().catch(()=>false);
  console.log('  end enabled', enabled);
  if (enabled) await end.click().catch(e=>console.log('  click err', e.message.slice(0,80)));
  await p.waitForTimeout(700);
  if (await p.locator('.result').count()) { console.log('RESULT at turn', i); break; }
}
await p.screenshot({ path: 'screens/turns-end.png' });
console.log('alive', !p.isClosed());
await b.close();
