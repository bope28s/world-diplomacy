/**
 * v7.1 결과 화면 검증 — 10라운드 마지막 턴 직전 상태를 넣고 한 번 패스해 결과 화면을 띄운다.
 *  · 공개상 3종(경제·무역·원조) 수상 내역
 *  · 맨 아래 '새 게임 시작' 버튼 전체 노출(360×700)
 *  · 발전 시트의 별 표기(⭐+1 · 합계 ⭐6)
 *
 *   WD_URL=http://127.0.0.1:4173/ node scripts/v71-result.mjs
 */
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const URL = process.env.WD_URL ?? 'http://127.0.0.1:4173/';
const OUT = process.env.OUT ?? 'screens/v71';
const errors = [];
const state = JSON.parse(readFileSync('log/final-state.json', 'utf8'));
// 발전 시트를 열 수 있게 자원을 넉넉히 준다(검증용)
state.players[0].res = { money: 40, food: 10, energy: 10, tech: 10 };

const b = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate((s) => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('wd.game.v7', JSON.stringify(s));
}, state);
await p.reload({ waitUntil: 'networkidle' });
await wait(900);
// 저장된 게임은 홈의 '이어하기'로 들어간다
const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await wait(900);
}
await shot('10-final-turn');

/* 발전 시트 — 별 표기 */
const dev = p.locator('.bact.act-dev').first();
if (await dev.count()) {
  if (await dev.isDisabled()) {
    console.log('[dev] 버튼 비활성(자원 부족) — 텍스트:', (await dev.textContent())?.replace(/\s+/g, ' '));
  } else {
    await dev.click();
    await wait(450);
    await shot('11-dev-sheet');
    const txt = await p.evaluate(() => document.querySelector('.modal')?.textContent?.replace(/\s+/g, ' ').slice(0, 260));
    console.log('[dev]', txt);
    await p.keyboard.press('Escape');
    await wait(250);
  }
}

/* 한 번 패스 → 라운드 종료 → 결과 */
const pass = p.locator('.bt-pass');
if (await pass.count()) await pass.first().click();
else console.log('!! 패스 버튼이 없습니다(내 차례 아님)');
await p.waitForSelector('.result', { timeout: 30000 }).catch(() => console.log('!! 결과 화면 미도달'));
await wait(2800);
await shot('12-result-top');
const awards = await p.evaluate(() => ({
  rows: [...document.querySelectorAll('.aw-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
  breaks: [...document.querySelectorAll('.rank-row .rbreak')].slice(0, 2).map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
  stages: [...document.querySelectorAll('.rv-step')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
  goals: [...document.querySelectorAll('.goal-reveal .grow')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
}));
console.log('[result-awards]', JSON.stringify(awards, null, 1));

await p.evaluate(() => {
  const el = document.querySelector('.result');
  el.scrollTop = el.scrollHeight;
});
await wait(450);
await shot('13-result-bottom');
const bottom = await p.evaluate(() => {
  const el = document.querySelector('.result');
  const btn = [...document.querySelectorAll('.result .btn-primary')].pop();
  const r = btn.getBoundingClientRect();
  return {
    viewportH: innerHeight,
    btn: { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) },
    btnFullyVisible: r.top >= 0 && r.bottom <= innerHeight + 0.5,
    gapBelowBtn: Math.round(innerHeight - r.bottom),
    paddingBottom: getComputedStyle(el).paddingBottom,
    scrollTop: Math.round(el.scrollTop),
  };
});
console.log('[result-bottom]', JSON.stringify(bottom, null, 1));

// standalone 모드 흉내 — display-mode 미디어는 에뮬레이션 불가하므로 하단 여백만 다시 측정
console.log('[console-errors]', errors.length ? JSON.stringify(errors, null, 1) : '0건');
await b.close();
