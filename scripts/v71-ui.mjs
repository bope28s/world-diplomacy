/**
 * v7.1 UI 검증 — 360×700 모바일에서
 *  · 비밀임무 4장 선택 화면(카드 잘림·별·난이도)
 *  · 원조 시트 하단 실행 버튼 노출(스크롤 없이)
 *  · 시장 매도 한도 표기 · 발전 별 표기 · 유지비 표
 *  · 10라운드 완주 결과 화면(공개상 3종)과 맨 아래 '새 게임 시작' 버튼
 * 을 확인하고 스크린샷을 남긴다.
 *
 *   WD_URL=http://localhost:4173/ npx node scripts/v71-ui.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.WD_URL ?? 'http://localhost:4173/';
const OUT = process.env.OUT ?? 'screens/v71';
const errors = [];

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
await p.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await p.reload({ waitUntil: 'networkidle' });
await wait(400);
await shot('01-home');

/* ── 새 게임 → 비밀임무 4장 ── */
await p.locator('.home-cta .btn-primary').first().click();
await p.waitForSelector('.overlay[aria-label="비밀임무 선택"]', { timeout: 20000 });
await wait(350);
await shot('02-mission-360');
const mission = await p.evaluate(() => {
  const ov = document.querySelector('.overlay[aria-label="비밀임무 선택"]');
  const modal = ov.querySelector('.modal');
  const box = modal.getBoundingClientRect();
  const cards = [...document.querySelectorAll('.mission-card')];
  return {
    viewport: { w: innerWidth, h: innerHeight },
    modal: { top: Math.round(box.top), bottom: Math.round(box.bottom), clientH: modal.clientHeight, scrollH: modal.scrollHeight },
    cards: cards.map((c) => {
      const r = c.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        fullyVisible: r.top >= 0 && r.bottom <= innerHeight + 0.5,
        star: c.querySelector('.gm-star')?.textContent?.trim(),
        diff: c.querySelector('.gm-diff i')?.textContent?.trim(),
        label: c.querySelector('.gm-top b')?.textContent?.trim(),
      };
    }),
  };
});
console.log('[mission]', JSON.stringify(mission, null, 1));

/* 평화 유지국(첫 카드) 선택 */
await p.locator('.mission-card').first().click();
await p.waitForSelector('.overlay[aria-label="비밀임무 선택"]', { state: 'detached', timeout: 15000 }).catch(() => {});
await wait(700);
await shot('03-board');

/** AI가 건 즉시 협상(동맹·무역·원조) 창을 거절하고 닫는다 */
const dismissOffer = async () => {
  for (let i = 0; i < 3; i += 1) {
    const ov = p.locator('.overlay', { hasText: 'INSTANT NEGOTIATION' }).first();
    if (!(await ov.count())) {
      const any = p.locator('.overlay[aria-label*="제안"]').first();
      if (!(await any.count())) return false;
    }
    const rej = p.locator('.overlay button', { hasText: '거절' });
    if (await rej.count()) {
      await rej.first().click().catch(() => {});
      await wait(400);
    } else {
      await p.keyboard.press('Escape').catch(() => {});
      await wait(300);
    }
  }
  return true;
};

/** 내 차례가 될 때까지 기다린다(AI가 먼저 움직이는 판) */
const waitMyTurn = async (limit = 20000) => {
  const until = Date.now() + limit;
  while (Date.now() < until) {
    if (await p.locator('.bt-pass').count()) return true;
    await wait(200);
  }
  return false;
};

/* ── 원조 시트 — 하단 버튼이 스크롤 없이 보이는지 ── */
const openAid = async () => {
  await dismissOffer();
  await waitMyTurn();
  await p.locator('.bact.act-aid').first().click();
  await p.waitForSelector('.sheet .aid-board', { timeout: 8000 });
  await wait(350);
};
await openAid();
await shot('04-aid-360');
const aid = await p.evaluate(() => {
  const sheet = document.querySelector('.sheet');
  const cta = document.querySelector('.sheet > .sheet-cta');
  const cb = cta.getBoundingClientRect();
  const sb = sheet.getBoundingClientRect();
  return {
    viewportH: innerHeight,
    sheet: { top: Math.round(sb.top), bottom: Math.round(sb.bottom), clientH: sheet.clientHeight, scrollH: sheet.scrollHeight, scrollTop: sheet.scrollTop },
    cta: { top: Math.round(cb.top), bottom: Math.round(cb.bottom), height: Math.round(cb.height) },
    ctaVisibleWithoutScroll: cb.top >= 0 && cb.bottom <= innerHeight + 0.5,
    buttons: [...cta.querySelectorAll('button')].map((x) => x.textContent.trim()),
  };
});
console.log('[aid]', JSON.stringify(aid, null, 1));
await p.keyboard.press('Escape');
await wait(300);

/* ── 시장 — 매도 한도 표기 ── */
await dismissOffer();
await waitMyTurn();
await p.locator('.bact.act-trade').first().click();
await p.waitForSelector('.tabs', { timeout: 8000 });
await p.locator('.tabs button', { hasText: '국제시장' }).first().click();
await wait(250);
await p.locator('.market-seg button', { hasText: '팔기' }).first().click();
await wait(300);
await shot('05-market-sell');
const market = await p.evaluate(() => {
  const rows = [...document.querySelectorAll('.mg-row')].map((r) => ({
    name: r.querySelector('.mg-name b')?.textContent?.trim(),
    meta: r.querySelector('.mg-name span')?.textContent?.trim(),
  }));
  const note = document.querySelector('.sheet .tiny-note')?.textContent?.trim();
  const cta = document.querySelector('.sheet > .sheet-cta');
  const cb = cta?.getBoundingClientRect();
  return { rows, note, ctaBottom: cb ? Math.round(cb.bottom) : null, viewportH: innerHeight };
});
console.log('[market-sell]', JSON.stringify(market, null, 1));
await p.keyboard.press('Escape');
await wait(300);

/* ── 발전 시트 ── */
const devDisabled = await p.locator('.bact.act-dev').first().isDisabled();
if (!devDisabled) {
  await p.locator('.bact.act-dev').first().click();
  await wait(400);
  await shot('06-dev');
  const dev = await p.evaluate(() => document.querySelector('.modal')?.textContent?.replace(/\s+/g, ' ').slice(0, 220));
  console.log('[dev]', dev);
  await p.keyboard.press('Escape');
  await wait(250);
}

/* ── 자원 상세(유지비) ── */
const resBtn = p.locator('.bd-res .brs').first();
if (await resBtn.count()) {
  await resBtn.click();
  await wait(400);
  await shot('07-resource');
  const res = await p.evaluate(() => document.querySelector('.sheet')?.textContent?.replace(/\s+/g, ' ').slice(0, 200));
  console.log('[resource]', res);
  await p.keyboard.press('Escape');
  await wait(250);
}

if (process.env.SKIP_PLAY === '1') {
  console.log('[console-errors]', errors.length ? JSON.stringify(errors, null, 1) : '0건');
  await b.close();
  process.exit(0);
}

/* ── 10라운드 완주 (사람은 계속 패스) ── */
const closeOverlays = async () => {
  const deal = p.locator('.overlay[aria-label*="협상"]');
  if (await deal.count()) {
    const rej = deal.locator('button', { hasText: '거절' });
    if (await rej.count()) await rej.first().click().catch(() => {});
    else {
      const q = deal.locator('button', { hasText: '닫기' });
      if (await q.count()) await q.first().click().catch(() => {});
    }
    await wait(250);
    return true;
  }
  const result = p.locator('.overlay[aria-label$="입찰 결과"]');
  if (await result.count()) {
    const ok = result.locator('.btn-primary');
    if (await ok.count()) await ok.first().click().catch(() => {});
    await wait(250);
    return true;
  }
  const ev = p.locator('.overlay[aria-label="세계 이벤트"], .overlay[aria-label="특별 계약 입찰 공고"]');
  if (await ev.count()) {
    const ok = ev.locator('button', { hasText: '나중에' });
    if (await ok.count()) await ok.first().click().catch(() => {});
    else {
      const c = ev.locator('.btn-primary');
      if (await c.count()) await c.first().click().catch(() => {});
    }
    await wait(250);
    return true;
  }
  return false;
};

for (let i = 0; i < 90; i += 1) {
  if (await p.locator('.result').count()) break;
  if (await closeOverlays()) continue;
  const pass = p.locator('.bt-pass');
  if (await pass.count()) {
    await pass.first().click().catch(() => {});
    await wait(160);
    continue;
  }
  await wait(220);
}
await wait(2600); // 결과 연출(3단계)이 끝날 때까지
if (!(await p.locator('.result').count())) {
  console.log('!! 결과 화면에 도달하지 못했습니다');
} else {
  await shot('08-result-top');
  const awards = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('.aw-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim());
    const breaks = [...document.querySelectorAll('.rank-row .rbreak')].slice(0, 2).map((r) => r.textContent.replace(/\s+/g, ' ').trim());
    return { rows, breaks };
  });
  console.log('[result-awards]', JSON.stringify(awards, null, 1));

  // 맨 아래로 스크롤 — '새 게임 시작' 버튼이 온전히 보이는지
  await p.evaluate(() => {
    const el = document.querySelector('.result');
    el.scrollTop = el.scrollHeight;
  });
  await wait(400);
  await shot('09-result-bottom');
  const bottom = await p.evaluate(() => {
    const el = document.querySelector('.result');
    const btn = [...document.querySelectorAll('.result .btn-primary')].pop();
    const r = btn.getBoundingClientRect();
    return {
      viewportH: innerHeight,
      scrollTop: Math.round(el.scrollTop),
      btn: { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) },
      btnFullyVisible: r.top >= 0 && r.bottom <= innerHeight + 0.5,
      gapBelowBtn: Math.round(innerHeight - r.bottom),
      paddingBottom: getComputedStyle(el).paddingBottom,
    };
  });
  console.log('[result-bottom]', JSON.stringify(bottom, null, 1));
}

console.log('[console-errors]', errors.length ? JSON.stringify(errors, null, 1) : '0건');
await b.close();
