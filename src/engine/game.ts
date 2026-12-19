import type {
  Action,
  ActionResult,
  ContractState,
  CountryId,
  Difficulty,
  DipMemoryKind,
  DiploMemory,
  FlowStats,
  GameEvent,
  GameEventKind,
  GameState,
  LogEntry,
  NewsItem,
  Player,
  Proposal,
  Relation,
  ResourceKey,
  Resources,
  RoundReport,
  StarBreak,
  Strategy,
  WorldEvent,
} from '../types';
import { CONTRACT_POOL } from '../data/contracts';
import { country, DEFAULT_POOL } from '../data/countries';
import { EVENT_POOL } from '../data/events';
import { goalBonus, goalDef, goalDefs, goalProgress } from '../data/goals';
import {
  AWARD_STAR,
  DIFFICULTY_RULES,
  RULES,
  RES_ORDER,
  aidEligible,
  difficultyOf,
  resolveDifficulty,
  allianceBonusFor,
  allianceSignBonus,
  betrayCapFor,
  devStarReward,
  isBidRound,
  isEventRound,
  marketBuyBase,
  marketLimitFor,
  marketSellLimitFor,
  nextBidRound,
  resourceValueBase,
  sellLeftFor,
  upkeepFailStar,
  upkeepForRound,
  upkeepValue,
  type UpkeepCost,
} from '../data/rules';
import { mulberry32, shuffle } from './rng';
import { GOLDEN_ROUTE_BONUS, goldenRouteFor, isGoldenPair } from './golden';
import { SAVE_VERSION } from './migrate';
import { aiAidVerdict, aiAllianceVerdict, aiTradeVerdict, chooseAIAction, pickAIMission } from './ai';

export const RES_KEYS: ResourceKey[] = RES_ORDER;
export const RES_ICON: Record<ResourceKey, string> = { money: '💰', food: '🌾', energy: '⚡', tech: '🔬' };
export const RES_NAME: Record<ResourceKey, string> = { money: '자금', food: '식량', energy: '에너지', tech: '기술' };

/* ───────────── v8.0 확정 상수 (시뮬레이션 Arm 3 `v80-tuned` 값) ───────────── */
/** 🇰🇷 한국 — 기술을 몇 개 이상 주면 자금 보너스인가 */
export const KR_TECH_TRADE_MIN_QTY = 2;
/** 🇰🇷 한국 — 기술 수출 무역 성사 시 자금 */
export const KR_TECH_TRADE_MONEY = 1;
/** 🇸🇦 사우디 — 에너지 특별 계약 수주 시 자금 */
export const SA_ENERGY_CONTRACT_MONEY = 3;
/** 🇦🇺 호주 — 원조 제공 성사 시 자금 */
export const AU_AID_MONEY = 3;
/** 🇩🇪 독일 — 이 발전 레벨부터 라운드 유지비 기술이 줄어든다 */
export const DE_UPKEEP_TECH_LV = 2;
/** 🇩🇪 독일 — 라운드 유지비 기술 절감량 */
export const DE_UPKEEP_TECH_CUT = 1;
/** Lv.3 분기 B(국제 영향력형) 즉시 추가 별 */
export const BRANCH_INFLUENCE_STAR = 1;

export function zeroRes(): Resources {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

/* ───────────── v11.0 외교 기억 ─────────────
 * 실제로 일어난 일만 기록하고, 유효 라운드가 지나면 자동으로 지운다.
 * 협상 판정(aiTradeVerdict)은 이 기억의 보정을 relation.score 보정과 함께 합산해 쓴다.
 */

/** 기억별 유효 라운드 — plan v11.0 확정값 */
export const MEMORY_ROUNDS: Record<DipMemoryKind, number> = {
  tradeCrisis: 3,
  aidCrisis: 4,
  steadyTrade: 3,
  betrayal: 5,
};

/** 기억별 수락 기준 보정폭 — trade −5% · aid −10% · betrayal +15% */
export const MEMORY_THRESHOLD: Record<DipMemoryKind, number> = {
  tradeCrisis: -0.05,
  aidCrisis: -0.1,
  steadyTrade: 0,
  betrayal: 0.15,
};

/** 기억 보정 합산 상한 — 밸런스 붕괴 방지(한 방향 ±0.15) */
export const MEMORY_THRESHOLD_CAP = 0.15;
/** 기억 + 관계(relation.score)를 합친 최종 상한 */
export const MEMORY_TOTAL_CAP = 0.3;

function emptyMemories(): DiploMemory[] {
  return [];
}

/** 외교 기억 한 건을 적는다 — 같은 종류·같은 상대는 새 라운드로 갱신 */
export function remember(p: Player, kind: DipMemoryKind, otherId: string, round: number) {
  if (!p.memory) p.memory = emptyMemories();
  const until = round + MEMORY_ROUNDS[kind];
  const existing = p.memory.find((m) => m.kind === kind && m.otherId === otherId);
  if (existing) {
    existing.round = round;
    existing.until = until;
  } else {
    p.memory.push({ kind, otherId, round, until });
  }
  if (p.memory.length > 24) p.memory.splice(0, p.memory.length - 24);
  return { kind, otherId, round, until };
}

/** 지금 유효한 기억만 — 상대별 */
export function memoriesAbout(s: GameState, ai: Player, otherId: string): DiploMemory[] {
  return (ai.memory ?? []).filter((m) => m.otherId === otherId && m.until >= s.round);
}

/** 라운드가 지난 기억을 지운다(세이브 크기·표시 일관성) */
export function pruneMemories(p: Player, round: number) {
  if (!p.memory) return;
  p.memory = p.memory.filter((m) => m.until >= round);
}

export interface MemoryEffect {
  /** 협상 수락 기준에 더할 값(−면 완화) */
  threshold: number;
  /** 교역 대상 우선순위 가산(steadyTrade) */
  priority: number;
  /** 실제로 작동한 기억 중 가장 큰 것 — 대사용 */
  strongest: DipMemoryKind | null;
  kinds: DipMemoryKind[];
}

/**
 * 이 상대에 대한 지금의 기억 보정 — 합산 상한을 둔다.
 *  · tradeCrisis −5% · aidCrisis −10% · betrayal +15%
 *  · steadyTrade 는 수락 기준이 아니라 교역 대상 우선순위(+0.3)로만 쓰인다
 */
export function memoryEffect(s: GameState, ai: Player, otherId: string): MemoryEffect {
  const list = memoriesAbout(s, ai, otherId);
  const kinds = list.map((m) => m.kind);
  let raw = 0;
  let strongest: DipMemoryKind | null = null;
  let best = 0;
  for (const m of list) {
    const v = MEMORY_THRESHOLD[m.kind] ?? 0;
    raw += v;
    if (Math.abs(v) > best) {
      best = Math.abs(v);
      strongest = m.kind;
    }
  }
  const threshold = Math.max(-MEMORY_THRESHOLD_CAP, Math.min(MEMORY_THRESHOLD_CAP, raw));
  const priority = kinds.includes('steadyTrade') ? 0.3 : 0;
  return { threshold, priority, strongest: threshold === 0 ? null : strongest, kinds };
}

/** v11.2 — 새 판정을 시작할 때 지난 판정의 대사 근거를 지운다(같은 라운드·같은 상대의 재사용 방지) */
export function clearMemoryUse(s: GameState) {
  s.memoryUse = null;
}

/** AI 판정에서 기억 보정이 실제로 쓰였음을 남긴다 — 협상 대사가 이것만 보고 말한다 */
export function recordMemoryUse(s: GameState, ai: Player, otherId: string, kind: DipMemoryKind | null) {
  if (!kind) return;
  s.memoryUse = { aiId: ai.id, otherId, kind, round: s.round, serial: s.turnSerial };
}

/**
 * 방금 판정에서 기억 보정이 쓰였다면 그 종류 — 대사·배너 근거. 두 나라 짝이 맞을 때만.
 * v11.2 — 같은 라운드여도 판정이 있던 그 상태(serial)와 지금 상태가 같아야 한다.
 *   그래야 같은 라운드 두 번째 협상·이전 대기 협상 수락에서 지난 판정의 기억이 재사용되지 않는다.
 */
export function memoryNote(s: GameState, aId: string, bId: string): DipMemoryKind | undefined {
  const m = s.memoryUse;
  if (!m || m.round !== s.round || m.serial !== s.turnSerial) return undefined;
  const match = (m.aiId === aId && m.otherId === bId) || (m.aiId === bId && m.otherId === aId);
  return match ? m.kind : undefined;
}

/* ───────────── v11.0 정세 연동 집계 ───────────── */

export function emptyFlow(): FlowStats {
  return {
    trades: 0,
    upkeepFails: 0,
    betrayals: 0,
    spec: {
      money: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      food: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      energy: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      tech: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    },
  };
}

/**
 * 특화 자국 행동을 집계에 더한다.
 * v11.1 — `flow.trades`(실질 교역 1건당 1)는 여기서 세지 않는다. 교역은 양국 각각의
 * 특화 칸(spec[spec].trade)에 반영하되 총계는 finalizeTrade에서 한 번만 올린다(예전에는 양국 호출로 2씩 쌓였다).
 */
export function bumpFlow(s: GameState, k: 'dev' | 'trade' | 'aid' | 'alliance', p: Player) {
  if (!s.flow) s.flow = emptyFlow();
  const spec = country(p.country).specialty;
  s.flow.spec[spec][k] += 1;
}

/** 이벤트 추첨 창(지난 이벤트 이후 지금까지)의 집계 — 추첨에 쓰고 화면 기류 문구도 여기서 나온다 */
export function flowWindow(s: GameState): FlowStats {
  const now = s.flow ?? emptyFlow();
  const base = s.flowBase ?? emptyFlow();
  const out = emptyFlow();
  out.trades = Math.max(0, now.trades - base.trades);
  out.upkeepFails = Math.max(0, now.upkeepFails - base.upkeepFails);
  out.betrayals = Math.max(0, now.betrayals - base.betrayals);
  for (const k of RES_ORDER) {
    for (const f of ['dev', 'trade', 'aid', 'alliance'] as const) {
      out.spec[k][f] = Math.max(0, now.spec[k][f] - (base.spec[k][f] ?? 0));
    }
  }
  return out;
}

export function relKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function emptyRelation(): Relation {
  return { score: 0, noAllyUntil: 0 };
}

/**
 * 동맹을 맺을 수 없는 이유 — v8.5.
 * 제안(사람→사람·사람→AI)·수락(dealAccept)·AI 판정(aiAllianceVerdict)이 **같은 기준**을 쓰게 한 곳에 모았다.
 * 이전에는 제안할 때만 제안자·관계를 보고, 수락할 때는 외교 고립(noAllyUntil)을 아예 보지 않아
 * 배신 직후인 나라가 들어온 제안을 그대로 받아 주는 구멍이 있었다.
 *
 * @returns 막힌 이유(문장) 또는 null(가능)
 */
export function allianceBlock(s: GameState, a: Player, b: Player): string | null {
  if (a.id === b.id) return '상대를 찾을 수 없습니다.';
  if ((a.allyIds ?? []).includes(b.id)) return `${b.name}와(과) 이미 동맹 중입니다.`;
  if ((a.allyIds ?? []).length >= RULES.alliance.max) {
    return `동맹은 최대 ${RULES.alliance.max}개국까지입니다. 먼저 하나를 배신하세요.`;
  }
  if ((b.allyIds ?? []).length >= RULES.alliance.max) return `${b.name}은(는) 동맹 자리가 이미 찼습니다.`;
  // ① 양쪽 개인의 외교 고립 — 배신한 나라·보복당한 나라 모두 다음 라운드까지 동맹 금지
  if (a.noAllyUntil >= s.round) return `배신 직후입니다 — R${a.noAllyUntil + 1}부터 동맹할 수 있습니다.`;
  if (b.noAllyUntil >= s.round) return `${b.name}은(는) 배신 직후입니다 — R${b.noAllyUntil + 1}부터 동맹할 수 있습니다.`;
  // ② 두 나라 사이의 관계 — 배신한 사이는 두 라운드 뒤에만 재동맹
  const rel = relationOf(s, a.id, b.id);
  if (rel.noAllyUntil >= s.round) return `배신한 사이입니다 — R${rel.noAllyUntil + 1}부터 재동맹 가능.`;
  return null;
}

export function relationOf(state: GameState, a: string, b: string): Relation {
  return state.relations[relKey(a, b)] ?? emptyRelation();
}

/** 우호 😊 / 보통 😐 / 적대 😟 */
export function relationship(state: GameState, a: string, b: string): 'friendly' | 'neutral' | 'hostile' {
  const s = relationOf(state, a, b).score;
  if (s >= 2) return 'friendly';
  if (s <= -2) return 'hostile';
  return 'neutral';
}

export const REL_ICON = { friendly: '😊', neutral: '😐', hostile: '😠' } as const;

export function isAllied(state: GameState, a: string, b: string): boolean {
  const p = playerOf(state, a);
  return (p.allyIds ?? []).includes(b);
}

/** 동맹국 목록 — 최후 동맹까지 포함 */
export function alliesOf(state: GameState, p: Player): Player[] {
  return (p.allyIds ?? []).map((id) => state.players.find((x) => x.id === id)).filter((x): x is Player => !!x);
}

export function playerOf(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`없는 플레이어: ${id}`);
  return p;
}

export function myPlayer(state: GameState): Player {
  return playerOf(state, state.myId);
}

/** 내 비밀 목표와 진행 상황 — 🎯 버튼 팝업용 (나에게만) */
export function goalProgressOf(state: GameState, p: Player) {
  return goalProgress(p.goal, p, { opponents: state.players.length - 1 });
}

export function allianceOf(state: GameState, p: Player): Player | null {
  return alliesOf(state, p)[0] ?? null;
}

/** 내 동맹 중 배신 대상 — 특화 보유량이 많은 쪽이 기본값 */
export function bestBetrayTarget(state: GameState, p: Player): Player | null {
  const list = alliesOf(state, p);
  if (!list.length) return null;
  return [...list].sort((a, b) => b.res[country(b.country).specialty] - a.res[country(a.country).specialty])[0] ?? null;
}

/* ───────────── 유지비 · 순위 ───────────── */

export function foodNeed(round = 1): number {
  return upkeepForRound(round).food;
}

/**
 * 나라별 이번 라운드 유지비 — v8.0 독일 능력: 발전 Lv.2 이상이면 기술 요구가 1 줄어든다.
 * 그 밖의 나라는 라운드 표(upkeepForRound)와 같다.
 */
export function upkeepFor(state: GameState, p: Player, round = state.round): UpkeepCost {
  const need = upkeepForRound(round);
  if (p.country === 'DE' && p.dev >= DE_UPKEEP_TECH_LV) need.tech = Math.max(0, need.tech - DE_UPKEEP_TECH_CUT);
  return need;
}

/**
 * 다음 라운드 유지비 — 나라별 보정(독일 Lv.2+ 기술 −1)까지 반영한다. 마지막 라운드면 null.
 * 화면·AI 모두 `upkeepNextRound()`(공통 표) 대신 이 함수를 써야 독일 표시가 어긋나지 않는다.
 */
export function upkeepForNext(state: GameState, p: Player): UpkeepCost | null {
  if (state.round >= state.maxRounds) return null;
  return upkeepFor(state, p, state.round + 1);
}

export function foodGap(state: GameState, p: Player): number {
  return Math.max(0, upkeepFor(state, p).food - p.res.food);
}

/** 이번 라운드 유지비 부족량 — v6.4는 자금·식량·기술·에너지 4자원을 모두 본다 */
export interface UpkeepGap {
  money: number;
  food: number;
  energy: number;
  tech: number;
  any: boolean;
  /** 부족한 자원 목록 */
  short: ResourceKey[];
}

export function upkeepGap(state: GameState, p: Player): UpkeepGap {
  const need = upkeepFor(state, p);
  const money = Math.max(0, need.money - p.res.money);
  const food = Math.max(0, need.food - p.res.food);
  const energy = Math.max(0, need.energy - p.res.energy);
  const tech = Math.max(0, need.tech - p.res.tech);
  const short: ResourceKey[] = [];
  if (money > 0) short.push('money');
  if (food > 0) short.push('food');
  if (energy > 0) short.push('energy');
  if (tech > 0) short.push('tech');
  return { money, food, energy, tech, any: short.length > 0, short };
}

/**
 * 행동(자원 변화)을 마친 뒤 이번 라운드 유지비를 낼 수 있는지 — 실행 전 미리 표시용.
 * 행동을 강제로 막지는 않는다.
 */
export function upkeepAfter(
  state: GameState,
  p: Player,
  delta: Partial<Resources>,
): { ok: boolean; short: ResourceKey[]; need: UpkeepCost; after: Resources } {
  const need = upkeepFor(state, p);
  const after: Resources = { money: 0, food: 0, energy: 0, tech: 0 };
  for (const k of RES_KEYS) after[k] = Math.max(0, p.res[k] + (delta[k] ?? 0));
  const short = RES_KEYS.filter((k) => after[k] < need[k]);
  return { ok: short.length === 0, short, need, after };
}

/** 자원 상세 시트용 — 자원별 보유·생산·이번 라운드 유지비·다음 라운드 유지비 */
export function upkeepPreview(
  state: GameState,
  p: Player,
): {
  need: UpkeepCost;
  next: UpkeepCost | null;
  prod: Resources;
  rows: { key: ResourceKey; have: number; prod: number; need: number; next: number; gap: number }[];
  value: number;
  nextValue: number;
} {
  const need = upkeepFor(state, p);
  const next = upkeepForNext(state, p);
  const prod = state.production[p.id] ?? productionOf(state, p);
  const rows = RES_KEYS.map((key) => ({
    key,
    have: p.res[key],
    prod: prod[key] ?? 0,
    need: need[key],
    next: next ? next[key] : 0,
    gap: Math.max(0, need[key] - p.res[key]),
  }));
  return { need, next, prod, rows, value: upkeepValue(need), nextValue: next ? upkeepValue(next) : 0 };
}

export function totalRes(r: Resources): number {
  return r.money + r.food + r.energy + r.tech;
}

/** 경제력 — 시장 매도가 기준 환산 가치 (💰1 🌾2 ⚡3 🔬4) */
export function economyWorth(r: Resources): number {
  let sum = 0;
  for (const k of RES_KEYS) sum += (r[k] ?? 0) * resourceValueBase(k);
  return sum;
}

/** 공개상 실시간 현황판 한 줄 — 지금 순위 그대로 판이 끝나면 이 나라가 ⭐+1 */
export interface LiveAwardRow {
  key: 'economy' | 'trade' | 'aid';
  label: string;
  icon: string;
  /** 무엇을 세는지 한 줄 */
  hint: string;
  /** 참가자별 지표값 */
  metric: Record<string, number>;
  /** 1위 지표값 */
  top: number;
  /** 지금 1위(동률이면 여러 나라) */
  ids: string[];
  tie: boolean;
}

/**
 * v8.0 🏅 공개상 실시간 현황 — 종료 정산(finishGame)과 같은 지표·같은 기준(최소 1)을 쓴다.
 *  · 경제 1위 = 보유 자원 환산 가치 · 무역 1위 = 교역 성사 횟수 · 원조 1위 = 원조 제공 성공 횟수
 */
export function liveAwards(state: GameState): LiveAwardRow[] {
  const spec: { key: 'economy' | 'trade' | 'aid'; label: string; icon: string; hint: string; of: (p: Player) => number }[] = [
    { key: 'economy', label: '경제 1위', icon: '💠', hint: '보유 자원 환산 가치', of: (p) => economyWorth(p.res) },
    { key: 'trade', label: '무역 1위', icon: '🤝', hint: '교역 성사 횟수', of: (p) => p.stats.trades },
    { key: 'aid', label: '원조 1위', icon: '🎁', hint: '원조 제공 성공 횟수', of: (p) => p.aidGiven },
  ];
  return spec.map((row) => {
    const metric: Record<string, number> = {};
    for (const p of state.players) metric[p.id] = row.of(p);
    const top = Math.max(...Object.values(metric));
    const ids = top >= 1 ? state.players.filter((p) => metric[p.id] === top).map((p) => p.id) : [];
    return { key: row.key, label: row.label, icon: row.icon, hint: row.hint, metric, top, ids, tie: ids.length > 1 };
  });
}

export function starRank(state: GameState): Player[] {
  return [...state.players].sort(
    (a, b) =>
      b.stars - a.stars ||
      economyWorth(b.res) - economyWorth(a.res) ||
      b.dev - a.dev ||
      b.stats.contracts - a.stats.contracts,
  );
}

export function rankOf(state: GameState, id: string): number {
  return starRank(state).findIndex((p) => p.id === id) + 1;
}

/**
 * 최종 결과 공개용 성적표 — v6.5.
 * 별을 만든 순서(기본 별 → 비밀 목표 → 경제력)를 되짚어 단계별 공개에 쓴다.
 * 순위는 최종 별 → 경제력 순으로 매기고, 둘 다 같으면 같은 순위(공동)로 둔다.
 */
export interface Standing {
  id: string;
  country: CountryId;
  name: string;
  /** 10라운드까지 번 별 — 목표·경제력 보너스 제외 */
  base: number;
  /** 비밀 목표로 더해진 별 (+0~3) */
  goal: number;
  /** 경제 1위 공개상 (+0~1) */
  econ: number;
  /** 무역·원조 1위 공개상 합계 (+0~2) — 공개상 단계에서 함께 더한다 */
  awardExtra: number;
  /** 최종 별 */
  total: number;
  economy: number;
  dev: number;
  goalDone: boolean;
  /** 결과 화면에 쓰는 활동 내역 */
  contracts: number;
  trades: number;
  alliances: number;
  aid: number;
  starBreak: StarBreak;
  /** 최종 별·경제력이 모두 같은 나라가 있으면 같은 순위 */
  rank: number;
  tied: boolean;
}

export function resultStandings(state: GameState): Standing[] {
  const rows: Standing[] = state.players.map((p) => {
    const goal = p.starBreak.goal;
    const econ = p.starBreak.economy;
    const awardExtra = (p.starBreak.tradeAward ?? 0) + (p.starBreak.aidAward ?? 0);
    return {
      id: p.id,
      country: p.country,
      name: p.name,
      base: p.stars - goal - econ - awardExtra,
      goal,
      econ,
      awardExtra,
      total: p.stars,
      economy: state.economyFinal?.[p.id] ?? economyWorth(p.res),
      dev: p.dev,
      goalDone: !!state.goalResults?.[p.id],
      contracts: p.stats.contracts,
      trades: p.stats.tradeSuccess,
      alliances: p.stats.alliances,
      aid: p.aidGiven,
      starBreak: { ...p.starBreak },
      rank: 0,
      tied: false,
    };
  });
  rows.sort((a, b) => b.total - a.total || b.economy - a.economy || b.dev - a.dev || a.id.localeCompare(b.id));
  for (const r of rows) {
    r.rank = 1 + rows.filter((o) => o.total > r.total || (o.total === r.total && o.economy > r.economy)).length;
  }
  for (const r of rows) r.tied = rows.filter((o) => o.rank === r.rank).length > 1;
  return rows;
}

/** 단계별 공개(stage 0~3)에서의 별 — 기본 → +목표 → +경제력 */
export function standingStars(row: Standing, stage: number): number {
  return row.base + (stage >= 1 ? row.goal : 0) + (stage >= 2 ? row.econ + row.awardExtra : 0);
}

export interface RankInfo {
  rank: number;
  total: number;
  leaderId: string;
  leaderStars: number;
  gap: number;
}

export function rankInfo(state: GameState, id: string): RankInfo {
  const order = starRank(state);
  const idx = Math.max(0, order.findIndex((p) => p.id === id));
  const me = order[idx] ?? order[0];
  const leader = order[0];
  return {
    rank: idx + 1,
    total: order.length,
    leaderId: leader?.id ?? id,
    leaderStars: leader?.stars ?? 0,
    gap: Math.max(0, (leader?.stars ?? 0) - (me?.stars ?? 0)),
  };
}

/* ───────────── 비용 · 가격 ───────────── */

export interface DevCost {
  money: number;
  energy: number;
  tech: number;
}

export function devCost(state: GameState, p: Player): DevCost {
  const level = Math.min(RULES.dev.max, p.dev + 1);
  const base = RULES.dev.cost[level] ?? RULES.dev.cost[5];
  let money = base.money;
  if (p.country === 'CN') money -= 1;
  const diffRule = DIFFICULTY_RULES[difficultyOf(p)];
  if (diffRule.devCost !== 1) money = Math.ceil(money * diffRule.devCost);
  if (state.event?.devCostRate) money = Math.ceil(money * state.event.devCostRate);
  // DE: v8.0부터 발전 기술 할인은 폐지 — 대신 라운드 유지비 기술 −1(upkeepFor)
  const tech = base.tech;
  return { money: Math.max(1, money), energy: base.energy, tech: Math.max(0, tech) };
}

export function marketBuyPrice(state: GameState, p: Player, r: ResourceKey): number {
  if (r === 'money') return 1;
  let price = marketBuyBase(r) + (state.event?.buyMod?.[r] ?? 0);
  // AU: v8.0부터 시장 에너지 구매 할인 폐지 — 대신 원조 보너스
  if (p.country === 'US') price -= 1;
  return Math.max(1, Math.round(price));
}

export function marketSellPrice(state: GameState, p: Player, r: ResourceKey): number {
  if (r === 'money') return 1;
  let price = resourceValueBase(r) + (state.event?.sellMod?.[r] ?? 0);
  // v8.0 — 한국 기술 판매 +1·사우디 에너지 판매 +1 폐지(직접 무역·계약 보너스로 대체)
  if (p.country === 'BR' && r === 'food') price += 1;
  return Math.max(1, Math.round(price));
}

export function canPay(p: Player, cost: Partial<Resources>): boolean {
  return RES_KEYS.every((k) => p.res[k] >= (cost[k] ?? 0));
}

export function pay(p: Player, cost: Partial<Resources>) {
  for (const k of RES_KEYS) p.res[k] -= cost[k] ?? 0;
}

export function gain(p: Player, amount: Partial<Resources>) {
  for (const k of RES_KEYS) p.res[k] += amount[k] ?? 0;
}

export function sumPartial(r: Partial<Resources>): number {
  return RES_KEYS.reduce((s, k) => s + (r[k] ?? 0), 0);
}

export function resToText(r: Partial<Resources>): string {
  const parts = RES_KEYS.filter((k) => (r[k] ?? 0) > 0).map((k) => `${RES_ICON[k]}${r[k]}`);
  return parts.length ? parts.join(' ') : '없음';
}

export function sameTerms(a: Partial<Resources>, b: Partial<Resources>): boolean {
  return RES_KEYS.every((k) => (a[k] ?? 0) === (b[k] ?? 0));
}

/** 실질적 자원 교환인가 — 양쪽이 1개 이상 내고, 같은 구성의 맞바꿈이 아닐 것 */
export function substantiveTrade(give: Partial<Resources>, want: Partial<Resources>): boolean {
  return sumPartial(give) >= 1 && sumPartial(want) >= 1 && !sameTerms(give, want);
}

/* ───────────── 생산 ───────────── */

export function productionOf(state: GameState, p: Player): Resources {
  const def = country(p.country);
  const out: Resources = { ...def.produce };
  for (const k of RES_KEYS) out[k] += p.prodBonus[k];

  // 동맹: 결성 다음 라운드부터 상대 특화 자원 — 첫 동맹은 자금 +3/나머지 +1, 두 번째 동맹은 생산 보너스 0
  (p.allyIds ?? []).forEach((allyId, slot) => {
    const ally = state.players.find((x) => x.id === allyId);
    if (!ally) return;
    if (state.round <= (p.allySince?.[allyId] ?? 0)) return;
    const spec = country(ally.country).specialty;
    out[spec] += allianceBonusFor(spec, slot);
  });

  if (state.event) {
    for (const k of RES_KEYS) {
      let add = state.event.produce?.[k] ?? 0;
      if (k === 'food' && add < 0 && state.event.climateImmune === p.country) add = 0;
      out[k] += add;
    }
  }
  const diffRule = DIFFICULTY_RULES[difficultyOf(p)];
  if (diffRule.foodPerRound) out.food += diffRule.foodPerRound;

  if (p.retaliationPenalty && p.retaliationPenalty.round === state.round) {
    out[p.retaliationPenalty.resource] -= p.retaliationPenalty.amount;
  }

  for (const k of RES_KEYS) out[k] = Math.max(0, out[k]);
  return out;
}

/**
 * v10.1 — 다음 라운드 생산 예정량(발전·동맹 보너스 포함 · 세계 정세 랜덤 변수 제외).
 * startRound가 쓰는 값과 같은 식에서 event.produce·보복 감점처럼 판마다 바뀌는 항만 뺐다.
 */
export function nextProductionOf(state: GameState, p: Player): Resources {
  const def = country(p.country);
  const out: Resources = { ...def.produce };
  const nextRound = state.round + 1;
  for (const k of RES_KEYS) out[k] += p.prodBonus[k] + (p.pendingBonus[k] ?? 0);
  (p.allyIds ?? []).forEach((allyId, slot) => {
    const ally = state.players.find((x) => x.id === allyId);
    if (!ally) return;
    if (nextRound <= (p.allySince?.[allyId] ?? 0)) return;
    const spec = country(ally.country).specialty;
    out[spec] += allianceBonusFor(spec, slot);
  });
  const diffRule = DIFFICULTY_RULES[difficultyOf(p)];
  if (diffRule.foodPerRound) out.food += diffRule.foodPerRound;
  for (const k of RES_KEYS) out[k] = Math.max(0, out[k]);
  return out;
}

/* ───────────── 특별 계약 ───────────── */

export function contractForRound(seed: number, round: number): ContractState {
  const order = shuffle(mulberry32(seed + 424242), CONTRACT_POOL);
  const index = Math.max(0, RULES.contract.rounds.findIndex((r) => r === round));
  const def = order[index % order.length];
  return {
    id: def.id,
    round,
    title: def.title,
    icon: def.icon,
    resource: def.resource,
    minBid: RULES.contract.minBid[def.resource],
    reward: RULES.contract.reward,
    detail: def.detail,
    bids: {},
    submitted: [],
    resolved: false,
  };
}

/** 이번 라운드에 입찰이 열리는가 */
export function bidOpen(state: GameState): boolean {
  return isBidRound(state.round) && state.contract.round === state.round && !state.contract.resolved;
}

/** 다음 입찰 라운드(현재 포함) */
export function upcomingBidRound(state: GameState): number | null {
  return nextBidRound(state.round);
}

/* ───────────── 생성 ───────────── */

export interface HumanSeat {
  id: string;
  name: string;
  country: CountryId;
  /** v11.2 — 3단계 난이도. 없으면 support로 판정한다 */
  difficulty?: Difficulty;
  support?: boolean;
  advisor?: boolean;
}

export interface CreateOptions {
  myCountry: CountryId;
  myName?: string;
  seed?: number;
  aiCountries?: CountryId[];
  maxRounds?: number;
  /** v11.2 — 3단계 난이도. 없으면 support ? 'easy' : 'normal' */
  difficulty?: Difficulty;
  support?: boolean;
  advisor?: boolean;
  seats?: HumanSeat[];
  myId?: string;
  simulation?: boolean;
  strategies?: Strategy[];
  countries?: CountryId[];
}

const AI_STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy'];

export function createPlayer(
  id: string,
  countryId: CountryId,
  name: string,
  isAI: boolean,
  style: Strategy,
  support = false,
  difficulty?: Difficulty,
): Player {
  const def = country(countryId);
  const start = { ...def.start };
  // v11.2 — 3단계 난이도(대칭 핸디캡). difficulty가 없으면 예전 support로 판정한다
  const diff = resolveDifficulty(difficulty, support);
  const rule = DIFFICULTY_RULES[diff];
  if (rule.startMoney !== 1) start.money = Math.round(start.money * rule.startMoney);
  if (rule.startFood) start.food = Math.max(1, start.food + rule.startFood);
  return {
    id,
    country: countryId,
    name,
    isAI,
    style,
    res: start,
    locked: zeroRes(),
    dev: 1,
    pendingBonus: {},
    prodBonus: zeroRes(),
    stars: 0,
    starBreak: { dev: 0, trade: 0, contract: 0, upkeep: 0, goal: 0, economy: 0, alliance: 0, betray: 0, aid: 0 },
    stats: { devs: 0, trades: 0, tradeOffers: 0, tradeSuccess: 0, contracts: 0, alliances: 0, betrayals: 0, bids: 0 },
    difficulty: diff,
    support: diff === 'easy',
    advisor: diff === 'easy',
    partners: [],
    goals: [],
    goal: null,
    allyIds: [],
    allySince: {},
    aidGiven: 0,
    aidTaken: 0,
    aidPairs: [],
    aidLastRound: {},
    betrayCount: 0,
    firstAllianceDone: false,
    noAllyUntil: 0,
    retaliationChoices: [],
    tradePartners: [],
    tradeCounts: {},
    routeCounts: {},
    alliedEver: [],
    alliancePaidPairs: [],
    retaliationPenalty: null,
    marketBought: {},
    tradedThisRound: [],
    rejectedOffers: [],
    foodShort: false,
    memory: [],
  };
}

export function createGame(opts: CreateOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const players: Player[] = [];

  if (opts.simulation) {
    const countries =
      opts.countries ?? shuffle(mulberry32(seed + 77), DEFAULT_POOL).slice(0, RULES.matchSize);
    countries.slice(0, RULES.matchSize).forEach((c, i) => {
      const style = opts.strategies?.[i] ?? AI_STYLES[i % AI_STYLES.length];
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, style));
    });
  } else if (opts.seats?.length) {
    for (const s of opts.seats) {
      const p = createPlayer(s.id, s.country, s.name, false, 'economy', !!s.support, s.difficulty);
      p.advisor = s.advisor ?? true;
      players.push(p);
    }
    const used = new Set(players.map((p) => p.country));
    const rest = DEFAULT_POOL.filter((c) => !used.has(c));
    let i = 0;
    while (players.length < RULES.matchSize && rest.length) {
      const c = rest.shift() as CountryId;
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, AI_STYLES[i % AI_STYLES.length]));
      i += 1;
    }
  } else {
    const aiCountries =
      opts.aiCountries ?? DEFAULT_POOL.filter((c) => c !== opts.myCountry).slice(0, RULES.matchSize - 1);
    const me = createPlayer('me', opts.myCountry, opts.myName?.trim() || '나', false, 'economy', !!opts.support, opts.difficulty);
    me.advisor = opts.advisor === undefined ? true : opts.advisor;
    players.push(me);
    aiCountries.forEach((c, i) => {
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, AI_STYLES[i % AI_STYLES.length]));
    });
  }

  const start: GameState = {
    version: SAVE_VERSION,
    seed,
    round: 0,
    maxRounds: opts.maxRounds ?? RULES.maxRounds,
    phase: 'play',
    players,
    relations: {},
    proposals: [],
    pendingDeal: null,
    leaderId: players[0]?.id ?? '',
    contract: contractForRound(seed, RULES.contract.rounds[0]),
    event: null,
    news: [],
    log: [],
    starLog: [],
    roundReport: null,
    turnOrder: [],
    startSeat: 0,
    turnIndex: 0,
    activeId: players[0]?.id ?? '',
    turnSerial: 0,
    myId: opts.myId ?? players[0]?.id ?? '',
    winnerIds: [],
    production: {},
    events: [],
    eventSeq: 0,
    starHistory: [],
    history: [],
    lastBetrayal: null,
    // v11.0 — 정세 연동 집계·외교 기억
    flow: emptyFlow(),
    flowBase: emptyFlow(),
    memoryUse: null,
  };
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      start.relations[relKey(players[i].id, players[j].id)] = emptyRelation();
    }
  }
  // 1라운드 선공 자리 — 시드 기반이지만 게임마다 달라진다
  start.startSeat = Math.floor(mulberry32(seed + 91)() * players.length);
  const rand = mulberry32(seed + 13);
  for (const p of players) {
    // v7.1 — 모든 국가에 같은 4장의 비밀임무를 제시하고 1장을 고른다(AI는 성향으로 고른다)
    p.goals = goalDefs()
      .filter((g) => !g.exclude.includes(p.country))
      .map((g) => g.id as string);
    if (p.isAI) p.goal = pickAIMission(p, rand);
  }
  const started = startRound(start, 1);
  if (!opts.simulation) started.phase = 'goal';
  return opts.simulation ? started : runAITurns(started);
}

/* ───────────── 기록 ───────────── */

function log(state: GameState, kind: LogEntry['kind'], text: string) {
  state.log.push({ round: state.round, kind, text });
  if (state.log.length > 240) state.log.splice(0, state.log.length - 240);
}

function news(
  state: GameState,
  icon: string,
  text: string,
  tone: NewsItem['tone'] = 'plain',
  extra?: Pick<NewsItem, 'trade'>,
  priority = 0,
) {
  state.news.push({
    id: `n-${state.round}-${state.turnSerial}-${state.news.length}`,
    round: state.round,
    icon,
    text,
    tone,
    priority,
    ...extra,
  });
  if (state.news.length > 60) state.news.splice(0, state.news.length - 60);
}

/**
 * 공통 이벤트 대기열에 사건을 넣는다 — 고유 ID(seq)와 발생 순서를 붙인다.
 * 화면은 seq가 커서보다 큰 사건만 모아 하나씩 처리하므로, 한 번의 AI 연쇄에서 여러 사건이 나도
 * 누락·중복이 없고, 라운드가 넘어가도 이전 사건이 지워지지 않는다.
 */
function pushEvent(
  state: GameState,
  kind: GameEventKind,
  audience: string,
  text: string,
  data?: GameEvent['data'],
) {
  state.eventSeq += 1;
  state.events.push({
    id: `e-${state.eventSeq}`,
    seq: state.eventSeq,
    round: state.round,
    kind,
    audience,
    text,
    data,
  });
  if (state.events.length > 140) state.events.splice(0, state.events.length - 140);
}

function pushBeat(
  state: GameState,
  key: string,
  icon: string,
  text: string,
  tone: 'good' | 'bad' | 'plain' = 'plain',
) {
  state.history = state.history ?? [];
  if (state.history.some((h) => h.key === key)) return;
  state.history.push({ key, round: state.round, icon, text, tone });
  if (state.history.length > 40) state.history.splice(0, state.history.length - 40);
}

function addStars(state: GameState, p: Player, source: keyof StarBreak, delta: number, note: string) {
  p.stars += delta;
  p.starBreak[source] = (p.starBreak[source] ?? 0) + delta;
  state.starLog.push({ round: state.round, playerId: p.id, source, delta, note });
  if (state.starLog.length > 160) state.starLog.splice(0, state.starLog.length - 160);
  if (delta !== 0) {
    log(state, 'star', `${country(p.country).flag} ${country(p.country).short} ⭐${delta > 0 ? '+' : ''}${delta} (${note})`);
  }
}

/* ───────────── 라운드 ───────────── */

export function turnOrderFor(state: GameState, round: number): string[] {
  const n = state.players.length;
  const start = (state.startSeat + round - 1) % n;
  const one: string[] = [];
  for (let i = 0; i < n; i += 1) one.push(state.players[(start + i) % n].id);
  return [...one, ...one];
}

/**
 * v11.0 — 행동 연동 정세 신호.
 * 직전 이벤트 이후 창(flowWindow)의 실제 행동에서 '어떤 기류가 강한지'를 계산한다.
 *  · 참가 4개국 전체 흐름(3종): 직접 무역 활발 → 호황 / 유지비 미달·교역 위축 → 불황 / 배신·갈등 → 보호무역
 *  · 특화국별 흐름(5종): 자금국(US·CN) / 에너지국(SA·ZA) / 기술국(KR·DE) / 식량국(BR·AU)
 *  · 자연 변수(대풍년·기후 재해)는 손대지 않는다
 * weight 는 기본 10에 더해질 값(최대 +10 → 최대 20). 확정 유도는 없다.
 */
export interface FlowSignal {
  id: string;
  /** 기본 가중치(10)에 더할 값 */
  add: number;
  /** R1·R4·R7에 보여 줄 한 줄(내가 밀어 올린 기류) */
  trend: string;
}

export function flowSignals(s: GameState): FlowSignal[] {
  const win = flowWindow(s);
  const prevEvent = RULES.eventRounds.filter((r) => r < s.round).pop();
  const rounds = prevEvent === undefined ? 1 : Math.max(1, s.round - prevEvent);
  const trades = win.trades / rounds;
  const upkeepFails = win.upkeepFails / rounds;
  const betrayals = win.betrayals / rounds;
  const specCount = (k: ResourceKey) => s.players.filter((p) => country(p.country).specialty === k).length;
  const act = (k: ResourceKey) => (win.spec[k].dev * 2 + win.spec[k].trade + win.spec[k].aid + win.spec[k].alliance) / rounds;
  const out: FlowSignal[] = [];
  const clampAdd = (v: number) => Math.max(0, Math.min(10, v));
  // 창에 아무 행동도 없으면 흐름을 말할 수 없다(예: R1 시작 직후·세이브 이어하기 첫 라운드)
  const actions =
    win.trades +
    win.upkeepFails +
    win.betrayals +
    (['money', 'food', 'energy', 'tech'] as ResourceKey[]).reduce(
      (sum, k) => sum + win.spec[k].dev + win.spec[k].trade + win.spec[k].aid + win.spec[k].alliance,
      0,
    );
  if (actions === 0) return [];

  /* v11.2 — v11.1에서 flow.trades가 '실질 교역 1건당 1'로 바뀐 뒤 실제 판 분포(2,100창 표본)로
   * 기준선을 다시 맞췄다. 창마다 행동 밀도가 달라(R2 1라운드 창 vs R5·R8 3라운드 창) 다가올 추첨
   * 라운드 기준으로 기준선을 고르고, 기준선을 넘은 만큼만 가중치(+2~10)로 더한다.
   *  · 이벤트별 평균 가중치가 비슷해 10종 분포가 고르게 유지된다(자연 변수 2종은 기준 가중치 10 그대로). */
  const nextEvent = RULES.eventRounds.find((r) => r >= s.round) ?? s.round;
  const byRound = (r2: number, r5: number, r8: number) => (nextEvent <= 2 ? r2 : nextEvent <= 5 ? r5 : r8);

  // ① 참가 4개국 전체 흐름
  const boomTh = byRound(3.2, 3.5, 4.4);
  if (trades > boomTh) out.push({ id: 'boom', add: clampAdd((trades - boomTh) * 3.8), trend: "교역이 활발해져 '세계 호황' 기류가 강해졌습니다." });
  const recTrades = byRound(2.8, 3.15, 3.9);
  const recUpkeep = byRound(0.15, 0.15, 0.2);
  if (upkeepFails > recUpkeep || trades < recTrades) {
    out.push({
      id: 'recession',
      // 두 요인 모두 0 이상만 더한다(교역이 적어도 유지비 실패가 없으면 그 항은 0)
      add: clampAdd(Math.max(0, upkeepFails - recUpkeep) * 10 + Math.max(0, recTrades - trades) * 2.6),
      trend: "유지비 부담과 교역 위축으로 '세계 불황' 기류가 강해졌습니다.",
    });
  }
  const betrayTh = byRound(0.1, 0.1, 0.1);
  if (betrayals > betrayTh) {
    out.push({
      id: 'protection',
      add: clampAdd(2 + (betrayals - betrayTh) * 7),
      trend: "배신과 갈등이 늘어 '보호무역' 기류가 강해졌습니다.",
    });
  }

  // ② 특화국별 흐름 — 그 특화국이 판에 있을 때만
  if (specCount('money') > 0) {
    const a = act('money');
    const th = byRound(4.6, 3.0, 3.0);
    if (a > th) out.push({ id: 'rate-hike', add: clampAdd((a - th) * 1.5), trend: "자금국이 시장을 키워 '금리 인상' 기류가 강해졌습니다." });
  }
  if (specCount('energy') > 0) {
    const a = act('energy');
    const th = byRound(3.8, 3.1, 2.8);
    if (a > th) out.push({ id: 'energy-rev', add: clampAdd((a - th) * 1.4), trend: "에너지 교역이 활발해 '에너지 혁명' 기류가 강해졌습니다." });
    else {
      const thLow = byRound(2.6, 2.4, 2.0);
      if (a < thLow || betrayals > betrayTh) {
        out.push({ id: 'oil-shock', add: clampAdd(2 + (thLow - a) * 2 + Math.max(0, betrayals - betrayTh) * 4), trend: "에너지를 쥔 채 움직임이 줄어 '유가 충격' 기류가 강해졌습니다." });
      }
    }
  }
  if (specCount('tech') > 0) {
    const a = act('tech');
    const th = byRound(4.8, 3.8, 3.3);
    if (a > th) out.push({ id: 'tech-rev', add: clampAdd((a - th) * 1.3), trend: "기술 교역·발전이 활발해 '기술 혁명' 기류가 강해졌습니다." });
  }
  if (specCount('food') > 0) {
    const a = act('food');
    const th = byRound(3.8, 3.1, 3.0);
    if (a > th) out.push({ id: 'tourism', add: clampAdd((a - th) * 1.4), trend: "식량국 교류가 늘어 '관광 특수' 기류가 강해졌습니다." });
  }
  return out.filter((x) => x.add >= 2);
}

/** 기본 가중치 10 + 행동 연동 신호 → 이벤트별 가중치(최소 10 · 최대 20) */
export function eventWeights(s: GameState): Record<string, number> {
  const w: Record<string, number> = {};
  for (const e of EVENT_POOL) w[e.id] = 10;
  for (const sig of flowSignals(s)) {
    if (sig.id in w) w[sig.id] = Math.min(20, w[sig.id] + sig.add);
  }
  return w;
}

/**
 * v11.0 — 가중 추첨. 시드·라운드·지금 집계로만 결정되므로 같은 판을 보는 모든 기기와
 * 시뮬레이션이 같은 결과를 본다(온라인 동기화 안전).
 */
function pickEventFlow(s: GameState, round: number, previousId: string | null): WorldEvent {
  const rand = mulberry32(s.seed + round * 7919);
  const weights = eventWeights(s);
  const pool = EVENT_POOL.filter((e) => e.id !== previousId);
  const list = pool.length ? pool : EVENT_POOL;
  const total = list.reduce((sum, e) => sum + (weights[e.id] ?? 10), 0);
  let roll = rand() * total;
  for (const e of list) {
    roll -= weights[e.id] ?? 10;
    if (roll <= 0) return e;
  }
  return list[list.length - 1] ?? EVENT_POOL[0];
}

/**
 * v11.0 — R1·R4·R7에 보여 줄 정세 기류 1줄.
 * 가장 강하게 밀어 올린 신호 하나만 고른다(확정 스포일러 아님 — 추첨 결과를 말하지 않는다).
 */
export function flowTrend(s: GameState): { id: string; text: string; tone: 'good' | 'bad' | 'plain' } | null {
  // v11.5 — 직전 정세(lastEventId)는 다음 추첨에서 제외되므로 기류 예고에서도 뺀다
  //         (R2에 뜬 정세가 R4 예고에 다시 나오고 정작 R5 추첨에서는 빠지는 모순 방지)
  const list = [...flowSignals(s)].filter((x) => x.id !== s.lastEventId).sort((a, b) => b.add - a.add);
  const top = list[0];
  if (!top || top.add < 2) return null;
  const good = top.id === 'boom' || top.id === 'energy-rev' || top.id === 'tech-rev' || top.id === 'tourism';
  const bad = top.id === 'recession' || top.id === 'protection' || top.id === 'oil-shock' || top.id === 'rate-hike';
  return { id: top.id, text: top.trend, tone: good ? 'good' : bad ? 'bad' : 'plain' };
}

export function startRound(state: GameState, round: number): GameState {
  const next: GameState = structuredClone(state);
  next.round = round;
  next.phase = 'play';
  // 지난 라운드에 온 제안은 이번 라운드까지 응답할 수 있다(라운드 전환으로 사라지지 않게)
  next.proposals = (state.proposals ?? []).filter((p) => round - p.round <= 1);
  next.turnOrder = turnOrderFor(next, round);
  next.turnIndex = -1;
  next.activeId = next.turnOrder[0];
  next.roundReport = state.roundReport;

  /* v11.2 — 직전 정세 id를 이벤트 없는 라운드에도 보존한다.
   * 예전에는 R3·R4에 next.event = null로 비워 R5 추첨이 직전 이벤트를 몰랐다(연속 중복 가능).
   * 이제 R2→R5→R8 추첨이 모두 lastEventId로 직전 이벤트를 제외한다. */
  next.event = isEventRound(round) ? pickEventFlow(next, round, next.lastEventId ?? null) : null;
  // v11.0 — 이벤트 추첨 창의 기준점을 지금 집계로 옮긴다(다음 추첨은 이 이후 행동만 본다)
  if (isEventRound(round)) {
    next.flowBase = structuredClone(next.flow ?? emptyFlow());
    if (next.event?.id) next.lastEventId = next.event.id;
  }
  // v10.0 — 이번 라운드 황금 항로(무작위 1쌍). 시드+라운드로만 정해 모든 기기가 같은 쌍을 본다
  next.goldenRoute = goldenRouteFor(next.seed, round, next.players.map((p) => p.id));

  const bidRound = nextBidRound(round);
  next.contract = contractForRound(next.seed, bidRound ?? RULES.contract.rounds[RULES.contract.rounds.length - 1]);
  if (bidRound === null) next.contract.resolved = true;

  next.production = {};
  for (const p of next.players) {
    // v11.0 — 유효 라운드가 지난 외교 기억은 지운다
    pruneMemories(p, round);
    // 지난 라운드 발전 보너스를 이번 라운드부터 적용
    for (const k of RES_KEYS) {
      const add = p.pendingBonus[k] ?? 0;
      if (add) p.prodBonus[k] += add;
    }
    p.pendingBonus = {};

    const prod = productionOf(next, p);
    next.production[p.id] = prod;
    for (const k of RES_KEYS) p.res[k] = Math.max(0, p.res[k] + prod[k]);

    p.locked = zeroRes();
    p.marketBought = {};
    p.marketSold = {};
    p.tradedThisRound = [];
    p.rejectedOffers = p.rejectedOffers.filter((r) => round - r.round <= 1);
    p.foodShort = p.res.food < upkeepFor(state, p, round).food;
    if (p.retaliationPenalty && p.retaliationPenalty.round < round) p.retaliationPenalty = null;
  }

  log(next, 'event', `R${round} 시작`);
  if (next.proposals.length) {
    news(next, '📨', `지난 제안 ${next.proposals.length}건 · 이번 라운드까지`, 'plain');
  }
  if (next.event) {
    news(next, next.event.icon, `R${round} ${next.event.title} — ${next.event.detail}`, next.event.tone);
  }
  // v11.0 — R1·R4·R7에는 지금 흐름이 가장 강하게 밀어 올린 기류 1줄만 알린다(추첨 결과는 말하지 않는다)
  if (round === 1 || round === 4 || round === 7) {
    const trend = flowTrend(next);
    if (trend) news(next, '📡', trend.text, trend.tone, undefined, 1);
  }
  if (next.goldenRoute && next.goldenRoute[0]) {
    const ga = playerOf(next, next.goldenRoute[0]);
    const gb = playerOf(next, next.goldenRoute[1]);
    news(next, '✨', `황금 항로 ${country(ga.country).short}↔${country(gb.country).short} · 제안 시 💰+${GOLDEN_ROUTE_BONUS}`, 'good', undefined, 1);
  }
  if (isBidRound(round)) {
    // v11.1 — 입찰 공고 팝업은 라운드 시작(AI 차례)에 띄우지 않는다.
    //         화면이 플레이어의 차례가 왔을 때 그 라운드 1회만 띄운다(상단 배너·속보는 그대로).
    news(next, '🏆', `R${round} ${next.contract.title} 입찰 · 최소 ${next.contract.minBid}개`, 'plain');
  } else if (bidRound) {
    news(next, '📜', `다음 계약 R${bidRound} · ${next.contract.title}`, 'plain');
  }

  return advanceTurn(next);
}

export function advanceTurn(state: GameState): GameState {
  const s = state;
  s.turnIndex += 1;
  if (s.turnIndex >= s.turnOrder.length) return settleRound(s);
  s.activeId = s.turnOrder[s.turnIndex];
  return s;
}

export function settleRound(state: GameState): GameState {
  const next = structuredClone(state);
  const c = next.contract;
  const before: Record<string, number> = {};
  for (const p of next.players) before[p.id] = p.stars;
  const lines: string[] = [];

  // 1) 특별 계약 — 3·6·9라운드 종료 시 동시 공개
  let winnerId: string | null = null;
  let bidTotal = 0;
  if (c && c.round === next.round && isBidRound(next.round) && !c.resolved) {
    const rotation = new Map<string, number>();
    next.turnOrder.forEach((id, i) => {
      if (!rotation.has(id)) rotation.set(id, i);
    });
    const entries = Object.entries(c.bids).filter(([, q]) => q >= c.minBid);
    bidTotal = Object.values(c.bids).reduce((s, q) => s + q, 0);
    entries.sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const starsDiff = playerOf(next, a[0]).stars - playerOf(next, b[0]).stars;
      if (starsDiff !== 0) return starsDiff;
      return (rotation.get(a[0]) ?? 99) - (rotation.get(b[0]) ?? 99);
    });
    winnerId = entries.length ? entries[0][0] : null;

    for (const p of next.players) {
      const locked = p.locked[c.resource] ?? 0;
      if (p.id === winnerId) {
        addStars(next, p, 'contract', c.reward, `${c.title} 수주`);
        p.stats.contracts += 1;
        // v8.0 사우디 능력 — 에너지 특별 계약 수주 시 추가 자금
        let saNote = '';
        if (p.country === 'SA' && c.resource === 'energy') {
          p.res.money += SA_ENERGY_CONTRACT_MONEY;
          saNote = ` · 에너지 계약 보너스 💰+${SA_ENERGY_CONTRACT_MONEY}`;
        }
        lines.push(`${country(p.country).flag}${country(p.country).short} ${c.title} 수주 ⭐+${c.reward}${saNote}`);
        news(next, '🏆', `${country(p.country).flag} ${country(p.country).short}, ${c.title} 수주 ⭐+${c.reward}${saNote}`, 'good', undefined, 2);
        pushBeat(next, `contract-${next.round}`, '🏆', `${country(p.country).short}, ${c.title} 수주 ⭐+${c.reward}`, 'good');
      } else if (locked > 0) {
        p.res[c.resource] += locked;
      }
      p.locked = zeroRes();
    }
    c.resolved = true;
    if (!winnerId) {
      lines.push(`${c.title} — 입찰한 나라가 없어 유찰`);
      news(next, c.icon, `${c.title} 유찰`, 'plain');
    }
  }

  // 2) 국민 유지비 — v6.4 점진적 4자원 표.
  //    v11.3 — 부족 자원은 0으로 차감, 별은 부족 자원 1~2종 ⭐−1 · 3종 이상 ⭐−2 (난이도 공통)
  const upkeep: Record<string, boolean> = {};
  for (const p of next.players) {
    const need = upkeepFor(next, p);
    const short = RES_KEYS.filter((k) => p.res[k] < need[k]);
    const ok = short.length === 0;
    upkeep[p.id] = ok;
    for (const k of RES_KEYS) p.res[k] = Math.max(0, p.res[k] - need[k]);
    p.foodShort = short.includes('food');
    if (!ok) {
      const lack = short.map((k) => RES_ICON[k]).join('·');
      const starPen = short.length >= 3 ? -2 : RULES.stars.upkeepFail;
      const starTxt = `⭐−${Math.abs(starPen)}`;
      if (!next.flow) next.flow = emptyFlow();
      next.flow.upkeepFails += 1;
      addStars(next, p, 'upkeep', starPen, `${lack} 유지 실패`);
      lines.push(`${country(p.country).flag}${country(p.country).short} ${lack} 유지비 부족 ${starTxt}`);
      news(next, '⚠️', `${country(p.country).flag} ${country(p.country).short}, ${lack} 유지비 부족 ${starTxt}`, 'bad');
      pushBeat(next, `upkeep-${next.round}-${p.id}`, '⚠️', `${country(p.country).short}, 유지비 부족 ${starTxt}`, 'bad');
      pushEvent(
        next,
        'upkeepShort',
        p.id,
        `${country(p.country).flag} ${country(p.country).short} 유지비 부족 — ${lack} · ${starTxt}`,
        { short, star: starPen },
      );
    }
  }
  // 대답하지 않은 보복 결정은 이 라운드로 끝난다
  for (const p of next.players) {
    p.retaliationChoices = (p.retaliationChoices ?? []).filter((c) => c.round > next.round);
  }

  const starDelta: Record<string, number> = {};
  for (const p of next.players) starDelta[p.id] = p.stars - (before[p.id] ?? 0);

  const bidRows = c && c.round === next.round ? c.submitted.map((id) => ({ id, country: playerOf(next, id).country, qty: c.bids[id] ?? 0 })) : [];
  if (bidRows.length && c) {
    pushEvent(next, 'bidResult', 'all', `R${next.round} ${c.title} 입찰 결과`, {
      title: c.title,
      icon: c.icon,
      resource: c.resource,
      reward: c.reward,
      winnerId,
      bids: bidRows,
    });
  }
  const report: RoundReport = {
    round: next.round,
    contractWinnerId: winnerId,
    contractTitle: c?.title ?? '',
    contractIcon: c?.icon,
    contractBids: bidRows.length ? bidRows : undefined,
    contractResource: c?.resource,
    contractReward: c?.reward ?? 0,
    contractBidTotal: bidTotal,
    contractBidders: c && c.round === next.round ? c.submitted.length : 0,
    upkeep,
    starDelta,
    lines,
  };
  next.roundReport = report;
  // v9.1 — 라운드 종료 시점의 총 별 스냅샷(결과 화면 ⭐ 추이 차트)
  next.starHistory = [
    ...(next.starHistory ?? []),
    { round: next.round, stars: Object.fromEntries(next.players.map((p) => [p.id, p.stars])) },
  ];
  if (next.starHistory.length > 24) next.starHistory.splice(0, next.starHistory.length - 24);
  log(next, 'result', `R${next.round} 정산 — ${lines.join(' / ') || '특이사항 없음'}`);
  news(next, '📋', `R${next.round} 정산 — ${lines[0] ?? '특이사항 없음'}`, 'plain');

  // 3) 다음 라운드 — v6.3은 조기 종료 없이 항상 10라운드까지 완주한다
  if (next.round >= next.maxRounds) return finishGame(next, 'rounds');
  void starRank;
  return startRound(next, next.round + 1);
}

export function finishGame(state: GameState, reason: 'stars' | 'rounds'): GameState {
  const next = structuredClone(state);
  // 비밀 목표는 게임이 끝날 때 공개·합산한다
  next.goalResults = {};
  const goalCtx = { opponents: next.players.length - 1 };
  for (const p of next.players) {
    const def = goalDef(p.goal);
    const done = def ? def.done(p, goalCtx) : false;
    next.goalResults[p.id] = done;
    // 목표별 보상 별 — v7.0: 계약왕 3/4 비교 등 목표별 스위치를 반영한다
    if (done && def) addStars(next, p, 'goal', goalBonus(def), `비밀 목표: ${def.label}`);
  }
  // 경제력(자원 환산 가치) 1위 ⭐+1 — 동률이면 해당 국가 모두
  next.economyFinal = {};
  for (const p of next.players) next.economyFinal[p.id] = economyWorth(p.res);
  // 공개 경쟁상 3종 — 경제(자원 환산)·무역(교역 성사 횟수)·원조(제공+요청 성사 횟수)
  // 단독 1위든 동률 1위든 수상국 모두 ⭐+1. 최소 1회 기준을 넘은 나라만 후보가 된다.
  const awards: NonNullable<GameState['awards']> = {} as NonNullable<GameState['awards']>;
  const rows: { key: 'economy' | 'trade' | 'aid'; source: keyof StarBreak; label: string; min: number }[] = [
    { key: 'economy', source: 'economy', label: '경제 1위', min: 1 },
    { key: 'trade', source: 'tradeAward', label: '무역 1위', min: 1 },
    { key: 'aid', source: 'aidAward', label: '원조 1위', min: 1 },
  ];
  for (const row of rows) {
    const metric: Record<string, number> = {};
    for (const p of next.players) {
      metric[p.id] =
        row.key === 'economy'
          ? next.economyFinal?.[p.id] ?? 0
          : row.key === 'trade'
            ? p.stats.trades
            : /* v8.0 — 원조 1위는 '제공 성공'만 센다 */
              p.aidGiven;
    }
    const top = Math.max(...Object.values(metric));
    const ids = top >= row.min ? next.players.filter((p) => metric[p.id] === top).map((p) => p.id) : [];
    const tie = ids.length > 1;
    const star = ids.length ? AWARD_STAR : 0;
    awards[row.key] = { ids, star, tie, metric };
    if (star > 0) {
      for (const id of ids) {
        addStars(next, playerOf(next, id), row.source, star, `${row.label} ${tie ? '공동 1위' : '1위'} ${top}`);
      }
    }
    if (ids.length) {
      const names = ids
        .map((id) => `${country(playerOf(next, id).country).flag}${country(playerOf(next, id).country).short}`)
        .join(' · ');
      news(next, tie ? '🎖️' : '🏅', `${row.label} — ${names} ⭐+${star} (${top})`, 'good');
    }
  }
  next.awards = awards;

  const max = Math.max(...next.players.map((p) => p.stars));
  let top = next.players.filter((p) => p.stars === max);
  // 최종 별 동점 → 경제력이 높은 나라가 단독 우승 (경제력까지 같아야 공동 우승)
  if (top.length > 1) {
    const best = Math.max(...top.map((p) => next.economyFinal?.[p.id] ?? 0));
    const refined = top.filter((p) => (next.economyFinal?.[p.id] ?? 0) === best);
    if (refined.length < top.length) {
      top = refined;
      next.tiebreak = { reason: 'economy', ids: refined.map((p) => p.id) };
      const names = refined
        .map((p) => `${country(p.country).flag}${country(p.country).short}`)
        .join(' · ');
      log(next, 'result', `최종 별 동점 — 경제력 우위 ${names} 우승`);
      news(next, '⚖️', `최종 별 동점 — 경제력 우위 ${names} 우승`, 'good');
    } else {
      next.tiebreak = null;
    }
  } else {
    next.tiebreak = null;
  }
  const winnerIdSet = new Set(top.map((p) => p.id));
  next.winnerIds = next.players.filter((p) => winnerIdSet.has(p.id)).map((p) => p.id);
  next.phase = 'finished';
  next.endedReason = reason;
  const champion = top[0] ? country(top[0].country).short : '';
  if (champion) {
    pushBeat(
      next,
      'final',
      '🏆',
      `${top.map((p) => country(p.country).short).join(' · ')} 우승 ⭐${top[0]?.stars ?? 0}`,
      'good',
    );
  }
  const names = next.winnerIds.map(
    (id) => `${country(playerOf(next, id).country).flag}${country(playerOf(next, id).country).short} ⭐${playerOf(next, id).stars}`,
  );
  log(next, 'result', `최종 결과: ${names.join(' · ')} (${next.maxRounds}라운드 완주)`);
  return next;
}

/* ───────────── 행동 ───────────── */

interface Step {
  ok: boolean;
  state: GameState;
  message: string;
  /** 턴을 소모하는 주요 행동인가 */
  major: boolean;
}

function fail(state: GameState, message: string): Step {
  return { ok: false, state, message, major: false };
}

export function applyAction(state: GameState, action: Action, actorId?: string, autoAI = true): ActionResult {
  const work = structuredClone(state);
  const id = actorId ?? state.activeId;
  const step = performAction(work, action, id);
  if (!step.ok) return { ok: false, state, message: step.message };
  let next = step.state;
  markLastAction(next, id, action, step.major);
  // 협상이 새로 열리면(pendingDeal) 그 협상을 만든 행동의 턴 넘김을 보류한다.
  // 상대가 응답해 협상이 최종 종료(pendingDeal === null)된 직후에만 넘긴다 — 그래야 라운드 마지막 턴에서도
  // 응답 전에 settleRound가 돌지 않는다.
  const dealClosed = !!state.pendingDeal && !next.pendingDeal;
  if (step.major) {
    if (!next.pendingDeal) {
      next = advanceTurn(next);
      if (autoAI) next = runAITurns(next);
    }
  } else if (dealClosed) {
    // 보류했던 턴 넘김 — 협상이 최종 종료된 지금 실행하고 AI 연쇄로 넘긴다
    next = advanceTurn(next);
    if (autoAI) next = runAITurns(next);
  } else if (autoAI && state.phase === 'play' && next.phase === 'play' && !next.pendingDeal) {
    // 턴 무료 응답(수락·거절·역제안) 뒤 AI 연쇄가 멈춰 있으면 이어서 진행한다
    // (phase 'goal' → 'play' 전환 직후에는 돌리지 않는다 — 화면의 브리핑 [확인] 뒤에 진행)
    next = runAITurns(next);
  }
  syncLeader(next);
  next.turnSerial = state.turnSerial + 1;
  return { ok: true, state: next, message: step.message };
}

/** 선두가 바뀌면 중요 속보 — 일반 소식에 덮이지 않도록 우선순위 2 */
function syncLeader(state: GameState) {
  if (state.phase === 'finished') return;
  const leader = starRank(state)[0];
  if (!leader) return;
  if (state.leaderId && state.leaderId !== leader.id && leader.stars > 0) {
    news(
      state,
      '👑',
      `${country(leader.country).flag} ${country(leader.country).short}, 선두 탈환 — ⭐${leader.stars}`,
      'good',
      undefined,
      2,
    );
    pushBeat(state, `leader-${state.round}-${leader.id}`, '👑', `${country(leader.country).short}, 선두 탈환 ⭐${leader.stars}`, 'good');
  }
  state.leaderId = leader.id;
}

/** 주요 행동을 국가 카드용 한 줄로 — 턴을 쓰는 행동만 남긴다 */
function actionLabel(action: Action): string {
  switch (action.type) {
    case 'dev':
      return '🏭 발전';
    case 'market':
      return sumPartial(action.buys ?? {}) > 0 ? '🛒 시장 사기' : '🛒 시장 팔기';
    case 'tradeOffer':
      return '🤝 무역';
    case 'bid':
      return '🏆 입찰';
    case 'allianceOffer':
      return '🌐 동맹';
    case 'betray':
      return '⚔️ 배신';
    case 'aidOffer':
      return '🎁 원조';
    case 'retaliate':
      return '🛡️ 보복';
    case 'pass':
      return '⏭️ 패스';
    default:
      return '';
  }
}

function markLastAction(state: GameState, actorId: string, action: Action, major: boolean) {
  if (!major) return;
  const label = actionLabel(action);
  if (!label) return;
  const p = state.players.find((x) => x.id === actorId);
  if (p) p.lastAction = label;
}

/** 남아공 발전 보너스 자원 — 더 부족한 쪽 */
export function zaBonusPick(p: Player): 'energy' | 'tech' {
  if (p.res.energy < p.res.tech) return 'energy';
  if (p.res.tech < p.res.energy) return 'tech';
  return 'energy';
}

function performAction(state: GameState, action: Action, actorId: string): Step {
  const s = state;
  const actor = playerOf(s, actorId);

  if (action.type === 'setGoal') {
    if (s.phase !== 'goal') return fail(s, '지금은 목표를 고를 수 없습니다.');
    if (!actor.goals.includes(action.goal)) return fail(s, '고를 수 없는 목표입니다.');
    actor.goal = action.goal;
    log(s, 'info', `${actor.name} 비밀 목표를 정했습니다.`);
    const humans = s.players.filter((p) => !p.isAI);
    if (humans.every((p) => p.goal)) {
      s.phase = 'play';
      news(s, '🎯', 'R1 시작', 'plain');
      // v10.2 — R1 시작 직후의 AI 첫 턴은 화면이 세계 정세 브리핑 [확인] 뒤에 진행한다.
      //  (여기서 바로 runAITurns를 돌리면 AI가 첫 턴을 잡은 판에서 협상 창이 브리핑을 덮는다)
    }
    return { ok: true, state: s, message: '목표 선택 완료', major: false };
  }

  if (s.phase !== 'play') return fail(s, '지금은 행동할 수 없습니다.');
  // AI가 건 즉시 협상에 먼저 응답해야 한다 — 응답은 턴을 쓰지 않는다
  if (s.pendingDeal && !action.type.startsWith('deal')) {
    return fail(s, '진행 중인 협상이 있습니다 — 수락·역제안·거절을 먼저 정해 주세요.');
  }

  const requireTurn = (): Step | null =>
    actor.id === s.activeId ? null : fail(s, '다른 나라 차례입니다.');

  switch (action.type) {
    case 'pass': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      log(s, 'info', `${actor.name} 차례를 넘겼습니다.`);
      news(s, '⏭', `${country(actor.country).flag}${country(actor.country).short} 패스`, 'plain');
      return { ok: true, state: s, message: '차례를 넘겼습니다.', major: true };
    }

    case 'dev': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      if (actor.dev >= RULES.dev.max) return fail(s, '국가 발전이 이미 최대(Lv.5)입니다.');
      const cost = devCost(s, actor);
      if (!canPay(actor, cost)) return fail(s, `발전 비용이 부족합니다 (💰${cost.money} ⚡${cost.energy} 🔬${cost.tech}).`);
      pay(actor, cost);
      actor.dev += 1;
      actor.stats.devs += 1;

      const specialty: ResourceKey =
        actor.country === 'ZA' ? action.bonusPick ?? zaBonusPick(actor) : country(actor.country).specialty;
      const qty = country(actor.country).devQty ?? 1;

      // v8.0 — Lv.3 도달 시 전략 분기: A 경제 성장형(특화 생산 +1) / B 국제 영향력형(별 +1 추가, 생산 증가 없음)
      const branch: 'growth' | 'influence' | null =
        actor.dev === 3 ? (action.branch ?? 'growth') : null;
      bumpFlow(s, 'dev', actor);
      if (branch !== 'influence') actor.pendingBonus[specialty] = (actor.pendingBonus[specialty] ?? 0) + qty;
      if (branch) actor.branchChoice = branch;

      let reward = devStarReward(actor.dev);
      if (branch === 'influence') reward += BRANCH_INFLUENCE_STAR;
      addStars(s, actor, 'dev', reward, `국가 발전 Lv.${actor.dev}`);
      log(
        s,
        'dev',
        `${actor.name} 국가 발전 → Lv.${actor.dev} ⭐+${reward}${
          branch === 'influence'
            ? ' · 국제 영향력형(별 +1, 생산 +1 없음)'
            : ` · 다음 라운드부터 ${RES_NAME[specialty]} 생산 +${qty}`
        }`,
      );
      news(
        s,
        '🏭',
        `${country(actor.country).flag} ${country(actor.country).short}, 발전 Lv.${actor.dev} ⭐+${reward}${
          branch === 'influence' ? ' · 🌐 영향력형' : ''
        }`,
        'good',
      );
      return { ok: true, state: s, message: `국가 발전 Lv.${actor.dev} · ⭐+${reward}`, major: true };
    }

    case 'tradeOffer': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '상대를 찾을 수 없습니다.');
      if (!canPay(actor, action.give)) return fail(s, '내줄 자원이 부족합니다.');
      if (!sumPartial(action.give)) return fail(s, '내놓을 자원을 정해 주세요.');
      if (!sumPartial(action.want)) return fail(s, '받을 자원을 정해 주세요.');
      if (!canPay(target, action.want)) return fail(s, `${target.name}이(가) 그만큼은 가지고 있지 않습니다.`);

      actor.stats.tradeOffers += 1;

      if (target.isAI) {
        const verdict = aiTradeVerdict(s, target, actor, action.give, action.want);
        if (verdict.verdict === 'accept') {
          const fresh = finalizeTrade(s, actor, target, action.give, action.want, actor.id);
          return {
            ok: true,
            state: s,
            message: `${target.name} 수락! 무역 성사${fresh.length ? ` · 신규 교역 ⭐+2` : ''}`,
            major: true,
          };
        }
        if (verdict.verdict === 'counter') {
          const cGive = verdict.give ?? {};
          const cWant = verdict.want ?? {};
          if (actor.isAI) {
            // 역제안: 상대가 cGive를 주고 cWant를 받는다 → 제안자는 cWant를 주고 cGive를 받는다
            const second = aiTradeVerdict(s, actor, target, cWant, cGive);
            if (second.verdict === 'accept' && canPay(actor, cWant) && canPay(target, cGive)) {
              const fresh = finalizeTrade(s, actor, target, cWant, cGive, actor.id);
              return {
                ok: true,
                state: s,
                message: `${target.name} 역제안 수락! 무역 성사${fresh.length ? ' · 신규 교역 ⭐+2' : ''}`,
                major: true,
              };
            }
            log(s, 'trade', `${actor.name}이(가) ${target.name}의 역제안을 거절했습니다.`);
            news(s, '❌', `${country(actor.country).flag}${country(actor.country).short}, 역제안 거절`, 'plain');
            return { ok: true, state: s, message: `${target.name}의 역제안 거절 — 이번 턴은 소모됩니다.`, major: true };
          }
          // 사람 플레이어에게는 그 자리에서 역제안 확인 창 — 수락/거절은 턴 무료
          // v11.2 — 최초 제안자(actor)의 originId를 보존해 수락 시 황금 항로 보너스가 제안자에게 가게 한다
          s.pendingDeal = {
            originId: actor.id,
            fromId: target.id,
            toId: actor.id,
            kind: 'trade',
            give: cGive,
            want: cWant,
            chain: 1,
            note: verdict.note ?? '조건을 조금 바꿔 보겠습니다.',
            counterLeft: 0,
          };
          log(s, 'trade', `${target.name} → ${actor.name} 역제안: ${verdict.note ?? ''}`);
          news(
            s,
            '↩️',
            `${country(target.country).flag}${country(target.country).short}, ${country(actor.country).flag}${country(actor.country).short} 제안에 역제안 — ${verdict.note ?? ''}`,
            'warn',
            undefined,
            2,
          );
          return { ok: true, state: s, message: `${target.name}의 역제안 — 지금 바로 수락/거절을 고르세요.`, major: true };
        }
        target.rejectedOffers.push({ key: offerKey(actor.id, action.give, action.want), round: s.round });
        log(s, 'trade', `${target.name}이(가) ${actor.name}의 무역 제안을 거절했습니다.`);
        news(s, '❌', `${country(target.country).flag}${country(target.country).short}, ${country(actor.country).flag}${country(actor.country).short} 제안 거절`, 'plain');
        pushEvent(
          s,
          'tradeRefused',
          actor.id,
          `${country(target.country).short} 무역 제안 거절 — ${verdict.reason ?? '조건이 내게 불리합니다.'}`,
          {
            fromId: actor.id,
            toId: target.id,
            kind: 'trade',
            give: action.give,
            want: action.want,
            reason: verdict.reason,
            memory: memoryNote(s, target.id, actor.id),
          },
        );
        return { ok: true, state: s, message: `${target.name} 거절 — 이번 턴은 소모됩니다.`, major: true };
      }

      // 사람에게도 편지함에 쌓지 않고 그 자리에서 협상 창을 띄운다 — AI·사람 같은 즉시 협상 방식
      s.pendingDeal = {
        originId: actor.id,
        fromId: actor.id,
        toId: target.id,
        kind: 'trade',
        give: action.give,
        want: action.want,
        chain: 0,
        note: '',
        counterLeft: RULES.maxCounterChain,
      };
      log(s, 'trade', `${actor.name} → ${target.name} 무역 제안: ${resToText(action.give)} ↔ ${resToText(action.want)}`);
      news(
        s,
        '🤝',
        `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 무역 협상`,
        'plain',
        undefined,
        1,
      );
      return {
        ok: true,
        state: s,
        message: actor.isAI ? `${target.name}의 무역 제안 — 지금 협상하세요.` : `${target.name}의 응답을 기다립니다.`,
        major: true,
      };
    }

    case 'market': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const buys = action.buys ?? {};
      const sells = action.sells ?? {};
      const totalBuy = sumPartial(buys);
      const totalSell = sumPartial(sells);
      if (!totalBuy && !totalSell) return fail(s, '사고팔 자원을 정해 주세요.');
      if (totalBuy && totalSell) return fail(s, '시장에서는 한 턴에 사기와 팔기 중 하나만 할 수 있습니다.');
      if ((buys.money ?? 0) || (sells.money ?? 0)) return fail(s, '자금은 시장에서 사고팔 수 없습니다.');
      // v10.1 — 한 번의 시장 거래(1턴)에는 딱 1가지 자원만 사거나 팔 수 있다
      const kinds = RES_KEYS.filter((k) => (Math.floor(buys[k] ?? 0) > 0) || (Math.floor(sells[k] ?? 0) > 0));
      if (kinds.length > 1) return fail(s, '시장 거래는 한 번에 한 가지 자원만 할 수 있습니다.');

      let cost = 0;
      for (const k of RES_KEYS) {
        const q = Math.floor(buys[k] ?? 0);
        if (q < 0) return fail(s, '수량을 확인해 주세요.');
        if (q === 0) continue;
        const limit = marketLimitFor(k);
        const left = limit - (actor.marketBought[k] ?? 0);
        if (q > left) return fail(s, `${RES_NAME[k]} 매수는 라운드당 ${limit}개까지입니다 (남은 ${Math.max(0, left)}개).`);
        cost += marketBuyPrice(s, actor, k) * q;
      }
      let income = 0;
      for (const k of RES_KEYS) {
        const q = Math.floor(sells[k] ?? 0);
        if (q < 0) return fail(s, '수량을 확인해 주세요.');
        if (q === 0) continue;
        // v7.1 — 매도도 라운드당 한도(🌾4 ⚡3 🔬3)를 둔다
        const limit = marketSellLimitFor(k);
        const left = sellLeftFor(actor.marketSold, k);
        if (q > left) return fail(s, `${RES_NAME[k]} 매도는 라운드당 ${limit}개까지입니다 (남은 ${left}개).`);
        if (actor.res[k] < q) return fail(s, `${RES_NAME[k]}이(가) 부족합니다.`);
        income += marketSellPrice(s, actor, k) * q;
      }
      if (actor.res.money + income < cost) return fail(s, `자금이 부족합니다 (매수 💰${cost} · 매도 +💰${income}).`);

      for (const k of RES_KEYS) {
        const q = Math.floor(buys[k] ?? 0);
        if (!q) continue;
        actor.res[k] += q;
        actor.marketBought[k] = (actor.marketBought[k] ?? 0) + q;
      }
      for (const k of RES_KEYS) {
        const q = Math.floor(sells[k] ?? 0);
        if (!q) continue;
        actor.res[k] -= q;
        actor.marketSold = actor.marketSold ?? {};
        actor.marketSold[k] = (actor.marketSold[k] ?? 0) + q;
      }
      actor.res.money = actor.res.money + income - cost;

      const boughtText = RES_KEYS.filter((k) => (buys[k] ?? 0) > 0)
        .map((k) => `${RES_NAME[k]} ${buys[k]}`)
        .join(' ');
      const soldText = RES_KEYS.filter((k) => (sells[k] ?? 0) > 0)
        .map((k) => `${RES_NAME[k]} ${sells[k]}`)
        .join(' ');
      log(s, 'market', `${actor.name} 시장 — ${boughtText ? `매수 ${boughtText} (💰${cost})` : ''}${boughtText && soldText ? ' · ' : ''}${soldText ? `매도 ${soldText} (+💰${income})` : ''}`);
      news(s, '🛒', `${country(actor.country).flag} ${country(actor.country).short} 시장 거래`, 'plain');
      return {
        ok: true,
        state: s,
        message: `시장 거래 완료${boughtText ? ` · 매수 ${boughtText}` : ''}${soldText ? ` · 매도 ${soldText}` : ''}`,
        major: true,
      };
    }

    case 'bid': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const c = s.contract;
      if (!bidOpen(s)) return fail(s, '특별 계약 입찰은 3·6·9라운드에만 열립니다.');
      if (c.submitted.includes(actor.id)) return fail(s, '이미 입찰했습니다 — 증액·취소는 할 수 없습니다.');
      const qty = Math.floor(action.qty);
      if (!Number.isFinite(qty) || qty < c.minBid) return fail(s, `최소 ${c.minBid}개부터 입찰할 수 있습니다.`);
      if (actor.res[c.resource] < qty) return fail(s, `${RES_NAME[c.resource]}이(가) ${qty - actor.res[c.resource]}개 부족합니다.`);
      actor.res[c.resource] -= qty;
      actor.locked[c.resource] += qty;
      c.bids[actor.id] = qty;
      c.submitted.push(actor.id);
      actor.stats.bids += 1;
      log(s, 'contract', `${actor.name} ${c.title} 비공개 입찰 완료`);
      news(s, '🔒', `${country(actor.country).flag} ${country(actor.country).short}, ${c.title} 입찰 완료`, 'plain');
      return {
        ok: true,
        state: s,
        message: `${c.title}에 ${qty}개 비공개 입찰 — 라운드 종료 시 공개`,
        major: true,
      };
    }

    case 'allianceOffer': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '상대를 찾을 수 없습니다.');
      // v8.5 — 제안 단계도 양쪽(제안자·상대) 외교 고립과 두 나라 관계를 한 기준으로 본다
      const allyBlocked = allianceBlock(s, actor, target);
      if (allyBlocked) return fail(s, allyBlocked);

      if (target.isAI) {
        const verdict = aiAllianceVerdict(s, target, actor);
        if (!verdict.ok) {
          log(s, 'alliance', `${target.name}이(가) ${actor.name}의 동맹 제안을 거절했습니다.`);
          news(s, '❌', `${country(target.country).flag}${country(target.country).short}, 동맹 제안 거절 — ${verdict.reason}`, 'plain');
          pushEvent(s, 'tradeRefused', actor.id, `${country(target.country).short} 동맹 제안 거절 — ${verdict.reason}`, {
            fromId: actor.id,
            toId: target.id,
            kind: 'alliance',
            reason: verdict.reason,
          });
          return { ok: true, state: s, message: `${target.name} 거절 — ${verdict.reason} 이번 턴은 소모됩니다.`, major: true };
        }
        const slot = (actor.allyIds ?? []).length;
        formAlliance(s, actor, target);
        const sb = country(target.country).specialty;
        const sa = country(actor.country).specialty;
        const sb2 = allianceSignBonus(sb, slot);
        const sa2 = allianceSignBonus(sa, (target.allyIds ?? []).length - 1);
        return {
          ok: true,
          state: s,
          message: `${target.name}와(과) 동맹! 즉시 ${RES_NAME[sb]} +${sb2} · ${RES_NAME[sa]} +${sa2}`,
          major: true,
        };
      }

      // 동맹도 사람 상대에게는 그 자리에서 수락/거절 협상 창으로 — 편지함에 쌓지 않는다
      s.pendingDeal = {
        fromId: actor.id,
        toId: target.id,
        kind: 'alliance',
        give: {},
        want: {},
        chain: 0,
        note: '배신 전까지 이어지는 영구 동맹 제안입니다.',
        counterLeft: 0,
      };
      log(s, 'alliance', `${actor.name} → ${target.name} 동맹 제안`);
      news(
        s,
        '🌐',
        `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 동맹 제안`,
        'good',
        undefined,
        2,
      );
      return {
        ok: true,
        state: s,
        message: actor.isAI ? `${target.name}의 동맹 제안 — 지금 수락/거절하세요.` : `${target.name}의 응답을 기다립니다.`,
        major: true,
      };
    }

    case 'betray': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const list = alliesOf(s, actor);
      if (!list.length) return fail(s, '배신할 동맹이 없습니다.');
      const target = action.target ? list.find((p) => p.id === action.target) : list[list.length - 1];
      if (!target) return fail(s, '동맹 중인 나라만 배신할 수 있습니다.');
      if (s.round >= s.maxRounds) return fail(s, '마지막 라운드에는 배신할 수 없습니다.');

      const spec = country(target.country).specialty;
      const steal = Math.min(betrayCapFor(spec), Math.max(0, target.res[spec]));
      if (steal > 0) {
        target.res[spec] -= steal;
        actor.res[spec] += steal;
      }
      actor.betrayCount += 1;
      actor.stats.betrayals += 1;
      actor.allyIds = (actor.allyIds ?? []).filter((id) => id !== target.id);
      delete actor.allySince[target.id];
      target.allyIds = (target.allyIds ?? []).filter((id) => id !== actor.id);
      delete target.allySince[actor.id];
      const rel = relationOf(s, actor.id, target.id);
      rel.score = RULES.betray.hostileScore;
      rel.noAllyUntil = s.round + RULES.alliance.noAllyRounds;
      s.lastBetrayal = { byId: actor.id, toId: target.id, round: s.round, serial: s.turnSerial, resource: spec, amount: steal };
      /* v11.0 — 배신의 기억·지도 변화
       *  · 피해국은 배신국에 5라운드간 수락 기준 강화(+15%)
       *  · 두 나라 사이 단골 항로(누적 교역 3회)는 즉시 사라진다 — 다시 교역을 쌓아야 복구
       * v11.1 — 지도 항로(routeCounts)만 지우고 비밀임무용 누적 교역(tradeCounts)은 보존한다.
       *         배신해도 '다자 협력국'(상대마다 3회 교역) 진행이 되돌아가지 않게.
       */
      remember(target, 'betrayal', actor.id, s.round);
      if (actor.routeCounts) delete actor.routeCounts[target.id];
      if (target.routeCounts) delete target.routeCounts[actor.id];
      if (!s.flow) s.flow = emptyFlow();
      s.flow.betrayals += 1;

      // 2번째 배신부터 국제 신뢰도 하락 — 배신마다 ⭐−1
      let trust = '';
      if (actor.betrayCount >= 2) {
        addStars(s, actor, 'betray', RULES.betray.penalty, `${actor.betrayCount}번째 배신 · 국제 신뢰도 하락`);
        trust = ` · ${actor.betrayCount}번째 배신 ⭐${RULES.betray.penalty}`;
      }

      log(
        s,
        'betray',
        `🗡️ ${actor.name}, ${target.name} 동맹 파기 — ${RES_NAME[spec]} ${steal}개 탈취${trust}`,
      );
      news(
        s,
        '🗡️',
        `${country(actor.country).flag}${country(actor.country).short}, ${country(target.country).flag}${country(target.country).short} 배신! ${RES_ICON[spec]}${steal} 탈취${trust}`,
        'bad',
        undefined,
        2,
      );

      target.retaliationChoices = [
        ...(target.retaliationChoices ?? []).filter((c) => c.betrayerId !== actor.id),
        { betrayerId: actor.id, round: s.round },
      ];
      pushEvent(
        s,
        'betrayed',
        target.id,
        `${country(actor.country).short}의 배신 — ${RES_NAME[spec]} ${steal} 탈취`,
        { byId: actor.id, toId: target.id, resource: spec, amount: steal },
      );
      pushBeat(
        s,
        `betray-${s.round}-${actor.id}-${target.id}`,
        '🗡️',
        `${country(actor.country).short}, ${country(target.country).short} 배신 — ${RES_ICON[spec]}${steal} 탈취`,
        'bad',
      );

      return {
        ok: true,
        state: s,
        message: `배신! ${target.name}의 ${RES_NAME[spec]} ${steal}개를 탈취했습니다.${trust}`,
        major: true,
      };
    }

    case 'aidOffer': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '대상을 찾을 수 없습니다.');
      const bundle = action.give ?? {};
      const check = aidCheck(s, actor, target, 'offer', bundle);
      if (check) return fail(s, check);
      if (!canPay(actor, bundle)) return fail(s, '내줄 자원이 부족합니다.');

      if (target.isAI) {
        const verdict = aiAidVerdict(s, target, actor, 'offer', bundle, {});
        if (!verdict.ok) {
          log(s, 'trade', `${target.name}이(가) ${actor.name}의 원조를 거절했습니다 — ${verdict.reason}`);
          news(s, '❌', `${country(target.country).flag}${country(target.country).short}, 원조 거절 — ${verdict.reason}`, 'plain');
          pushEvent(s, 'tradeRefused', actor.id, `${country(target.country).short} 원조 제안 거절 — ${verdict.reason}`, {
            fromId: actor.id,
            toId: target.id,
            kind: 'aid',
            aidKind: 'offer',
            give: bundle,
            reason: verdict.reason,
            memory: memoryNote(s, target.id, actor.id),
          });
          return { ok: true, state: s, message: `${target.name} 거절 — ${verdict.reason} 이번 턴은 소모됩니다.`, major: true };
        }
        completeAid(s, actor, target, bundle, false);
        return {
          ok: true,
          state: s,
          message: `🎁 ${target.name} 원조 수락 — ${resToText(bundle)} 전달 · ⭐+${RULES.aid.star}`,
          major: true,
        };
      }

      s.pendingDeal = {
        fromId: actor.id,
        toId: target.id,
        kind: 'aid',
        aidKind: 'offer',
        give: bundle,
        want: {},
        chain: 0,
        note: '원조를 받아 주면 상대가 ⭐+1을 받습니다.',
        counterLeft: 0,
      };
      log(s, 'trade', `${actor.name} → ${target.name} 원조 제안: ${resToText(bundle)}`);
      news(s, '🎁', `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 원조 제안`, 'plain', undefined, 1);
      return { ok: true, state: s, message: `${target.name}의 응답을 기다립니다.`, major: true };
    }

    case 'aidRequest': {
      const blocked = requireTurn();
      if (blocked) return blocked;
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '대상을 찾을 수 없습니다.');
      const bundle = action.want ?? {};
      const check = aidCheck(s, actor, target, 'request', bundle);
      if (check) return fail(s, check);
      if (!canPay(target, bundle)) return fail(s, `${target.name}이(가) 그만큼은 가지고 있지 않습니다.`);

      if (target.isAI) {
        const verdict = aiAidVerdict(s, target, actor, 'request', {}, bundle);
        if (!verdict.ok) {
          log(s, 'trade', `${target.name}이(가) ${actor.name}의 원조 요청을 거절했습니다 — ${verdict.reason}`);
          news(s, '❌', `${country(target.country).flag}${country(target.country).short}, 원조 요청 거절 — ${verdict.reason}`, 'plain');
          pushEvent(s, 'tradeRefused', actor.id, `${country(target.country).short} 원조 요청 거절 — ${verdict.reason}`, {
            fromId: actor.id,
            toId: target.id,
            kind: 'aid',
            aidKind: 'request',
            want: bundle,
            reason: verdict.reason,
            memory: memoryNote(s, target.id, actor.id),
          });
          return { ok: true, state: s, message: `${target.name} 거절 — ${verdict.reason} 이번 턴은 소모됩니다.`, major: true };
        }
        completeAid(s, target, actor, bundle, true);
        return {
          ok: true,
          state: s,
          message: `🎁 ${target.name} 원조 수락 — ${resToText(bundle)} 받음 · 상대 ⭐+${RULES.aid.star}`,
          major: true,
        };
      }

      s.pendingDeal = {
        fromId: actor.id,
        toId: target.id,
        kind: 'aid',
        aidKind: 'request',
        give: {},
        want: bundle,
        chain: 0,
        note: '원조를 요청했습니다 — 수락하면 상대가 ⭐+1을 받습니다.',
        counterLeft: 0,
      };
      log(s, 'trade', `${actor.name} → ${target.name} 원조 요청: ${resToText(bundle)}`);
      news(s, '🎁', `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 원조 요청`, 'plain', undefined, 1);
      return { ok: true, state: s, message: `${target.name}의 응답을 기다립니다.`, major: true };
    }

    case 'retaliate': {
      if (!action.yes) {
        const which = action.target ?? null;
        actor.retaliationChoices = which
          ? (actor.retaliationChoices ?? []).filter((c) => c.betrayerId !== which)
          : [];
        log(s, 'betray', `${actor.name}, 보복을 포기하고 성장에 집중합니다.`);
        return { ok: true, state: s, message: '보복을 포기했습니다.', major: false };
      }
      const blocked = requireTurn();
      if (blocked) return blocked;
      const list = actor.retaliationChoices ?? [];
      if (!list.length) return fail(s, '지금은 보복할 수 없습니다.');
      const choice = action.target ? list.find((c) => c.betrayerId === action.target) : list[0];
      if (!choice) return fail(s, '그 나라에게 당한 배신이 없습니다.');
      const betrayer = playerOf(s, choice.betrayerId);
      actor.retaliationChoices = list.filter((c) => c.betrayerId !== choice.betrayerId);
      applyRetaliation(s, actor, betrayer);
      const penalty = betrayer.retaliationPenalty?.amount ?? RULES.retaliation.prodPenalty;
      return {
        ok: true,
        state: s,
        message: `보복 단행 — 다음 라운드 ${country(betrayer.country).short} 특화 생산 −${penalty} · ${RULES.alliance.noAllyRounds}라운드 외교 고립`,
        major: true,
      };
    }

    case 'tradeAccept':
    case 'tradeReject':
    case 'tradeCounter': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      if (proposal.kind !== 'trade') return fail(s, '무역 제안이 아닙니다.');

      if (action.type === 'tradeReject') {
        s.proposals.splice(idx, 1);
        const from = playerOf(s, proposal.fromId);
        relationOf(s, proposal.fromId, proposal.toId).score = Math.max(-6, relationOf(s, proposal.fromId, proposal.toId).score - 1);
        if (from.isAI) from.rejectedOffers.push({ key: offerKey(actor.id, proposal.want, proposal.give), round: s.round });
        log(s, 'trade', `${actor.name}이(가) ${from.name}의 무역 제안을 거절했습니다.`);
        news(s, '❌', `${country(actor.country).flag}${country(actor.country).short}, 제안 거절`, 'plain');
        return { ok: true, state: s, message: '거절했습니다.', major: false };
      }

      const from = playerOf(s, proposal.fromId);
      if (!canPay(from, proposal.give) || !canPay(actor, proposal.want)) {
        return fail(s, '자원이 부족해 성사되지 않았습니다.');
      }

      if (action.type === 'tradeAccept') {
        s.proposals.splice(idx, 1);
        const fresh = finalizeTrade(s, from, actor, proposal.give, proposal.want, proposal.originId);
        return {
          ok: true,
          state: s,
          message: `무역 성사!${fresh.length ? ' 신규 교역 ⭐+2' : ''}`,
          major: false,
        };
      }

      if (proposal.chain >= RULES.maxCounterChain) return fail(s, '역제안은 한 번까지입니다.');
      if (!sumPartial(action.give) || !sumPartial(action.want)) return fail(s, '조건을 정해 주세요.');
      if (!canPay(actor, action.give)) return fail(s, '내줄 자원이 부족합니다.');
      s.proposals.splice(idx, 1);
      pushProposal(s, {
        fromId: actor.id,
        toId: from.id,
        kind: 'trade',
        give: action.give,
        want: action.want,
        originId: proposal.originId,
        chain: proposal.chain + 1,
        note: '조건을 바꿔 다시 제안합니다.',
      });
      log(s, 'trade', `${actor.name} → ${from.name} 역제안: ${resToText(action.give)} ↔ ${resToText(action.want)}`);
      return { ok: true, state: s, message: '역제안을 보냈습니다. 응답은 턴을 쓰지 않습니다.', major: false };
    }

    case 'allianceAccept': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      if (proposal.kind !== 'alliance') return fail(s, '동맹 제안이 아닙니다.');
      const from = playerOf(s, proposal.fromId);
      if ((actor.allyIds ?? []).length >= RULES.alliance.max) return fail(s, '동맹 자리가 찼습니다 — 먼저 하나를 배신하세요.');
      if ((from.allyIds ?? []).length >= RULES.alliance.max) return fail(s, '제안국의 동맹 자리가 이미 찼습니다.');
      s.proposals.splice(idx, 1);
      formAlliance(s, from, actor);
      return { ok: true, state: s, message: `${from.name}와(과) 동맹!`, major: false };
    }

    case 'allianceReject': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      s.proposals.splice(idx, 1);
      relationOf(s, proposal.fromId, proposal.toId).score = Math.max(-6, relationOf(s, proposal.fromId, proposal.toId).score - 1);
      log(s, 'alliance', `${actor.name}이(가) ${playerOf(s, proposal.fromId).name}의 동맹 제안을 거절했습니다.`);
      return { ok: true, state: s, message: '동맹 제안을 거절했습니다.', major: false };
    }

    case 'dealAccept': {
      const d = s.pendingDeal;
      if (!d) return fail(s, '진행 중인 협상이 없습니다.');
      if (d.toId !== actor.id) return fail(s, '내게 온 협상이 아닙니다.');
      const from = playerOf(s, d.fromId);
      if (d.kind === 'alliance') {
        // v8.5 — 수락 단계에서도 제안과 같은 기준으로 다시 본다(배신 직후·외교 고립·자리·관계).
        //        제안한 뒤 라운드가 넘어가거나 그 사이에 배신이 오갔을 수 있다.
        const allyBlocked = allianceBlock(s, actor, from);
        if (allyBlocked) {
          s.pendingDeal = null;
          log(s, 'alliance', `${actor.name}이(가) ${from.name}의 동맹 제안을 받아들이지 못했습니다 — ${allyBlocked}`);
          return { ok: true, state: s, message: `동맹이 성사되지 않았습니다 — ${allyBlocked}`, major: false };
        }
        s.pendingDeal = null;
        formAlliance(s, from, actor);
        return { ok: true, state: s, message: `${from.name}와(과) 동맹!`, major: false };
      }
      if (d.kind === 'aid') {
        const giver = d.aidKind === 'offer' ? from : actor;
        const receiver = d.aidKind === 'offer' ? actor : from;
        const bundle = d.aidKind === 'offer' ? d.give : d.want;
        s.pendingDeal = null;
        if (!canPay(giver, bundle)) return { ok: true, state: s, message: '자원이 바뀌어 원조가 성사되지 않았습니다.', major: false };
        completeAid(s, giver, receiver, bundle, d.aidKind === 'request');
        return {
          ok: true,
          state: s,
          message:
            d.aidKind === 'offer'
              ? `🎁 원조 완료 — ${resToText(bundle)} 받음 · ${from.name} ⭐+${RULES.aid.star}`
              : `🎁 원조 완료 — ${resToText(bundle)} 전달 · 내 ⭐+${RULES.aid.star}`,
          major: false,
        };
      }
      if (!canPay(from, d.give) || !canPay(actor, d.want)) {
        s.pendingDeal = null;
        return { ok: true, state: s, message: '자원이 부족해 성사되지 않았습니다.', major: false };
      }
      s.pendingDeal = null;
      // v11.2 — 역제안으로 fromId가 바뀌어도 보너스·통계는 최초 제안자(originId)에게
      const fresh = finalizeTrade(s, from, actor, d.give, d.want, d.originId ?? d.fromId);
      return { ok: true, state: s, message: `무역 성사!${fresh.length ? ' 신규 교역 ⭐+2' : ''}`, major: false };
    }

    case 'dealReject': {
      const d = s.pendingDeal;
      if (!d) return fail(s, '진행 중인 협상이 없습니다.');
      if (d.toId !== actor.id) return fail(s, '내게 온 협상이 아닙니다.');
      const from = playerOf(s, d.fromId);
      s.pendingDeal = null;
      const rel = relationOf(s, from.id, actor.id);
      rel.score = Math.max(-6, rel.score - 1);
      // 거절당한 제안은 기억한다 — 같은 무역 조건·같은 상대 동맹 제안을 곧바로 반복하지 않는다
      if (from.isAI) {
        const key = d.kind === 'alliance' ? `ally:${actor.id}` : offerKey(from.id, d.give, d.want);
        from.rejectedOffers.push({ key, round: s.round });
      }
      const what = d.kind === 'trade' ? '무역' : d.kind === 'aid' ? '원조' : '동맹';
      log(s, 'trade', `${actor.name}이(가) ${from.name}의 ${what} 제안을 거절했습니다.`);
      pushEvent(s, 'tradeRefused', from.id, `${country(actor.country).short} ${what} 제안 거절`, {
        fromId: from.id,
        toId: actor.id,
        kind: d.kind,
        give: d.give,
        want: d.want,
        reason: '상대가 제안을 받아들이지 않았습니다.',
      });
      news(
        s,
        '❌',
        `${country(actor.country).flag}${country(actor.country).short}, ${country(from.country).flag}${country(from.country).short} ${what} 제안 거절`,
        'plain',
      );
      return { ok: true, state: s, message: '거절했습니다.', major: false };
    }

    case 'dealCounter': {
      const d = s.pendingDeal;
      if (!d) return fail(s, '진행 중인 협상이 없습니다.');
      if (d.toId !== actor.id) return fail(s, '내게 온 협상이 아닙니다.');
      if (d.kind !== 'trade') return fail(s, '동맹·원조 제안에는 역제안할 수 없습니다.');
      if (d.counterLeft <= 0) return fail(s, '역제안은 한 번까지입니다.');
      const give = action.give ?? {};
      const want = action.want ?? {};
      if (!sumPartial(give) || !sumPartial(want)) return fail(s, '주고받을 자원을 정해 주세요.');
      if (!canPay(actor, give)) return fail(s, '내줄 자원이 부족합니다.');
      const ai = playerOf(s, d.fromId);
      if (!canPay(ai, want)) return fail(s, `${ai.name}이(가) 그만큼은 가지고 있지 않습니다.`);

      // 사람 상대 — 역제안을 뒤집어 넘기고 상대에게 [거절 / 수락] 최종 창을 띄운다(역제안 재교환 없음)
      if (!ai.isAI) {
        s.pendingDeal = {
          originId: d.originId ?? d.fromId,
          fromId: actor.id,
          toId: ai.id,
          kind: 'trade',
          give,
          want,
          chain: d.chain + 1,
          note: '조건을 바꿔 다시 제안합니다.',
          counterLeft: 0,
        };
        log(s, 'trade', `${actor.name} → ${ai.name} 역제안: ${resToText(give)} ↔ ${resToText(want)}`);
        news(
          s,
          '↩️',
          `${country(actor.country).flag}${country(actor.country).short}, ${country(ai.country).flag}${country(ai.country).short} 제안에 역제안`,
          'warn',
          undefined,
          2,
        );
        return { ok: true, state: s, message: `${ai.name}에게 역제안 — 최종 응답을 기다립니다.`, major: false };
      }

      s.pendingDeal = null;
      // AI는 역제안을 그 자리에서 판정 — 수락하면 바로 성사, 아니면 결렬
      const verdict = aiTradeVerdict(s, ai, actor, give, want);
      if (verdict.verdict === 'accept') {
        // v11.2 — AI가 먼저 제안한 협상을 내가 역제안해 성사돼도 최초 제안자의 originId를 지킨다
        const fresh = finalizeTrade(s, actor, ai, give, want, d.originId ?? d.fromId);
        return {
          ok: true,
          state: s,
          message: `${ai.name} 수락! 역제안 성사${fresh.length ? ' · 신규 교역 ⭐+2' : ''}`,
          major: false,
        };
      }
      if (ai.isAI) ai.rejectedOffers.push({ key: offerKey(actor.id, give, want), round: s.round });
      log(s, 'trade', `${ai.name}이(가) ${actor.name}의 역제안을 거절했습니다.`);
      news(s, '❌', `${country(ai.country).flag}${country(ai.country).short}, 역제안 거절 — 협상 결렬`, 'plain');
      pushEvent(s, 'tradeRefused', actor.id, `${country(ai.country).short} 역제안 거절 — 협상 결렬`, {
        fromId: actor.id,
        toId: ai.id,
        kind: 'trade',
        give,
        want,
        reason: '역제안 조건이 맞지 않습니다.',
        memory: memoryNote(s, actor.id, ai.id),
      });
      return { ok: true, state: s, message: `${ai.name} 거절 — 협상이 결렬됐습니다.`, major: false };
    }

    default:
      return fail(s, '알 수 없는 행동입니다.');
  }
}

function pushProposal(
  s: GameState,
  p: Omit<Proposal, 'id' | 'round'>,
) {
  s.proposals.push({
    id: `p-${s.round}-${s.turnSerial}-${s.proposals.length}`,
    round: s.round,
    ...p,
  });
  // 한 사람에게 쌓이는 제안은 최근 3건만 남긴다
  const mine = s.proposals.filter((x) => x.toId === p.toId);
  if (mine.length > 3) {
    const drop = new Set(mine.slice(0, mine.length - 3).map((x) => x.id));
    s.proposals = s.proposals.filter((x) => !drop.has(x.id));
  }
}

function offerKey(fromId: string, give: Partial<Resources>, want: Partial<Resources>): string {
  const g = RES_KEYS.map((k) => `${k}${give[k] ?? 0}`).join('');
  const w = RES_KEYS.map((k) => `${k}${want[k] ?? 0}`).join('');
  return `${fromId}:${g}:${w}`;
}

export function finalizeTrade(
  s: GameState,
  from: Player,
  to: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
  originId: string,
): string[] {
  // v11.0 — 유지비 위기를 해결해 준 무역인지 보려면 교환 전후를 봐야 한다
  const gapFromBefore = upkeepGap(s, from);
  const gapToBefore = upkeepGap(s, to);
  pay(from, give);
  gain(from, want);
  pay(to, want);
  gain(to, give);
  // v8.1 — 교역 성사 집계·보너스 기준 통일: 모든 보상은 '실질 교환'(양쪽 1개 이상 · 같은 맞바꿈 아님)만 인정
  // v8.2 — 세계 호황 돈 보너스·외교 관계 상승도 같은 기준 안으로 (1↔1 맞교환으로 자금·관계를 긁지 못하게)
  const substant = substantiveTrade(give, want);
  if (substant) {
    // v11.1 — 정세 연동: 실질 교역만 판 전체 흐름에 반영한다.
    //  · 총계(flow.trades)는 1건당 1만 올리고, 특화 칸(spec[spec].trade)은 양국 각각에 더한다
    bumpFlow(s, 'trade', from);
    if (to.id !== from.id) bumpFlow(s, 'trade', to);
    if (!s.flow) s.flow = emptyFlow();
    s.flow.trades += 1;
    from.stats.trades += 1;
    to.stats.trades += 1;
    const rel = relationOf(s, from.id, to.id);
    rel.score = Math.min(6, rel.score + 1);
  }
  playerOf(s, originId).stats.tradeSuccess += 1;
  if (!from.tradedThisRound.includes(to.id)) from.tradedThisRound.push(to.id);
  if (!to.tradedThisRound.includes(from.id)) to.tradedThisRound.push(from.id);

  const bonus = s.event?.tradeBonus ?? 0;
  if (substant && bonus) {
    from.res.money += bonus;
    to.res.money += bonus;
  }

  // v10.0 황금 항로 — 이번 라운드의 두 나라가 실질 교역을 성사하면 양국 자금 +1
  const golden = substant && isGoldenPair(s.goldenRoute, from.id, to.id);
  if (golden) {
    // v10.0 — 황금 항로 보너스는 교역을 제안해 성사시킨 쪽(originId)에게 💰+1
    playerOf(s, originId).res.money += GOLDEN_ROUTE_BONUS;
  }

  // v8.0 한국 능력 — 기술을 2개 이상 주는 직접 무역이 성사되면 자금 +1 (받는 쪽이 한국이면 want 기준)
  // v8.1: 단순 맞교환으로 자금을 긁지 못하게 실질 교환일 때만
  // v8.5: '순수출' 기준 — 기술 2개를 주고 2개를 돌려받으며 다른 자원 1개만 섞어도 발동하지 않는다
  if (substant) {
    if (from.country === 'KR' && (give.tech ?? 0) - (want.tech ?? 0) >= KR_TECH_TRADE_MIN_QTY) {
      from.res.money += KR_TECH_TRADE_MONEY;
    }
    if (to.country === 'KR' && (want.tech ?? 0) - (give.tech ?? 0) >= KR_TECH_TRADE_MIN_QTY) {
      to.res.money += KR_TECH_TRADE_MONEY;
    }
  }

  // 신규 교역 상대 — 최초 실질 교환 1회만 양국 ⭐+2
  const fresh: string[] = [];
  if (substant) {
    for (const [p, other] of [
      [from, to],
      [to, from],
    ] as const) {
      if (!p.partners.includes(other.id) && p.partners.length < RULES.stars.maxPartners) {
        p.partners.push(other.id);
        addStars(s, p, 'trade', RULES.stars.newPartner, `${country(other.country).short} 신규 교역`);
        fresh.push(p.id);
      }
    }
    void originId;
  }

  // 무역왕 목표 — 실질 교역한 상대를 전부 기억한다(별 보너스 상한과 무관)
  // v8.0 — 무의미한 반복 무역으로 다자 협력국을 채우지 못하게 실질 교역만 집계
  if (substant) {
    if (!from.tradePartners.includes(to.id)) from.tradePartners.push(to.id);
    if (!to.tradePartners.includes(from.id)) to.tradePartners.push(from.id);
    from.tradeCounts = from.tradeCounts ?? {};
    to.tradeCounts = to.tradeCounts ?? {};
    from.tradeCounts[to.id] = (from.tradeCounts[to.id] ?? 0) + 1;
    to.tradeCounts[from.id] = (to.tradeCounts[from.id] ?? 0) + 1;
    // v11.1 — 지도 단골 항로 표시용 누적 교역(배신 시에만 따로 지운다)
    from.routeCounts = from.routeCounts ?? {};
    to.routeCounts = to.routeCounts ?? {};
    from.routeCounts[to.id] = (from.routeCounts[to.id] ?? 0) + 1;
    to.routeCounts[from.id] = (to.routeCounts[from.id] ?? 0) + 1;
  }

  /* v11.0 — 외교 기억 쓰기. 실제로 일어난 교환만 적는다 */
  if (substant) {
    // ① 유지비 위기를 해결해 준 무역 → 받은 쪽이 3라운드간 수락 기준 완화
    if (gapToBefore.any && !upkeepGap(s, to).any) remember(to, 'tradeCrisis', from.id, s.round);
    if (gapFromBefore.any && !upkeepGap(s, from).any) remember(from, 'tradeCrisis', to.id, s.round);
    // ② 지속적 상호 이익 거래(같은 상대와 3회 이상 실질 교역) → 3라운드간 교역 우선순위 상승
    if ((from.tradeCounts?.[to.id] ?? 0) >= 3) {
      remember(from, 'steadyTrade', to.id, s.round);
      remember(to, 'steadyTrade', from.id, s.round);
    }
  }

  // 제3자에게는 체결 사실만 — 품목·수량은 당사자에게만 보여 준다(비밀 협상)
  log(
    s,
    'trade',
    `${from.name} ↔ ${to.name} 무역 체결 (품목 비공개)${substant && bonus ? ` · 무역 보너스 +💰${bonus}` : ''}${golden ? ` · 황금 항로 💰+${GOLDEN_ROUTE_BONUS}` : ''}`,
  );
  news(
    s,
    golden ? '✨' : '🤝',
    `${country(from.country).flag}${country(from.country).short} ↔ ${country(to.country).flag}${country(to.country).short} 무역 체결${fresh.length ? ' · 신규 교역 ⭐+2' : ''}${golden ? ` · 황금 항로 💰+${GOLDEN_ROUTE_BONUS}` : ''}`,
    'good',
    { trade: { aId: from.id, bId: to.id, terms: `${resToText(give)} ↔ ${resToText(want)}` } },
  );
  pushEvent(
    s,
    'tradeDone',
    'all',
    `${country(from.country).short} ↔ ${country(to.country).short} 무역 체결${fresh.length ? ' · 신규 교역 ⭐+2' : ''}${golden ? ` · 황금 항로 💰+${GOLDEN_ROUTE_BONUS}` : ''}`,
    { aId: from.id, bId: to.id, kind: 'trade', give, want, fresh: fresh.length > 0, golden, memory: memoryNote(s, from.id, to.id) },
  );
  return fresh;
}

function formAlliance(s: GameState, a: Player, b: Player) {
  const slotA = (a.allyIds ?? []).length;
  const slotB = (b.allyIds ?? []).length;
  a.allyIds = [...(a.allyIds ?? []), b.id];
  b.allyIds = [...(b.allyIds ?? []), a.id];
  a.allySince[b.id] = s.round;
  b.allySince[a.id] = s.round;
  a.stats.alliances += 1;
  b.stats.alliances += 1;
  if (!a.alliedEver.includes(b.id)) a.alliedEver.push(b.id);
  if (!b.alliedEver.includes(a.id)) b.alliedEver.push(a.id);
  const rel = relationOf(s, a.id, b.id);
  rel.score = Math.min(6, rel.score + 3);
  rel.noAllyUntil = 0;
  bumpFlow(s, 'alliance', a);
  bumpFlow(s, 'alliance', b);

  // 체결 즉시 서로 상대 특화 자원 — 첫 동맹은 자금 +3/나머지 +1, 두 번째 동맹은 절반(자금 2/나머지 1).
  // v6.4: 같은 두 나라 사이 체결 즉시 보상은 최초 1회만 — 배신 뒤 재체결로 중복 획득할 수 없다.
  const sa = country(a.country).specialty;
  const sb = country(b.country).specialty;
  const pairNew = !(a.alliancePaidPairs ?? []).includes(b.id);
  const gainA = pairNew ? allianceSignBonus(sb, slotA) : 0;
  const gainB = pairNew ? allianceSignBonus(sa, slotB) : 0;
  if (pairNew) {
    a.res[sb] += gainA;
    b.res[sa] += gainB;
    a.alliancePaidPairs = [...(a.alliancePaidPairs ?? []), b.id];
    b.alliancePaidPairs = [...(b.alliancePaidPairs ?? []), a.id];
  }

  // 게임 첫 동맹 — 양국 ⭐+1 (나라마다 게임당 1회)
  let starNote = '';
  for (const p of [a, b]) {
    if (!p.firstAllianceDone) {
      p.firstAllianceDone = true;
      addStars(s, p, 'alliance', RULES.alliance.firstStar, '첫 동맹');
      starNote = ` · 첫 동맹 ⭐+${RULES.alliance.firstStar}`;
    }
  }
  if (starNote) {
    pushBeat(
      s,
      `first-ally-${a.id}-${b.id}`,
      '🤝',
      `${country(a.country).short} · ${country(b.country).short} 첫 동맹 ⭐+${RULES.alliance.firstStar}`,
      'good',
    );
  }

  log(
    s,
    'alliance',
    `${a.name} 🤝 ${b.name} 동맹 — ${pairNew ? `즉시 ${RES_NAME[sb]} +${gainA}·${RES_NAME[sa]} +${gainB}` : '이미 체결 보상을 받은 사이(즉시 보상 없음)'}${starNote}`,
  );
  news(
    s,
    '🤝',
    `${country(a.country).flag}${country(a.country).short} ↔ ${country(b.country).flag}${country(b.country).short} 동맹${pairNew ? ` · 즉시 ${RES_NAME[sb]}+${gainA} ${RES_NAME[sa]}+${gainB}` : ''}${starNote}`,
    'good',
    undefined,
    2,
  );
  const last = s.news[s.news.length - 1];
  if (last) last.flash = { kind: 'alliance', aId: a.id, bId: b.id };
  pushEvent(
    s,
    'allianceOther',
    'all',
    `${country(a.country).short} ↔ ${country(b.country).short} 동맹${pairNew ? ` · 즉시 ${RES_NAME[sb]}+${gainA} ${RES_NAME[sa]}+${gainB}` : ''}${starNote}`,
    { aId: a.id, bId: b.id, kind: 'alliance' },
  );
}

/* ───────────── 🎁 원조 ───────────── */

/**
 * v7.3 — 이 상대와 지금 원조할 수 있는가.
 *  · RULES.aid.allyOnly — 서로 동맹 중인 나라끼리만
 *  · RULES.aid.cooldownRounds — 같은 나라와는 마지막 원조 성사 라운드에서 N라운드가 지나야
 *    (`round - last >= N`, R2 성사 → R5부터). 0이면 기존처럼 게임당 1회.
 */
export function aidPairAllowed(s: GameState, actor: Player, target: Player): boolean {
  if (RULES.aid.allyOnly && !(actor.allyIds ?? []).includes(target.id)) return false;
  if (!(actor.aidPairs ?? []).includes(target.id)) return true;
  if (!RULES.aid.cooldownRounds) return false;
  const last = actor.aidLastRound?.[target.id];
  // 쿨타임 도입 전(v7.2 이하) 세이브는 기록이 없다 — 이미 주고받은 상대로 보고 더는 허용하지 않는다
  return last !== undefined && s.round - last >= RULES.aid.cooldownRounds;
}

/** 원조가 막힌 이유 — 화면 안내 문구 */
export function aidPairReason(s: GameState, actor: Player, target: Player): string {
  if (RULES.aid.allyOnly && !(actor.allyIds ?? []).includes(target.id)) {
    return `${target.name}은(는) 동맹국이 아닙니다 — 원조는 동맹국끼리만 주고받을 수 있습니다.`;
  }
  const last = actor.aidLastRound?.[target.id];
  if (last !== undefined && RULES.aid.cooldownRounds) {
    const readyAt = last + RULES.aid.cooldownRounds;
    return `${target.name}와(과)는 R${last}에 원조했습니다 — 재원조는 R${readyAt}부터 가능합니다 (지금 R${s.round}).`;
  }
  return `${target.name}와(과)는 이미 원조를 주고받았습니다 — 같은 나라와는 게임당 1회.`;
}

/** 원조 가능 여부 — 한도·상대 이력·최소 가치. 통과하면 null */
function aidCheck(
  s: GameState,
  actor: Player,
  target: Player,
  kind: 'offer' | 'request',
  bundle: Partial<Resources>,
): string | null {
  if (!sumPartial(bundle)) return kind === 'offer' ? '줄 자원을 정해 주세요.' : '요청할 자원을 정해 주세요.';
  if (!aidEligible(bundle)) {
    return `원조는 시장 매도가 기준 가치 ${RULES.aid.minValue} 이상·${RULES.aid.minQty}개 이상이어야 합니다 (예: 🌾4 · ⚡3 · 🔬${Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase('tech')))} · 💰7).`;
  }
  if (kind === 'offer') {
    if (actor.aidGiven >= RULES.aid.maxGive) return `원조 제공은 게임당 ${RULES.aid.maxGive}회까지입니다.`;
  } else {
    if (actor.aidTaken >= RULES.aid.maxTake) return `원조 요청 성공은 게임당 ${RULES.aid.maxTake}회까지입니다.`;
    if (target.aidGiven >= RULES.aid.maxGive) return `${target.name}은(는) 이미 원조 제공 한도를 다 썼습니다.`;
  }
  if (!aidPairAllowed(s, actor, target)) return aidPairReason(s, actor, target);
  return null;
}

/** 원조 성사 — 자원 이동·제공자 ⭐+1·관계 상승·기록 */
function completeAid(s: GameState, giver: Player, receiver: Player, bundle: Partial<Resources>, byRequest: boolean) {
  // v11.0 — 위기 상황(유지비 미달)에서 받은 원조인지 교환 전후로 본다
  const gapBefore = upkeepGap(s, receiver);
  pay(giver, bundle);
  gain(receiver, bundle);
  bumpFlow(s, 'aid', giver);
  giver.aidGiven += 1;
  if (byRequest) receiver.aidTaken += 1;
  if (!giver.aidPairs.includes(receiver.id)) giver.aidPairs.push(receiver.id);
  if (!receiver.aidPairs.includes(giver.id)) receiver.aidPairs.push(giver.id);
  // v7.3 재원조 쿨타임 — 양쪽에 마지막 성사 라운드를 적는다
  giver.aidLastRound = { ...(giver.aidLastRound ?? {}), [receiver.id]: s.round };
  receiver.aidLastRound = { ...(receiver.aidLastRound ?? {}), [giver.id]: s.round };
  const rel = relationOf(s, giver.id, receiver.id);
  rel.score = Math.min(6, rel.score + 2);
  // v11.0 — 위기에서 건져 준 원조 → 4라운드간 수락 기준 완화 + 우선 검토
  if (gapBefore.any && !upkeepGap(s, receiver).any) remember(receiver, 'aidCrisis', giver.id, s.round);
  addStars(s, giver, 'aid', RULES.aid.star, `${country(receiver.country).short} 원조`);
  // v8.0 호주 능력 — 원조 제공이 성사되면 추가 자금
  let auNote = '';
  if (giver.country === 'AU') {
    giver.res.money += AU_AID_MONEY;
    auNote = ` · 원조 보너스 💰+${AU_AID_MONEY}`;
  }
  log(
    s,
    'trade',
    `🎁 ${giver.name} → ${receiver.name} 원조 ${resToText(bundle)} — ${giver.name} ⭐+${RULES.aid.star}${auNote}`,
  );
  news(
    s,
    '🎁',
    `${country(giver.country).flag}${country(giver.country).short} → ${country(receiver.country).flag}${country(receiver.country).short} 원조 완료 · ${country(giver.country).short} ⭐+${RULES.aid.star}${auNote}`,
    'good',
  );
  const last = s.news[s.news.length - 1];
  if (last) last.flash = { kind: 'aid', aId: giver.id, bId: receiver.id };
  pushEvent(
    s,
    'aidDone',
    'all',    `${country(giver.country).short} → ${country(receiver.country).short} 원조 ${resToText(bundle)} · ${country(giver.country).short} ⭐+${RULES.aid.star}`,
    { aId: giver.id, bId: receiver.id, kind: 'aid', give: bundle, memory: memoryNote(s, giver.id, receiver.id) },
  );
}

function applyRetaliation(s: GameState, victim: Player, betrayer: Player) {
  const spec = country(betrayer.country).specialty;
  const round = s.round + 1;
  // v8.5 — 같은 라운드에 여러 나라가 같은 배신국을 응징하면 생산 감소가 덮어쓰이지 않고 누적된다
  const prev = betrayer.retaliationPenalty;
  const stacked = !!prev && prev.round === round && prev.resource === spec;
  const amount = (stacked ? prev.amount : 0) + RULES.retaliation.prodPenalty;
  betrayer.retaliationPenalty = { round, resource: spec, amount };
  // 전 세계 모든 나라와 2라운드 동맹 금지 — 국제적 고발·외교 고립
  betrayer.noAllyUntil = Math.max(betrayer.noAllyUntil, s.round + RULES.alliance.noAllyRounds);
  log(
    s,
    'betray',
    `${victim.name} 보복 단행(1턴) — 다음 라운드 ${betrayer.name} ${RES_NAME[spec]} 생산 −${amount}${stacked ? '(누적)' : ''} · ${RULES.alliance.noAllyRounds}라운드 전 세계 동맹 금지`,
  );
  news(
    s,
    '⚔️',
    `${country(victim.country).flag}${country(victim.country).short} 보복 — ${country(betrayer.country).flag}${country(betrayer.country).short} 생산 −${amount}·${RULES.alliance.noAllyRounds}라운드 외교 고립`,
    'warn',
    undefined,
    2,
  );
}

/* ───────────── AI 실행 ───────────── */

/**
 * AI 한 칸만 진행한다 — 화면이 0.5~0.7초 간격으로 한 나라씩 보여 줄 수 있게 쪼갠 실행기.
 * 행동이 성립하지 않으면 패스로 넘어가고, 협상 응답 대기(pendingDeal)·사람 차례·종료면 그대로 돌려준다.
 */
export function stepAITurn(state: GameState, bumpSerial = false): GameState {
  if (state.phase !== 'play' || state.pendingDeal) return state;
  const active = playerOf(state, state.activeId);
  if (!active || !active.isAI) return state;
  const action = chooseAIAction(state, active.id) ?? ({ type: 'pass' } as Action);
  const step = performAction(structuredClone(state), action, active.id);
  let s: GameState;
  if (!step.ok) {
    const fallback = performAction(structuredClone(state), { type: 'pass' }, active.id);
    if (!fallback.ok) return state;
    s = fallback.state;
    markLastAction(s, active.id, { type: 'pass' }, true);
    s = advanceTurn(s);
  } else {
    s = step.state;
    markLastAction(s, active.id, action, step.major);
    // AI가 건 협상에 사람의 응답이 필요하면 턴 넘김을 보류한다
    if (!s.pendingDeal) s = advanceTurn(s);
  }
  if (bumpSerial) s.turnSerial = state.turnSerial + 1;
  syncLeader(s);
  return s;
}

export function runAITurns(state: GameState): GameState {
  let s = state;
  let guard = 0;
  while (s.phase === 'play' && guard < 200 && !s.pendingDeal) {
    guard += 1;
    if (!playerOf(s, s.activeId)?.isAI) break;
    const next = stepAITurn(s);
    if (next === s) break;
    s = next;
  }
  return s;
}

/* ───────────── 화면 도우미 ───────────── */

export function incomingProposals(state: GameState, id: string): Proposal[] {
  return state.proposals.filter((p) => p.toId === id);
}

export function pendingOfferCount(state: GameState, id: string): number {
  return state.proposals.filter((p) => p.toId === id).length;
}

/** 자원 가치 — 부족할수록 비싸다 (AI·추천 공용) */
export function resourceValue(state: GameState, p: Player, k: ResourceKey): number {
  if (k === 'money') return 1;
  if (k === 'food') {
    const gap = foodGap(state, p);
    if (gap > 0) return 2.8;
    if (p.res.food <= upkeepFor(state, p).food + 1) return 2.1;
    return 1.5;
  }
  if (p.dev < RULES.dev.max) return p.res[k] <= 2 ? 3.2 : 2.5;
  return 2.2;
}

export function valueOfRes(state: GameState, p: Player, r: Partial<Resources>): number {
  return RES_KEYS.reduce((sum, k) => sum + (r[k] ?? 0) * resourceValue(state, p, k), 0);
}

/** 나라별 무역 수요 — 원하는 자원 / 팔 수 있는 자원 */
export function tradeDemand(state: GameState, p: Player): { wants: ResourceKey[]; sells: ResourceKey[] } {
  const wants: ResourceKey[] = [];
  const sells: ResourceKey[] = [];
  const up = upkeepGap(state, p);
  if (up.food > 0) wants.push('food');
  if (up.money > 0) wants.push('money');
  const cost = devCost(state, p);
  if (p.dev < RULES.dev.max) {
    if (p.res.energy < cost.energy) wants.push('energy');
    if (p.res.tech < cost.tech) wants.push('tech');
    if (p.res.money < cost.money) wants.push('money');
  }
  if (bidOpen(state) && !state.contract.submitted.includes(p.id) && state.contract.resource !== 'money') {
    if (p.res[state.contract.resource] < state.contract.minBid) wants.push(state.contract.resource);
  }
  for (const k of RES_KEYS) {
    if (k === 'money') {
      if (p.res.money >= 12) sells.push('money');
      continue;
    }
    if (k === 'food' && p.res.food <= upkeepFor(state, p).food + 2) continue;
    if ((k === 'energy' || k === 'tech') && p.dev < RULES.dev.max && p.res[k] <= 3) continue;
    if (p.res[k] >= 4) sells.push(k);
  }
  return { wants: [...new Set(wants)], sells: [...new Set(sells)] };
}

export interface TradeRec {
  targetId: string;
  give: Partial<Resources>;
  want: Partial<Resources>;
  reason: string;
}

function pickWant(state: GameState, me: Player, other: Player): Partial<Resources> | null {
  const gap = foodGap(state, me);
  const up = upkeepGap(state, me);
  const cost = devCost(state, me);
  const cands: ResourceKey[] = [];
  if (gap > 0) cands.push('food');
  if (up.money > 0) cands.push('money');
  if (me.dev < RULES.dev.max) {
    if (me.res.energy < cost.energy) cands.push('energy');
    if (me.res.tech < cost.tech) cands.push('tech');
  }
  if (bidOpen(state) && !state.contract.submitted.includes(me.id)) cands.push(state.contract.resource);
  for (const k of cands) {
    if (k === 'money') {
      if (other.res.money >= 6) return { money: 4 };
      continue;
    }
    if (other.res[k] >= 2) {
      const qty = k === 'food' ? Math.min(Math.max(1, gap), other.res[k] - 1) : 1;
      if (qty > 0) return { [k]: qty } as Partial<Resources>;
    }
  }
  const spec = country(other.country).specialty;
  if (spec !== 'money' && other.res[spec] >= 2) return { [spec]: 1 } as Partial<Resources>;
  const key = RES_ORDER.filter((k) => k !== 'money' && other.res[k] >= 2).sort((a, b) => other.res[b] - other.res[a])[0];
  return key ? ({ [key]: 1 } as Partial<Resources>) : null;
}

function pickGive(state: GameState, me: Player, other: Player, wantKey: ResourceKey): Partial<Resources> | null {
  const theirs = tradeDemand(state, other);
  const keys: ResourceKey[] = theirs.wants.length ? theirs.wants : [country(me.country).specialty, 'money'];
  for (const k of keys) {
    if (k === wantKey) continue;
    if (k === 'money') {
      if (me.res.money >= 10) return { money: Math.min(6, Math.max(2, Math.floor(me.res.money / 3))) };
      continue;
    }
    const spare = me.res[k] - (k === 'food' ? upkeepFor(state, me).food : 0);
    if (spare >= 1) return { [k]: Math.min(2, spare) } as Partial<Resources>;
  }
  if (wantKey !== 'money' && me.res.money >= 8) {
    return { money: Math.min(6, Math.max(2, Math.floor(me.res.money / 3))) };
  }
  const key = RES_ORDER.filter((k) => k !== wantKey && k !== 'money' && me.res[k] >= 3).sort((a, b) => me.res[b] - me.res[a])[0];
  return key ? ({ [key]: 1 } as Partial<Resources>) : null;
}

/**
 * 추천 거래 3건 — 성사 확률은 알려주지 않는다(불확실성 유지).
 * 각국이 원하는 자원 / 내놓을 수 있는 자원 방향만 가볍게 보여 준다.
 */
export function tradeRecommendations(state: GameState, me: Player): TradeRec[] {
  const out: TradeRec[] = [];
  for (const other of state.players) {
    if (other.id === me.id) continue;
    const want = pickWant(state, me, other);
    if (!want) continue;
    const wantKey = RES_ORDER.find((k) => (want[k] ?? 0) > 0);
    if (!wantKey) continue;
    const give = pickGive(state, me, other, wantKey);
    if (!give) continue;
    if (!sumPartial(give) || !sumPartial(want)) continue;
    if (sameTerms(give, want)) continue;
    if (!canPay(me, give) || !canPay(other, want)) continue;

    const reasons: string[] = [];
    if (wantKey === 'food' && foodGap(state, me) > 0) reasons.push('내 식량 부족 해결');
    if ((wantKey === 'energy' || wantKey === 'tech') && me.dev < RULES.dev.max) reasons.push('발전 재료');
    if (bidOpen(state) && wantKey === state.contract.resource) reasons.push('계약 입찰 재료');
    if (!me.partners.includes(other.id)) reasons.push('신규 교역 ⭐+2');
    if ((give.food ?? 0) > 0) reasons.push(`${country(other.country).short} 식량 부족`);
    if (!reasons.length) reasons.push('서로 남는 자원 교환');

    out.push({
      targetId: other.id,
      give,
      want,
      reason: reasons.slice(0, 2).join(' · '),
    });
  }
  out.sort((a, b) => {
    const fresh = (r: TradeRec) => (me.partners.includes(r.targetId) ? 0 : 1);
    return fresh(b) - fresh(a);
  });
  return out.slice(0, 3);
}

export function advisorTip(state: GameState, me: Player): string {
  if ((me.retaliationChoices ?? []).length) return '⚔️ 배신당했습니다 — 내 차례에 1턴을 써서 보복(특화 −2·2라운드 외교 고립)할 수 있습니다.';
  const up = upkeepGap(state, me);
  if (up.any) {
    const need = upkeepFor(state, me);
    const lack = up.short.map((k) => `${RES_ICON[k]} ${up[k]} 부족`).join(' · ');
    const tip =
      up.money > 0 && up.food === 0 ? '남는 자원을 시장에 팔아 자금을 만들거나 무역으로 자금을 받으세요.' : '시장 매수·무역·원조로 채우세요.';
    const needText = RES_KEYS.filter((k) => need[k] > 0)
      .map((k) => `${RES_ICON[k]}${need[k]}`)
      .join(' ');
    return `⚠️ 이번 라운드 유지비 부족(${lack}) — 이대로면 ⭐−${Math.abs(upkeepFailStar(up.short.length))}. 유지비 ${needText} · ${tip}`;
  }
  const gap = foodGap(state, me);
  if (gap > 0) {
    const price = marketBuyPrice(state, me, 'food') * Math.min(gap, marketLimitFor('food'));
    return `🌾 식량 ${gap}개 부족 — 이대로면 ⭐−1. 시장 💰${price} 또는 무역으로 채우세요.`;
  }
  if (bidOpen(state) && !state.contract.submitted.includes(me.id) && me.res[state.contract.resource] >= state.contract.minBid) {
    return `🏆 ${state.contract.title} 비공개 입찰 — ${RES_NAME[state.contract.resource]} ${state.contract.minBid}개부터, 수주 ⭐+3.`;
  }
  if (me.dev < RULES.dev.max && canPay(me, devCost(state, me))) {
    return `🏭 발전하면 ⭐+${devStarReward(me.dev + 1)} + 다음 라운드부터 특화 생산 +1.`;
  }
  const fresh = state.players.filter((p) => p.id !== me.id && !me.partners.includes(p.id));
  if (fresh.length) {
    return `🤝 ${country(fresh[0].country).short}와(과) 처음 거래하면 양국 ⭐+2 — 신규 교역을 노려 보세요.`;
  }
  if ((me.allyIds ?? []).length < RULES.alliance.max) {
    return `🌐 동맹은 최대 ${RULES.alliance.max}개국 — 다음 라운드부터 상대 특화 생산. 첫 동맹 ⭐+${RULES.alliance.firstStar}.`;
  }
  if (me.aidGiven < RULES.aid.maxGive) {
    return `🎁 남는 자원으로 원조하면 ⭐+${RULES.aid.star} (제공 ${me.aidGiven}/${RULES.aid.maxGive}) — 게임은 ${state.maxRounds}라운드 완주 후 최다 별 승부.`;
  }
  return `🏆 계약과 발전을 저울질하세요 — ${state.maxRounds}라운드 뒤 최다 별(+동점 경제력)이 승리합니다.`;
}

export function tradeHint(state: GameState, me: Player, give: Partial<Resources>, want: Partial<Resources>): string {
  const myValue = valueOfRes(state, me, want) - valueOfRes(state, me, give);
  const grade = myValue >= 2 ? '유리' : myValue <= -2 ? '불리' : '보통';
  const parts: string[] = [`${grade} · 내 기준 ${myValue >= 0 ? '+' : ''}${Math.round(myValue)}`];
  if ((want.food ?? 0) > 0 && foodGap(state, me) > 0) parts.push('식량 부족 해결');
  return parts.join(' · ');
}

/* ───────────── 협상 전망 (v6.4) ───────────── */

export type NeedLevel = 'high' | 'mid' | 'low';
export const NEED_LABEL: Record<NeedLevel, string> = { high: '높음', mid: '보통', low: '낮음' };

/** 상대가 이 자원을 얼마나 필요로 하는가 — 무역 협상 화면의 수요 표시용 */
export function partnerNeed(state: GameState, target: Player, k: ResourceKey): NeedLevel {
  const up = upkeepGap(state, target);
  if (up[k] > 0) return 'high';
  if (k !== 'money' && target.dev < RULES.dev.max) {
    const c = devCost(state, target);
    if (k === 'energy' && target.res.energy < c.energy) return 'high';
    if (k === 'tech' && target.res.tech < c.tech) return 'high';
  }
  if (bidOpen(state) && state.contract.resource === k && !state.contract.submitted.includes(target.id)) return 'high';
  if (k === 'money') return target.res.money <= 6 + upkeepFor(state, target).money ? 'mid' : 'low';
  return target.res[k] <= 3 ? 'mid' : 'low';
}

export interface NegotiationOutlook {
  /** 긍정적/보통/어려움 — 확정 답(수락·거절)은 알려주지 않는다 */
  level: 'positive' | 'neutral' | 'hard';
  label: string;
  note: string;
  /** 상대의 4자원 수요 */
  need: Record<ResourceKey, NeedLevel>;
}

export function negotiationOutlook(
  state: GameState,
  _me: Player,
  target: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): NegotiationOutlook {
  const need = {
    money: partnerNeed(state, target, 'money'),
    food: partnerNeed(state, target, 'food'),
    energy: partnerNeed(state, target, 'energy'),
    tech: partnerNeed(state, target, 'tech'),
  } as Record<ResourceKey, NeedLevel>;
  if (!canPay(target, want)) {
    return { level: 'hard', label: '어려움', note: '상대가 내놓을 자원이 부족합니다.', need };
  }
  const inValue = valueOfRes(state, target, give);
  const outValue = valueOfRes(state, target, want);
  let score = outValue > 0 ? inValue / outValue : 9;
  const rel = relationOf(state, target.id, _me.id).score;
  if (rel <= -2) score -= 0.15;
  if (rel >= 2) score += 0.1;
  if (isAllied(state, target.id, _me.id)) score += 0.08;
  for (const k of RES_KEYS) {
    if ((want[k] ?? 0) > 0 && need[k] === 'high') score -= 0.12;
  }
  if (score >= 1.12) return { level: 'positive', label: '긍정적', note: '상대가 이 조건을 받아들일 만합니다.', need };
  if (score >= 0.85) return { level: 'neutral', label: '보통', note: '협상 여지가 있습니다 — 수량을 조금 조정해 보세요.', need };
  return { level: 'hard', label: '어려움', note: '상대에게 불리한 조건입니다 — 더 내놓아야 합니다.', need };
}
