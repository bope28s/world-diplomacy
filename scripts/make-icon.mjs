/**
 * 세계 외교 대전 — PWA 앱 아이콘 생성기
 * 다크 네이비(#142438) 바탕에 골드(#f5c451) 선으로 그린 지구본 + 청록(#37d0c0) 적도 밴드 '외교 인장' 엠블럼.
 * public/favicon.svg 를 만들고 @resvg/resvg-js 로 512 / 192 / 180 PNG 를 굽는다.
 *
 *   node scripts/make-icon.mjs
 */
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pub = resolve(root, 'public');

const NAVY = '#142438';
const NAVY_DEEP = '#0c1623';
const NAVY_LIFT = '#1e3554';
const GOLD = '#f5c451';
const GOLD_SOFT = '#f8dd97';
const TEAL = '#37d0c0';

const C = 256; // 중심
const R = 120; // 지구본 반지름
const RING = 184; // 인장 링 반지름
const STAR = { x: C, y: 102, r: 24 }; // 북극성 — 인장 링과 지구본 사이

/** 꼭짓점 5개 별 경로 (위쪽 꼭짓점부터) */
function starPath({ x, y, r }) {
  const inner = r * 0.42;
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const rad = i % 2 === 0 ? r : inner;
    const a = -Math.PI / 2 + (Math.PI / 5) * i;
    pts.push(`${(x + Math.cos(a) * rad).toFixed(2)} ${(y + Math.sin(a) * rad).toFixed(2)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

/** 512×512 좌표계 — 마스커블/홈 화면 어느 쪽으로 잘려도 엠블럼이 살아남도록 가운데에 둔다 */
function svg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="36%" r="80%">
      <stop offset="0%" stop-color="${NAVY_LIFT}"/>
      <stop offset="56%" stop-color="${NAVY}"/>
      <stop offset="100%" stop-color="${NAVY_DEEP}"/>
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${TEAL}" stop-opacity="0.26"/>
      <stop offset="58%" stop-color="${TEAL}" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="${TEAL}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sphere" cx="36%" cy="28%" r="82%">
      <stop offset="0%" stop-color="#2f5178"/>
      <stop offset="52%" stop-color="#1a3455"/>
      <stop offset="100%" stop-color="#0e1c2e"/>
    </radialGradient>
    <linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="${C - RING}" y1="${C - RING}" x2="${C + RING}" y2="${C + RING}">
      <stop offset="0%" stop-color="${GOLD_SOFT}"/>
      <stop offset="48%" stop-color="${GOLD}"/>
      <stop offset="100%" stop-color="#d8a338"/>
    </linearGradient>
    <linearGradient id="rim" gradientUnits="userSpaceOnUse" x1="${C - R}" y1="${C - R}" x2="${C + R}" y2="${C + R}">
      <stop offset="0%" stop-color="${GOLD_SOFT}"/>
      <stop offset="55%" stop-color="${GOLD}"/>
      <stop offset="100%" stop-color="#c9972f"/>
    </linearGradient>
    <linearGradient id="equator" gradientUnits="userSpaceOnUse" x1="${C - R}" y1="${C}" x2="${C + R}" y2="${C}">
      <stop offset="0%" stop-color="${TEAL}" stop-opacity="0.10"/>
      <stop offset="18%" stop-color="${TEAL}" stop-opacity="0.95"/>
      <stop offset="82%" stop-color="${TEAL}" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${TEAL}" stop-opacity="0.10"/>
    </linearGradient>
    <clipPath id="globe">
      <circle cx="${C}" cy="${C}" r="${R}"/>
    </clipPath>
  </defs>

  <rect width="512" height="512" fill="url(#bg)"/>
  <circle cx="${C}" cy="${C}" r="218" fill="url(#halo)"/>

  <!-- 지구를 감싸는 두 궤도 — 외교가 오가는 세계 -->
  <g fill="none" stroke-linecap="round">
    <ellipse cx="${C}" cy="${C}" rx="231" ry="110" transform="rotate(-22 ${C} ${C})" stroke="${TEAL}" stroke-opacity="0.18" stroke-width="2.2"/>
    <ellipse cx="${C}" cy="${C}" rx="231" ry="110" transform="rotate(24 ${C} ${C})" stroke="${GOLD}" stroke-opacity="0.10" stroke-width="2"/>
  </g>

  <!-- 외교 인장 링 -->
  <circle cx="${C}" cy="${C}" r="${RING}" fill="none" stroke="url(#gold)" stroke-opacity="0.62" stroke-width="2.6"/>
  <circle cx="${C}" cy="${C}" r="${RING - 15}" fill="none" stroke="${GOLD}" stroke-opacity="0.14" stroke-width="1.4"/>

  <!-- 지구본 -->
  <circle cx="${C}" cy="${C}" r="${R}" fill="url(#sphere)"/>
  <g clip-path="url(#globe)" fill="none" stroke-linecap="round">
    <ellipse cx="${C}" cy="${C}" rx="${R * 0.60}" ry="${R}" stroke="${GOLD}" stroke-opacity="0.40" stroke-width="2.8"/>
    <ellipse cx="${C}" cy="${C}" rx="${R * 0.24}" ry="${R}" stroke="${GOLD}" stroke-opacity="0.30" stroke-width="2.4"/>
    <line x1="${C}" y1="${C - R}" x2="${C}" y2="${C + R}" stroke="${GOLD}" stroke-opacity="0.26" stroke-width="2.2"/>
    <line x1="${C - R * 0.83}" y1="${C - R * 0.55}" x2="${C + R * 0.83}" y2="${C - R * 0.55}" stroke="${GOLD}" stroke-opacity="0.24" stroke-width="2.2"/>
    <line x1="${C - R * 0.83}" y1="${C + R * 0.55}" x2="${C + R * 0.83}" y2="${C + R * 0.55}" stroke="${GOLD}" stroke-opacity="0.24" stroke-width="2.2"/>
    <!-- 적도 — 청록 포인트 -->
    <line x1="${C - R}" y1="${C}" x2="${C + R}" y2="${C}" stroke="url(#equator)" stroke-width="6.5"/>
  </g>
  <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="url(#rim)" stroke-width="6"/>

  <!-- 북극성 -->
  <path d="${starPath(STAR)}" fill="${GOLD_SOFT}" stroke="${GOLD}" stroke-width="1.2" stroke-linejoin="round"/>
</svg>
`;
}

const source = svg();
writeFileSync(resolve(pub, 'favicon.svg'), source);

for (const [name, size] of [
  ['pwa-512.png', 512],
  ['pwa-192.png', 192],
  ['apple-touch-icon.png', 180],
]) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size }, background: NAVY }).render().asPng();
  writeFileSync(resolve(pub, name), png);
  console.log(`${name} ${size}×${size} ${(png.length / 1024).toFixed(1)}KB`);
}
console.log('public/favicon.svg 갱신');
