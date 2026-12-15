/**
 * v9.2 가독성 감사 — 360×700에서 실제로 그려진 글자 크기·줄 높이·잘림을 수치로 모은다.
 *   node scripts/v92-audit.mjs            # dist 로컬 서버 · 전체 화면 순회
 *   WD_URL=... node scripts/v92-audit.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist');
const PORT = Number(process.env.PORT ?? 4191);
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
const BASE = process.env.WD_URL ?? `http://127.0.0.1:${PORT}/`;

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  env: {
    ...process.env,
    LD_LIBRARY_PATH: [
      '/workspace/tmp-browser/libs/lib',
      '/workspace/.cache/chlibs/root/usr/lib/x86_64-linux-gnu',
      '/workspace/.cache/chlibs/root/lib/x86_64-linux-gnu',
      process.env.LD_LIBRARY_PATH,
    ]
      .filter(Boolean)
      .join(':'),
  },
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({
  viewport: { width: 360, height: 700 },
  deviceScaleFactor: 2,
  locale: 'ko-KR',
  hasTouch: true,
  serviceWorkers: 'block',
});
const p = await ctx.newPage();
p.setDefaultTimeout(8000);
const wait = (ms) => p.waitForTimeout(ms);
const states = {
  r1: JSON.parse(fs.readFileSync('scripts/tmp-v91-r1.json', 'utf8')),
  ally: JSON.parse(fs.readFileSync('scripts/tmp-v91-ally.json', 'utf8')),
  deal: JSON.parse(fs.readFileSync('scripts/tmp-v91-deal.json', 'utf8')),
  r3: JSON.parse(fs.readFileSync('scripts/tmp-v91-r3bid.json', 'utf8')),
  final: JSON.parse(fs.readFileSync('scripts/tmp-v91-final.json', 'utf8')),
};

const load = async (state) => {
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await p.evaluate((s) => localStorage.setItem('wd.game.v7', JSON.stringify(s)), state);
  await p.reload({ waitUntil: 'networkidle' });
  await wait(400);
  const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
  if (await resume.count()) {
    await resume.first().click();
    await wait(900);
  }
};
const closeBrief = async () => {
  const x = p.locator('.wb-x');
  if (await x.count()) await x.first().click();
  await wait(120);
};
const closeOverlays = async () => {
  for (let i = 0; i < 4; i += 1) {
    if (!(await p.locator('.overlay').count())) return;
    let clicked = false;
    for (const t of ['나중에', '거절', '확인', '모두 보기']) {
      const b = p.locator('.overlay .btn', { hasText: t });
      if (await b.count()) {
        await b.first().click().catch(() => {});
        clicked = true;
        break;
      }
    }
    if (!clicked) await p.keyboard.press('Escape').catch(() => {});
    await wait(200);
  }
};

/** 컨테이너 안에서 12px 미만 글자를 전부 모은다 */
const audit = (scope) =>
  p.evaluate((scopeSel) => {
    const root = scopeSel ? document.querySelector(scopeSel) : document.body;
    if (!root) return null;
    const out = [];
    const walk = (el) => {
      for (const node of el.children) {
        const tag = node.tagName.toLowerCase();
        if (tag === 'svg' || tag === 'script' || tag === 'style') continue;
        const cs = getComputedStyle(node);
        const hasText = [...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
        if (hasText && node.offsetParent !== null) {
          const fs = parseFloat(cs.fontSize);
          out.push({
            cls: `${tag}.${[...node.classList].join('.')}`.slice(0, 60),
            text: node.textContent.trim().replace(/\s+/g, ' ').slice(0, 34),
            fs: +fs.toFixed(1),
            lh: +parseFloat(cs.lineHeight || '0').toFixed(1),
          });
        }
        walk(node);
      }
    };
    walk(root);
    return out;
  }, scope);

const summarize = (label, rows, file) => {
  if (!rows) {
    console.log(`  ${label}: 없음`);
    return;
  }
  const small = rows.filter((r) => r.fs < 12);
  const tiny = rows.filter((r) => r.fs < 11);
  const min = rows.reduce((m, r) => (r.fs < m.fs ? r : m), rows[0] ?? { fs: 99 });
  const levels = {};
  for (const r of rows) levels[r.fs] = (levels[r.fs] ?? 0) + 1;
  console.log(
    `  ${label}: 글자 ${rows.length}개 · <12px ${small.length} · <11px ${tiny.length} · 최소 ${min.fs}px "${min.text}"`,
  );
  console.log(
    `    크기 분포 ${Object.entries(levels)
      .sort((a, b) => a[0] - b[0])
      .map(([k, v]) => `${k}:${v}`)
      .join(' ')}`,
  );
  const worst = tiny.slice(0, 8).map((r) => `${r.fs}px ${r.cls} "${r.text}"`);
  if (worst.length) console.log(`    ← ${worst.join('\n    ← ')}`);
  if (file) fs.writeFileSync(`screens/v92-audit/${file}.json`, JSON.stringify(rows, null, 1));
};

fs.mkdirSync('screens/v92-audit', { recursive: true });

/* 보드 */
await load(states.r1);
await closeBrief();
summarize('보드', await audit('.bd'), 'board-r1');
const boardBox = await p.evaluate(() => {
  const q = (s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) };
  };
  return {
    top: q('.bd-top'),
    rank: q('.bd-rank'),
    res: q('.bd-res'),
    map: q('.bd-map'),
    news: q('.bd-news'),
    advisor: q('.bd-advisor'),
    turn: q('.bd-turn'),
    actions: q('.bd-actions'),
    scroll: document.documentElement.scrollHeight,
  };
});
console.log('  보드 박스', JSON.stringify(boardBox));

/* 시트들 */
const sheets = [
  ['무역-협상', states.r1, '.bact.act-trade', null],
  ['무역-시장', states.r1, '.bact.act-trade', '국제시장'],
  ['발전', states.r1, '.bact.act-dev', null],
  ['외교', states.r1, '.bact.act-ally', null],
  ['원조', states.ally, '.bact.act-aid', null],
  ['입찰', states.r3, '.bd-contract', null],
];
for (const [label, st, openSel, tab] of sheets) {
  await load(st);
  await closeOverlays();
  await closeBrief();
  const btn = p.locator(openSel).first();
  if (!(await btn.count())) {
    console.log(`  ${label}: 열기 실패`);
    continue;
  }
  await btn.click().catch(() => {});
  await wait(400);
  if (tab) {
    const t = p.locator('.tabs button', { hasText: tab }).first();
    if (await t.count()) {
      await t.click();
      await wait(250);
    }
  }
  const rows = await audit('.sheet, .modal, .overlay');
  summarize(`${label} 시트`, rows, `sheet-${label}`);
  const meta = await p.evaluate(() => {
    const sc = document.querySelector('.overlay .sheet-body, .overlay .modal-body, .overlay .body, .overlay .sheet');
    const cta = document.querySelector('.sheet-cta');
    const o = document.querySelector('.overlay');
    const box = (el) => (el ? { h: Math.round(el.getBoundingClientRect().height), bottom: Math.round(el.getBoundingClientRect().bottom) } : null);
    return {
      overlay: box(o),
      scrollBody: sc ? { h: box(sc).h, scrollH: sc.scrollHeight, scrollable: sc.scrollHeight > sc.clientHeight + 2 } : null,
      cta: box(cta),
    };
  });
  console.log('    박스', JSON.stringify(meta));
  await p.keyboard.press('Escape').catch(() => {});
  await wait(200);
}

/* 결과 화면 */
await load(states.final);
await closeOverlays();
const pass = p.locator('.bt-pass');
if (await pass.count()) await pass.first().click();
await p.waitForSelector('.result', { timeout: 40000 }).catch(() => {});
await wait(2600);
summarize('결과', await audit('.result'), 'result');

await browser.close();
server.close();
