/**
 * v9.4 라이브 완주 — 실제 화면으로 10라운드를 끝까지 돌려 결과 화면까지 가는지 확인.
 *  · 내 차례에는 '패스'(가장 단순한 행동)를 누르고, AI 협상은 거절한다
 *  · 세계 정세 브리핑·입찰 결과 같은 확인 팝업은 닫는다
 *  · 결과 화면이 뜨면 승/패·칭호·최근 기록 저장을 확인한다
 *
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v94-playthrough.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const OUT = process.env.OUT ?? 'screens/v94-live';
const errors = [];
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`);
});
const wait = (ms) => p.waitForTimeout(ms);

await p.goto(URL, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await p.reload({ waitUntil: 'networkidle' });
await wait(700);
await p.locator('.home-cta .btn-primary').click();
await p.waitForSelector('.goal-card', { timeout: 15000 });
await p.locator('.goal-card').first().click();
await wait(1200);

let rounds = new Set();
let deals = 0;
let tips = new Set();
const started = Date.now();
let finished = false;
while (Date.now() - started < 240000) {
  if (await p.locator('.result').count()) {
    finished = true;
    break;
  }
  // 확인 팝업(브리핑·입찰 공고/결과·배신·유지비) 닫기
  const confirm = p.locator('.overlay button', { hasText: /^확인$|^나중에$|^모두 보기/ });
  if (await confirm.count()) {
    await confirm.first().click({ timeout: 2000 }).catch(() => {});
    await wait(250);
    continue;
  }
  // AI가 건 협상은 거절
  const reject = p.locator('.overlay button', { hasText: '거절' });
  if (await reject.count()) {
    await reject.first().click({ timeout: 2000 }).catch(() => {});
    deals += 1;
    await wait(400);
    continue;
  }
  const round = await p.locator('.bd-round b').first().textContent().catch(() => '');
  if (round) rounds.add(round.trim());
  const tip = await p.locator('.mini-tip').count();
  if (tip) {
    const text = await p.locator('.mini-tip .mt-text').first().textContent().catch(() => '');
    if (text) tips.add(text.trim().slice(0, 12));
  }
  const pass = p.locator('.bt-pass');
  if (await pass.count()) {
    await pass.first().click({ timeout: 2000 }).catch(() => {});
    await wait(320);
    continue;
  }
  await wait(400);
}

// 결과 역전 공개(약 2초)를 마친 뒤 표를 캡처한다
await wait(3400);
const summary = await p.evaluate(() => ({
  result: !!document.querySelector('.result'),
  hero: document.querySelector('.result-hero h1')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  title: document.querySelector('.play-title b')?.textContent?.trim() ?? '',
  rounds: JSON.parse(localStorage.getItem('wd.matches.v1') ?? '[]')[0]?.players ?? 0,
  matches: JSON.parse(localStorage.getItem('wd.matches.v1') ?? '[]').length,
}));
await p.screenshot({ path: `${OUT}/13-playthrough-result.png` });

console.log(`완주: ${summary.result} · 결과 ${summary.hero} · 칭호 ${summary.title}`);
console.log(`본 라운드: ${[...rounds].join(',')}`);
console.log(`팁: ${[...tips].join(' / ') || '없음'} · AI 협상 응답(거절) ${deals}회`);
console.log(`최근 기록: ${summary.matches}판`);
console.log(`콘솔 오류: ${errors.length}건 ${errors.slice(0, 2).join(' | ')}`);
await browser.close();
const ok = summary.result && rounds.size >= 8 && errors.length === 0;
console.log(ok ? 'v9.4 라이브 완주 통과 ✔' : 'v9.4 라이브 완주 실패 ✗');
if (!ok) process.exit(1);
