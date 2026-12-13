import type { ResourceKey } from '../types';

/** 규칙·밸런스 상수 — v5.3: 즉시 무역 협상 · 동맹 ⭐+1 · 반복 배신 누적 페널티 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  /** 라운드당 국가별 행동 횟수(1차·2차 순환) */
  passesPerRound: 2,
  /** 목표 점수 — 압도적 선두만 조기 종료, 대부분 10라운드까지 경쟁 */
  targetStars: 20,

  /**
   * 라운드 종료 국민 유지비 —
   * 1~5R: 🌾 식량 2 / 6~10R: 🌾 식량 2 + 💰 자금 2.
   * 하나라도 부족하면 부족 자원은 0으로 차감되고 이번 라운드 ⭐−1 (부족 항목이 2개여도 −1).
   */
  upkeep: { food: 2, money: 0, lateFrom: 6, lateMoney: 2, fail: -1 },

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

  /**
   * 동맹 — 동시에 1개국, 배신·해제 전까지 영구.
   * 체결 즉시 상대 특화를 받고, 다음 라운드부터 매 라운드 상대 특화를 받는다.
   * 자금(미국·중국) 특화만 3, 나머지 특화(식량·에너지·기술)는 1 — 시장 매도 기준으로
   * 자금 1개는 가치가 낮고 식량·에너지·기술은 높기 때문이다.
   */
  alliance: {
    /** 식량·에너지·기술 특화 동맹의 체결 즉시·매 라운드 보너스 */
    productionBonus: 1,
    /** 자금 특화(미국·중국) 동맹의 체결 즉시·매 라운드 보너스 */
    moneyBonus: 3,
    /** 게임 첫 동맹 체결 양국 ⭐+1 (게임당 1회) */
    firstStar: 1,
    /** 배신 직후 두 나라 재동맹 금지 라운드 수 */
    noAllyRounds: 2,
  },

  /**
   * 배신 — 게임 중 횟수 제한 없음(마지막 라운드만 불가), 대상 특화 자원을 상한까지 탈취.
   * 상한은 시장 매도가 기준으로 가치를 맞춘다: 자금 8 · 식량 4 · 에너지 4 · 기술 3.
   * 1번째는 별 감점 없음, 2번째부터 배신마다 국제 신뢰도 ⭐−1.
   */
  betray: {
    plunder: { money: 8, food: 4, energy: 4, tech: 3 } as Record<ResourceKey, number>,
    hostileScore: -6,
    /** 2번째 배신부터 적용되는 별 페널티 */
    penalty: -1,
  },

  /** 보복 — 피해국이 자기 차례 1턴을 써서 단행, 배신국 특화 생산 −2(다음 라운드) + 2라운드 전 세계 동맹 금지 */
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

/** 동맹 보상 — 상대 특화가 자금이면 3, 식량·에너지·기술이면 1 (체결 즉시·매 라운드 공통) */
export function allianceBonusFor(specialty: ResourceKey): number {
  return specialty === 'money' ? RULES.alliance.moneyBonus : RULES.alliance.productionBonus;
}

/** 배신 탈취 상한 — 자금 8 · 식량 4 · 에너지 4 · 기술 3 */
export function betrayCapFor(specialty: ResourceKey): number {
  return RULES.betray.plunder[specialty];
}

export interface UpkeepCost {
  food: number;
  money: number;
}

/** 라운드별 유지비 — 1~5R 식량 2, 6~10R 식량 2 + 자금 2 */
export function upkeepForRound(round: number): UpkeepCost {
  const late = round >= RULES.upkeep.lateFrom;
  return { food: RULES.upkeep.food, money: late ? RULES.upkeep.lateMoney : 0 };
}
