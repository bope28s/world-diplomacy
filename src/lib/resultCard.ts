import type { GameState } from '../types';
import { country } from '../data/countries';
import type { Standing } from '../engine/game';
import { starSeries } from './history';
import { playStory, type PlayStory } from './resultStory';

/**
 * v9.3 — 결과 이미지 카드.
 *
 * 한 판의 결과를 **순수 SVG 문자열**로 만든 뒤, 브라우저에서 캔버스에 그려 PNG로 저장한다.
 * SVG에는 외부 리소스(웹폰트·이미지)를 넣지 않는다 — 캔버스가 오염되지 않아야 toBlob이 된다.
 * 모델·SVG 생성은 DOM 없이도 돌아가므로 단위 시험(`npm run check`)이 내용을 검사한다.
 *
 * 카드에 담는 것: 우승국·최종 순위·내 칭호·⭐ 추이 미니 차트·서사 3줄.
 * 담지 않는 것: 추측한 인과, 게임에 없던 기록.
 */

export interface CardRow {
  rank: number;
  short: string;
  stars: number;
  economy: number;
  color: string;
  me: boolean;
}

export interface CardPoint {
  round: number;
  values: { color: string; stars: number; me: boolean }[];
}

export interface ResultCardModel {
  winner: string;
  winnerStars: number;
  /** 내 칭호 (1위가 아니어도 내 결과를 남긴다) */
  title: string;
  basis: string;
  lines: string[];
  rows: CardRow[];
  points: CardPoint[];
  maxStars: number;
  rounds: number;
  url: string;
  /** 카드 아래 작은 글씨 — 만든 날 */
  date: string;
}

export const CARD_W = 1080;
export const CARD_H = 1350;

const FONT = "'Pretendard','Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',system-ui,sans-serif";

/** 결과 상태 → 카드 모델 (사실만) */
export function resultCardModel(game: GameState, rows: Standing[], now = new Date()): ResultCardModel {
  const story: PlayStory = playStory(game, rows);
  const meId = game.myId;
  const ordered = [...rows].sort(
    (a, b) => a.rank - b.rank || b.total - a.total || b.economy - a.economy || a.id.localeCompare(b.id),
  );
  const winnerPlayer = game.players.find((p) => game.winnerIds.includes(p.id)) ?? game.players[0];
  const series = starSeries(game);
  const maxStars = Math.max(
    1,
    ...series.flatMap((p) => game.players.map((x) => p.stars[x.id] ?? 0)),
    ...game.players.map((p) => p.stars),
  );
  return {
    winner: winnerPlayer ? country(winnerPlayer.country).short : '',
    winnerStars: winnerPlayer?.stars ?? 0,
    title: story.title.title,
    basis: story.title.basis,
    lines: story.lines,
    rows: ordered.map((r) => {
      return {
        rank: r.rank,
        short: country(r.country).short,
        stars: r.total,
        economy: r.economy,
        color: country(r.country).color,
        me: r.id === meId,
      };
    }),
    points: series.map((p) => ({
      round: p.round,
      values: game.players.map((pl) => ({
        color: country(pl.country).color,
        stars: p.stars[pl.id] ?? 0,
        me: pl.id === meId,
      })),
    })),
    maxStars,
    rounds: game.maxRounds,
    url: 'world-diplomacy.vercel.app',
    date: `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`,
  };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const ang = (-Math.PI / 2) + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + Math.cos(ang) * rad).toFixed(1)},${(cy + Math.sin(ang) * rad).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** 카드 SVG — 순수 문자열(외부 리소스 없음) */
export function resultCardSvg(m: ResultCardModel): string {
  const P = 64;
  const inner = CARD_W - P * 2;
  const rowH = 92;
  const rowsTop = 478;
  const chartTop = 900;
  const chartH = 230;
  const plotH = chartH - 34;
  const n = Math.max(2, m.points.length);
  const chartW = inner - 24;
  const x = (i: number) => P + 24 + (i * chartW) / (n - 1);
  const y = (v: number) => chartTop + plotH - (v / m.maxStars) * plotH;
  const grid = [0, Math.round(m.maxStars / 2), m.maxStars];

  const rowsSvg = m.rows
    .map((r, i) => {
      const top = rowsTop + i * rowH;
      const bg = r.me ? '#1d3550' : i % 2 === 0 ? '#12263c' : '#0f2135';
      return `
      <g>
        <rect x="${P}" y="${top}" width="${inner}" height="${rowH - 10}" rx="18" fill="${bg}" stroke="${r.me ? '#ffd77a' : '#1f3a55'}" stroke-width="${r.me ? 3 : 1.5}"/>
        <rect x="${P}" y="${top}" width="10" height="${rowH - 10}" rx="5" fill="${r.color}"/>
        <text x="${P + 40}" y="${top + 56}" font-family="${FONT}" font-size="34" font-weight="800" fill="${r.rank === 1 ? '#ffd77a' : '#9fb9cf'}">${r.rank}</text>
        <text x="${P + 92}" y="${top + 58}" font-family="${FONT}" font-size="40" font-weight="800" fill="#f3f8fc">${esc(r.short)}</text>
        ${r.me ? `<text x="${P + 92 + r.short.length * 42 + 8}" y="${top + 58}" font-family="${FONT}" font-size="20" font-weight="800" fill="#ffd77a">나</text>` : ''}
        <text x="${P + inner - 34}" y="${top + 58}" text-anchor="end" font-family="${FONT}" font-size="42" font-weight="800" fill="#ffe09a">${r.stars}</text>
        <path d="${starPath(P + inner - 101, top + 45, 15)}" fill="#f7c94d" stroke="#a9761d" stroke-width="2"/>
        <text x="${P + inner - 34}" y="${top + 82}" text-anchor="end" font-family="${FONT}" font-size="21" fill="#7f9bb2">경제 ${r.economy}</text>
      </g>`;
    })
    .join('');

  const linesSvg = m.lines
    .map(
      (line, i) =>
        `<text x="${P + 6}" y="${292 + i * 38}" font-family="${FONT}" font-size="26" fill="#cfe3f5">${esc(line)}</text>`,
    )
    .join('');

  const chartSvg = m.points.length
    ? `
    <g>
      <text x="${P}" y="${chartTop - 26}" font-family="${FONT}" font-size="27" font-weight="800" fill="#9fb9cf">라운드별 별 추이</text>
      ${grid
        .map(
          (g) => `
        <line x1="${P + 24}" x2="${P + 24 + chartW}" y1="${y(g)}" y2="${y(g)}" stroke="#1f3a55" stroke-width="1.5"/>
        <text x="${P + 10}" y="${y(g) + 7}" text-anchor="end" font-family="${FONT}" font-size="20" fill="#6d8ba3">${g}</text>`,
        )
        .join('')}
      ${m.points
        .map(
          (p, i) =>
            `<text x="${x(i)}" y="${chartTop + chartH - 6}" text-anchor="middle" font-family="${FONT}" font-size="20" fill="#6d8ba3">${p.round}</text>`,
        )
        .join('')}
      ${Array.from({ length: m.rows.length })
        .map((_, pi) => {
          const pts = m.points.map((p, i) => `${x(i).toFixed(1)},${y(p.values[pi]?.stars ?? 0).toFixed(1)}`).join(' ');
          const me = m.points[0]?.values[pi]?.me;
          return `<polyline points="${pts}" fill="none" stroke="${m.points[0]?.values[pi]?.color ?? '#5b8dff'}" stroke-width="${me ? 5 : 3}" stroke-linejoin="round" stroke-linecap="round" opacity="${me ? 1 : 0.75}"/>`;
        })
        .join('')}
    </g>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}" role="img" aria-label="세계 외교 대전 결과 카드">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0a1727"/><stop offset="0.55" stop-color="#0d2036"/><stop offset="1" stop-color="#122a44"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe9a8"/><stop offset="1" stop-color="#f0b93f"/>
    </linearGradient>
  </defs>
  <rect width="${CARD_W}" height="${CARD_H}" fill="url(#bg)"/>
  <rect x="22" y="22" width="${CARD_W - 44}" height="${CARD_H - 44}" rx="40" fill="none" stroke="url(#gold)" stroke-width="3" opacity="0.85"/>
  <rect x="38" y="38" width="${CARD_W - 76}" height="${CARD_H - 76}" rx="30" fill="none" stroke="#1f3a55" stroke-width="1.5"/>
  <text x="${P}" y="112" font-family="${FONT}" font-size="26" font-weight="800" letter-spacing="6" fill="#7f9bb2">WORLD DIPLOMACY</text>
  <text x="${P}" y="160" font-family="${FONT}" font-size="29" fill="#9fb9cf">${m.rounds}라운드 완주 결과</text>
  <g>
    <path d="${starPath(P + 22, 224, 20)}" fill="url(#gold)" stroke="#a9761d" stroke-width="2"/>
    <text x="${P + 56}" y="244" font-family="${FONT}" font-size="54" font-weight="900" fill="#ffe09a">우승 ${esc(m.winner)}</text>
    <text x="${CARD_W - P}" y="244" text-anchor="end" font-family="${FONT}" font-size="44" font-weight="900" fill="#f3f8fc">별 ${m.winnerStars}</text>
  </g>
  ${linesSvg}
  <g>
    <rect x="${P}" y="${rowsTop - 62}" width="${inner}" height="44" rx="12" fill="#16304a"/>
    <text x="${P + 16}" y="${rowsTop - 32}" font-family="${FONT}" font-size="25" font-weight="800" fill="#cfe3f5">최종 순위 · 별 · 경제력</text>
    <text x="${CARD_W - P - 16}" y="${rowsTop - 32}" text-anchor="end" font-family="${FONT}" font-size="24" fill="#8fb0c9">나의 칭호 — ${esc(m.title)}</text>
  </g>
  ${rowsSvg}
  <g>
    <rect x="${P}" y="${chartTop + chartH + 22}" width="${inner}" height="92" rx="20" fill="#12263c" stroke="#1f3a55" stroke-width="1.5"/>
    <text x="${P + 24}" y="${chartTop + chartH + 58}" font-family="${FONT}" font-size="23" fill="#8fb0c9">칭호 근거</text>
    <text x="${P + 24}" y="${chartTop + chartH + 96}" font-family="${FONT}" font-size="29" font-weight="800" fill="#ffe09a">${esc(m.basis)}</text>
  </g>
  ${chartSvg}
  <text x="${P}" y="${CARD_H - 66}" font-family="${FONT}" font-size="23" fill="#6d8ba3">${esc(m.date)}</text>
  <text x="${CARD_W - P}" y="${CARD_H - 66}" text-anchor="end" font-family="${FONT}" font-size="23" font-weight="700" fill="#8fb0c9">${esc(m.url)}</text>
</svg>`;
}

export type SaveOutcome = 'shared' | 'saved' | 'downloaded' | 'failed' | 'cancelled';

/**
 * v9.4 — 사용자가 공유 시트를 닫은 경우(AbortError)는 실패가 아니다.
 * 실패로 처리하면 텍스트 복사 폴백과 오류음이 뒤따라 '취소했는데 오류'처럼 보였다.
 */
export function isUserCancel(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const err = e as { name?: string; message?: string };
  return err.name === 'AbortError' || /abort/i.test(err.message ?? '');
}

/**
 * 브라우저에서 카드 SVG를 PNG로 그려 저장/공유한다.
 *  · navigator.share({files})가 되면 공유 시트(모바일) → 'shared'
 *  · 사용자가 공유를 취소하면 → 'cancelled' (정상 취소, 오류 아님)
 *  · 아니면 <a download>로 저장 → 'downloaded'
 *  · 캔버스/다운로드가 막히면 'failed' — 호출한 화면이 텍스트 복사로 넘어간다.
 */
export async function saveResultCardPng(m: ResultCardModel, fileName = 'world-diplomacy-result.png'): Promise<SaveOutcome> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return 'failed';
  try {
    const svg = resultCardSvg(m);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG를 읽지 못했습니다'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('캔버스를 만들지 못했습니다');
    ctx.fillStyle = '#0a1727';
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.drawImage(img, 0, 0, CARD_W, CARD_H);
    URL.revokeObjectURL(url);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
    if (!png) throw new Error('PNG를 만들지 못했습니다');

    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
    };
    const file = new File([png], fileName, { type: 'image/png' });
    if (nav.canShare?.({ files: [file] }) && nav.share) {
      try {
        await nav.share({ files: [file], title: '세계 외교 대전 결과', text: `${m.title} — 우승 ${m.winner}` });
        return 'shared';
      } catch (e) {
        // 사용자가 공유 시트를 닫은 것은 정상 취소 — 다운로드·복사 폴백으로 넘어가지 않는다
        if (isUserCancel(e)) return 'cancelled';
        throw e;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(png);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return 'downloaded';
  } catch (e) {
    return isUserCancel(e) ? 'cancelled' : 'failed';
  }
}
