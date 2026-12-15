/**
 * v8.2 라이브·로컬 UI 검증 — 지도 3D 건물 · 동맹/입찰 버튼 · 평화 유지국.
 *
 *   npx tsx scripts/v82-states.ts                    # 검증용 상태 생성(먼저 실행)
 *   node scripts/v82-verify.mjs                      # dist를 로컬 서버로 띄워 검증
 *   WD_URL=https://world-diplomacy.vercel.app/ node scripts/v82-verify.mjs   # 라이브 검증
 *
 * 360×700 · 1280×800에서
 *   · 지도 위 3D 건물 4개가 실제로 로드되고, 발전 단계(Lv)에 따라 커지며 국기·별 배지를 가리지 않고 잘리지 않는지
 *   · 외교 시트: '동맹 중' · 'R7부터 가능' · '상대 자리 없음' · '내 자리 꽉 참' 문구와 흐린 비활성 스타일, '평화 해제' 버튼 없음
 *   · 입찰 시트: 내 차례가 아니면 '내 차례에 입찰 가능' + disabled
 *   · 비밀임무 카드: '평화 유지국' 표기, 난이도(쉬움/보통/어려움) 라벨 없음
 * 를 재고 스크린샷을 남긴다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REMOTE = process.env.WD_URL ?? '';
const PORT = Number(process.env.PORT ?? 4199);
const ROOT = path.resolve('dist');
const OUT = process.env.OUT ?? 'screens/v82-live';
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
if (!REMOTE) await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = REMOTE || `http://127.0.0.1:${PORT}/`;

const read = (f) => JSON.parse(fs.readFileSync(`scripts/${f}`, 'utf8'));
const PLAY = read('tmp-v80-play.json');
const ALLY = read('tmp-v82-ally.json');
const ALLYFULL = read('tmp-v82-allyfull.json');
const BID = read('tmp-v82-bid.json');
const GOAL = read('tmp-v82-goal.json');

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const results = [];
const errors = [];
let failures = 0;
const push = (tag, name, ok, detail = '') => {
  results.push({ tag, name, ok, detail });
  if (!ok) failures += 1;
  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

for (const { w, h } of (process.env.WD_SIZES ?? '360x700,1280x800')
  .split(',')
  .map((s) => s.split('x').map(Number))
  .map(([w, h]) => ({ w, h }))) {
  const tag = `${w}x${h}`;
  console.log(`\n═══ ${tag} — ${BASE}`);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    locale: 'ko-KR',
    hasTouch: w < 600,
    serviceWorkers: 'block',
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message.slice(0, 180)}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text().slice(0, 180)}`);
  });
  const wait = (ms) => p.waitForTimeout(ms);
  const closeAll = async () => {
    for (let i = 0; i < 3 && (await p.locator('.overlay').count()); i += 1) {
      await p.keyboard.press('Escape').catch(() => {});
      await wait(200);
    }
  };
  const load = async (state) => {
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.evaluate((s) => {
      localStorage.clear();
      sessionStorage.clear();
      if (s) localStorage.setItem('wd.game.v7', JSON.stringify(s));
    }, state);
    await p.reload({ waitUntil: 'networkidle' });
    await wait(500);
    if (state) {
      const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
      if (await resume.count()) {
        await resume.first().click();
        await wait(1100);
      }
    }
  };

  /* ── 1. 홈 도움말 — 평화 유지국 · 평화 해제 없음 ── */
  await load(null);
  await p.screenshot({ path: `${OUT}/${tag}-01-home.png` });
  await p.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '규칙');
    btn?.click();
  });
  await wait(450);
  const help = (await p.locator('.overlay').first().innerText().catch(() => '')) || '';
  push(tag, '도움말 — 평화 유지국', /평화 유지국/.test(help), '');
  push(tag, '도움말 — 옛 이름 없음', !/평화주의자/.test(help), '');
  push(tag, '도움말 — 평화 해제 문구 없음', !/평화 해제/.test(help), '');
  push(tag, '도움말 — 배신 전까지 영구', /배신 전까지 영구/.test(help), '');
  await closeAll();

  /* ── 2. 지도 3D 건물 ── */
  await load(PLAY);
  await closeAll();
  const map = await p.evaluate(() => {
    const inter = (a, b) => ({
      ox: Math.min(a.right, b.right) - Math.max(a.left, b.left),
      oy: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
    });
    const root = document.querySelector('.bd-map').getBoundingClientRect();
    const imgs = [...document.querySelectorAll('.building-img')].map((b) => ({
      box: b.getBoundingClientRect(),
      src: b.getAttribute('src'),
      loaded: b.complete && b.naturalWidth > 0,
      max: b.classList.contains('is-max'),
    }));
    const dots = [...document.querySelectorAll('.marker-dot')].map((d) => d.getBoundingClientRect());
    const pills = [...document.querySelectorAll('.marker-score')].map((d) => d.getBoundingClientRect());
    let dotHits = 0;
    let pillPx = 0;
    let clipped = 0;
    for (const { box: b } of imgs) {
      if (dots.some((d) => { const o = inter(b, d); return o.ox > 0.5 && o.oy > 0.5; })) dotHits += 1;
      for (const s of pills) {
        const o = inter(b, s);
        if (o.ox > 0.5 && o.oy > 0.5) pillPx = Math.max(pillPx, +o.oy.toFixed(1));
      }
      if (b.top < root.top - 0.5) clipped += 1;
    }
    return {
      count: imgs.length,
      loaded: imgs.filter((i) => i.loaded).length,
      srcs: imgs.map((i) => i.src),
      heights: imgs.map((i) => Math.round(i.box.height)),
      widths: imgs.map((i) => Math.round(i.box.width)),
      maxCount: imgs.filter((i) => i.max).length,
      dotHits,
      pillPx,
      clipped,
      devs: imgs.length,
    };
  });
  push(tag, '지도 — 건물 4개 로드', map.count === 4 && map.loaded === 4, `${map.loaded}/${map.count}`);
  push(
    tag,
    '지도 — 3D 이미지 경로',
    map.srcs.every((s) => /^\/buildings\/(money|food|energy|tech)-[123]\.webp$/.test(s)),
    map.srcs.join(' '),
  );
  push(tag, '지도 — 국기 마커를 가리지 않음', map.dotHits === 0, `겹침 ${map.dotHits}`);
  push(tag, '지도 — 위로 잘리지 않음', map.clipped === 0, `잘림 ${map.clipped}`);
  push(tag, '지도 — 별 배지 가림 8px 이하', map.pillPx <= 8, `최대 ${map.pillPx}px`);
  push(tag, '지도 — Lv.5 금빛 강조', map.maxCount === 1, `${map.maxCount}개`);
  push(tag, '지도 — 단계별 크기(높이)', new Set(map.heights).size >= 3, map.heights.join('→'));
  await p.screenshot({ path: `${OUT}/${tag}-02-map.png` });

  /* ── 3. 외교 시트 — 재동맹 금지 · 상대 자리 없음 ── */
  await load(ALLY);
  await closeAll();
  await p.locator('.bact.act-ally').click();
  await wait(500);
  const allyText = await p.locator('.overlay').first().innerText();
  push(tag, '외교 — R7부터 가능', /R7부터 가능/.test(allyText), '');
  push(tag, '외교 — 상대 자리 없음', /상대 자리 없음/.test(allyText), '');
  push(tag, '외교 — 동맹 중', /동맹 중/.test(allyText), '');
  push(tag, '외교 — 평화 해제 버튼 없음', !/평화 해제/.test(allyText), '');
  push(tag, '외교 — 배신 버튼만', (await p.locator('.ally-card .btn-danger').count()) >= 1, '');
  const blockedBtn = p.locator('.target-card .btn', { hasText: 'R7부터 가능' }).first();
  const blockedDisabled = await blockedBtn.isDisabled().catch(() => false);
  const blockedOpacity = await blockedBtn
    .evaluate((b) => getComputedStyle(b).opacity)
    .catch(() => '1');
  push(tag, '외교 — 재동맹 금지 버튼 비활성', blockedDisabled, `disabled=${blockedDisabled}`);
  push(tag, '외교 — 비활성 스타일 뚜렷(opacity 0.42)', Number(blockedOpacity) <= 0.5, `opacity ${blockedOpacity}`);
  const blockedCardOff = await p.locator('.target-card.is-off', { hasText: 'R7부터 가능' }).count();
  push(tag, '외교 — 누를 수 없는 카드 흐림(is-off)', blockedCardOff === 1, `${blockedCardOff}장`);
  // 스크린샷에 근거가 보이도록 해당 카드를 시트 안에서 끌어올린다
  await p.locator('.target-card', { hasText: '상대 자리 없음' }).first().scrollIntoViewIfNeeded().catch(() => {});
  await wait(350);
  await p.screenshot({ path: `${OUT}/${tag}-03-ally.png` });
  await closeAll();

  /* ── 4. 외교 시트 — 내 자리 꽉 참 ── */
  await load(ALLYFULL);
  await closeAll();
  await p.locator('.bact.act-ally').click();
  await wait(500);
  const fullText = await p.locator('.overlay').first().innerText();
  push(tag, '외교 — 내 자리 꽉 참', /내 자리 꽉 참/.test(fullText), '');
  await p.locator('.target-card', { hasText: '내 자리 꽉 참' }).first().scrollIntoViewIfNeeded().catch(() => {});
  await wait(350);
  await p.screenshot({ path: `${OUT}/${tag}-04-ally-full.png` });
  await closeAll();

  /* ── 5. 입찰 시트 — 내 차례 아님 ── */
  await load(BID);
  await closeAll();
  await p.locator('.bd-contract.is-open').click();
  await wait(500);
  const bidBtn = p.locator('.sheet-cta .btn-primary').last();
  const bidLabel = (await bidBtn.innerText()).trim();
  const bidDisabled = await bidBtn.isDisabled();
  const bidOpacity = await bidBtn.evaluate((b) => getComputedStyle(b).opacity);
  push(tag, '입찰 — 내 차례에 입찰 가능', /내 차례에 입찰 가능/.test(bidLabel), bidLabel);
  push(tag, '입찰 — 버튼 disabled', bidDisabled, `disabled=${bidDisabled}`);
  push(tag, '입찰 — 흐린 비활성', Number(bidOpacity) <= 0.6, `opacity ${bidOpacity}`);
  await p.screenshot({ path: `${OUT}/${tag}-05-bid.png` });
  await closeAll();

  /* ── 6. 비밀임무 — 평화 유지국 · 난이도 라벨 없음 ── */
  await load(GOAL);
  await wait(700);
  const goalText = await p.locator('.overlay').first().innerText().catch(() => '');
  push(tag, '임무 — 평화 유지국 카드', /평화 유지국/.test(goalText), '');
  push(tag, '임무 — 난이도 라벨 없음', !/쉬움|보통|어려움/.test(goalText), '');
  push(tag, '임무 — 달성 별 표기', /달성 ⭐\+/.test(goalText), '');
  await p.screenshot({ path: `${OUT}/${tag}-06-goal.png` });

  await ctx.close();
}

console.log(`\n결과: ${results.length - failures}/${results.length} 통과`);
if (errors.length) {
  console.log('콘솔 오류:');
  for (const e of errors.slice(0, 12)) console.log('  ', e);
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ base: BASE, results, errors }, null, 1));

await browser.close();
if (!REMOTE) server.close();
process.exit(failures ? 1 : 0);
