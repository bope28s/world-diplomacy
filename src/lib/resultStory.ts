import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import type { Standing } from '../engine/game';
import { starSeries } from './history';

/**
 * v9.3 — 플레이 스타일 칭호 & 서사 요약.
 *
 * **실제 게임 데이터만** 근거로 쓴다: 라운드별 별(starHistory), 최종 순위(resultStandings),
 * 발전 Lv., 교역·동맹·계약·원조 횟수, 별 내역(starBreak).
 * 일어나지 않은 인과(예: "동맹 덕분에 이겼다")는 만들지 않고, 숫자와 순서만 말한다.
 */

export type TitleBadge =
  | 'comeback'
  | 'wire'
  | 'diplomat'
  | 'trader'
  | 'builder'
  | 'finisher'
  | 'fighter';

export interface PlayTitle {
  title: string;
  badge: TitleBadge;
  /** 칭호를 고른 근거 — 화면에 그대로 보여 줄 한 조각(숫자·순위) */
  basis: string;
}

export interface PlayStory {
  title: PlayTitle;
  /** 2~3줄. 모든 줄이 게임 상태에서 확인되는 사실이다. */
  lines: string[];
}

/** 라운드 종료 시점의 기본 별 순위 (1위부터). 동률은 같은 순위 */
export function rankAtRound(game: GameState, round: number): { id: string; rank: number; stars: number }[] {
  const series = starSeries(game);
  const point = series.find((p) => p.round === round) ?? series[series.length - 1];
  if (!point) return [];
  const list = game.players
    .map((p) => ({ id: p.id, stars: point.stars[p.id] ?? 0 }))
    .sort((a, b) => b.stars - a.stars || a.id.localeCompare(b.id));
  let rank = 0;
  let prev: number | null = null;
  return list.map((x, i) => {
    if (prev === null || x.stars !== prev) rank = i + 1;
    prev = x.stars;
    return { ...x, rank };
  });
}

function rankOf(list: { id: string; rank: number }[], id: string): number {
  return list.find((x) => x.id === id)?.rank ?? list.length;
}

/** 라운드마다 1위였는가 — 매 라운드 1위면 '선두 유지' */
function ledEveryRound(game: GameState, id: string): boolean {
  const series = starSeries(game).filter((p) => p.round < game.maxRounds);
  if (series.length < 3) return false;
  return series.every((p) => {
    const top = Math.max(...game.players.map((x) => p.stars[x.id] ?? 0));
    return (p.stars[id] ?? 0) >= top;
  });
}

const SOURCE_NAME: Record<string, string> = {
  dev: '발전',
  trade: '교역',
  contract: '특별 계약',
  alliance: '첫 동맹',
  aid: '원조 제공',
  goal: '비밀임무',
  economy: '경제 1위',
  tradeAward: '무역 1위',
  aidAward: '원조 1위',
};

/** 별을 가장 많이 준 항목 (양수만, 동률이면 정의된 순서) */
function biggestStarSource(p: Player): { key: string; value: number } | null {
  const order = ['trade', 'dev', 'contract', 'goal', 'alliance', 'aid', 'economy', 'tradeAward', 'aidAward'];
  let best: { key: string; value: number } | null = null;
  for (const key of order) {
    const v = Number((p.starBreak as unknown as Record<string, number>)[key] ?? 0);
    if (v > 0 && (!best || v > best.value)) best = { key, value: v };
  }
  return best;
}

/**
 * 칭호 — 우선순위는 "그 판에서 가장 특징적인 사실" 하나.
 * 근거(basis)는 칭호를 정한 숫자 그대로다.
 */
export function playTitle(game: GameState, meRow: Standing): PlayTitle {
  const me = game.players.find((p) => p.id === meRow.id);
  const won = game.winnerIds.includes(meRow.id);
  const finalRank = meRow.rank;
  const series = starSeries(game);
  const rounds = series.filter((p) => p.round < game.maxRounds).map((p) => p.round);
  const checkRound = rounds.length >= 7 ? 7 : rounds[0];
  const early = checkRound !== undefined ? rankOf(rankAtRound(game, checkRound), meRow.id) : finalRank;
  const isComeback = won && early > 1 && finalRank === 1;
  const wire = won && ledEveryRound(game, meRow.id);

  if (isComeback) {
    return {
      title: '역전의 전략가',
      badge: 'comeback',
      basis: `R${checkRound} ${early}위 → 최종 1위`,
    };
  }
  if (wire) {
    return { title: '흔들림 없는 지휘관', badge: 'wire', basis: `R${rounds[0]}~R${game.maxRounds - 1} 선두 유지` };
  }
  if (won && meRow.contracts >= 2) {
    return { title: '계약의 지배자', badge: 'finisher', basis: `특별 계약 ${meRow.contracts}회 수주` };
  }
  if (won && meRow.alliances >= 2) {
    return { title: '동맹의 설계자', badge: 'diplomat', basis: `동맹 ${meRow.alliances}회 · 최종 1위` };
  }
  if (won) {
    return { title: '최다 별의 승자', badge: 'finisher', basis: `최종 별 ${meRow.total}개 · 1위` };
  }
  if (me && me.stats.betrayals >= 1) {
    return { title: '냉정한 승부사', badge: 'fighter', basis: `배신 ${me.stats.betrayals}회 · 최종 ${finalRank}위` };
  }
  if (meRow.trades >= 6) {
    return { title: '교역의 거상', badge: 'trader', basis: `교역 ${meRow.trades}회 성사` };
  }
  if (meRow.dev >= 5) {
    return { title: '산업의 개척', badge: 'builder', basis: '발전 Lv.5 도달' };
  }
  if (meRow.alliances >= 2) {
    return { title: '동맹의 중재자', badge: 'diplomat', basis: `동맹 ${meRow.alliances}회 체결` };
  }
  if (finalRank <= 2) {
    // v9.4 — '아슬아슬한'은 정말 아슬아슬할 때만. 2위라도 1위와 3별 이상 차이면 도전자 칭호.
    const topTotal = Math.max(...game.players.map((p) => p.stars));
    const gapToTop = Math.max(0, topTotal - meRow.total);
    if (finalRank === 2 && gapToTop <= 2) {
      return {
        title: '아슬아슬한 준우승자',
        badge: 'fighter',
        basis: `최종 2위 · 1위와 ${gapToTop}별 차`,
      };
    }
    if (finalRank === 1 && !won) {
      return { title: '끝까지 간 도전자', badge: 'fighter', basis: `공동 1위 · 경제력 열세로 ${meRow.rank}위` };
    }
  }
  return { title: '끝까지 간 도전자', badge: 'fighter', basis: `${game.maxRounds}라운드 완주 · ${finalRank}위` };
}

/**
 * 서사 2~3줄.
 *  1) 순위의 흐름(라운드별 기본 별 기준)
 *  2) 이번 판에 실제로 한 일(0은 빼고)
 *  3) 별이 가장 많이 온 곳 또는 유지비 결과
 */
export function playStory(game: GameState, rows: Standing[]): PlayStory {
  const meRow = rows.find((r) => r.id === game.myId) ?? rows[0];
  const me = game.players.find((p) => p.id === meRow.id);
  const title = playTitle(game, meRow);
  const series = starSeries(game).filter((p) => p.round < game.maxRounds);
  const lines: string[] = [];

  if (series.length >= 2) {
    const first = series[0];
    const mid = series.find((p) => p.round === 7) ?? series[Math.floor(series.length / 2)];
    const startRank = rankOf(rankAtRound(game, first.round), meRow.id);
    const midRank = rankOf(rankAtRound(game, mid.round), meRow.id);
    const moves: string[] = [];
    if (midRank < startRank) moves.push(`R${mid.round} ${midRank}위까지 ${startRank - midRank}계단 상승`);
    else if (midRank > startRank) moves.push(`R${mid.round} ${midRank}위로 ${midRank - startRank}계단 하락`);
    else moves.push(`R${mid.round}까지 ${midRank}위 유지`);
    lines.push(`R${first.round} ${startRank}위 출발 → ${moves[0]} → 최종 ${meRow.rank}위.`);
  } else {
    lines.push(`${game.maxRounds}라운드를 완주해 최종 ${meRow.rank}위.`);
  }

  const acts: string[] = [];
  if (meRow.trades > 0) acts.push(`교역 ${meRow.trades}회`);
  if (meRow.alliances > 0) acts.push(`동맹 ${meRow.alliances}회`);
  if (meRow.contracts > 0) acts.push(`계약 ${meRow.contracts}회`);
  if (meRow.aid > 0) acts.push(`원조 ${meRow.aid}회`);
  acts.push(`발전 Lv.${meRow.dev}`);
  if (me?.stats.betrayals) acts.push(`배신 ${me.stats.betrayals}회`);
  // 조사 문제(1회으로/2회로)를 피하려고 활동 목록과 최종 별을 문장으로 나눈다
  lines.push(`${acts.join(' · ')}. 최종 별 ${meRow.total}개.`);

  const src = me ? biggestStarSource(me) : null;
  if (meRow.starBreak.upkeep < 0) {
    lines.push(`유지비 미달로 잃은 별 ${Math.abs(meRow.starBreak.upkeep)}개.`);
  } else if (src) {
    lines.push(`별의 가장 큰 몫은 ${SOURCE_NAME[src.key] ?? src.key} +${src.value}.`);
  } else {
    lines.push('유지비는 라운드마다 넘겼습니다.');
  }

  return { title, lines: lines.slice(0, 3) };
}

/** 카드·공유 문구에 쓰는 한 줄 요약 — 사실만 */
export function storyHeadline(game: GameState, rows: Standing[]): string {
  const s = playStory(game, rows);
  const winnerId = game.winnerIds[0];
  const winner = game.players.find((p) => p.id === winnerId);
  const w = winner ? `${country(winner.country).short} ⭐${winner.stars}` : '';
  return `${s.title.title} · 우승 ${w}`;
}
