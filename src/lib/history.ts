import type { GameState, HistoryBeat, StarPoint } from '../types';

/**
 * v9.1 — 결과 화면 '한 판의 역사' 데이터.
 * 엔진이 라운드 종료마다 남긴 starHistory·history만 읽는다(추측 없음).
 */

/**
 * 차트 시리즈 — starHistory 그대로, 마지막 라운드만 비밀임무·공개상까지 반영된 최종 별로 바꾼다.
 * (R10 값이 최종 순위표와 같아져 'R10 최종'으로 읽힌다)
 */
export function starSeries(game: GameState): StarPoint[] {
  const hist = (game.starHistory ?? [])
    .filter((p) => p && typeof p.round === 'number' && p.stars)
    .sort((a, b) => a.round - b.round);
  const points = hist.map((p) => ({ round: p.round, stars: { ...p.stars } }));
  if (!points.length) return points;
  const last = points[points.length - 1];
  if (last.round >= game.maxRounds) {
    last.stars = Object.fromEntries(game.players.map((p) => [p.id, p.stars]));
  }
  return points;
}

/** 핵심 사건 우선순위 — 결과·배신·계약·첫 동맹·선두·유지비 */
const BEAT_PRIORITY = [
  { key: 'final', rank: 0 },
  { key: 'betray', rank: 1 },
  { key: 'contract', rank: 2 },
  { key: 'first-ally', rank: 3 },
  { key: 'leader', rank: 4 },
  { key: 'upkeep', rank: 5 },
];

/** 타임라인에 실을 3~5줄 — 우선순위로 고른 뒤 시간순으로 되돌린다 */
export function keyBeats(game: GameState, max = 5): HistoryBeat[] {
  const beats = (game.history ?? []).filter((b) => b && b.key && b.text);
  const rankOf = (key: string) => BEAT_PRIORITY.find((b) => key.startsWith(b.key))?.rank ?? 9;
  return [...beats]
    .sort((a, b) => rankOf(a.key) - rankOf(b.key) || a.round - b.round)
    .slice(0, max)
    .sort((a, b) => a.round - b.round);
}
