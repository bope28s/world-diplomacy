import type { CountryId, Player } from '../types';

export type GoalId =
  | 'economy'
  | 'tradeKing'
  | 'devKing'
  | 'contractKing'
  | 'allianceKing'
  | 'peacemaker'
  | 'techPower'
  | 'energyPower';

export interface GoalDef {
  id: GoalId;
  label: string;
  hint: string;
  /** 달성 보상 별 (RULES.stars.goal = 3) */
  bonus: number;
  /** 국가 특성과 겹쳐 너무 쉬운 목표는 배정 제외 */
  exclude: CountryId[];
  done: (p: Player) => boolean;
}

/**
 * 비밀 목표 — 시작 시 2개 중 1개 선택, 게임 종료 시 달성하면 ⭐+3.
 * v5: 제재가 사라져 평화주의자는 '배신 없이 계약 2회 수주'로 바뀌었다.
 */
export const GOALS: GoalDef[] = [
  {
    id: 'economy',
    label: '경제 대국',
    hint: '게임 종료 시 자금 25 이상 보유',
    bonus: 3,
    exclude: ['US', 'CN'],
    done: (p) => p.res.money >= 25,
  },
  {
    id: 'tradeKing',
    label: '무역왕',
    hint: '다른 나라와 무역 5건 성사',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.trades >= 5,
  },
  {
    id: 'devKing',
    label: '산업왕',
    hint: '국가 발전 Lv.5 달성',
    bonus: 3,
    exclude: ['CN', 'DE'],
    done: (p) => p.dev >= 5,
  },
  {
    id: 'contractKing',
    label: '계약왕',
    hint: '국제 특별 계약 3회 수주',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.contracts >= 3,
  },
  {
    id: 'allianceKing',
    label: '외교왕',
    hint: '서로 다른 2개국과 동맹 체결',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.alliances >= 2,
  },
  {
    id: 'peacemaker',
    label: '평화주의자',
    hint: '배신 없이 국제 계약 2회 수주',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.contracts >= 2 && p.stats.betrayals === 0,
  },
  {
    id: 'techPower',
    label: '기술 강국',
    hint: '게임 종료 시 기술 10 이상 보유',
    bonus: 3,
    exclude: ['KR', 'DE'],
    done: (p) => p.res.tech >= 10,
  },
  {
    id: 'energyPower',
    label: '에너지 강국',
    hint: '게임 종료 시 에너지 10 이상 보유',
    bonus: 3,
    exclude: ['SA', 'ZA'],
    done: (p) => p.res.energy >= 10,
  },
];

export function goalDef(id: string | null): GoalDef | undefined {
  return GOALS.find((g) => g.id === id);
}
