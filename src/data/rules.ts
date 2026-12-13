/**
 * 규칙·밸런스 상수 — 별(⭐) 점수 5갈래 · 3AP · 유지비 · 국제 특별 계약.
 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  apPerTurn: 3,

  /** 행동별 AP 소모 (무역 제안·역제안은 0AP, 성사 시 최초 제안국만 1AP) */
  apCost: {
    industry: 1,
    research: 1,
    market: 1,
    tradePropose: 0,
    tradeFinalize: 1,
    alliancePropose: 1,
    tariff: 1,
    blockade: 2,
    aid: 1,
    bid: 1,
  },

  /** 별 획득 — 이 다섯 갈래가 전부 */
  stars: {
    upkeepOk: 1,
    upkeepFail: -1,
    industry: 2,
    research: 2,
    goal: 5,
  },

  /** 라운드 종료 정산: 필수 유지비 */
  upkeep: {
    foodBase: 2,
    energyBase: 1,
    techBase: 1,
    /** 산업 레벨이 이 값 이상이면 식량·에너지 유지비가 1씩 늘어난다 */
    industryStepAt: 3,
  },

  /** 산업 투자: 비용 = base + level * step, 1회당 ⭐+2 */
  industry: { moneyBase: 4, moneyStep: 2, tech: 1, max: 5 },
  /** 기술 연구: 비용 = base + level * step, 1회당 ⭐+2 */
  research: { moneyBase: 3, moneyStep: 1, tech: 1, max: 5 },

  /** 시장 기준가(1단위당) — 마크업이 커서 최후의 안전망 */
  basePrice: { money: 1, food: 1.5, energy: 2.2, tech: 3 } as const,
  marketBuy: 1.5,
  marketSell: 0.7,
  /** 자원별 시장 마크업 — 기술은 사기 매우 비싸고, 나라끼리 협상이 훨씬 이득 */
  marketBuyBy: { money: 1, food: 1.5, energy: 1.5, tech: 2.6 } as Record<string, number>,
  marketSellBy: { money: 1, food: 0.7, energy: 0.7, tech: 0.85 } as Record<string, number>,

  /** 무역 성사 시 양쪽이 받는 소액 자금 (항로 개설 보너스) */
  tradeBonus: 1,
  /** 무역 항로가 열린 두 나라가 매 라운드 받는 수익 */
  routeIncome: 1,

  /** 동맹: 3라운드 지속, 동시에 1개국만 */
  allianceRounds: 3,
  /** 동맹 배신 — 게임당 1회 */
  betray: {
    trust: -30,
    pairTrust: -45,
    stability: -8,
    lootRate: 0.25,
    maxPerGame: 1,
  },

  /** 관세: 대상 항로 수익 감소, 부과국 자금 수익, 신뢰도 하락 */
  tariff: { trust: -6, myMoney: 2, theirLoss: 1, max: 2, stability: -5 },

  /** 해상 봉쇄: 자금·기술 소모, 이번+다음 라운드 무역 차단, 게임당 2회 */
  blockade: { money: 6, tech: 2, trust: -12, stability: -8, maxPerGame: 2, rounds: 2 },

  /** 신뢰도 기본/최대 */
  trustStart: 50,
  trustMax: 100,
  pairTrustStart: 50,

  /** 지원 난이도(어린이·초보자) — 자원 +1 과다 지급 대신 식량만 보조 */
  support: {
    startMoney: 1.3,
    costRate: 0.8,
    food: 1,
  },

  /** 세계 안정도 */
  stability: {
    start: 62,
    tariff: -5,
    blockade: -8,
    alliance: 5,
    trade: 1,
    aidCrisis: 8,
    aidNormal: 2,
    summitFree: 8,
    summitProtect: -5,
    boomAt: 80,
    bustAt: 35,
    boomRoute: 1.15,
    bustProduce: 0.8,
    boomMoney: 1,
    emergencyAt: 15,
    emergencyApprove: 2,
    emergencyShare: 4,
    emergencyRestore: 18,
  },

  /** 5라운드 세계 정상회담 */
  summitRound: 5,
  summit: {
    freeTitle: '자유무역',
    protectTitle: '보호무역',
    freeRouteBonus: 1,
    protectTariffBonus: 0.5,
  },

  /** 위기 원조 */
  aid: { trustCrisis: 12, trustNormal: 3, targetTrustCrisis: 6, targetTrustNormal: 1 },

  /** 국제 특별 계약 */
  contract: {
    /** 같은 라운드 입찰 수량 수정은 0AP */
    reviseFree: true,
    /** 동률이면 현재 순위가 낮은(별이 적은) 나라 우선 */
    tieLowerRankWins: true,
  },
} as const;

/** 라운드별 계약 보상 별 */
export function contractReward(round: number): number {
  if (round <= 3) return 3;
  if (round <= 8) return 4;
  return 5;
}

export const RESOURCE_LABEL: Record<string, { icon: string; name: string }> = {
  money: { icon: '💰', name: '자금' },
  food: { icon: '🌾', name: '식량' },
  energy: { icon: '⚡', name: '에너지' },
  tech: { icon: '🔬', name: '기술' },
};

export const STAR = '⭐';
export const TRUST_ICON = '🤝';
