/**
 * v11.1 동맹 표시 3안 비교 시안 캡처 — 모바일 360×780
 *   ?ally=1  opt1-mini-flags.png   단색 팀 컬러 + 카드 안 동맹국 미니 국기
 *   ?ally=2  opt2-split-color.png  동맹 2개국(독일)만 2색 반반 카드·영토
 *   ?ally=3  opt3-top-ally-bar.png 단색 유지 + 지도 바로 위 1줄 동맹 요약 칩
 *
 *   CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v111-compare.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4202);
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
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${PORT}/`;

const OUT = process.env.OUT ?? 'screens/v111-compare';
fs.mkdirSync(OUT, { recursive: true });
const st = JSON.parse(fs.readFileSync('screens/v111-compare-states/state-chain.json', 'utf8'));

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});

const open = async (query) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
  await page.goto(BASE + query, { waitUntil: 'networkidle' });
  await page.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(350);
  const resume = page.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await page.waitForSelector('.bd.v51', { timeout: 15000 });
  await page.waitForTimeout(1100);
  for (let i = 0; i < 3; i += 1) {
    if (await page.locator('.brief-card').count()) {
      await page.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await page.waitForTimeout(250);
    } else break;
  }
  await page.waitForTimeout(400);
  return page;
};

const snapshot = (p) =>
  p.evaluate(() => {
    const cardOf = (txt) => [...document.querySelectorAll('.mnode')].find((n) => n.innerText.includes(txt));
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const cards = {};
    for (const name of ['한국', '독일', '중국', '사우디']) {
      const n = cardOf(name);
      const c = n?.querySelector('.mn-card');
      const s = cs(c);
      cards[name] = {
        cls: n?.className ?? '',
        border: s?.borderTopColor,
        borderImage: s?.borderImageSource?.slice(0, 60),
        bg: s?.backgroundImage?.slice(0, 120),
        bgColor: s?.backgroundColor,
        flags: [...(c?.querySelectorAll('.mn-al .cflag') ?? [])].map((f) => f.querySelector('svg')?.getAttribute('aria-label') ?? f.getAttribute('aria-label') ?? 'flag'),
        text: c?.innerText.replace(/\s+/g, ' '),
        rect: c ? { l: Math.round(c.getBoundingClientRect().left), r: Math.round(c.getBoundingClientRect().right), t: Math.round(c.getBoundingClientRect().top), b: Math.round(c.getBoundingClientRect().bottom) } : null,
      };
    }
    const ter = [...document.querySelectorAll('path.territory-ally')].map((p) => ({
      cls: p.getAttribute('class'),
      fill: p.getAttribute('fill'),
      op: p.getAttribute('fill-opacity'),
      stroke: p.getAttribute('stroke'),
    }));
    const ring = [...document.querySelectorAll('path.territory-ally-ring')].map((p) => ({ cls: p.getAttribute('class'), stroke: p.getAttribute('stroke') }));
    const bar = document.querySelector('.v111-allybar');
    const stage = document.querySelector('.worldmap-stage')?.getBoundingClientRect();
    const barR = bar?.getBoundingClientRect();
    return {
      cards,
      ter,
      ring,
      bar: bar ? { text: bar.innerText.replace(/\s+/g, ' '), top: Math.round(barR.top), bottom: Math.round(barR.bottom), h: Math.round(barR.height) } : null,
      stage: stage ? { top: Math.round(stage.top), bottom: Math.round(stage.bottom), h: Math.round(stage.height), left: Math.round(stage.left), right: Math.round(stage.right) } : null,
      overflow: { x: document.documentElement.scrollWidth - window.innerWidth, y: document.documentElement.scrollHeight - window.innerHeight },
    };
  });

/* ── 1안 ── */
{
  const p = await open('?ally=1');
  const s = await snapshot(p);
  console.log('\n[opt1]', JSON.stringify(s.cards, null, 1));
  check('opt1 — 독일 카드 미니 국기 2개(한국·중국)', s.cards['독일'].flags.length === 2, s.cards['독일'].flags.join(','));
  check('opt1 — 한국 카드 🇩🇪 1개 · 중국 카드 🇩🇪 1개', s.cards['한국'].flags.length === 1 && s.cards['중국'].flags.length === 1, `${s.cards['한국'].flags.length}/${s.cards['중국'].flags.length}`);
  check('opt1 — 사우디(비동맹) 국기 없음', s.cards['사우디'].flags.length === 0, String(s.cards['사우디'].flags.length));
  check('opt1 — 단색 팀 컬러 유지(한국·독일 블루 / 중국 푸시아 / 사우디 흰 카드)', s.cards['한국'].border === 'rgb(37, 99, 235)' && s.cards['독일'].border === 'rgb(37, 99, 235)' && s.cards['중국'].border === 'rgb(192, 38, 211)', `${s.cards['한국'].border} / ${s.cards['독일'].border} / ${s.cards['중국'].border} / ${s.cards['사우디'].border}`);
  check('opt1 — 가로 넘침 없음', s.overflow.x <= 1, JSON.stringify(s.overflow));
  await p.screenshot({ path: `${OUT}/opt1-mini-flags.png` });
  console.log('shot opt1-mini-flags');
  await p.close();
}

/* ── 2안 ── */
{
  const p = await open('?ally=2');
  const s = await snapshot(p);
  console.log('\n[opt2]', JSON.stringify(s.cards, null, 1));
  console.log('[opt2 territory]', JSON.stringify(s.ter));
  check('opt2 — 독일만 2색 반반(is-team-split)', /is-team-split/.test(s.cards['독일'].cls) && !/is-team-split/.test(s.cards['한국'].cls) && !/is-team-split/.test(s.cards['중국'].cls), `${/is-team-split/.test(s.cards['독일'].cls)}`);
  check('opt2 — 한국 단색 블루 · 중국 단색 푸시아', s.cards['한국'].border === 'rgb(37, 99, 235)' && s.cards['중국'].border === 'rgb(192, 38, 211)', `${s.cards['한국'].border} / ${s.cards['중국'].border}`);
  check('opt2 — 독일 영토·외곽선 그라데이션 paint', s.ter.some((t) => t.fill === 'url(#wd-split-ai-2)') && s.ter.filter((t) => t.cls.includes('is-split')).length >= 1, JSON.stringify(s.ter));
  check('opt2 — 가로 넘침 없음', s.overflow.x <= 1, JSON.stringify(s.overflow));
  await p.screenshot({ path: `${OUT}/opt2-split-color.png` });
  console.log('shot opt2-split-color');
  await p.close();
}

/* ── 3안 ── */
{
  const p = await open('?ally=3');
  const s = await snapshot(p);
  console.log('\n[opt3]', JSON.stringify(s.cards, null, 1));
  console.log('[opt3 bar]', JSON.stringify(s.bar), JSON.stringify(s.stage));
  check('opt3 — 카드·영토 단색 유지(반반·미니 국기 없음)', !/is-team-split/.test(s.cards['독일'].cls) && s.cards['독일'].flags.length === 0 && s.ter.every((t) => !String(t.fill).startsWith('url(')), JSON.stringify(s.ter));
  check('opt3 — 지도 바로 위 동맹 요약 칩(한국–독일 · 독일–중국)', !!s.bar && /한국/.test(s.bar.text) && /독일/.test(s.bar.text) && /중국/.test(s.bar.text) && s.bar.bottom <= s.stage.top + 1, JSON.stringify(s.bar));
  check('opt3 — 가로 넘침 없음', s.overflow.x <= 1, JSON.stringify(s.overflow));
  await p.screenshot({ path: `${OUT}/opt3-top-ally-bar.png` });
  console.log('shot opt3-top-ally-bar');
  await p.close();
}

check('콘솔·페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
server.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  for (const f of failed) console.log('  ✗', f.name);
  process.exit(1);
}
console.log(`스크린샷 ${path.resolve(OUT)}`);
