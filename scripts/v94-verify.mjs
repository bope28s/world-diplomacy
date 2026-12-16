/**
 * v9.4 검증 — 사용자 수정 요청 3건 + 알짜 개선 4가지 (360×700 · 로컬/라이브 공용).
 *
 * 확인 항목
 *  1) 홈: 지난 설정 기억('지난 설정' 안내·복원), 최근 경기 버튼
 *  2) 비밀임무 '산업 강국' 설명이 360px 카드에서 **1줄**
 *  3) 기술 아이콘이 반도체 칩(플라스크 아님)으로 렌더
 *  4) AI 대사가 전부 존댓말(하오체·반말 없음)
 *  5) 참모 한 줄: 구체적 수치·대상 + 바로 열기 버튼이 실제 시트를 연다
 *  6) 첫 플레이 미니 팁: 1줄, 닫기·다시 보지 않기, 저장, 다른 팝업과 겹치지 않음
 *  7) 국가 상세: 지금·다음 단계 3D 건물 두 장
 *  8) 결과 화면 → 홈 '최근 경기'에 1판 기록, 칭호 오판 없음
 *  9) 360×700 가로 넘침·하단 잘림 0
 *
 * 사용:
 *   CHROME_PATH=/workspace/tmp-browser/chromium LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib \
 *   TMPDIR=/workspace/tmp-browser node scripts/v94-verify.mjs
 *   WD_LIVE=1 WD_URL=https://world-diplomacy.vercel.app/ WD_SHOTS=1 node scripts/v94-verify.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const LIVE = process.env.WD_LIVE === '1';
const OUT = process.env.OUT ?? (LIVE ? 'screens/v94-live' : 'screens/v94-local');
const SHOTS = process.env.WD_SHOTS === '1';
fs.mkdirSync(OUT, { recursive: true });

let base = process.env.WD_URL ?? '';
let server = null;
if (!base) {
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
  server = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    // v9.4 — Vercel의 /join/:code → index.html rewrite를 로컬에서도 흉내낸다
    if (/^\/join\/\d{4}\/?$/.test(url)) file = path.join(ROOT, 'index.html');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  base = `http://127.0.0.1:${PORT}/`;
}

const fails = [];
const notes = [];
const check = (cond, name, detail = '') => {
  if (cond) notes.push(`✔ ${name}${detail ? ` — ${detail}` : ''}`);
  else fails.push(`${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({
  viewport: { width: 360, height: 700 },
  deviceScaleFactor: 2,
  locale: 'ko-KR',
  serviceWorkers: 'block',
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`);
});
const wait = (ms) => p.waitForTimeout(ms);
const shot = async (name) => {
  if (SHOTS) await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
};

/* ── 1) 홈: 기본 + 지난 설정 복원 + 최근 경기 ── */
await p.goto(base, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await p.reload({ waitUntil: 'networkidle' });
await wait(700);
await shot('01-home');
const home0 = await p.evaluate(() => ({
  title: document.querySelector('.home-hero h1')?.textContent?.replace(/\s+/g, ' ').trim(),
  ver: document.querySelector('.home-foot span')?.textContent?.trim(),
  last: document.querySelector('.home-last')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  recent: [...document.querySelectorAll('.home-foot button')].map((b) => b.textContent.trim()),
  selected: document.querySelector('.country-card.is-selected .cc-name')?.textContent?.trim(),
}));
check(/세계/.test(home0.title ?? '') && /외교 대전/.test(home0.title ?? ''), '홈 — 브랜드 제목', home0.title);
check(/v9\.4/.test(home0.ver ?? ''), '홈 — v9.4 표기', home0.ver);
check(home0.last === '', '홈 — 처음에는 지난 설정 안내 없음');
check(home0.recent.includes('최근 경기'), '홈 — 최근 경기 버튼', home0.recent.join(','));

// 저장된 설정을 심고 다시 열면 그대로 복원되는가
await p.evaluate(() => {
  localStorage.setItem(
    'wd.setup.v1',
    JSON.stringify({ mode: 'ai', country: 'AU', rivals: ['KR', 'US', 'CN'], support: true }),
  );
});
await p.reload({ waitUntil: 'networkidle' });
await wait(700);
await shot('02-home-restored');
const restored = await p.evaluate(() => ({
  last: document.querySelector('.home-last')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  selected: document.querySelector('.country-card.is-selected .cc-name')?.textContent?.trim(),
  detail: document.querySelector('.country-detail .cd-head b')?.textContent?.trim(),
  support: [...document.querySelectorAll('.support-card')].find((b) => b.classList.contains('is-on'))?.textContent ?? '',
  rivals: [...document.querySelectorAll('.rival.is-on b')].map((b) => b.textContent.trim()),
}));
check(/지난 설정/.test(restored.last), '홈 — 지난 설정 안내', restored.last.slice(0, 40));
check(restored.detail === '호주', '홈 — 지난 나라 복원', restored.detail);
check(restored.rivals.join(',') === '한국,미국,중국', '홈 — 지난 상대 3개국 복원', restored.rivals.join(','));
check(/지원/.test(restored.support ?? ''), '홈 — 지난 난이도 복원', restored.support);

// 최근 경기 모달(아직 기록 없음)
await p.locator('.home-foot button', { hasText: '최근 경기' }).first().click();
await wait(400);
const emptyRecent = await p.evaluate(() => ({
  open: !!document.querySelector('.overlay'),
  text: document.querySelector('.overlay')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
}));
check(emptyRecent.open, '최근 경기 — 모달 열림');
check(/아직 기록이 없습니다/.test(emptyRecent.text), '최근 경기 — 빈 상태 안내');
await p.keyboard.press('Escape');
await wait(300);

/* ── 2) 새 판 → 비밀임무 1줄 · 존댓말 대사 ── */
await p.locator('.home-cta .btn-primary').click();
await p.waitForSelector('.goal-card', { timeout: 15000 });
await wait(400);
await shot('03-goal-sheet');
const goalInfo = await p.evaluate(() => {
  const cards = [...document.querySelectorAll('.mission-card')];
  const card = cards.find((c) => /산업 강국/.test(c.textContent ?? ''));
  const hint = card?.querySelector('.gm-hint');
  const cs = hint ? getComputedStyle(hint) : null;
  const lh = cs ? parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 : 0;
  return {
    count: cards.length,
    hasIndustry: !!card,
    hint: hint?.textContent ?? '',
    lines: hint && lh ? Math.round(hint.getBoundingClientRect().height / lh) : 0,
    overflowX: hint ? hint.scrollWidth > hint.clientWidth + 1 : true,
    cardRight: card ? Math.round(card.getBoundingClientRect().right) : 0,
    vw: window.innerWidth,
    font: cs?.fontSize ?? '',
  };
});
check(goalInfo.hasIndustry && goalInfo.count === 4, '비밀임무 — 산업 강국 카드', `${goalInfo.count}장`);
check(/계약 1회 이상/.test(goalInfo.hint) && /특화 자원 8개 이상/.test(goalInfo.hint), '비밀임무 — 새 문구', goalInfo.hint);
check(goalInfo.lines <= 1 && !goalInfo.overflowX, '비밀임무 — 360px에서 1줄', `${goalInfo.lines}줄 · ${goalInfo.font}`);
check(goalInfo.cardRight <= goalInfo.vw, '비밀임무 — 카드가 화면 안', `${goalInfo.cardRight}/${goalInfo.vw}`);

await p.locator('.goal-card').first().click();
for (let i = 0; i < 5; i += 1) {
  if (await p.locator('.brief-card').count()) break;
  const reject = p.locator('.overlay button', { hasText: '거절' });
  if (await reject.count()) {
    await reject.first().click();
    await wait(600);
    continue;
  }
  await wait(500);
}
if (await p.locator('.brief-card').count()) {
  await p.locator('.brief-card button', { hasText: '확인' }).click();
  await wait(500);
}

/* ── 3) 보드: 기술 아이콘 · 참모 · 미니 팁 ── */
// 토스트가 떠 있는 동안 팁은 숨는다(겹침 방지) — 토스트가 사라진 뒤 팁을 확인한다
await p.locator('.toast').waitFor({ state: 'detached', timeout: 7000 }).catch(() => {});
await wait(500);
await shot('04-board');
const board = await p.evaluate(() => {
  const tech = document.querySelector('.bd-res [data-icon="tech"]') ?? document.querySelector('[data-icon="tech"]');
  return {
    tech: !!tech,
    techRects: tech ? tech.querySelectorAll('rect').length : 0,
    techFlask: tech ? /M9\.3 3\.4h5\.4/.test(tech.innerHTML) : true,
    techSize: tech ? Math.round(tech.getBoundingClientRect().width) : 0,
    advisor: document.querySelector('.bd-advisor.is-advice')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    advisorBtn: document.querySelector('.adv-open')?.textContent?.trim() ?? '',
    tip: document.querySelector('.mini-tip')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    tipOff: !!document.querySelector('.mini-tip .mt-off'),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    clipped: [...document.querySelectorAll('.bd-top, .bd-rank, .bd-res, .bd-news, .bd-turn, .bd-actions')].filter(
      (el) => el.getBoundingClientRect().bottom > window.innerHeight + 1,
    ).length,
    mapH: document.querySelector('.bd-map')?.getBoundingClientRect().height ?? 0,
  };
});
check(board.tech, '기술 아이콘 — 자원 바에 렌더');
check(board.techRects >= 2, '기술 아이콘 — 반도체 칩(사각 몸통+회로판)', `rect ${board.techRects}`);
check(!board.techFlask, '기술 아이콘 — 플라스크 경로 없음');
check(board.techSize >= 14 && board.techSize <= 24, '기술 아이콘 — 14~24px 크기', `${board.techSize}px`);
check(/\d/.test(board.advisor), '참모 — 구체적 수치 포함', board.advisor);
check(/무역|발전|외교|원조|입찰/.test(board.advisorBtn), '참모 — 바로 열기 버튼', board.advisorBtn);
check(!!board.tip && /한 턴에 행동 1개/.test(board.tip), '미니 팁 — 첫 시작 1줄', board.tip.slice(0, 50));
check(board.tipOff, '미니 팁 — 다시 보지 않기');
check(board.overflow <= 1, '보드 — 가로 넘침 0', `${board.overflow}px`);
check(board.clipped === 0, '보드 — 하단 잘림 0', `${board.clipped}개`);
check(board.mapH >= 140, '보드 — 지도 높이 유지', `${Math.round(board.mapH)}px`);
await shot('05-tip');

// 참모 버튼이 실제 시트를 여는가
const advLabel = board.advisorBtn.replace(' ›', '');
await p.locator('.adv-open').click();
await wait(500);
const advSheet = await p.evaluate(() => ({
  sheet: !!document.querySelector('.overlay .sheet, .overlay .modal'),
  title: document.querySelector('.overlay h3, .overlay .sheet h3')?.textContent?.trim() ?? '',
  tipVisible: !!document.querySelector('.mini-tip'),
}));
check(advSheet.sheet, '참모 — 버튼이 시트를 연다', `${advLabel} → ${advSheet.title}`);
check(!advSheet.tipVisible, '미니 팁 — 모달과 겹치지 않음(숨김)');
await shot('06-advisor-sheet');
await p.keyboard.press('Escape');
await wait(300);

// 팁 닫기 → 같은 팁이 다시 뜨지 않는가(localStorage)
await p.locator('.mini-tip .mt-close').click();
await wait(300);
const tipGone = await p.evaluate(() => ({
  visible: !!document.querySelector('.mini-tip'),
  seen: localStorage.getItem('wd.tips.seen') ?? '',
}));
check(!tipGone.visible, '미니 팁 — 닫으면 사라짐');
check(/start/.test(tipGone.seen), '미니 팁 — 본 팁을 저장', tipGone.seen);

/* ── 3-1) 메뉴: 팁 끄기 · 본 팁 기록 초기화 ── */
await p.locator('.bd-top .icon-btn[aria-label="메뉴"]').click();
await wait(500);
const menu = await p.evaluate(() => ({
  open: !!document.querySelector('.overlay'),
  toggles: [...document.querySelectorAll('.overlay .toggle-line span')].map((s) => s.textContent.trim()),
  reset: [...document.querySelectorAll('.overlay button')].some((b) => /본 팁 기록 초기화/.test(b.textContent ?? '')),
}));
check(menu.toggles.includes('첫 플레이 팁 보기'), '메뉴 — 팁 켜기/끄기', menu.toggles.join(','));
check(menu.reset, '메뉴 — 본 팁 기록 초기화 버튼');
const tipToggle = p.locator('.overlay .toggle-line', { hasText: '첫 플레이 팁 보기' }).locator('input');
await tipToggle.uncheck();
await wait(300);
const offState = await p.evaluate(() => ({
  off: localStorage.getItem('wd.tips.off'),
  visible: !!document.querySelector('.mini-tip'),
}));
check(offState.off === '1', '메뉴 — 팁 끄면 저장', offState.off);
await p.locator('.overlay button', { hasText: '본 팁 기록 초기화' }).click();
await wait(400);
const resetState = await p.evaluate(() => ({
  seen: localStorage.getItem('wd.tips.seen'),
  toast: document.querySelector('.toast')?.textContent ?? '',
}));
check(resetState.seen === null, '메뉴 — 팁 기록 초기화', String(resetState.seen));
await p.keyboard.press('Escape');
await wait(400);
check(!(await p.locator('.mini-tip').count()), '메뉴 — 끈 뒤에는 팁이 뜨지 않는다');
// 이후 검증을 위해 팁을 다시 켜 둔다
await p.evaluate(() => localStorage.removeItem('wd.tips.off'));

/* ── 4) AI 대사 존댓말 (동맹 시트) ── */
await p.locator('.bact.act-ally').click();
await wait(500);
const persona = await p.evaluate(() => {
  const texts = [...document.querySelectorAll('.persona-line .pl-text')].map((e) => e.textContent.replace(/[“”]/g, '').trim());
  return { count: texts.length, texts: texts.slice(0, 3), body: document.querySelector('.overlay')?.textContent ?? '' };
});
check(persona.count >= 1, 'AI 대사 — 동맹 시트에 표시', `${persona.count}개`);
const honorificOk = persona.texts.every((t) => /(니다|요)\./.test(t) && !/(일세|하네|하게|군\.|네\.)/.test(t));
check(honorificOk, 'AI 대사 — 전부 존댓말', persona.texts[0] ?? '');
await shot('07-persona');
await p.keyboard.press('Escape');
await wait(300);

/* ── 5) 국가 상세 — 지금/다음 3D 건물 ── */
await p.locator('.bc').first().click();
await wait(600);
await shot('08-country-sheet');
const cs = await p.evaluate(() => {
  const box = document.querySelector('.cs-building');
  const imgs = [...document.querySelectorAll('.cs-building img')];
  return {
    exists: !!box,
    imgs: imgs.map((i) => ({
      src: i.getAttribute('src'),
      h: Math.round(i.getBoundingClientRect().height),
      ok: i.complete && i.naturalWidth > 0,
    })),
    tags: [...document.querySelectorAll('.cs-building .csb-tag')].map((t) => t.textContent.trim()),
    notes: [...document.querySelectorAll('.cs-building .csb-cell em')].map((t) => t.textContent.trim()),
    inside: box ? box.getBoundingClientRect().right <= window.innerWidth + 1 : false,
  };
});
check(cs.exists, '국가 상세 — 건물 미리보기 블록');
check(cs.imgs.length === 2 && cs.imgs.every((i) => i.ok), '국가 상세 — 두 장 모두 로드', cs.imgs.map((i) => i.src).join(' '));
check(/^\/buildings\/[a-z]{2}-1\.webp$/.test(cs.imgs[0]?.src ?? ''), '국가 상세 — 지금 단계 파일', cs.imgs[0]?.src);
check(
  (cs.imgs[1]?.src ?? '').replace(/-\d\.webp$/, '') === (cs.imgs[0]?.src ?? '').replace(/-\d\.webp$/, ''),
  '국가 상세 — 같은 나라의 다음 단계 파일',
  `${cs.imgs[0]?.src} → ${cs.imgs[1]?.src}`,
);
check(
  cs.imgs[0]?.src === cs.imgs[1]?.src ? cs.notes.join('|').includes('규모 확대') : /-\d\.webp$/.test(cs.imgs[1]?.src ?? ''),
  '국가 상세 — 단계 변화 또는 규모 확대 표기',
  cs.notes.join(','),
);
check(cs.imgs[1] && cs.imgs[0] && cs.imgs[1].h > cs.imgs[0].h, '국가 상세 — 다음 건물이 더 크다', `${cs.imgs[0]?.h}→${cs.imgs[1]?.h}px`);
check(cs.tags.join('|').includes('지금') && cs.tags.join('|').includes('다음'), '국가 상세 — 단계 라벨', cs.tags.join(','));
check(cs.inside, '국가 상세 — 360px 화면 안');
await p.keyboard.press('Escape');
await wait(300);

/* ── 6) 결과 → 최근 경기 기록 + 칭호 오판 확인 ── */
const fin = JSON.parse(fs.readFileSync('scripts/tmp-v93-final.json', 'utf8'));
await p.evaluate((s) => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('wd.game.v7', JSON.stringify(s));
}, fin);
await p.goto(base, { waitUntil: 'networkidle' });
await wait(600);
const resume = p.locator('.home-cta .btn-ghost', { hasText: '이어하기' });
if (await resume.count()) {
  await resume.first().click();
  await wait(800);
}
const pass = p.locator('.bt-pass');
if (await pass.count()) await pass.first().click();
await p.waitForSelector('.result', { timeout: 30000 });
await wait(3200);
await shot('09-result');
const result = await p.evaluate(() => {
  const rows = [...document.querySelectorAll('.rank-row')];
  const meRow = rows.find((r) => r.classList.contains('is-me'));
  const meIndex = rows.indexOf(meRow);
  const stars = rows.map((r) => Number(r.querySelector('.rscore')?.textContent?.replace(/\D/g, '') ?? 0));
  return {
    hero: document.querySelector('.result-hero h1')?.textContent?.replace(/\s+/g, ' ').trim(),
    title: document.querySelector('.play-title b')?.textContent?.trim(),
    basis: document.querySelector('.play-title em')?.textContent?.trim(),
    myRank: meIndex + 1,
    myStars: stars[meIndex] ?? 0,
    top: Math.max(...stars),
    stored: localStorage.getItem('wd.matches.v1') ?? '',
  };
});
check(!!result.title, '결과 — 칭호 표시', `${result.title} (${result.basis})`);
const gap = result.top - result.myStars;
check(
  !(result.title === '아슬아슬한 준우승자' && (result.myRank !== 2 || gap > 2)),
  '결과 — 칭호 오판 없음',
  `${result.myRank}위 · 1위와 ${gap}별 차`,
);
check(/"rank"/.test(result.stored), '결과 — 최근 20경기에 저장', result.stored.slice(0, 60));
const storedCount = (() => {
  try {
    return JSON.parse(result.stored).length;
  } catch {
    return 0;
  }
})();
check(storedCount === 1, '결과 — 한 판만 저장(중복 없음)', `${storedCount}개`);

// 홈으로 → 최근 경기 목록에 1판
await p.locator('.result-actions button', { hasText: '새 게임 시작' }).click();
await wait(900);
await shot('10-home-after');
await p.locator('.home-foot button', { hasText: '최근 경기' }).first().click();
await wait(500);
const recent = await p.evaluate(() => ({
  rows: document.querySelectorAll('.match-row').length,
  rank: document.querySelector('.match-row .mr-rank')?.textContent?.trim() ?? '',
  stars: document.querySelectorAll('.match-row .mr-stars svg').length,
  starsText: document.querySelector('.match-row .mr-stars')?.textContent?.trim() ?? '',
  title: document.querySelector('.match-row .mr-title')?.textContent?.trim() ?? '',
  text: document.querySelector('.overlay')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
}));
check(recent.rows === 1, '최근 경기 — 1판 표시', `${recent.rows}행`);
check(/\d위\/\d/.test(recent.rank) && recent.stars === 1 && /\d/.test(recent.starsText), '최근 경기 — 순위·별 표시', `${recent.rank} · 별${recent.starsText}`);
check(!!recent.title, '최근 경기 — 칭호 표시', recent.title);
await shot('11-recent-matches');
await p.keyboard.press('Escape');
await wait(300);

/* ── 7) 초대 링크 (없는 방) ── */
// 실제로 쓰이지 않는 4자리 코드를 찾아 '없는 방'을 만든다
const SB = 'https://ushboobehhbdkxbqhygx.supabase.co';
const KEY = 'sb_publishable_dkjZaM0hOELQhgvkndECBQ_1G3uuNYF';
let used = [];
try {
  const rows = await fetch(`${SB}/rest/v1/diplomacy_rooms?select=code`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  }).then((r) => r.json());
  used = (Array.isArray(rows) ? rows : []).map((r) => String(r.code));
} catch {
  used = [];
}
let missingCode = '0000';
for (let i = 9000; i < 9999; i += 1) {
  if (!used.includes(String(i))) {
    missingCode = String(i);
    break;
  }
}
const bad = await ctx.newPage();
await bad.goto(`${base.replace(/\/$/, '')}/join/${missingCode}`, { waitUntil: 'networkidle' });
await bad.waitForTimeout(2500);
const badInfo = await bad.evaluate(() => ({
  url: location.pathname,
  card: document.querySelector('.invite-card')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  joinDisabled: !!document.querySelector('.card button.btn-ghost[disabled]'),
}));
check(badInfo.url === `/join/${missingCode}`, '초대 링크 — 주소 유지', badInfo.url);
check(/찾을 수 없어요|이미 시작/.test(badInfo.card), '초대 링크 — 없는/시작된 방 안내', badInfo.card.slice(0, 70));
await bad.screenshot({ path: `${OUT}/12-invite-missing.png` });
await bad.close();

check(errors.length === 0, '콘솔 오류 0건', errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();

console.log(notes.join('\n'));
console.log(`\n${notes.length}개 통과 · ${fails.length}개 실패`);
if (fails.length) {
  for (const f of fails) console.log('  ✗', f);
  process.exit(1);
}
console.log('v9.4 검증 통과 ✔');
