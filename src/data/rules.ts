import type { Difficulty, ResourceKey } from '../types';

/** 자원별 유지비 — v6.4는 4자원 모두 라운드마다 조금씩 오른다 */
export interface UpkeepCost {
  money: number;
  food: number;
  energy: number;
  tech: number;
}

/**
 * v6.4 점진적 유지비 — 라운드가 갈수록 자금·기술·에너지까지 요구한다.
 * (후보 기준: R1 4 · R2 4 · R3 5 · R4 6 · R5 10 · R6 13 · R7 15 · R8 16 · R9 24 · R10 33 가치)
 * v7.3: R10을 ⚡4·🔬4(가치 27 → 33)로 올려 후반 에너지·기술 잉여를 줄인다.
 */
export const PROGRESSIVE_UPKEEP: UpkeepCost[] = [
  { money: 0, food: 2, energy: 0, tech: 0 }, // R1  가치 4
  { money: 0, food: 2, energy: 0, tech: 0 }, // R2  가치 4
  { money: 1, food: 2, energy: 0, tech: 0 }, // R3  가치 5
  { money: 2, food: 2, energy: 0, tech: 0 }, // R4  가치 6
  { money: 2, food: 2, energy: 0, tech: 1 }, // R5  가치 10
  { money: 2, food: 2, energy: 1, tech: 1 }, // R6  가치 13
  { money: 2, food: 3, energy: 1, tech: 1 }, // R7  가치 15
  { money: 3, food: 3, energy: 1, tech: 1 }, // R8  가치 16
  { money: 3, food: 3, energy: 2, tech: 3 }, // R9  가치 24
  { money: 3, food: 3, energy: 4, tech: 4 }, // R10 가치 33 (v7.3: ⚡4·🔬4 — 후반 잉여 감소)
];

/** v6.3 기존 유지비 — 1~5R 🌾2 · 6~10R 🌾3 + 💰3 (A/B/C/D 비교의 '기존') */
export const LEGACY_UPKEEP: UpkeepCost[] = [
  { money: 0, food: 2, energy: 0, tech: 0 },
  { money: 0, food: 2, energy: 0, tech: 0 },
  { money: 0, food: 2, energy: 0, tech: 0 },
  { money: 0, food: 2, energy: 0, tech: 0 },
  { money: 0, food: 2, energy: 0, tech: 0 },
  { money: 3, food: 3, energy: 0, tech: 0 },
  { money: 3, food: 3, energy: 0, tech: 0 },
  { money: 3, food: 3, energy: 0, tech: 0 },
  { money: 3, food: 3, energy: 0, tech: 0 },
  { money: 3, food: 3, energy: 0, tech: 0 },
];

/** 확정 밸런스 값 — v6.5·v7.0·v7.1 시뮬레이션으로 정한 값만 남긴다 */
export const BALANCE = {
  upkeep: 'progressive' as 'progressive' | 'legacy',
  /** 두 번째 동맹에도 매 라운드 생산 보상을 줄지 */
  secondAlliancePerRound: true,
  auVariant: 'C' as 'A' | 'B' | 'C',
  aiV70: true,
  aidComposite: true,
  contractKingBonus: 3,
  /** AI 개선 뒤 브라질이 밴드(20~30%)를 넘어 시작 자금만 7→4로 낮추는 최소 보정 */
  brStartFood: 6,
  brStartMoney: 4,
  brProduceFood: 5,
};

/** 규칙·밸런스 상수 — v6.4: 점진적 유지비 · 동맹 2개국 생산 보상 · 8종 비밀 목표 */
export const RULES = {
  maxRounds: 10,
  matchSize: 4,
  /** 라운드당 국가별 행동 횟수(1차·2차 순환) */
  passesPerRound: 2,

  /**
   * 라운드 종료 국민 유지비 — v6.4 점진적 표(자금·식량·기술·에너지).
   * v11.3: 부족한 자원은 0으로 차감되고, 부족 자원이 1~2종이면 ⭐−1 · 3종 이상이면 ⭐−2
   *        (전체 난이도 공통 — `upkeepFailStar()`).
   */
  upkeep: {
    fail: -1,
    table: PROGRESSIVE_UPKEEP,
    legacy: LEGACY_UPKEEP,
  },

  /**
   * 국가 발전 Lv.1→5 — 계단식 난이도.
   * v6.3: Lv.2를 💰5 ⚡2 🔬2로 올려 시작 자원만으로는 1턴 발전이 불가능하다.
   * v7.1: 즉시 별을 1/1/2/2로 낮춰 발전 별 합계를 ⭐9 → ⭐6으로 줄였다
   * (공개상 3종·임무와 균형을 맞추기 위한 하향). 다음 라운드부터 특화 생산 +1은 그대로.
   */
  dev: {
    max: 5,
    stars: {
      2: 1,
      3: 1,
      4: 2,
      5: 2,
    } as Record<number, number>,
    maxStars: 6,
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
    /** 유지비 부족 1~2종 감점 (v11.3: 3종 이상은 −2 — `upkeepFailStar`) */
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
   * v7.1: 통일 가치표(💰1 🌾2 ⚡3 🔬3)로 매도가·원조 가치·경제력 환산을 맞췄고,
   *        매수·매도 한도를 🌾4 ⚡3 🔬3으로 통일했다(한 턴 시장 효율 💰9 상한).
   * v10.1: 한 번의 시장 거래(1턴)에는 식량·에너지·기술 중 딱 1가지 자원만 사거나 판다.
   */
  market: {
    buy: { food: 4, energy: 5, tech: 5 } as Record<Exclude<ResourceKey, 'money'>, number>,
    sell: { food: 2, energy: 3, tech: 3 } as Record<Exclude<ResourceKey, 'money'>, number>,
    /** 자원별 라운드당 매수 한도 */
    limit: { food: 4, energy: 3, tech: 3 } as Record<Exclude<ResourceKey, 'money'>, number>,
    /** 자원별 라운드당 매도 한도 — v7.1부터 매수와 같은 한도를 둔다 */
    sellLimit: { food: 4, energy: 3, tech: 3 } as Record<Exclude<ResourceKey, 'money'>, number>,
  },

  /**
   * 동맹 — 최대 2개국, 배신·해제 전까지 영구.
   * 체결 즉시·매 라운드 모두 상대 특화 자원(자금 3, 나머지 1)을 받는다.
   * v8.0: 1번째·2번째 동맹의 즉시 보상을 같게 통일 — '두 번째 동맹이 손해'라는 인식을 없앴다.
   * 체결 즉시 보상은 국가 쌍별 최초 1회만 — 해제·재체결로 중복 획득할 수 없다.
   */
  alliance: {
    max: 2,
    /** 식량·에너지·기술 특화 동맹의 체결 즉시·매 라운드 보너스 */
    productionBonus: 1,
    /** 자금 특화(미국·중국) 동맹의 체결 즉시·매 라운드 보너스 */
    moneyBonus: 3,
    /** 두 번째 동맹 — v8.0부터 첫 동맹과 같은 값(자금 3 / 나머지 1) */
    secondImmediate: { money: 3, other: 1 },
    /** 두 번째 동맹의 매 라운드 생산 보너스 — 기본값(1)이고 BALANCE로 A/B 비교한다 */
    secondPerRound: 1,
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
   *  · v7.3: **동맹국끼리만** 주고받을 수 있고(allyOnly), 같은 나라와는 **3라운드 뒤** 재원조
   *    (cooldownRounds, `state.round - 마지막 원조 라운드 >= 3` — R2 성사 → R5부터)
   *  · 제안 1턴 · 응답 턴 무료
   *  · v8.0: "1개 주고 별 복사"를 막는 기준은 **환산 가치 7 이상** 하나만 둔다(총수량 조건 폐지)
   */
  aid: {
    /** 시장 매도가 기준 합계 최소 가치 — v7.1 통일 가치표(💰1 🌾2 ⚡3 🔬3)에서 🔬3 = 9점 */
    minValue: 7,
    /** (v8.0 폐지) 예전 최소 수량 — 환산 가치 기준만 쓴다 */
    minQty: 1,
    /** 원조 제공 성공 최대 횟수 (최대 ⭐+2) */
    maxGive: 2,
    /** 원조 요청 성공 최대 횟수 */
    maxTake: 2,
    /** 원조 성사 시 제공자 ⭐ */
    star: 1,
    /** v7.3 — 원조는 동맹국끼리만 (미동맹국·배신 쿨타임 중인 나라와는 불가) */
    allyOnly: true,
    /** v7.3 — 같은 나라와 재원조까지 필요한 경과 라운드 (0이면 게임당 1회) */
    cooldownRounds: 3,
  },

  /**
   * 경제력 — 시장 매도가 기준 자원 환산 가치.
   * 종료 시 합계 1위 ⭐+1, 최종 별 동점이면 경제력이 높은 나라가 단독 우승.
   */
  economy: {
    /** v7.1 통일 가치표 — 매도가·원조 가치·경제력 환산이 모두 같다(🔬4 → 3) */
    value: { money: 1, food: 2, energy: 3, tech: 3 } as Record<ResourceKey, number>,
    bonus: 1,
  },

  /** 지원 모드(어린이·초보) — v11.2 난이도 easy와 같은 값(하위 호환용으로 남긴다) */
  support: { startMoney: 1.3, food: 1, devCost: 0.8 },

  /** 무역 한 거래 최대 역제안 */
  maxCounterChain: 1,

  /** 세계 이벤트는 입찰 라운드와 겹치지 않는 2·5·8라운드에만 */
  eventRounds: [2, 5, 8],
} as const;

/**
 * v11.2 — 3단계 난이도 규칙(대칭 핸디캡).
 *  · startMoney  시작 자금 배율
 *  · startFood   초기 식량 가감(어려움 −1, 최소 1)
 *  · foodPerRound 매 라운드 생산 식량 가감(쉬움 +1)
 *  · devCost     발전 자금 비용 배율
 */
export interface DifficultyRule {
  startMoney: number;
  startFood: number;
  foodPerRound: number;
  devCost: number;
}

export const DIFFICULTY_RULES: Record<Difficulty, DifficultyRule> = {
  easy: { startMoney: 1.3, startFood: 0, foodPerRound: 1, devCost: 0.8 },
  normal: { startMoney: 1, startFood: 0, foodPerRound: 0, devCost: 1 },
  hard: { startMoney: 0.7, startFood: -1, foodPerRound: 0, devCost: 1.2 },
};

/** 화면 표기 — 쉬움 / 보통 / 어려움 */
export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '쉬움',
  normal: '보통',
  hard: '어려움',
};

/** 난이도 값 검증 — 모르는 값이면 null */
export function parseDifficulty(v: unknown): Difficulty | null {
  return v === 'easy' || v === 'normal' || v === 'hard' ? v : null;
}

/**
 * 예전 `support: boolean`과 새 `difficulty`를 하나로 합친다.
 * difficulty가 있으면 그것을 쓰고, 없으면 support ? 'easy' : 'normal' (v11.2 하위 호환).
 */
export function resolveDifficulty(difficulty: Difficulty | null | undefined, support?: boolean): Difficulty {
  return difficulty ?? (support ? 'easy' : 'normal');
}

/** 플레이어의 난이도 — difficulty가 없으면 support로 판정 */
export function difficultyOf(p: { difficulty?: Difficulty | null; support?: boolean }): Difficulty {
  return resolveDifficulty(p.difficulty, p.support);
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

/**
 * 자원 1개의 기준 가치 — v7.1 통일 가치표.
 * 같은 값을 시장 매도가 · 원조 최소 가치 · 경제력 환산 세 곳에서 함께 쓴다.
 */
export function resourceValueBase(k: ResourceKey): number {
  return RULES.economy.value[k];
}

/** 국제시장 매수 기준가 — v7.1 🔬5 (국가 능력은 game.ts에서 더한다) */
export function marketBuyBase(k: ResourceKey): number {
  if (k === 'money') return 1;
  return RULES.market.buy[k];
}

/** 발전 단계별 즉시 별 — v7.1 1/1/2/2 (합계 ⭐6) */
export function devStarReward(level: number): number {
  return RULES.dev.stars[level] ?? RULES.dev.stars[2];
}

/** 공개 경쟁상 별 — v7.1부터 경제·무역·원조 3종 모두 단독·동률 ⭐+1 */
export const AWARD_STAR = 1;

/**
 * 동맹 보상 — 첫 동맹(slot 0)은 자금 특화 3 / 나머지 1 (체결 즉시·매 라운드 공통).
 * 두 번째 동맹(slot 1)은 BALANCE.secondAlliancePerRound가 켜져 있으면 같은 값(자금 3/나머지 1),
 * 꺼져 있으면 0. A/B/C/D 시뮬레이션으로 최종값을 정한다.
 */
export function allianceBonusFor(specialty: ResourceKey, slot = 0): number {
  if (slot > 0 && !BALANCE.secondAlliancePerRound) return 0;
  return specialty === 'money' ? RULES.alliance.moneyBonus : RULES.alliance.productionBonus;
}

/** 동맹 체결 즉시 지급 — v8.0은 1번째/2번째가 같다(자금 3 / 나머지 1) */
export function allianceSignBonus(specialty: ResourceKey, slot = 0): number {
  if (slot > 0) return specialty === 'money' ? RULES.alliance.secondImmediate.money : RULES.alliance.secondImmediate.other;
  return allianceBonusFor(specialty, 0);
}

/** 배신 탈취 상한 — 자금 8 · 식량 4 · 에너지 4 · 기술 3 */
export function betrayCapFor(specialty: ResourceKey): number {
  return RULES.betray.plunder[specialty];
}

/** 자원별 라운드당 시장 매수 한도 — 🌾4 ⚡3 🔬3 */
export function marketLimitFor(k: ResourceKey): number {
  if (k === 'money') return 0;
  return RULES.market.limit[k];
}

/** 자원별 라운드당 시장 매도 한도 — v7.1부터 매수와 같은 🌾4 ⚡3 🔬3 */
export function marketSellLimitFor(k: ResourceKey): number {
  if (k === 'money') return 0;
  return RULES.market.sellLimit[k];
}

/** 남은 매도 가능 수량 — 이번 라운드 이미 판 수량을 뺀다 */
export function sellLeftFor(sold: Partial<Record<ResourceKey, number>> | undefined, k: ResourceKey): number {
  return Math.max(0, marketSellLimitFor(k) - (sold?.[k] ?? 0));
}

/**
 * v11.3 — 유지비 부족 별 감점: 부족 자원 1~2종이면 ⭐−1, 3종 이상이면 ⭐−2.
 * 모든 난이도(easy·normal·hard) 공통이다.
 */
export function upkeepFailStar(shortCount: number): number {
  return shortCount >= 3 ? -2 : RULES.stars.upkeepFail;
}

/** 라운드별 유지비 — BALANCE.upkeep에 따라 점진적(v6.4) 또는 기존(v6.3) 표를 쓴다 */
export function upkeepForRound(round: number): UpkeepCost {
  const table = BALANCE.upkeep === 'legacy' ? RULES.upkeep.legacy : RULES.upkeep.table;
  const idx = Math.min(table.length, Math.max(1, Math.round(round) || 1)) - 1;
  return { ...table[idx] };
}

/** 다음 라운드 유지비 — 마지막 라운드면 null (자원 상세·상승 예고용) */
export function upkeepNextRound(round: number, maxRounds: number = RULES.maxRounds): UpkeepCost | null {
  if (round >= maxRounds) return null;
  return upkeepForRound(round + 1);
}

/** 유지비의 시장 매도가 기준 가치 (💰1 🌾2 ⚡3 🔬3) */
export function upkeepValue(cost: UpkeepCost): number {
  return cost.money + cost.food * resourceValueBase('food') + cost.energy * resourceValueBase('energy') + cost.tech * resourceValueBase('tech');
}

/** 🎁 원조 묶음의 기준 가치 (v7.1 통일 가치표면 매도가와 같다) */
export function aidWorth(bundle: Partial<Record<ResourceKey, number>>): number {
  let sum = 0;
  for (const k of RES_ORDER) sum += (bundle[k] ?? 0) * resourceValueBase(k);
  return sum;
}

/** 원조 최소 기준(환산 가치 7 이상)을 넘는가 — v8.0은 총수량 조건을 없앴다 */
export function aidEligible(bundle: Partial<Record<ResourceKey, number>>): boolean {
  return aidWorth(bundle) >= RULES.aid.minValue;
}

/** 원조 묶음의 추천 기본값 — 기준을 넘는 가장 작은 구성(급한 자원부터) */
export function suggestedAidBundle(order: ResourceKey[], give: boolean): Partial<Record<ResourceKey, number>> {
  const out: Partial<Record<ResourceKey, number>> = {};
  for (const k of order) {
    const unit = resourceValueBase(k);
    const qty = Math.max(1, Math.ceil(RULES.aid.minValue / Math.max(1, unit)));
    out[k] = qty;
    if (aidWorth(out) >= RULES.aid.minValue) break;
  }
  void give;
  return out;
}
