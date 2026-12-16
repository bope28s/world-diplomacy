/**
 * v9.5 검증 — PWA 자동 업데이트 (로컬 서버 · 같은 출처에서 배포 2회를 흉내 낸다).
 *
 * 확인 항목
 *  1) 홈(플레이 중 아님)에서 새 버전이 감지되면 SKIP_WAITING → 새 워커 활성화 → 새로고침 → 새 index.html
 *  2) 새로고침된 화면은 서비스 워커 precache가 아니라 네트워크에서 받은 최신 HTML이다(meta 표식으로 확인)
 *  3) 플레이 중에는 새 버전이 준비돼도 **새로고침하지 않는다**(화면·입력 그대로)
 *  4) 플레이를 마치고 홈으로 돌아오면 미뤄 둔 갱신이 **한 번** 반영된다
 *  5) 전 구간 콘솔 오류 0 · 서비스 워커가 최신이며 대기(waiting) 없음
 *
 * 사용:
 *   CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v95-pwa.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = Number(process.env.PORT ?? 4197);
const BASE = `.tmp-v95`;
const ROOTS = {
  a: path.join(BASE, 'a'),
  b: path.join(BASE, 'b'),
  c: path.join(BASE, 'c'),
};

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ── 배포본 3벌 준비: dist 복사본 + sw.js를 한 바이트라도 다르게 + index.html에 표식 삽입
function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
}
function makeBuild(key, marker) {
  const dir = ROOTS[key];
  copyDir('dist', dir);
  fs.appendFileSync(path.join(dir, 'sw.js'), `\n// ${marker}\n`);
  const idx = path.join(dir, 'index.html');
  const html = fs.readFileSync(idx, 'utf8').replace(
    '</head>',
    `    <meta name="wd-build" content="${marker}" />\n  </head>`
  );
  fs.writeFileSync(idx, html);
}
fs.mkdirSync(BASE, { recursive: true });
makeBuild('a', 'v95-test-a');
makeBuild('b', 'v95-test-b');
makeBuild('c', 'v95-test-c');

// ── 로컬 서버: 루트를 바꿔 끼워 '배포'를 흉내 낸다. HTML·sw.js는 Vercel과 같은 no-store
let currentRoot = ROOTS.a;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(currentRoot, url === '/' ? 'index.html' : url);
  if (/^\/join\/[^/]+\/?$/.test(url)) file = path.join(currentRoot, 'index.html');
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(currentRoot, 'index.html');
  const ext = path.extname(file);
  const isHtmlOrSw = ext === '.html' || path.basename(file) === 'sw.js';
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': isHtmlOrSw ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${PORT}/`;

const consoleErrors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const errorsOf = (page) => {
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
};
const buildMarker = (page) =>
  page.evaluate(() => document.querySelector('meta[name="wd-build"]')?.getAttribute('content') ?? null);
const swState = (page) =>
  page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return { waiting: !!reg?.waiting, active: reg?.active?.state ?? null, controlled: !!navigator.serviceWorker.controller };
  });

/** 열려 있는 팝업을 닫는다 — 거절/확인 버튼이 있으면 누르고, 없으면 Escape */
async function dismissOverlays(page) {
  for (let i = 0; i < 8; i++) {
    const ov = page.locator('.overlay');
    if ((await ov.count()) === 0) return;
    for (const name of ['거절', '확인']) {
      const b = ov.getByRole('button', { name }).first();
      if (await b.count()) {
        await b.click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(400);
        break;
      }
    }
    if ((await ov.count()) && (await ov.getByRole('button', { name: '메뉴' }).count()) === 0) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
  }
}

/** 게임 중에서 홈까지 — AI 협상 창이 계속 떠도 메뉴를 열어 나간다 */
async function exitToHome(page) {
  for (let i = 0; i < 25; i++) {
    if (await page.getByText('대전 방식').count()) return true; // 이미 홈
    const home = page.locator('.overlay').getByRole('button', { name: '홈으로' }).first();
    if (await home.count()) {
      await home.click({ timeout: 3000 }).catch(() => {});
    } else {
      const menu = page.getByRole('button', { name: '메뉴' });
      const opened = await menu.click({ timeout: 2000 }).then(() => true).catch(() => false);
      if (!opened) await dismissOverlays(page);
    }
    await page.waitForTimeout(500);
  }
  return (await page.getByText('대전 방식').count()) > 0;
}

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  errorsOf(page);

  // ── 1) 첫 방문 + 워커가 화면을 맡을 때까지 한 번 새로고침
  await page.goto(URL_, { waitUntil: 'load' });
  await page.getByText('대전 방식').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' });
  await page.getByText('대전 방식').first().waitFor({ timeout: 15000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  check('워커 등록·화면 제어', true, `build=${await buildMarker(page)}`);

  // ── 2) 홈에서 새 배포 감지 → 즉시 SKIP_WAITING → 새로고침 → 새 HTML
  currentRoot = ROOTS.b;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r && r.update()));
  let idleSwitchOk = false;
  try {
    await page.waitForFunction(
      () => document.querySelector('meta[name="wd-build"]')?.getAttribute('content') === 'v95-test-b',
      null,
      { timeout: 20000 }
    );
    idleSwitchOk = true;
  } catch {
    idleSwitchOk = false;
  }
  const afterIdle = await swState(page);
  check(
    '홈: 새 버전 감지 → 자동 전환(새로고침 후 새 HTML)',
    idleSwitchOk && afterIdle.active === 'activated' && !afterIdle.waiting,
    `marker=${await buildMarker(page)} · active=${afterIdle.active} · waiting=${afterIdle.waiting} · controlled=${afterIdle.controlled}`
  );

  // ── 3) 플레이 중 새 배포 — 새로고침 절대 없음
  await page.locator('.home-cta button.btn-primary').click();
  await page.getByText('비밀임무를 고르세요').waitFor({ timeout: 20000 });
  await page.evaluate(() => {
    window.__wdMark = Date.now();
  });
  const markBefore = await page.evaluate(() => window.__wdMark ?? null);

  currentRoot = ROOTS.c;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r && r.update()));
  await page.waitForTimeout(9000); // 새 워커 설치·대기까지 기다린다

  const markAfter = await page.evaluate(() => window.__wdMark ?? null);
  const markerWhilePlaying = await buildMarker(page);
  const goalStillOpen = await page.getByText('비밀임무를 고르세요').isVisible();
  const stateWhilePlaying = await swState(page);
  check(
    '플레이 중: 새 버전이 와도 새로고침 0',
    markBefore !== null && markAfter === markBefore && goalStillOpen && markerWhilePlaying === 'v95-test-b',
    `mark 유지=${markAfter === markBefore} · 화면 유지=${goalStillOpen} · marker=${markerWhilePlaying} · waiting=${stateWhilePlaying.waiting}`
  );

  // ── 4) 홈으로 돌아오면 미뤄 둔 갱신이 한 번 반영된다
  await page.locator('.goal-card.mission-card').first().click(); // 비밀임무 선택 → 보드로
  await page.getByText('비밀임무를 고르세요').waitFor({ state: 'hidden', timeout: 10000 });
  await page.waitForTimeout(1200);
  const exited = await exitToHome(page);
  check('게임에서 홈으로 나가기', exited);
  await page.getByText('대전 방식').first().waitFor({ timeout: 15000 });
  let deferredOk = false;
  try {
    await page.waitForFunction(
      () => document.querySelector('meta[name="wd-build"]')?.getAttribute('content') === 'v95-test-c',
      null,
      { timeout: 20000 }
    );
    deferredOk = true;
  } catch {
    deferredOk = false;
  }
  const afterDeferred = await swState(page);
  check(
    '홈 복귀: 미뤄 둔 갱신 1회 반영 + 최신 워커',
    deferredOk && afterDeferred.active === 'activated' && !afterDeferred.waiting,
    `marker=${await buildMarker(page)} · active=${afterDeferred.active} · waiting=${afterDeferred.waiting}`
  );
  // 한 번만 새로고침되는지 — 5초 더 지켜봐도 화면이 그대로이고 표식이 유지된다
  await page.waitForTimeout(5000);
  check('추가 새로고침 없음(1회만)', (await buildMarker(page)) === 'v95-test-c');

  check('콘솔 오류 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  await browser.close();
} catch (e) {
  check('예외 없이 완료', false, String(e).slice(0, 300));
  await browser.close();
} finally {
  server.close();
  fs.rmSync(BASE, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  console.log('실패:', failed.map((f) => f.name).join(' · '));
  process.exitCode = 1;
}
