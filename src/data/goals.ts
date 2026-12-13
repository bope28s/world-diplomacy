import type { CountryId, GameState, Player } from '../types';
import { relationOf } from '../engine/game';

export type GoalId =
  | 'contract2'
  | 'trade5'
  | 'alliance2'
  | 'tech4'
  | 'industry4'
  | 'money40'
  | 'food25'
  | 'trust60'
  | 'aid3'
  | 'betray1'
  | 'stability60'
  | 'top2';

export interface GoalDef {
  id: GoalId;
  label: string;
  hint: string;
  /** 달성 시 별 (RULES.stars.goal) */
  bonus: number;
  /** 국가 특성상 너무 쉬운 목표는 배정에서 제외 */
  exclude: CountryId[];
  done: (p: Player, state: GameState, ranking: Player[]) => boolean;
}

export const GOALS: GoalDef[] = [
  {
    id: 'contract2',
    label: '국제 계약 2회 수주',
    hint: '라운드마다 열리는 국제 특별 계약을 두 번 따내세요.',
    bonus: 5,
    exclude: [],
    done: (p) => p.stats.contracts >= 2,
  },
  {
    id: 'trade5',
    label: '무역 5건 성사',
    hint: '다른 나라와 자원을 다섯 번 교환하세요.',
    bonus: 5,
    exclude: [],
    done: (p) => p.stats.trades >= 5,
  },
  {
    id: 'alliance2',
    label: '동맹 2회 체결',
    hint: '두 나라와 동맹을 맺으세요. 배신은 세지 않습니다.',
    bonus: 5,
    exclude: [],
    done: (p) => p.stats.alliances >= 2,
  },
  {
    id: 'tech4',
    label: '기술 연구 Lv.4',
    hint: '연구를 Lv.4까지 올리세요.',
    bonus: 5,
    exclude: ['KR', 'DE'],
    done: (p) => p.research >= 4,
  },
  {
    id: 'industry4',
    label: '산업 Lv.4',
    hint: '산업을 Lv.4까지 올리세요.',
    bonus: 5,
    exclude: ['CN'],
    done: (p) => p.industry >= 4,
  },
  {
    id: 'money40',
    label: '자금 40 보유',
    hint: '게임 종료 시 자금 40 이상을 남기세요.',
    bonus: 5,
    exclude: ['US'],
    done: (p) => p.res.money >= 40,
  },
  {
    id: 'food25',
    label: '식량 25 보유',
    hint: '게임 종료 시 식량 25 이상을 남기세요.',
    bonus: 5,
    exclude: ['BR'],
    done: (p) => p.res.food >= 25,
  },
  {
    id: 'trust60',
    label: '모든 나라와 신뢰 60 이상',
    hint: '모든 상대와의 신뢰도를 60 이상으로 올리세요.',
    bonus: 5,
    exclude: [],
    done: (p, state) => {
      const others = state.players.filter((o) => o.id !== p.id);
      return others.every((o) => relationOf(state, p.id, o.id).trust >= 60);
    },
  },
  {
    id: 'aid3',
    label: '원조 3회',
    hint: '다른 나라에 자원을 세 번 나눠 주세요.',
    bonus: 5,
    exclude: [],
    done: (p) => p.stats.aid >= 3,
  },
  {
    id: 'betray1',
    label: '배신 1회 단행',
    hint: '동맹을 깨고 뒤통수를 치세요. 한 번뿐입니다.',
    bonus: 5,
    exclude: [],
    done: (p) => p.stats.betrayals >= 1,
  },
  {
    id: 'stability60',
    label: '세계 안정도 60 이상 유지',
    hint: '최종 라운드에 세계 안정도가 60 이상이어야 합니다.',
    bonus: 5,
    exclude: [],
    done: (_p, state) => state.stability >= 60,
  },
  {
    id: 'top2',
    label: '최종 2위 이상',
    hint: '별 순위 2위 안에 드세요.',
    bonus: 5,
    exclude: [],
    done: (p, _state, ranking) => ranking.findIndex((x) => x.id === p.id) <= 1,
  },
];

export function goalDef(id: string | null): GoalDef | undefined {
  return GOALS.find((g) => g.id === id);
}
