import type { CountryId, GameState, Player } from '../types';
import { relationOf } from '../engine/game';

export type GoalId =
  | 'trade4'
  | 'alliance2'
  | 'top2'
  | 'pairTrust70'
  | 'tech4'
  | 'industry4'
  | 'money60'
  | 'food40'
  | 'stability60'
  | 'aid3';

export interface GoalDef {
  id: GoalId;
  label: string;
  hint: string;
  bonus: number;
  /** 국가 특성상 너무 쉬운 목표는 배정에서 제외 */
  exclude: CountryId[];
  done: (p: Player, state: GameState, ranking: Player[]) => boolean;
}

export const GOALS: GoalDef[] = [
  {
    id: 'trade4',
    label: '무역 4건 성사',
    hint: '서로 다른 나라와 항로를 열고 교역하세요.',
    bonus: 25,
    exclude: [],
    done: (p) => p.stats.trades >= 4,
  },
  {
    id: 'alliance2',
    label: '동맹 2회 체결',
    hint: '두 나라와 동맹을 맺으세요.',
    bonus: 25,
    exclude: [],
    done: (p) => p.stats.alliances >= 2,
  },
  {
    id: 'top2',
    label: '최종 2위 이상',
    hint: '번영도 순위 2위 안에 드세요.',
    bonus: 30,
    exclude: [],
    done: (p, _s, ranking) => ranking.findIndex((x) => x.id === p.id) <= 1,
  },
  {
    id: 'pairTrust70',
    label: '모든 나라와 신뢰 70 이상',
    hint: '모든 상대와의 신뢰도를 70 이상으로 올리세요.',
    bonus: 25,
    exclude: [],
    done: (p, state) => {
      const others = state.players.filter((o) => o.id !== p.id);
      return others.every((o) => relationOf(state, p.id, o.id).trust >= 70);
    },
  },
  {
    id: 'tech4',
    label: '기술 연구 Lv.4',
    hint: '연구를 Lv.4까지 올리세요.',
    bonus: 20,
    exclude: ['KR', 'US', 'DE'],
    done: (p) => p.research >= 4,
  },
  {
    id: 'industry4',
    label: '산업 Lv.4',
    hint: '산업을 Lv.4까지 올리세요.',
    bonus: 20,
    exclude: ['CN', 'DE'],
    done: (p) => p.industry >= 4,
  },
  {
    id: 'money60',
    label: '자금 60 보유',
    hint: '게임 종료 시 자금 60 이상을 남기세요.',
    bonus: 20,
    exclude: ['US'],
    done: (p) => p.res.money >= 60,
  },
  {
    id: 'food40',
    label: '식량 30 보유',
    hint: '게임 종료 시 식량 30 이상을 남기세요.',
    bonus: 20,
    exclude: ['BR'],
    done: (p) => p.res.food >= 30,
  },
  {
    id: 'stability60',
    label: '세계 안정도 60 이상 유지',
    hint: '최종 라운드에 세계 안정도 60 이상이어야 합니다.',
    bonus: 20,
    exclude: [],
    done: (_p, state) => state.stability >= 60,
  },
  {
    id: 'aid3',
    label: '원조 3회',
    hint: '다른 나라에 자원을 3번 나눠 주세요.',
    bonus: 20,
    exclude: [],
    done: (p) => p.stats.aid >= 3,
  },
];

export function goalDef(id: string | null): GoalDef | undefined {
  return GOALS.find((g) => g.id === id);
}
