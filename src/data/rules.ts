import type { ResourceKey } from '../types';

/** 규칙·밸런스 상수 — v5: 4대 행동 · 결정 중심 턴 · 별 20 승리 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  /** 라운드당 국가별 행동 횟수(1차·2차 순환) */
  passesPerRound: 2,
  /** 목표 점수 — 압도적 선두만 조기 종료, 대부분 10라운드까지 경쟁 */
  targetStars: 20,

  /** 라운드 종료 국민 유지비 — 식량만, 부족하면 부족량과 무관하게 ⭐−1 */
  upkeep: { food: 2, fail: -1 },

  /**
   * 국가 발전 Lv.1→5 — 계단식 난이도.
   * 즉시 별은 단계마다 다르고(Lv.5만 +3), 다음 라운드부터 특화 생산 +1.
   * 발전 별 합계 최대 9(Lv.2 +2 · Lv.3 +2 · Lv.4 +2 · Lv.5 +3).
   */
  dev: {
    max: 5,
    stars: {
      2: 2,
      3: 2,
      4: 2,
      5: 3,
    } as Record<number, number>,
    maxStars: 9,
    cost: {
      2: { money: 4, energy: 1, tech: 1 },
      3: { money: 6, energy: 2, tech: 2 },
      4: { money: 8, energy: 3, tech: 3 },
      5: { money: 15, energy: 5, tech: 5 },
    } as Record<number, { money: number; energy: number; tech: number }>,
  },

  /** 별 */
  stars: {
    /** 새로운 국가와 최초 실질 교역 — 양국 모두 */
    newPartner: 2,
    maxPartners: 3,
    contract: 3,
    upkeepFail: -1,
    /** 게임 종료 시 비밀 목표 달성 */
    goal: 3,
  },

  /** 3·6·9라운드 특별 계약 — 비공개 1회 입찰 */
  contract: {
    rounds: [3, 6, 9],
    minBid: { food: 4, energy: 4, tech: 4, money: 8 } as Record<ResourceKey, number>,
    reward: 3,
  },

  /**
   * 국제시장 고정가 — 정수.
   * 사기: 자금을 내고 산다 / 팔기: 자원을 주고 자금을 받는다.
   * 한 번의 시장 거래는 사기 또는 팔기 한쪽만(전체 1턴).
   * 사기는 여러 자원을 함께 살 수 있고, 자원별 라운드당 3개까지.
   */
  market: {
    buy: { food: 4, energy: 5, tech: 6 } as Record<Exclude<ResourceKey, 'money'>, number>,
    sell: { food: 2, energy: 3, tech: 4 } as Record<Exclude<ResourceKey, 'money'>, number>,
    limitPerRound: 3,
  },

  /** 동맹 — 동시에 1개국, 배신·해제 전까지 영구. 다음 라운드부터 상대 특화 +1 */
  alliance: {
    productionBonus: 1,
    /** 배신 직후 두 나라 재동맹 금지 라운드 수 */
    noAllyRounds: 2,
  },

  /** 배신 — 게임당 1회, 상대 특화 자원 최대 3개 탈취 */
  betray: {
    plunder: 3,
    hostileScore: -6,
  },

  /** 보복 — 피해국이 자기 차례 1턴을 써서 단행, 배신국 특화 생산 −2(다음 라운드) */
  retaliation: { prodPenalty: 2 },

  /**
   * 경제력 — 시장 매도가 기준 자원 환산 가치.
   * 종료 시 합계 1위 ⭐+1, 최종 별 동점이면 경제력이 높은 나라가 단독 우승.
   */
  economy: {
    value: { money: 1, food: 2, energy: 3, tech: 4 } as Record<ResourceKey, number>,
    bonus: 1,
  },

  /** 지원 모드(어린이·초보) */
  support: { startMoney: 1.3, food: 1, devCost: 0.8 },

  /** 무역 한 거래 최대 역제안 */
  maxCounterChain: 1,

  /** 세계 이벤트는 입찰 라운드와 겹치지 않는 2·5·8라운드에만 */
  eventRounds: [2, 5, 8],
} as const;

export const RESOURCE_LABEL: Record<ResourceKey, { icon: string; name: string }> = {
  money: { icon: '💰', name: '자금' },
  food: { icon: '🌾', name: '식량' },
  energy: { icon: '⚡', name: '에너지' },
  tech: { icon: '🔬', name: '기술' },
};

export const RES_ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];
export const TRADEABLE: ResourceKey[] = ['food', 'energy', 'tech'];
export const STAR = '⭐';

/** 특별 계약이 열리는 다음 라운드 (없으면 null) */
export function nextBidRound(round: number): number | null {
  const found = RULES.contract.rounds.find((r) => r >= round);
  return found ?? null;
}

export function isBidRound(round: number): boolean {
  return RULES.contract.rounds.some((r) => r === round);
}

export function isEventRound(round: number): boolean {
  return RULES.eventRounds.some((r) => r === round);
}

/** 발전 단계별 즉시 별 — 도달 단계(Lv.2~5) 기준 */
export function devStarReward(level: number): number {
  return RULES.dev.stars[level] ?? 2;
}
