import type { GameState, Player } from '../types';
import { country } from '../data/countries';
import { liveAwards, starRank } from '../engine/game';

/**
 * v11.0 — 막판 긴장감 브리핑 (R9~10).
 *
 * 상단/참모 줄에 **현재 1위와의 별 격차**와 **공개상 선두**를 1줄로만 알린다.
 * 값은 엔진의 실제 별·공개상 지표에서만 나온다(승률 예측·추측 없음).
 * 세계 특보 헤드라인(다른 나라 사건 뉴스 띠)은 사용자가 제외했으므로 여기서도 쓰지 않는다.
 */
export interface EndgameBrief {
  /** '1위 브라질 ⭐18 · 나와 2별 차' + '무역 1위 미국(7회)' */
  text: string;
  /** 내가 선두인가 */
  leading: boolean;
  /** 1위와의 별 차(내가 1위면 0) */
  gap: number;
}

export function endgameBrief(state: GameState, me: Player): EndgameBrief | null {
  if (state.phase !== 'play') return null;
  if (state.round < state.maxRounds - 1) return null;
  const ranks = starRank(state);
  const top = ranks[0];
  if (!top) return null;
  const gap = Math.max(0, top.stars - me.stars);
  const leading = top.id === me.id;

  // 공개상 선두 — 360px 한 줄에 들어가야 하므로 '횟수'를 세는 상(무역·원조)을 먼저 고른다
  const awards = liveAwards(state).filter((row) => row.top >= 1);
  const rivalAward =
    awards.find((row) => !row.ids.includes(me.id) && row.key !== 'economy') ??
    awards.find((row) => row.key !== 'economy') ??
    awards[0];
  const awardText = rivalAward
    ? ` · ${rivalAward.label.replace(' 1위', '')} 1위 ${rivalAward.ids
        .map((id) => country(state.players.find((p) => p.id === id)?.country ?? 'KR').short)
        .join('·')}`
    : '';

  // 국기 이모지는 기기에 따라 글자 상자로 보일 수 있어 한 줄 브리핑에는 쓰지 않는다
  const head = leading
    ? `내가 선두 ⭐${top.stars} · 2위와 ${Math.max(0, top.stars - (ranks[1]?.stars ?? top.stars))}별 차`
    : `1위 ${country(top.country).short} ⭐${top.stars} · 나와 ${gap}별 차`;
  return { text: `${head}${awardText}`, leading, gap };
}
