/**
 * v11.1 시안 캡처 — 지도 정리(역할 분리·동맹 색상·무역선·배신 빗금·막판 브리핑) · 성능 최적화
 *   로컬 dist를 띄워 모바일(360×780) · PC(1920×945) 스크린샷을 screens/v111-preview/에 저장한다.
 *
 *   OUT=screens/v111-preview CHROME_PATH=/workspace/tmp-browser/chromium \
 *   LD_LIBRARY_PATH=/workspace/tmp-browser/libs/lib TMPDIR=/workspace/tmp-browser \
 *   node scripts/v111-preview.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

let URL_ = process.env.WD_URL ?? '';
let server = null;
if (!URL_) {
  const ROOT = path.resolve('dist');
  const PORT = Number(process.env.PORT ?? 4201);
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
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  URL_ = `http://127.0.0.1:${PORT}/`;
}
const OUT = process.env.OUT ?? 'screens/v111-preview';
fs.mkdirSync(OUT, { recursive: true });
const ST = (name) => JSON.parse(fs.readFileSync(`screens/v111-states/${name}.json`, 'utf8'));

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'OK  ' : 'X   '} ${name}${detail ? ` — ${detail}` : ''}`);
};
const errors = [];
/** CSS 배경 그라데이션에 쓰인 rgba 알파값 추출 */
const tintAlphas = (bg) =>
  [...String(bg ?? '').matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g)].map((m) => (m[4] === undefined ? 1 : Number(m[4])));
/** 'rgb(r, g, b)' → [r, g, b] */
const rgbNums = (s) => {
  const m = String(s ?? '').match(/\d+/g);
  return m ? m.slice(0, 3).map(Number) : null;
};
/** 흰색 베이스 위에 팀 컬러를 알파 a로 덮은 배경색 */
const blendWhite = (rgb, a) => rgb.map((v) => v * a + 255 * (1 - a));
const relLum = (rgb) => {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
};
const contrast = (fg, bg) => {
  const a = relLum(fg);
  const b = relLum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/workspace/tmp-browser/chromium',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'],
});

const mk = async (w, h) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ko-KR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 160)}`));
  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.home-cta', { timeout: 30000 });
  return page;
};

const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};

/** 저장 상태를 불러와 이어하기 — 브리핑이 남아 있으면 닫는다(입찰 공고 팝업은 건드리지 않는다) */
const loadState = async (p, name, waitMs = 900) => {
  const st = ST(name);
  await p.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(350);
  const resume = p.locator('.home-cta button', { hasText: '이어하기' });
  if (await resume.count()) await resume.first().click();
  await p.waitForSelector('.bd.v51', { timeout: 15000 });
  await p.waitForTimeout(waitMs);
  // 브리핑 카드만 닫는다
  for (let i = 0; i < 3; i += 1) {
    if (await p.locator('.brief-card').count()) {
      await p.locator('.brief-card button', { hasText: '확인' }).first().click().catch(() => {});
      await p.waitForTimeout(250);
    } else break;
  }
  return st;
};

const overflow = (p) =>
  p.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));

/** v11.1 피드백 — 지도 프레임(overflow:hidden) 안에 나라 카드·건물·경제/외교 배지가 온전히 들어오는지 */
const edgeFit = (p) =>
  p.evaluate(() => {
    const stage = document.querySelector('.worldmap-stage')?.getBoundingClientRect();
    if (!stage) return null;
    const items = [];
    for (const sel of ['.mnode .mn-card', '.building-img', '.building .bld-branch']) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        items.push({ sel, l: +(r.left - stage.left).toFixed(1), r: +(stage.right - r.right).toFixed(1) });
      }
    }
    const out = items.filter((i) => i.l < 0 || i.r < 0);
    return {
      cards: items.filter((i) => i.sel.includes('card')).length,
      branches: items.filter((i) => i.sel.includes('branch')).length,
      minL: Math.min(...items.map((i) => i.l)),
      minR: Math.min(...items.map((i) => i.r)),
      out,
    };
  });

/** v11.1 최종 — 카드별 부제·미니 국기·배신 아이콘 칩·특화 칩 위치를 한 번에 읽는다 */
const cardInfo = (p) =>
  p.evaluate(() => {
    const cards = [...document.querySelectorAll('.mnode')].map((n) => {
      const card = n.querySelector('.mn-card');
      const cr = card?.getBoundingClientRect();
      const al = n.querySelector('.mn-al');
      const flagBoxes = [...n.querySelectorAll('.al-flag')].map((f) => {
        const r = f.getBoundingClientRect();
        const svg = f.querySelector('svg.cflag');
        const sr = svg?.getBoundingClientRect();
        return {
          id: f.getAttribute('data-country') ?? '',
          svg: !!svg,
          l: +r.left.toFixed(1),
          r: +r.right.toFixed(1),
          t: +r.top.toFixed(1),
          b: +r.bottom.toFixed(1),
          w: +r.width.toFixed(1),
          h: +r.height.toFixed(1),
          sw: sr ? +sr.width.toFixed(1) : 0,
          sh: sr ? +sr.height.toFixed(1) : 0,
          inside: !!cr && r.left >= cr.left - 1 && r.right <= cr.right + 1 && r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1,
        };
      });
      const specBoxes = [...n.querySelectorAll('.mas-item')].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: el.innerText.replace(/\s+/g, ' ').trim(),
          l: +r.left.toFixed(1),
          r: +r.right.toFixed(1),
          t: +r.top.toFixed(1),
          b: +r.bottom.toFixed(1),
          inRow: !!al && al.contains(el),
          inside: !!cr && r.left >= cr.left - 1 && r.right <= cr.right + 1 && r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1,
        };
      });
      const betray = n.querySelector('.al-betray');
      const bSvg = betray?.querySelector('svg');
      const bPaths = bSvg ? [...bSvg.querySelectorAll('path')] : [];
      const br = betray?.getBoundingClientRect();
      const bcs = betray ? getComputedStyle(betray) : null;
      return {
        name: n.querySelector('.mn-top b')?.textContent ?? '',
        sub: n.querySelector('.mn-sub')?.textContent ?? '',
        text: card?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        flagIds: flagBoxes.map((f) => f.id),
        flagBoxes,
        flagsRow: !!al && flagBoxes.length > 0,
        specCount: specBoxes.length,
        specInRow: specBoxes.filter((s) => s.inRow).length,
        specBoxes,
        betray: betray
          ? {
              text: betray.innerText.replace(/\s+/g, ' ').trim(),
              aria: betray.getAttribute('aria-label') ?? '',
              icon: bPaths.length,
              fills: bPaths.map((p) => getComputedStyle(p).fill),
              strokes: bPaths.map((p) => getComputedStyle(p).stroke),
              bg: bcs.backgroundColor,
              border: bcs.borderTopColor,
              color: bcs.color,
              w: br ? +br.width.toFixed(1) : 0,
              h: br ? +br.height.toFixed(1) : 0,
              inside: !!cr && !!br && br.left >= cr.left - 1 && br.right <= cr.right + 1 && br.top >= cr.top - 1 && br.bottom <= cr.bottom + 1,
            }
          : null,
      };
    });
    return Object.fromEntries(cards.map((c) => [c.name, c]));
  });

/** v11.1 최종 — R9 상태의 나라별 부제(모두 `Lv.N · N위`로 통일) */
const SUB_WANTS = { 한국: 'Lv.4 · 2위', 독일: 'Lv.5 · 1위', 중국: 'Lv.4 · 3위', 사우디: 'Lv.3 · 4위' };

/** v11.1 최종 — 깨진 하트 배신 아이콘 칩이 맞는지(빨간 톤·깨진 하트 두 조각·해제 라운드 글자만) */
const betrayOk = (b, roundTxt = 'R11') =>
  !!b &&
  b.text === roundTxt &&
  b.icon === 2 &&
  b.fills.includes('rgb(229, 57, 46)') &&
  b.fills.includes('rgb(239, 74, 62)') &&
  b.strokes.every((s) => s === 'rgb(127, 26, 20)') &&
  b.bg === 'rgb(255, 241, 240)' &&
  b.border === 'rgb(217, 72, 59)' &&
  b.color === 'rgb(166, 27, 18)' &&
  b.inside &&
  !/배신/.test(b.text);

/* ───────────── 모바일 360×780 ───────────── */
const m = await mk(360, 780);

/* 1) R9 후반부 — 동맹 색상·3R+ 금빛·단골 항로 금빛 실선·배신 빗금·막판 브리핑 비가림·배지 유지·🤝 제거 */
{
  await loadState(m, 'state-r9-living', 1100);
  const stageText = await m.locator('.worldmap-stage').innerText();
  check('🤝 악수 배지 제거', !stageText.includes('🤝') && (await m.locator('.line-pill.is-alliance').count()) === 0, `[${stageText.replace(/\s+/g, ' ').slice(0, 50)}]`);
  const standing = await m.locator('.route.route-standing').count();
  const light = await m.locator('.route.route-trade').count();
  check('단골 항로 금빛 실선 2 · 1~2회 교역 얇은 점선 1', standing === 2 && light === 1, `실선 ${standing} · 점선 ${light}`);
  const rings = await m.locator('path.territory-ally-ring').count();
  const longRings = await m.locator('path.territory-ally-ring.is-long').count();
  check('동맹 영토 외곽선 팀 컬러 · 3R+ 2개국 금빛 링', rings === 4 && longRings === 2, `링 ${rings} · 금빛 ${longRings}`);
  const mine = await m.locator('.mnode.is-team-mine').count();
  const ai = await m.locator('.mnode.is-team-ai').count();
  const longCard = await m.locator('.mnode.is-team-long').count();
  check('동맹 카드 테두리 팀 컬러(내 동맹 2 · AI 동맹 2 · 3R+ 금빛 2)', mine === 2 && ai === 2 && longCard === 2, `${mine}/${ai}/${longCard}`);
  // v11.1 피드백 — AI 동맹 푸시아 실선 + 카드·영토 안쪽 같은 팀 컬러 반투명 틴트(농도 상향)
  const teamSkin = await m.evaluate(() => {
    const cardOf = (txt) => [...document.querySelectorAll('.mnode')].find((n) => n.innerText.includes(txt))?.querySelector('.mn-card');
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const aiCard = cardOf('중국');
    const mineCard = cardOf('한국');
    const aiC = cs(aiCard);
    const mineC = cs(mineCard);
    const ter = [...document.querySelectorAll('path.territory-ally')].map((p) => ({
      cls: p.getAttribute('class'),
      fill: p.getAttribute('fill'),
      op: Number(p.getAttribute('fill-opacity')),
      stroke: p.getAttribute('stroke'),
      dash: getComputedStyle(p).strokeDasharray,
    }));
    return {
      aiStyle: aiC?.borderTopStyle,
      aiColor: aiC?.borderTopColor,
      aiBg: aiC?.backgroundImage,
      aiTitle: cs(aiCard?.querySelector('.mn-top b'))?.color,
      aiSub: cs(aiCard?.querySelector('.mn-sub'))?.color,
      aiStar: cs(aiCard?.querySelector('.mn-star'))?.color,
      mineStyle: mineC?.borderTopStyle,
      mineColor: mineC?.borderTopColor,
      mineBg: mineC?.backgroundImage,
      mineTitle: cs(mineCard?.querySelector('.mn-top b'))?.color,
      mineSub: cs(mineCard?.querySelector('.mn-sub'))?.color,
      mineStar: cs(mineCard?.querySelector('.mn-star'))?.color,
      ter,
      hatch: document.querySelector('path.territory-hatch')?.getAttribute('fill') ?? '',
      legend: getComputedStyle(document.querySelector('.lg-ally')).backgroundImage,
    };
  });
  check(
    'AI 동맹 — 푸시아(#c026d3) 실선 테두리·푸시아 틴트(점선 제거)',
    teamSkin.aiStyle === 'solid' && teamSkin.aiColor === 'rgb(192, 38, 211)' && /rgba\(192, 38, 211/.test(teamSkin.aiBg ?? ''),
    `${teamSkin.aiStyle} ${teamSkin.aiColor} ${String(teamSkin.aiBg).slice(0, 70)}`,
  );
  check(
    '내 동맹 — 로열블루(#2563eb) 실선 테두리·블루 틴트',
    teamSkin.mineStyle === 'solid' && teamSkin.mineColor === 'rgb(37, 99, 235)' && /rgba\(37, 99, 235/.test(teamSkin.mineBg ?? ''),
    `${teamSkin.mineStyle} ${teamSkin.mineColor} ${String(teamSkin.mineBg).slice(0, 70)}`,
  );
  const aiA = tintAlphas(teamSkin.aiBg);
  const mineA = tintAlphas(teamSkin.mineBg);
  check(
    '카드 틴트 농도 상향 — 0.22~0.30 범위(양 팀 모두)',
    aiA.length >= 2 && mineA.length >= 2 && [...aiA, ...mineA].every((a) => a >= 0.22 && a <= 0.30) && Math.max(...aiA) >= 0.28 && Math.max(...mineA) >= 0.28,
    `AI ${aiA.join('/')} · 내 ${mineA.join('/')}`,
  );
  const aiBgWorst = blendWhite([192, 38, 211], Math.max(...aiA));
  const mineBgWorst = blendWhite([37, 99, 235], Math.max(...mineA));
  const cr = {
    aiTitle: contrast(rgbNums(teamSkin.aiTitle), aiBgWorst),
    aiSub: contrast(rgbNums(teamSkin.aiSub), aiBgWorst),
    aiStar: contrast(rgbNums(teamSkin.aiStar), aiBgWorst),
    mineTitle: contrast(rgbNums(teamSkin.mineTitle), mineBgWorst),
    mineSub: contrast(rgbNums(teamSkin.mineSub), mineBgWorst),
    mineStar: contrast(rgbNums(teamSkin.mineStar), mineBgWorst),
  };
  check(
    '틴트 위 글자 가독성 — 제목·부제·별 숫자 모두 4.5:1 이상',
    Object.values(cr).every((v) => v >= 4.5),
    Object.entries(cr).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · '),
  );
  const terOk =
    teamSkin.ter.length === 4 &&
    teamSkin.ter.every((t) => t.dash === 'none') &&
    teamSkin.ter.filter((t) => t.cls.includes('is-ai')).every((t) => t.fill === '#c026d3' && t.stroke === '#c026d3' && t.op >= 0.30 && t.op <= 0.34) &&
    teamSkin.ter.filter((t) => t.cls.includes('is-mine')).every((t) => t.fill === '#2563eb' && t.stroke === '#2563eb' && t.op >= 0.30 && t.op <= 0.34);
  check('영토 안쪽 같은 팀 컬러 반투명 틴트(0.30~0.34) · 외곽선 실선(점선 없음) · 배신 빗금 유지', terOk && teamSkin.hatch === 'url(#wd-hatch)', JSON.stringify(teamSkin.ter));
  check('범례 동맹 스와치 — 로열블루·푸시아 팀 컬러 틴트', /rgba\(37, 99, 235/.test(teamSkin.legend) && /rgba\(192, 38, 211/.test(teamSkin.legend), String(teamSkin.legend).slice(0, 90));
  const hatch = await m.locator('path.territory-hatch').count();
  const info = await cardInfo(m);
  // v11.1 최종 — 카드 부제 통일: 동맹·배신·차례 불문 모두 `Lv.N · N위`(동맹·배신 글자 없음)
  const subsOk = Object.entries(SUB_WANTS).every(([n, t]) => info[n]?.sub === t);
  const subClean = Object.values(info).every((c) => /^Lv\.\d+ · \d+위$/.test(c.sub) && !/동맹|배신|차례/.test(c.sub));
  check('카드 부제 통일 — 모든 나라 `Lv.N · N위`(동맹·배신 글자 없음)', subsOk && subClean, Object.entries(info).map(([n, c]) => `${n}[${c.sub}]`).join(' '));
  // v11.1 최종(1안) — 카드 안 동맹국 미니 국기(인라인 SVG CountryFlag, 최대 2개)
  const flagsOk =
    info['한국'].flagIds.join(',') === 'DE' &&
    info['독일'].flagIds.join(',') === 'KR' &&
    info['중국'].flagIds.join(',') === 'SA' &&
    info['사우디'].flagIds.join(',') === 'CN' &&
    Object.values(info).every((c) => c.flagBoxes.length === 1 && c.flagBoxes.every((f) => f.svg && f.w >= 14 && f.w <= 20 && f.h >= 11 && f.h <= 16 && f.sw >= 13 && f.sw <= 16 && f.sh >= 9 && f.sh <= 11 && f.inside));
  check('동맹국 미니 국기 — 카드 안 상대국 국기 1개씩(CountryFlag SVG, 카드 안에 온전히)', flagsOk, Object.entries(info).map(([n, c]) => `${n}:[${c.flagIds.join(',')}]`).join(' '));
  const krFlag = info['한국'].flagBoxes[0];
  const krSpec = info['한국'].specBoxes[0];
  const sameLine = !!krFlag && !!krSpec && Math.abs((krFlag.t + krFlag.b) / 2 - (krSpec.t + krSpec.b) / 2) <= 2 && krSpec.l - krFlag.r >= -0.5 && krSpec.l - krFlag.r <= 5;
  check(
    '내 카드 — 미니 국기와 특화 칩(⚡+1)이 같은 줄에 나란히',
    info['한국'].flagsRow && info['한국'].specCount === 1 && info['한국'].specInRow === 1 && sameLine && krSpec?.inside && /\+1$/.test(krSpec?.text ?? ''),
    JSON.stringify({ flagsRow: info['한국'].flagsRow, specInRow: info['한국'].specInRow, spec: krSpec?.text, gap: krSpec && krFlag ? +(krSpec.l - krFlag.r).toFixed(1) : null }),
  );
  const sB = info['사우디'].betray;
  check(
    '배신 영토 빗금 + 배신 아이콘 칩(깨진 하트 SVG + R11, 글자 배신 없음)',
    hatch === 1 && betrayOk(sB) && Object.values(info).filter((c) => c.betray).length === 1 && Object.values(info).every((c) => !/동맹|배신/.test(c.text)),
    `${hatch}개 · ${JSON.stringify(sB)} · [${info['사우디'].text}]`,
  );
  const lock = await m.locator('.mn-badge.is-bid').count();
  const warn = await m.locator('.mn-badge.is-warn').count();
  const branch = await m.locator('.bld-branch').allInnerTexts();
  check('배지 유지 — 🔒 · ! · 💰 경제 · ⭐ 외교', lock >= 2 && warn >= 1 && branch.some((t) => t.includes('경제')) && branch.some((t) => t.includes('외교')), `🔒${lock} !${warn} branch=${branch.join(',')}`);
  const anim = await m.evaluate(() => ({
    indefinite: document.querySelectorAll('animateMotion[repeatCount="indefinite"]').length,
    standingAnimated: [...document.querySelectorAll('.route-standing,.route-trade,.route-golden')].filter((el) => getComputedStyle(el).animationName !== 'none').length,
  }));
  check('무한 상선·무한 대시 애니메이션 없음', anim.indefinite === 0 && anim.standingAnimated === 0, JSON.stringify(anim));

  const geo = await m.evaluate(() => {
    const r = (el) => el?.getBoundingClientRect();
    const band = r(document.querySelector('.v10-map-bottom'));
    const cards = [...document.querySelectorAll('.mnode .mn-card')].map(r);
    const map = r(document.querySelector('.worldmap-stage'));
    const end = r(document.querySelector('.v11-endgame'));
    return {
      bandTop: band?.top,
      maxCardBottom: Math.max(...cards.map((c) => c.bottom)),
      mapTop: map?.top,
      endBottom: end?.bottom,
      endOutside: !!end && !!map && end.bottom <= map.top + 1,
      cardsUnderBand: band ? cards.filter((c) => c.bottom > band.top + 1).length : -1,
      endInsideMap: !!end && document.querySelector('.worldmap-stage .v11-endgame') !== null,
    };
  });
  check('하단 띠가 나라 카드를 가리지 않음', geo.cardsUnderBand === 0, JSON.stringify(geo));
  check('막판 브리핑이 지도 바깥(건물 비가림)', geo.endOutside && !geo.endInsideMap, JSON.stringify({ endBottom: Math.round(geo.endBottom ?? -1), mapTop: Math.round(geo.mapTop ?? -1) }));
  const endTxt = (await m.locator('.v11-endgame').innerText()).replace(/\s+/g, ' ');
  check('막판 브리핑 1위·별 차 표시', /1위/.test(endTxt) && /별 차/.test(endTxt), endTxt);
  const doneBanner = await m.locator('.v101-bid.is-open.is-done').count();
  check('상단 배너 — 입찰 완료 톤', doneBanner === 1, `${doneBanner}`);
  const ov = await overflow(m);
  check('01 모바일 가로 넘침 없음', ov.x <= 1, JSON.stringify(ov));
  const edge = await edgeFit(m);
  check(
    '01 모바일 — 오른쪽 끝 나라 카드·건물·경제/외교 배지가 지도 프레임 안에 온전히 들어옴',
    !!edge && edge.out.length === 0 && edge.minR >= 2 && edge.minL >= 2 && edge.branches >= 2,
    JSON.stringify(edge),
  );
  await shot(m, '01-r9-living-mobile');

  // 짧은 화면(360×700)에서도 하단 띠가 카드를 가리지 않는지 확인
  await m.setViewportSize({ width: 360, height: 700 });
  await m.waitForTimeout(350);
  const geo700 = await m.evaluate(() => {
    const band = document.querySelector('.v10-map-bottom')?.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.mnode .mn-card')].map((el) => el.getBoundingClientRect());
    return { bandTop: band?.top, maxCardBottom: Math.max(...cards.map((c) => c.bottom)), under: band ? cards.filter((c) => c.bottom > band.top + 1).length : -1 };
  });
  check('360×700에서도 하단 띠와 나라 카드 비겹침', geo700.under === 0, JSON.stringify(geo700));
  await m.setViewportSize({ width: 360, height: 780 });
  await m.waitForTimeout(450);

  /* 2) 나라 클릭 집중 — 사우디 선택: CN–SA 무역선만 또렷, KR–DE·KR–CN은 흐림 */
  await m.locator('.mnode .mn-card', { hasText: '사우디' }).click();
  await m.waitForTimeout(350);
  const focus = await m.evaluate(() => ({
    standingFocus: document.querySelectorAll('.standing-route.is-focus').length,
    standingDim: document.querySelectorAll('.standing-route.is-dim').length,
    lightDim: document.querySelectorAll('.route-trade.is-dim').length,
    lightFocus: document.querySelectorAll('.route-trade.is-focus').length,
    popup: !!document.querySelector('.map-pop'),
    popBottom: document.querySelector('.map-pop')?.getBoundingClientRect().bottom,
  }));
  check('나라 클릭 — 연결 무역선만 강조, 나머지 흐림', focus.standingFocus === 1 && focus.standingDim === 1 && focus.lightDim === 1 && focus.lightFocus === 0, JSON.stringify(focus));
  await shot(m, '02-country-focus-mobile');
}

/* 2b) 2동맹 체인 — 독일 카드에 미니 국기 2개(한국·중국) · 사우디는 비동맹 + 배신 아이콘 칩 R11 */
{
  await loadState(m, 'state-r9-chain', 1100);
  const ci = await cardInfo(m);
  check(
    '2동맹 체인 — 독일 카드 미니 국기 2개(한국·중국) · 한국·중국 1개씩',
    ci['독일'].flagIds.join(',') === 'KR,CN' && ci['한국'].flagIds.join(',') === 'DE' && ci['중국'].flagIds.join(',') === 'DE' && ci['독일'].flagBoxes.length === 2 && ci['독일'].flagBoxes.every((f) => f.svg && f.inside),
    Object.entries(ci).map(([n, c]) => `${n}:[${c.flagIds.join(',')}]`).join(' '),
  );
  check(
    '2동맹 체인 — 사우디(비동맹)는 국기 없이 배신 아이콘 칩 R11 · 부제는 모두 Lv.N · N위',
    ci['사우디'].flagIds.length === 0 && betrayOk(ci['사우디'].betray) && Object.values(ci).every((c) => /^Lv\.\d+ · \d+위$/.test(c.sub) && !/동맹|배신/.test(c.text)),
    `${JSON.stringify(ci['사우디'].betray)} · ${Object.entries(ci).map(([n, c]) => `${n}[${c.sub}]`).join(' ')}`,
  );
  const ovC = await overflow(m);
  check('2동맹 체인 — 가로 넘침 없음', ovC.x <= 1, JSON.stringify(ovC));
  await shot(m, '05-chain-flags-mobile');
}

/* 3) R3 내 차례 입찰 공고 — 자원 부족(기술 2 < 최소 4) → [입찰하기] 비활성 */
{
  await loadState(m, 'state-r3-bid-poor', 600);
  await m.waitForSelector('.overlay[role="dialog"]', { timeout: 5000 });
  const title = await m.locator('.overlay[role="dialog"]').first().getAttribute('aria-label');
  const bidBtn = m.locator('.overlay .btn-primary').first();
  const btnTxt = (await bidBtn.innerText()).replace(/\s+/g, ' ');
  const disabled = await bidBtn.isDisabled();
  const closeCount = await m.locator('.overlay .btn-ghost', { hasText: '닫기' }).count();
  check('R3 내 차례에 입찰 공고 팝업', /특별 계약 입찰 공고/.test(title ?? ''), String(title));
  check('[입찰하기] 비활성 + 자원 부족 문구', disabled && /자원 부족 · 4 필요/.test(btnTxt), `disabled=${disabled} [${btnTxt}]`);
  check('닫기 가능', closeCount >= 1, `${closeCount}`);
  const poorBanner = await m.locator('.v101-bid.is-open.is-poor').count();
  const poorLabel = poorBanner ? (await m.locator('.v101-bid.is-open.is-poor').innerText()).replace(/\s+/g, ' ') : '';
  check('상단 배너 — 자원 부족 비활성 톤', poorBanner === 1 && /부족/.test(poorLabel), poorLabel);
  await shot(m, '03-bid-myturn-poor-mobile');
  // 닫으면 같은 라운드에서 다시 뜨지 않는다
  await m.locator('.overlay .btn-ghost', { hasText: '닫기' }).first().click();
  await m.waitForTimeout(900);
  const again = await m.locator('.overlay[role="dialog"]').count();
  check('닫으면 같은 라운드에서 다시 뜨지 않음(1회)', again === 0, `${again}`);
}

/* 3b) AI 차례에는 라운드 시작에 뜨지 않고, 내 차례가 오면 그때 1회 — 새 페이지에서 확인 */
{
  const p2 = await mk(360, 780);
  const st = ST('state-r3-bid-ai');
  await p2.evaluate((s) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('wd.game.v7', JSON.stringify(s));
    localStorage.setItem(`wd.brief.${s.seed}`, '1');
    localStorage.setItem('wd.tips.off', '1');
  }, st);
  await p2.reload({ waitUntil: 'networkidle' });
  await p2.waitForTimeout(350);
  await p2.locator('.home-cta button', { hasText: '이어하기' }).first().click();
  await p2.waitForSelector('.bd.v51', { timeout: 15000 });
  const atStart = await p2.locator('.overlay[role="dialog"]').count();
  const chip = (await p2.locator('.v10-turnchip').innerText()).replace(/\s+/g, ' ');
  check('AI 차례에는 입찰 공고 팝업이 뜨지 않는다', atStart === 0 && /차례/.test(chip) && !/내 차례/.test(chip), `modal=${atStart} chip=[${chip}]`);
  const aiTurn = await p2.evaluate(() => {
    const n = document.querySelector('.mnode.is-turn');
    return n ? { name: n.querySelector('.mn-top b')?.textContent ?? '', sub: n.querySelector('.mn-sub')?.textContent ?? '', badge: n.querySelector('.mn-turn')?.textContent ?? '' } : null;
  });
  check(
    'AI 차례 카드 — 부제는 Lv.N · N위 유지, 차례는 mn-turn 배지',
    !!aiTurn && aiTurn.name === '독일' && /^Lv\.\d+ · \d+위$/.test(aiTurn.sub) && aiTurn.badge === '차례',
    JSON.stringify(aiTurn),
  );
  // AI 턴이 지나 내 차례가 오면 그때 공고가 뜬다
  const appeared = await p2
    .waitForSelector('.overlay[role="dialog"]', { timeout: 12000 })
    .then(() => true)
    .catch(() => false);
  const title = appeared ? await p2.locator('.overlay[role="dialog"]').first().getAttribute('aria-label') : '';
  check('내 차례가 오면 입찰 공고 팝업이 그때 뜬다', appeared && /특별 계약 입찰 공고/.test(title ?? ''), String(title));
  await p2.close();
}

/* ───────────── PC 1920×945 ───────────── */
const pc = await mk(1920, 945);
{
  await loadState(pc, 'state-r9-living', 1100);
  const standing = await pc.locator('.route.route-standing').count();
  const rings = await pc.locator('path.territory-ally-ring').count();
  const endOut = await pc.evaluate(() => {
    const map = document.querySelector('.worldmap-stage')?.getBoundingClientRect();
    const end = document.querySelector('.v11-endgame')?.getBoundingClientRect();
    return !!map && !!end && end.bottom <= map.top + 1;
  });
  check('PC — 단골 항로 2 · 동맹 외곽선 4 · 막판 브리핑 바깥', standing === 2 && rings === 4 && endOut, `${standing}/${rings}/${endOut}`);
  const ov = await overflow(pc);
  check('PC — 넘침 없음', ov.x <= 1 && ov.y <= 2, JSON.stringify(ov));
  const edgePc = await edgeFit(pc);
  check(
    '04 PC — 오른쪽 끝 나라 카드·건물·경제/외교 배지가 지도 프레임 안에 온전히 들어옴',
    !!edgePc && edgePc.out.length === 0 && edgePc.minR >= 2 && edgePc.minL >= 2 && edgePc.branches >= 2,
    JSON.stringify(edgePc),
  );
  const pcInfo = await cardInfo(pc);
  check(
    '04 PC — 부제 통일 · 미니 국기 4개 · 배신 아이콘 칩 R11',
    Object.entries(SUB_WANTS).every(([n, t]) => pcInfo[n]?.sub === t) &&
      pcInfo['한국'].flagIds.join(',') === 'DE' &&
      pcInfo['독일'].flagIds.join(',') === 'KR' &&
      pcInfo['중국'].flagIds.join(',') === 'SA' &&
      pcInfo['사우디'].flagIds.join(',') === 'CN' &&
      Object.values(pcInfo).every((c) => c.flagBoxes.every((f) => f.svg && f.inside)) &&
      betrayOk(pcInfo['사우디'].betray) &&
      Object.values(pcInfo).every((c) => !/동맹|배신/.test(c.text)),
    Object.entries(pcInfo).map(([n, c]) => `${n}[${c.sub}|flags:${c.flagIds.join(',')}${c.betray ? `|${c.betray.text}` : ''}]`).join(' '),
  );
  await shot(pc, '04-living-pc');
}

check('콘솔·페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
if (server) server.close();

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
if (failed.length) {
  for (const f of failed) console.log('  ✗', f.name);
  process.exit(1);
}
console.log(`스크린샷 ${path.resolve(OUT)}`);
