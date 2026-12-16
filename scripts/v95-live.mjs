/**
 * v9.5 라이브 확인 — https://world-diplomacy.vercel.app
 *
 *  1) 서비스 워커가 최신이며 화면을 제어한다(활성화·대기 없음)
 *  2) sw.js는 index.html을 precache하지 않고, 화면 요청은 NetworkFirst(wd-html) 캐시를 쓴다
 *  3) 지금 화면이 불러온 번들이 라이브 HTML이 가리키는 번들과 같다(= 최신 배포)
 *  4) 새로고침해도 같은 번들 · 콘솔 오류 0
 *
 * 사용:
 *   CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v95-live.mjs
 */
import { chromium } from 'playwright-core';

const URL_ = process.env.WD_URL ?? 'https://world-diplomacy.vercel.app/';
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const consoleErrors = [];
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

try {
  const html = await (await fetch(URL_)).text();
  const htmlBundle = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0] ?? null;

  await page.goto(URL_, { waitUntil: 'load' });
  await page.getByText('대전 방식').first().waitFor({ timeout: 30000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' });
  await page.getByText('대전 방식').first().waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });

  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const swRes = await fetch('/sw.js', { cache: 'no-store' });
    const swText = await swRes.text();
    const keys = await caches.keys();
    const htmlCache = keys.includes('wd-html') ? await (await caches.open('wd-html')).keys() : [];
    return {
      active: reg?.active?.state ?? null,
      waiting: !!reg?.waiting,
      installing: !!reg?.installing,
      swCacheControl: swRes.headers.get('cache-control'),
      precachesHtml: /url:"index\.html"/.test(swText),
      networkFirst: /NetworkFirst/.test(swText),
      cacheKeys: keys,
      htmlCacheUrls: htmlCache.map((r) => new URL(r.url).pathname),
    };
  });

  const navigations = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((n) => /assets\/index-[A-Za-z0-9_-]+\.js/.test(n))
  );

  check('워커 활성·대기 없음', sw.active === 'activated' && !sw.waiting && !sw.installing, `active=${sw.active} waiting=${sw.waiting}`);
  check('sw.js Cache-Control no-store', /no-store/.test(sw.swCacheControl ?? ''), sw.swCacheControl ?? '');
  check('sw.js가 index.html을 precache하지 않음', !sw.precachesHtml);
  check('화면은 NetworkFirst(wd-html)', sw.networkFirst && sw.cacheKeys.includes('wd-html'), `caches=[${sw.cacheKeys.join(',')}]`);
  check('NetworkFirst가 HTML을 캐시함', sw.htmlCacheUrls.some((u) => u === '/' || u === '/index.html'), `[${sw.htmlCacheUrls.join(',')}]`);
  check(
    '최신 번들 로드',
    !!htmlBundle && navigations.some((n) => n.endsWith(htmlBundle)),
    `HTML=${htmlBundle} · 로드=${navigations.map((n) => n.split('/').pop()).join(',')}`
  );
  check('콘솔 오류 0', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('예외 없이 완료', false, String(e).slice(0, 300));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) process.exitCode = 1;
