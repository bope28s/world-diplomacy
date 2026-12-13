import type { ResourceKey } from '../types';

/** 규칙·밸런스 상수 — v4: 1턴 1행동 · 교차 턴 · 별 20 승리 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  /** 라운드당 국가별 행동 횟수(1차·2차 순환) */
  passesPerRound: 2,
  /** 목표 점수 */
  targetStars: 20,

  /** 라운드 종료 국민 유지비 — 식량만 */
  upkeep: { food: 3 },

  /** 국가 발전 */
  dev: {
    max: 5,
    stars: 2,
    /** 목표 레벨별 비용 (Lv.1→2 … Lv.4→5) */
    cost: {
      2: { money: 5, energy: 2, tech: 2 },
      3: { money: 8, energy: 3, tech: 3 },
      4: { money: 11, energy: 4, tech: 4 },
      5: { money: 14, energy: 5, tech: 5 },
    } as Record<number, { money: number; energy: number; tech: number }>,
  },

  /** 별 */
  stars: { dev: 2, goal: 3, upkeepFail: -1 },

  /** 국제 특별 계약 — 라운드마다 1건 */
  contract: {
    minBid: { food: 4, energy: 4, tech: 4, money: 8 } as Record<ResourceKey, number>,
    rewardEarly: 3,
    rewardMid: 4,
    rewardLate: 5,
    midFrom: 4,
    lateFrom: 9,
  },

  /**
   * 국제시장 고정가 — 정수.
   * 사기: 자금을 내고 산다 / 팔기: 자원을 주고 자금을 받는다.
   */
  market: {
    buy: { food: 7, energy: 8, tech: 10 } as Record<Exclude<ResourceKey, 'money'>, number>,
    sell: { food: 2, energy: 3, tech: 4 } as Record<Exclude<ResourceKey, 'money'>, number>,
    /** 라운드당 자원별 매수 한도 — 시장은 무역의 안전망 */
    limitPerRound: 1,
  },

  /** 무역 제재 */
  sanction: {
    maxPerGame: 2,
    /** 제재국↔대상국 직접 거래 금지, 대상국 시장 매수 +50% */
    marketRate: 1.25,
    /** 대상국이 동맹을 맺고 있으면 페널티 완화 */
    allyMarketRate: 1.15,
    rounds: 2,
  },

  /** 무역 성사 보너스 — 양국 자금(무역은 상호 이익). 거래 규모만큼 최대 3 */
  tradeBonus: 2,
  tradeBonusCap: 0,

  /** 동맹 — 동시에 1개국, 3라운드 */
  alliance: { rounds: 3 },

  /** 배신 — 일방 파기 */
  betray: { hostileScore: -6 },

  /** 지원 모드(어린이·초보) */
  support: { startMoney: 1.3, food: 1, devCost: 0.8 },

  /** 무역 한 거래 최대 역제안 */
  maxCounterChain: 2,
} as const;

export function contractReward(round: number): number {
  if (round >= RULES.contract.lateFrom) return RULES.contract.rewardLate;
  if (round >= RULES.contract.midFrom) return RULES.contract.rewardMid;
  return RULES.contract.rewardEarly;
}

export const RESOURCE_LABEL: Record<ResourceKey, { icon: string; name: string }> = {
  money: { icon: '💰', name: '자금' },
  food: { icon: '🌾', name: '식량' },
  energy: { icon: '⚡', name: '에너지' },
  tech: { icon: '🔬', name: '기술' },
};

export const RES_ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];
export const TRADEABLE: ResourceKey[] = ['food', 'energy', 'tech'];
export const STAR = '⭐';
