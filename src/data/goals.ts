import type { CountryId, Player, ResourceKey } from '../types';
import { COUNTRIES } from './countries';

/** 특화 자원 — 산업왕 판정용 */
const SPECIALTY_OF: Record<CountryId, ResourceKey> = {
  KR: COUNTRIES.KR.specialty,
  US: COUNTRIES.US.specialty,
  CN: COUNTRIES.CN.specialty,
  DE: COUNTRIES.DE.specialty,
  BR: COUNTRIES.BR.specialty,
  SA: COUNTRIES.SA.specialty,
  ZA: COUNTRIES.ZA.specialty,
  AU: COUNTRIES.AU.specialty,
};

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
 * 비밀 목표 — 시작 시 2개 중 1개 선택, 게임 종료 시 달성하면 보상 별(def.bonus ⭐+2~3).
 * v6.3: 달성률 편차를 고르게 맞췄다.
 *  · 산업왕 — Lv.5만으로는 너무 쉬워 'Lv.5 + 특화 자원 8개 이상'으로 상향
 *  · 무역왕 — 5 → 6건, 계약왕 — 3 → 2회 수주(거의 불가능했던 목표)
 *  · 기술·에너지 강국 — 시작 자원이 줄어 기준을 10 → 8로 낮춤
 */
export const GOALS: GoalDef[] = [
  {
    id: 'economy',
    label: '경제 대국',
    hint: '게임 종료 시 자금 20 이상 보유',
    bonus: 3,
    exclude: ['US', 'CN'],
    done: (p) => p.res.money >= 20,
  },
  {
    id: 'tradeKing',
    label: '무역왕',
    hint: '다른 나라와 무역 6건 성사',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.trades >= 6,
  },
  {
    id: 'devKing',
    label: '산업왕',
    hint: '국가 발전 Lv.5 + 특화 자원 8개 이상 보유',
    bonus: 3,
    exclude: ['CN', 'DE'],
    done: (p) => p.dev >= 5 && p.res[SPECIALTY_OF[p.country]] >= 8,
  },
  {
    id: 'contractKing',
    label: '계약왕',
    hint: '국제 특별 계약 2회 수주',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.contracts >= 2,
  },
  {
    id: 'allianceKing',
    label: '외교왕',
    hint: '서로 다른 2개국과 동맹 체결',
    bonus: 2,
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
    hint: '게임 종료 시 기술 8 이상 보유',
    bonus: 3,
    exclude: ['KR', 'DE'],
    done: (p) => p.res.tech >= 8,
  },
  {
    id: 'energyPower',
    label: '에너지 강국',
    hint: '게임 종료 시 에너지 8 이상 보유',
    bonus: 2,
    exclude: ['SA', 'ZA'],
    done: (p) => p.res.energy >= 8,
  },
];

export function goalDef(id: string | null): GoalDef | undefined {
  return GOALS.find((g) => g.id === id);
}
