import type { ResourceKey } from '../types';

/** 규칙·밸런스 상수 — v6.3: 10라운드 완주 · 동맹 2개국 · 🎁 원조 · 시장 한도 가치별 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  /** 라운드당 국가별 행동 횟수(1차·2차 순환) */
  passesPerRound: 2,

  /**
   * 라운드 종료 국민 유지비 —
   * 1~5R: 🌾 식량 2 / 6~10R: 🌾 식량 3 + 💰 자금 3.
   * v6.3: 후반 자원 인플레를 눌러 잔여 자원이 쌓이지 않게 6R부터 식량·자금을 함께 3으로 올렸다.
   * 하나라도 부족하면 부족 자원은 0으로 차감되고 이번 라운드 ⭐−1 (부족 항목이 2개여도 −1).
   */
  upkeep: { food: 2, lateFood: 3, money: 0, lateFrom: 6, lateMoney: 3, fail: -1 },

  /**
   * 국가 발전 Lv.1→5 — 계단식 난이도.
   * v6.3: Lv.2를 💰5 ⚡2 🔬2로 올려 시작 자원만으로는 1턴 발전이 불가능하다.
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
      2: { money: 5, energy: 2, tech: 2 },
      3: { money: 8, energy: 3, tech: 3 },
      4: { money: 11, energy: 4, tech: 4 },
      5: { money: 16, energy: 6, tech: 5 },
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
   * v6.3 라운드 한도는 자원 가치에 맞춰 🌾4 ⚡3 🔬2 — 한 턴 시장 효율을 💰8~9 선으로 맞춘다.
   */
  market: {
    buy: { food: 4, energy: 5, tech: 6 } as Record<Exclude<ResourceKey, 'money'>, number>,
    sell: { food: 2, energy: 3, tech: 4 } as Record<Exclude<ResourceKey, 'money'>, number>,
    /** 자원별 라운드당 매수 한도 — 판매는 한도 없음 */
    limit: { food: 4, energy: 3, tech: 2 } as Record<Exclude<ResourceKey, 'money'>, number>,
  },

  /**
   * 동맹 — v6.3 최대 2개국, 배신·해제 전까지 영구.
   * 첫 동맹: 체결 즉시·매 라운드 상대 특화(자금 3, 나머지 1) — 기존과 같다.
   * 두 번째 동맹: 체결 즉시만 절반(자금 2, 나머지 1)이고 매 라운드 생산 보너스는 없다.
   * (자원 인플레·3:1 왕따 구도 억제)
   */
  alliance: {
    max: 2,
    /** 식량·에너지·기술 특화 첫 동맹의 체결 즉시·매 라운드 보너스 */
    productionBonus: 1,
    /** 자금 특화(미국·중국) 첫 동맹의 체결 즉시·매 라운드 보너스 */
    moneyBonus: 3,
    /** 두 번째 동맹 — 체결 즉시만 (자금 2 / 나머지 1) */
    secondImmediate: { money: 2, other: 1 },
    /** 두 번째 동맹의 매 라운드 생산 보너스 — 인플레 억제를 위해 0 */
    secondPerRound: 0,
    /** 게임 첫 동맹 체결 양국 ⭐+1 (게임당 1회) */
    firstStar: 1,
    /** 배신 직후 두 나라 재동맹 금지 라운드 수 */
    noAllyRounds: 2,
  },

  /**
   * 배신 — 동맹 중인 나라 하나를 골라 파기, 대상 특화 자원을 상한까지 탈취.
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
   * 🎁 원조 — 제4의 행동.
   *  · 원조 제안: 내 자원을 상대에게 주고 나는 ⭐+1 (제공 성공 최대 2회 → ⭐+2)
   *  · 원조 요청: 상대에게 자원을 요청, 수락하면 상대가 ⭐+1 (요청 성공 최대 2회)
   *  · 같은 두 나라 사이 원조는 방향 무관 게임당 1회, 제안 1턴 · 응답 턴 무료
   *  · "1개 주고 별 복사"를 막기 위해 시장 매도가 기준 최소 가치·수량을 둔다
   */
  aid: {
    /** 시장 매도가 기준 합계 최소 가치 (💰1 🌾2 ⚡3 🔬4) */
    minValue: 7,
    /** 최소 수량 — 자원 하나만 1개 주는 꼼수 방지 */
    minQty: 2,
    /** 원조 제공 성공 최대 횟수 (최대 ⭐+2) */
    maxGive: 2,
    /** 원조 요청 성공 최대 횟수 */
    maxTake: 2,
    /** 원조 성사 시 제공자 ⭐ */
    star: 1,
  },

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

/**
 * 동맹 보상 — 첫 동맹(slot 0)은 자금 특화 3 / 나머지 1 (체결 즉시·매 라운드 공통).
 * 두 번째 동맹(slot 1)은 체결 즉시만 절반이고 매 라운드 보너스는 0.
 */
export function allianceBonusFor(specialty: ResourceKey, slot = 0): number {
  if (slot > 0) return RULES.alliance.secondPerRound;
  return specialty === 'money' ? RULES.alliance.moneyBonus : RULES.alliance.productionBonus;
}

/** 동맹 체결 즉시 지급 — 두 번째 동맹은 자금 2 / 나머지 1 */
export function allianceSignBonus(specialty: ResourceKey, slot = 0): number {
  if (slot > 0) return specialty === 'money' ? RULES.alliance.secondImmediate.money : RULES.alliance.secondImmediate.other;
  return allianceBonusFor(specialty, 0);
}

/** 배신 탈취 상한 — 자금 8 · 식량 4 · 에너지 4 · 기술 3 */
export function betrayCapFor(specialty: ResourceKey): number {
  return RULES.betray.plunder[specialty];
}

/** 자원별 라운드당 시장 매수 한도 */
export function marketLimitFor(k: ResourceKey): number {
  if (k === 'money') return 0;
  return RULES.market.limit[k];
}

export interface UpkeepCost {
  food: number;
  money: number;
}

/** 라운드별 유지비 — 1~5R 식량 2, 6~10R 식량 2 + 자금 2 */
export function upkeepForRound(round: number): UpkeepCost {
  const late = round >= RULES.upkeep.lateFrom;
  return { food: late ? RULES.upkeep.lateFood : RULES.upkeep.food, money: late ? RULES.upkeep.lateMoney : 0 };
}

/** 🎁 원조 묶음의 시장 매도가 기준 가치 */
export function aidWorth(bundle: Partial<Record<ResourceKey, number>>): number {
  let sum = 0;
  for (const k of RES_ORDER) sum += (bundle[k] ?? 0) * RULES.economy.value[k];
  return sum;
}

/** 원조 최소 기준(가치 7 이상 + 수량 2개 이상)을 넘는가 */
export function aidEligible(bundle: Partial<Record<ResourceKey, number>>): boolean {
  const qty = RES_ORDER.reduce((s, k) => s + (bundle[k] ?? 0), 0);
  return qty >= RULES.aid.minQty && aidWorth(bundle) >= RULES.aid.minValue;
}

/** 원조 묶음의 추천 기본값 — 기준을 넘는 가장 작은 구성(급한 자원부터) */
export function suggestedAidBundle(order: ResourceKey[], give: boolean): Partial<Record<ResourceKey, number>> {
  const out: Partial<Record<ResourceKey, number>> = {};
  for (const k of order) {
    const unit = RULES.economy.value[k];
    const qty = Math.max(2, Math.ceil(RULES.aid.minValue / Math.max(1, unit)));
    out[k] = qty;
    if (aidWorth(out) >= RULES.aid.minValue && (out[k] ?? 0) >= 2) break;
  }
  void give;
  return out;
}
