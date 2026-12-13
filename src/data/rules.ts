/**
 * 규칙·밸런스 상수 — 최종 확정 전 잠정값.
 * 사용자가 확정하는 규칙(관세/봉쇄/전쟁 여부)에 맞춰 이 파일만 고치면 된다.
 */
export const RULES = {
  maxRounds: 10,
  apPerTurn: 2,

  /** 라운드마다 모든 나라가 받는 기본 생산(국가 생산량에 더해짐) */
  baseProduction: 1,

  /** 1인당 식량 유지비(라운드 시작) */
  foodUpkeep: 2,

  /** 산업 투자: 비용 = base + level * step */
  industry: { moneyBase: 4, moneyStep: 2, tech: 1, max: 5 },
  /** 기술 연구: 비용 = base + level * step */
  research: { moneyBase: 3, moneyStep: 1, energy: 1, max: 5 },

  /** 시장 기준가(1단위당) */
  basePrice: { money: 1, food: 1.6, energy: 2.2, tech: 3 } as const,
  /** 살 때는 시세 × buy, 팔 때는 시세 × sell */
  marketBuy: 1.15,
  marketSell: 0.85,

  /** 무역 제안: 성사 시 양쪽이 받는 기본 보너스 자금 */
  tradeBonus: 2,

  /** 동맹: 3라운드 지속, 라운드마다 번영도 보너스 */
  allianceRounds: 3,
  allianceProsperity: 3,
  /** 동맹 파기(배신) 시 신뢰도 하락 */
  betrayTrust: -25,

  /** 관세: 대상 무역 수익 감소, 내 보호무역 수익, 신뢰도 하락 */
  tariff: { trust: -8, myMoney: 2, theirLoss: 2, max: 2 },

  /** 해상 봉쇄: 자금·기술 소모, 1라운드 무역 차단 */
  blockade: { money: 6, tech: 2, trust: -12, allyDefense: 0.5 },

  /** 무역 항로가 열린 두 나라가 매 라운드 받는 수익 */
  routeIncome: 2,

  /** 신뢰도 기본/최대 */
  trustStart: 50,
  trustMax: 100,

  /** 번영도: 라운드 말 정산 */
  prosperity: {
    industry: 2,
    research: 2,
    trustPer: 0.15,
    alliance: 3,
    moneyPer: 0.12,
    foodPer: 0.2,
    energyPer: 0.2,
    techPer: 0.4,
  },
} as const;

export const RESOURCE_LABEL: Record<string, { icon: string; name: string }> = {
  money: { icon: '💰', name: '자금' },
  food: { icon: '🌾', name: '식량' },
  energy: { icon: '⚡', name: '에너지' },
  tech: { icon: '🔬', name: '기술' },
};

export const TRUST_ICON = '🤝';
export const PROSPERITY_ICON = '🏆';
