import type { CountryId, Player, ResourceKey } from '../types';
import { BALANCE } from './rules';
import { COUNTRIES } from './countries';

/** v8.0 `균형 발전국` 기준 — 종료 시 4종 자원 각 2개 이상 (엔진·화면 문구 공용) */
export const BALANCE_DEV_NEED = 2;

/** 특화 자원 — 6.4 산업왕 판정용(v7.0은 특화 조건을 없앴다) */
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
  | 'aidKing'
  | 'balance'
  /** v7.1 4종 선택형 비밀임무 */
  | 'multilateral'
  | 'balanceDev'
  | 'industryPower';

/** 목표 진행 판정에 필요한 판 정보 — 상대 수(4인전 3)만 있으면 된다 */
export interface GoalContext {
  opponents: number;
}

export interface GoalProgress {
  /** 진행 수치 (예: 무역 4회) */
  now: number;
  /** 목표 수치 (예: 6회) */
  need: number;
  /** 진행 문구 — `4 / 6회` · `2 / 3개국` */
  text: string;
  done: boolean;
}

export interface GoalDef {
  id: GoalId;
  label: string;
  hint: string;
  /** 달성 보상 별 — 계약왕은 BALANCE.contractKingBonus로 3/4 비교한다 */
  bonus: number;
  /** 국가 특성과 겹쳐 너무 쉬운 목표는 배정 제외 */
  exclude: CountryId[];
  done: (p: Player, ctx: GoalContext) => boolean;
  progress: (p: Player, ctx: GoalContext) => GoalProgress;
}

function pct(now: number, need: number, unit: string): GoalProgress {
  const n = Math.max(0, Math.min(now, need));
  return { now: n, need, text: `${n} / ${need}${unit}`, done: now >= need };
}

/** 이번 라운드까지 안 지킨 조건이 남아 있는지 — 평화주의자용 */
function finalAllies(p: Player): number {
  return (p.allyIds ?? []).length;
}

/** 원조 경험 — 제공 성공·요청 성공·상대 원조 수락(쌍 기록) 모두 인정 */
function aidExperience(p: Player): boolean {
  return p.aidGiven >= 1 || p.aidTaken >= 1 || (p.aidPairs ?? []).length >= 1;
}

/**
 * v6.4 8종 — A~C 비교의 기준선.
 * 경제 대국 자금 10 · 산업왕 Lv.5+특화 6 · 균형 Lv.3+전 자원 4 · 외교왕 ⭐3 · 평화주의자 ⭐2.
 */
export const GOALS_V64: GoalDef[] = [
  {
    id: 'economy',
    label: '경제 대국',
    hint: '게임 종료 시 자금 10 이상 보유',
    bonus: 3,
    exclude: ['US', 'CN'],
    done: (p) => p.res.money >= 10,
    progress: (p) => pct(p.res.money, 10, '💰'),
  },
  {
    id: 'devKing',
    label: '산업왕',
    hint: '국가 발전 Lv.5 + 특화 자원 6개 이상 보유',
    bonus: 3,
    exclude: ['CN', 'DE'],
    done: (p) => p.dev >= 5 && p.res[SPECIALTY_OF[p.country]] >= 6,
    progress: (p) => {
      const spec = p.res[SPECIALTY_OF[p.country]];
      const done = p.dev >= 5 && spec >= 6;
      return {
        now: Math.min(p.dev, 5) * 6 + Math.min(spec, 6),
        need: 36,
        text: `Lv.${p.dev}/5 · 특화 ${Math.min(spec, 6)}/6`,
        done,
      };
    },
  },
  {
    id: 'tradeKing',
    label: '무역왕',
    hint: '모든 상대국과 교역하고 총 18회 성사',
    bonus: 3,
    exclude: [],
    done: (p, ctx) => p.tradePartners.length >= ctx.opponents && p.stats.trades >= 18,
    progress: (p, ctx) => {
      const partners = Math.min(p.tradePartners.length, ctx.opponents);
      const trades = Math.min(p.stats.trades, 18);
      const done = partners >= ctx.opponents && p.stats.trades >= 18;
      return { now: partners + trades, need: ctx.opponents + 18, text: `${partners}/${ctx.opponents}개국 · ${trades}/18회`, done };
    },
  },
  {
    id: 'contractKing',
    label: '계약왕',
    hint: '국제 특별 계약 2회 수주',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.contracts >= 2,
    progress: (p) => pct(p.stats.contracts, 2, '회'),
  },
  {
    id: 'allianceKing',
    label: '외교왕',
    hint: '서로 다른 2개국과 동맹 + 원조를 주고받기',
    bonus: 3,
    exclude: [],
    done: (p) => p.alliedEver.length >= 2 && aidExperience(p),
    progress: (p) => {
      const allies = Math.min(p.alliedEver.length, 2);
      const aid = aidExperience(p) ? 1 : 0;
      return {
        now: allies + aid,
        need: 3,
        text: `동맹 ${allies}/2개국 · 원조 ${aid}/1회`,
        done: allies >= 2 && aid >= 1,
      };
    },
  },
  {
    id: 'peacemaker',
    label: '평화주의자',
    hint: '배신 없이 게임 종료 시 동맹 2개 유지',
    bonus: 2,
    exclude: [],
    done: (p) => p.betrayCount === 0 && finalAllies(p) >= 2,
    progress: (p) => {
      const allies = finalAllies(p);
      return {
        now: Math.min(allies, 2) + (p.betrayCount === 0 ? 1 : 0),
        need: 3,
        text: `동맹 ${Math.min(allies, 2)}/2 · 배신 ${p.betrayCount}회`,
        done: p.betrayCount === 0 && allies >= 2,
      };
    },
  },
  {
    id: 'aidKing',
    label: '국제 공헌국',
    hint: '원조 제공 2회 성공',
    bonus: 2,
    exclude: [],
    done: (p) => p.aidGiven >= 2,
    progress: (p) => pct(p.aidGiven, 2, '회'),
  },
  {
    id: 'balance',
    label: '균형 발전국',
    hint: '국가 발전 Lv.3 이상 + 모든 자원 4개 이상 보유',
    bonus: 3,
    exclude: [],
    done: (p) =>
      p.dev >= 3 && p.res.money >= 4 && p.res.food >= 4 && p.res.energy >= 4 && p.res.tech >= 4,
    progress: (p) => {
      const low = [p.res.money, p.res.food, p.res.energy, p.res.tech].filter((v) => v >= 4).length;
      const lv = p.dev >= 3 ? 1 : 0;
      return {
        now: lv + low,
        need: 5,
        text: `Lv.${p.dev}/3 · 자원 ${low}/4종`,
        done: p.dev >= 3 && low === 4,
      };
    },
  },
];

/**
 * v7.0 8종 — 난이도·보상 개편.
 *  · 경제 대국: 자금 10 → 8 (⭐3)
 *  · 산업왕: Lv.5만 (특화 6 조건 제거, ⭐3)
 *  · 균형 발전국: Lv.3 + 전 자원 3 (⭐3)
 *  · 외교왕: 동맹 2개국 + 원조 경험 (⭐3 → ⭐2)
 *  · 평화주의자: 무배신 + 최종 동맹 2개 (⭐2 → ⭐1)
 *  · 계약왕: 2회 수주 — ⭐3 유지/⭐4 상향을 시뮬레이션으로 비교(BALANCE.contractKingBonus)
 *  · 무역왕·국제 공헌국은 v6.4와 같다.
 */
export const GOALS_V70: GoalDef[] = [
  {
    id: 'economy',
    label: '경제 대국',
    hint: '게임 종료 시 자금 8 이상 보유',
    bonus: 3,
    exclude: ['US', 'CN'],
    done: (p) => p.res.money >= 8,
    progress: (p) => pct(p.res.money, 8, '💰'),
  },
  {
    id: 'devKing',
    label: '산업왕',
    hint: '국가 발전 Lv.5 달성',
    bonus: 3,
    exclude: ['CN', 'DE'],
    done: (p) => p.dev >= 5,
    progress: (p) => ({ now: Math.min(p.dev, 5), need: 5, text: `Lv.${p.dev}/5`, done: p.dev >= 5 }),
  },
  {
    id: 'tradeKing',
    label: '무역왕',
    hint: '모든 상대국과 교역하고 총 18회 성사',
    bonus: 3,
    exclude: [],
    done: (p, ctx) => p.tradePartners.length >= ctx.opponents && p.stats.trades >= 18,
    progress: (p, ctx) => {
      const partners = Math.min(p.tradePartners.length, ctx.opponents);
      const trades = Math.min(p.stats.trades, 18);
      const done = partners >= ctx.opponents && p.stats.trades >= 18;
      return { now: partners + trades, need: ctx.opponents + 18, text: `${partners}/${ctx.opponents}개국 · ${trades}/18회`, done };
    },
  },
  {
    id: 'contractKing',
    label: '계약왕',
    hint: '국제 특별 계약 2회 수주',
    bonus: 3,
    exclude: [],
    done: (p) => p.stats.contracts >= 2,
    progress: (p) => pct(p.stats.contracts, 2, '회'),
  },
  {
    id: 'allianceKing',
    label: '외교왕',
    hint: '서로 다른 2개국과 동맹 + 원조 경험(주거나 받기)',
    bonus: 2,
    exclude: [],
    done: (p) => p.alliedEver.length >= 2 && aidExperience(p),
    progress: (p) => {
      const allies = Math.min(p.alliedEver.length, 2);
      const aid = aidExperience(p) ? 1 : 0;
      return {
        now: allies + aid,
        need: 3,
        text: `동맹 ${allies}/2개국 · 원조 ${aid}/1회`,
        done: allies >= 2 && aid >= 1,
      };
    },
  },
  {
    id: 'peacemaker',
    label: '평화주의자',
    hint: '배신 없이 게임 종료 시 동맹 2개 유지',
    bonus: 1,
    exclude: [],
    done: (p) => p.betrayCount === 0 && finalAllies(p) >= 2,
    progress: (p) => {
      const allies = finalAllies(p);
      return {
        now: Math.min(allies, 2) + (p.betrayCount === 0 ? 1 : 0),
        need: 3,
        text: `동맹 ${Math.min(allies, 2)}/2 · 배신 ${p.betrayCount}회`,
        done: p.betrayCount === 0 && allies >= 2,
      };
    },
  },
  {
    id: 'aidKing',
    label: '국제 공헌국',
    hint: '원조 제공 2회 성공',
    bonus: 2,
    exclude: [],
    done: (p) => p.aidGiven >= 2,
    progress: (p) => pct(p.aidGiven, 2, '회'),
  },
  {
    id: 'balance',
    label: '균형 발전국',
    hint: '국가 발전 Lv.3 이상 + 모든 자원 3개 이상 보유',
    bonus: 3,
    exclude: [],
    done: (p) =>
      p.dev >= 3 && p.res.money >= 3 && p.res.food >= 3 && p.res.energy >= 3 && p.res.tech >= 3,
    progress: (p) => {
      const low = [p.res.money, p.res.food, p.res.energy, p.res.tech].filter((v) => v >= 3).length;
      const lv = p.dev >= 3 ? 1 : 0;
      return {
        now: lv + low,
        need: 5,
        text: `Lv.${p.dev}/3 · 자원 ${low}/4종`,
        done: p.dev >= 3 && low === 4,
      };
    },
  },
];

/**
 * v7.1 4종 선택형 비밀임무 — 모든 국가에 같은 4장을 제시하고 1장을 고른다.
 * (v7.0까지의 국가별 8종 2장 배정을 없앴다.)
 *  · ⭐1 평화주의자   : 배신 없이 최종 동맹 2개국
 *  · ⭐2 다자 협력국 : 모든 상대국(3개국)과 각 3회 이상 교역 + 원조 제공 1회 이상
 *  · ⭐2 균형 발전국 : 발전 Lv.4 이상 + 종료 시 4종 자원 모두 2개 이상 보유(v8.0)
 *  · ⭐3 산업 강국    : 발전 Lv.5 + 특별 계약 1회 이상 수주 + 종료 시 특화 자원 8개 이상
 */
export const GOALS_V71: GoalDef[] = [
  {
    id: 'peacemaker',
    label: '평화주의자',
    hint: '배신하지 않고, 게임이 끝날 때 동맹 2개국 유지',
    bonus: 1,
    exclude: [],
    done: (p) => p.betrayCount === 0 && finalAllies(p) >= 2,
    progress: (p) => {
      const allies = finalAllies(p);
      return {
        now: Math.min(allies, 2) + (p.betrayCount === 0 ? 1 : 0),
        need: 3,
        text: `동맹 ${Math.min(allies, 2)}/2개국 · 배신 ${p.betrayCount}회`,
        done: p.betrayCount === 0 && allies >= 2,
      };
    },
  },
  {
    id: 'multilateral',
    label: '다자 협력국',
    hint: '모든 상대국(3개국)과 각 3회 이상 교역 + 원조 제공 1회 이상',
    bonus: 2,
    exclude: [],
    done: (p, ctx) => minPartnerTrades(p, ctx.opponents) >= 3 && p.aidGiven >= 1,
    progress: (p, ctx) => {
      const low = Math.min(3, minPartnerTrades(p, ctx.opponents));
      const aid = Math.min(1, p.aidGiven);
      return {
        now: low + aid,
        need: 4,
        text: `상대당 최소 교역 ${low}/3회 · 원조 제공 ${aid}/1회`,
        done: low >= 3 && aid >= 1,
      };
    },
  },
  {
    id: 'balanceDev',
    label: '균형 발전국',
    hint: '발전 Lv.4 이상 + 종료 시 4종 자원 모두 2개 이상 보유',
    bonus: 2,
    exclude: [],
    done: (p) => p.dev >= 4 && [p.res.money, p.res.food, p.res.energy, p.res.tech].every((v) => v >= BALANCE_DEV_NEED),
    progress: (p) => {
      const need = BALANCE_DEV_NEED;
      const got = [p.res.money, p.res.food, p.res.energy, p.res.tech].filter((v) => v >= need).length;
      const lv = p.dev >= 4 ? 1 : 0;
      return {
        now: lv + got,
        need: 5,
        text: `발전 Lv.${p.dev}/4 · 자원 ${need}개 이상 ${got}/4종`,
        done: p.dev >= 4 && got === 4,
      };
    },
  },
  {
    id: 'industryPower',
    label: '산업 강국',
    hint: '발전 Lv.5 + 특별 계약 1회 이상 수주 + 종료 시 특화 자원 8개 이상',
    bonus: 3,
    exclude: [],
    done: (p) => p.dev >= 5 && p.stats.contracts >= 1 && p.res[SPECIALTY_OF[p.country]] >= 8,
    progress: (p) => {
      const spec = Math.min(p.res[SPECIALTY_OF[p.country]], 8);
      const lv = Math.min(p.dev, 5);
      const ct = Math.min(p.stats.contracts, 1) * 8;
      return {
        now: lv + ct + spec,
        need: 21,
        text: `발전 Lv.${p.dev}/5 · 계약 ${Math.min(p.stats.contracts, 1)}/1 · 특화 ${spec}/8`,
        done: p.dev >= 5 && p.stats.contracts >= 1 && spec >= 8,
      };
    },
  },
];

/** 임무 난이도 표기 — 보상 별이 클수록 어렵다(목표 선택 카드 배지) */
export function goalDifficulty(def: GoalDef): '쉬움' | '보통' | '어려움' {
  if (def.bonus >= 3) return '어려움';
  if (def.bonus <= 1) return '쉬움';
  return '보통';
}

/** 상대국 중 가장 적게 교역한 상대의 교역 횟수 — 3개국 전부와 2회 이상이어야 한다 */
function minPartnerTrades(p: Player, opponents: number): number {
  if (p.tradePartners.length < opponents) return 0;
  const counts = p.tradeCounts ?? {};
  let min = Number.POSITIVE_INFINITY;
  for (const id of p.tradePartners) min = Math.min(min, counts[id] ?? 0);
  return Number.isFinite(min) ? min : 0;
}

/** 화면·엔진이 쓰는 목표 세트 — v7.1 4종 선택형 */
export function goalDefs(): GoalDef[] {
  return GOALS_V71;
}

/** 화면·엔진이 쓰는 기본 목표 목록 (v7.1 세트) */
export const GOALS: GoalDef[] = GOALS_V71;

/** 목표 정의 찾기 — v7.0 이전 세이브의 목표 id도 계속 읽을 수 있게 옛 세트까지 본다 */
export function goalDef(id: string | null): GoalDef | undefined {
  if (!id) return undefined;
  return goalDefs().find((g) => g.id === id) ?? GOALS_V70.find((g) => g.id === id) ?? GOALS_V64.find((g) => g.id === id);
}

/** 목표 달성 보상 별 — 계약왕만 3/4 비교 스위치를 따른다 */
export function goalBonus(def: GoalDef): number {
  if (def.id === 'contractKing') return BALANCE.contractKingBonus;
  return def.bonus;
}

/** 목표 진행 상황 — 🎯 실시간 확인 팝업용 */
export function goalProgress(id: string | null, p: Player, ctx: GoalContext): GoalProgress | null {
  const def = goalDef(id);
  if (!def) return null;
  return def.progress(p, ctx);
}
