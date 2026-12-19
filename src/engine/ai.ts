import type { Action, GameState, Player, ResourceKey, Resources, Strategy } from '../types';
import {
  BALANCE,
  RULES,
  RES_ORDER,
  aidWorth,
  allianceBonusFor,
  allianceSignBonus,
  betrayCapFor,
  devStarReward,
  marketLimitFor,
  resourceValueBase,
  sellLeftFor,
} from '../data/rules';
import { country } from '../data/countries';
import {
  BRANCH_INFLUENCE_STAR,
  allianceBlock,
  alliesOf,
  bidOpen,
  canPay,
  clearMemoryUse,
  devCost,
  foodGap,
  aidPairAllowed,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  memoryEffect,
  playerOf,
  rankOf,
  recordMemoryUse,
  relationOf,
  resourceValue,
  starRank,
  sumPartial,
  tradeDemand,
  upkeepFor,
  upkeepForNext,
  upkeepGap,
  valueOfRes,
  zaBonusPick,
  MEMORY_TOTAL_CAP,
} from './game';

interface Weights {
  dev: number;
  trade: number;
  contract: number;
  alliance: number;
  betray: number;
  market: number;
  aid: number;
}

/**
 * v8.0 AI 성향 가중치 — 성향 차이를 행동 선택에서 더 분명히 한다.
 * 경제=시장·무역 / 발전=발전 / 경쟁=배신·계약 / 외교=동맹·원조.
 */
const STYLE_W: Record<Strategy, Weights> = {
  economy: { dev: 0.95, trade: 1.5, contract: 1.0, alliance: 1.0, betray: 0.6, market: 1.3, aid: 1.0 },
  grow: { dev: 1.55, trade: 1.25, contract: 1.3, alliance: 0.95, betray: 0.8, market: 1.0, aid: 0.85 },
  rival: { dev: 0.85, trade: 0.78, contract: 1.15, alliance: 0.8, betray: 1.35, market: 0.95, aid: 0.75 },
  diplomacy: { dev: 0.95, trade: 1.0, contract: 0.85, alliance: 1.2, betray: 0.15, market: 0.85, aid: 1.4 },
  balance: { dev: 1.08, trade: 1.08, contract: 1.08, alliance: 1.02, betray: 0.7, market: 1.02, aid: 1.02 },
};

const w = (style: Strategy) => STYLE_W[style] ?? STYLE_W.balance;

/** 시드 기반 결정적 난수 — 시뮬레이션 재현용 */
function rand01(state: GameState, key: string): number {
  let h = (state.seed ^ (state.round * 2654435761) ^ (state.turnSerial * 40503)) >>> 0;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

function chance(state: GameState, key: string, p: number): boolean {
  return rand01(state, key) < p;
}

/**
 * 다음 발전·유지비·입찰에 남겨 둘 자원 — v6.4는 이번·다음 라운드 유지비 4자원을 모두 계산한다.
 * 유지비 부족으로 별을 잃지 않도록 자금·식량·기술·에너지를 각각 남긴다.
 */
function reserveOf(state: GameState, p: Player, k: ResourceKey): number {
  const up = upkeepFor(state, p);
  // v8.1 — 다음 라운드는 나라별 보정(독일 Lv.2+ 기술 −1)까지 반영한 upkeepForNext를 쓴다
  const next = upkeepForNext(state, p);
  const keep = Math.max(up[k], next ? next[k] : up[k]);
  if (k === 'money') return Math.max(keep + 1, p.dev < RULES.dev.max ? devCost(state, p).money : 6);
  if (k === 'food') return keep + 1;
  const dev = p.dev < RULES.dev.max ? (k === 'energy' ? devCost(state, p).energy : devCost(state, p).tech) : 0;
  return keep + dev + 1;
}

function surplusOf(state: GameState, p: Player, k: ResourceKey): number {
  return Math.max(0, p.res[k] - reserveOf(state, p, k));
}

function others(state: GameState, id: string): Player[] {
  return state.players.filter((p) => p.id !== id);
}

/**
 * 🎁 원조를 '줄' 수 있는 상대 — 동맹 여부·재원조 쿨타임만 본다.
 * v8.1 — 받는 쪽의 제공 한도(`aidGiven`)는 원조를 받는 것과 무관하므로 후보에서 거르지 않는다.
 * (원조를 '요청'할 때는 주는 쪽이 그 한도를 지켜야 하므로 별도로 거른다)
 */
export function aidGiveTargets(state: GameState, ai: Player): Player[] {
  return others(state, ai.id).filter((o) => aidPairAllowed(state, ai, o));
}

/** 남는 자원의 환산 가치 — 원조·배신 판단 공용 */
function spareWorth(state: GameState, p: Player): number {
  let sum = 0;
  for (const k of RES_ORDER) sum += surplusOf(state, p, k) * resourceValueBase(k);
  return sum;
}

/* ───────────── v7.0 AI 판단 도우미 ─────────────
 *  · 자원 판매량: 필요한 자금(이번·다음 유지비 + 발전)을 계산해 한 번에 확보
 *  · 원조: 4자원을 조합하고, 받는 쪽·주는 쪽 모두 '별 환산' 손익으로 판단
 */

/** 이번·다음 유지비와 발전 비용을 합친 자금 수요 — 예상 생산량을 빼고 남은 부족분 */
function moneyShortfall(state: GameState, ai: Player): number {
  const up = upkeepFor(state, ai);
  const next = upkeepForNext(state, ai);
  const dev = ai.dev < RULES.dev.max ? devCost(state, ai).money : 0;
  const prod = (state.production[ai.id]?.money ?? country(ai.country).produce.money) + (ai.pendingBonus.money ?? 0);
  const target = up.money + (next ? next.money : 0) + dev;
  return Math.max(0, target - (ai.res.money + prod));
}

/**
 * 필요한 자금을 만드는 시장 판매 — v10.1: 한 번의 시장 거래는 1가지 자원만 판다.
 * 가장 값어치가 큰(가격×남는 양) 자원 하나를 골라 남은 매도 한도 안에서 판다.
 */
function sellPlan(state: GameState, ai: Player, needMoney: number): Partial<Resources> | null {
  if (needMoney <= 0) return null;
  const picks = RES_ORDER.filter((k) => k !== 'money')
    .map((k) => ({ k, spare: surplusOf(state, ai, k), price: marketSellPrice(state, ai, k), left: sellLeftFor(ai.marketSold, k) }))
    .filter((c) => c.spare > 0 && c.price > 0 && c.left > 0)
    .sort((a, b) => b.price * b.spare - a.price * a.spare);
  const best = picks[0];
  if (!best) return null;
  const qty = Math.min(best.spare, best.left, Math.max(1, Math.ceil(needMoney / best.price)));
  if (qty <= 0) return null;
  return { [best.k]: qty };
}

/**
 * 자원 묶음을 받았을 때 내 별에 주는 실질 이익(별 환산).
 *  유지비를 지켜 ⭐−1을 막으면 +1, 발전을 가능하게 하면 발전 보상의 0.7배,
 *  그 밖의 잉여는 경제력 가치로 환산한다(가치 10 ≈ ⭐1).
 */
export function bundleBenefit(state: GameState, p: Player, bundle: Partial<Resources>): number {
  const up = upkeepFor(state, p);
  let benefit = 0;
  const gaps = RES_ORDER.map((k) => Math.max(0, up[k] - p.res[k]));
  const gapTotal = gaps.reduce((s, v) => s + v, 0);
  if (gapTotal > 0) {
    let covered = 0;
    RES_ORDER.forEach((k, i) => {
      if (gaps[i] > 0) covered += Math.min(gaps[i], bundle[k] ?? 0);
    });
    benefit += (covered / gapTotal) * 1.2;
  }
  const cost = devCost(state, p);
  if (p.dev < RULES.dev.max) {
    const after = { ...p.res };
    for (const k of RES_ORDER) after[k] += bundle[k] ?? 0;
    const before = p.res.money >= cost.money && p.res.energy >= cost.energy && p.res.tech >= cost.tech;
    const now = after.money >= cost.money && after.energy >= cost.energy && after.tech >= cost.tech;
    if (!before && now) benefit += devStarReward(p.dev + 1) * 0.7;
  }
  const worth = RES_ORDER.reduce((s, k) => s + (bundle[k] ?? 0) * resourceValueBase(k), 0);
  benefit += Math.max(0, worth - RULES.aid.minValue) / 10;
  return benefit;
}

/** 남을 도울 때 내가 잃는 별 환산 — 유지비·발전 재료를 깨면 크다 */
function grantCost(state: GameState, p: Player, bundle: Partial<Resources>): number {
  const up = upkeepFor(state, p);
  const after = { ...p.res };
  for (const k of RES_ORDER) after[k] -= bundle[k] ?? 0;
  let cost = 0;
  if (RES_ORDER.some((k) => up[k] > 0 && after[k] < up[k] && p.res[k] >= up[k])) cost += 1.2;
  const c = devCost(state, p);
  if (p.dev < RULES.dev.max) {
    const before = p.res.money >= c.money && p.res.energy >= c.energy && p.res.tech >= c.tech;
    const now = after.money >= c.money && after.energy >= c.energy && after.tech >= c.tech;
    if (before && !now) cost += devStarReward(p.dev + 1) * 0.8;
  }
  if (RES_ORDER.some((k) => after[k] < 0)) cost += 3;
  return cost;
}

/** 이 나라가 지금 아쉬워하는 자원 — 이번·다음 유지비 · 발전 비용 · 입찰 재료 */
function needsOf(state: GameState, p: Player): { key: ResourceKey; gap: number; weight: number }[] {
  const up = upkeepFor(state, p);
  const next = upkeepForNext(state, p);
  const cost = p.dev < RULES.dev.max ? devCost(state, p) : null;
  const rows = RES_ORDER.map((k) => {
    let gap = Math.max(0, up[k] - p.res[k]);
    let weight = gap > 0 ? 3 : 0;
    if (cost) {
      const need = k === 'money' ? cost.money : k === 'energy' ? cost.energy : k === 'tech' ? cost.tech : 0;
      if (need > p.res[k]) {
        gap = Math.max(gap, need - p.res[k]);
        weight = Math.max(weight, 2);
      }
    }
    if (next && next[k] > p.res[k]) {
      gap = Math.max(gap, next[k] - p.res[k]);
      weight = Math.max(weight, 1.5);
    }
    if (bidOpen(state) && state.contract.resource === k && !state.contract.submitted.includes(p.id)) {
      gap = Math.max(gap, state.contract.minBid - p.res[k]);
      weight = Math.max(weight, 2);
    }
    return { key: k, gap, weight };
  });
  return rows.filter((r) => r.gap > 0).sort((a, b) => b.weight * b.gap - a.weight * a.gap);
}

/** 🎁 원조 제공 묶음 — 내 잉여 4자원을 대상의 부족에 맞춰 조합(가치 7 이상·2개 이상) */
export function aidGiveBundle(state: GameState, ai: Player, target: Player): Partial<Resources> | null {
  const needs = needsOf(state, target);
  const order = needs.map((n) => n.key);
  const orderAll = [...order, ...RES_ORDER.filter((k) => !order.includes(k))];
  const bundle: Partial<Resources> = {};
  let worth = 0;
  let qty = 0;
  for (const k of orderAll) {
    if (worth >= RULES.aid.minValue && qty >= RULES.aid.minQty) break;
    const spare = surplusOf(state, ai, k);
    if (spare <= 0) continue;
    const needQty = needs.find((n) => n.key === k)?.gap ?? 1;
    const take = Math.min(spare, Math.max(1, needQty));
    bundle[k] = take;
    worth += take * resourceValueBase(k);
    qty += take;
  }
  if (worth < RULES.aid.minValue || qty < RULES.aid.minQty) return null;
  return bundle;
}

/** 🙏 원조 요청 묶음 — 내 부족(유지비·다음 라운드·발전·입찰)을 4자원으로 조합 */
export function aidRequestBundle(state: GameState, ai: Player, donor: Player): Partial<Resources> | null {
  const needs = needsOf(state, ai);
  if (!needs.length) return null;
  const bundle: Partial<Resources> = {};
  let worth = 0;
  let qty = 0;
  const takeFor = (k: ResourceKey, want: number) => {
    const room = Math.max(0, donor.res[k] - (k === 'money' ? 0 : reserveOf(state, donor, k)));
    const give = Math.min(room, want);
    if (give <= 0) return;
    bundle[k] = (bundle[k] ?? 0) + give;
    worth += give * resourceValueBase(k);
    qty += give;
  };
  for (const n of needs) {
    if (worth >= RULES.aid.minValue && qty >= RULES.aid.minQty) break;
    takeFor(n.key, n.gap);
  }
  if (worth < RULES.aid.minValue || qty < RULES.aid.minQty) return null;
  return bundle;
}

/* ───────────── 라운드 구간·비밀 목표 가중치 (v6.4) ───────────── */

type ActionKind = 'dev' | 'trade' | 'contract' | 'alliance' | 'market' | 'aid' | 'betray' | 'other';

/** 행동 → 가중치 갈래 */
function actionKind(a: Action): ActionKind {
  switch (a.type) {
    case 'dev':
      return 'dev';
    case 'tradeOffer':
      return 'trade';
    case 'market':
      return 'market';
    case 'bid':
      return 'contract';
    case 'allianceOffer':
      return 'alliance';
    case 'betray':
      return 'betray';
    case 'aidOffer':
    case 'aidRequest':
      return 'aid';
    default:
      return 'other';
  }
}

/**
 * 라운드 구간별 전략 가중치.
 * R1~2 무역·동맹·초기 발전 / R3~4 입찰·생산 / R5~6 기술·에너지 유지비 대응 /
 * R7~8 자원 관리·비밀 목표·입찰 준비 / R9~10 입찰·득점·경제력 최적화
 */
function phaseMul(round: number, kind: ActionKind): number {
  const phase = round <= 2 ? 1 : round <= 4 ? 2 : round <= 6 ? 3 : round <= 8 ? 4 : 5;
  switch (phase) {
    case 1:
      return kind === 'trade' ? 1.15 : kind === 'alliance' ? 1.25 : kind === 'dev' ? 1.1 : kind === 'contract' ? 0.9 : 1;
    case 2:
      return kind === 'contract' ? 1.3 : kind === 'dev' ? 1.15 : kind === 'market' ? 1.08 : kind === 'alliance' ? 0.95 : 1;
    case 3:
      return kind === 'trade' ? 1.12 : kind === 'dev' ? 1.1 : kind === 'aid' ? 1.05 : kind === 'contract' ? 0.95 : 1;
    case 4:
      return kind === 'contract' ? 1.15 : kind === 'trade' ? 1.1 : kind === 'aid' ? 1.05 : 1;
    default:
      return kind === 'contract' ? 1.3 : kind === 'market' ? 1.1 : kind === 'trade' ? 1.05 : kind === 'dev' ? 0.95 : 1;
  }
}

/** 비밀 목표 달성 가능성을 행동 선택에 반영한다 */
function goalMul(ai: Player, kind: ActionKind): number {
  switch (ai.goal) {
    case 'economy':
      return kind === 'market' ? 0.8 : kind === 'dev' ? 0.92 : 1;
    case 'tradeKing':
      return kind === 'trade' ? 1.25 : 1;
    case 'devKing':
      return kind === 'dev' ? 1.3 : kind === 'market' ? 1.06 : 1;
    case 'contractKing':
      return kind === 'contract' ? 1.35 : kind === 'market' ? 1.08 : 1;
    case 'allianceKing':
      return kind === 'alliance' ? 1.3 : 1;
    case 'peacemaker':
      return kind === 'betray' ? 0.25 : kind === 'alliance' ? 1.15 : 1;
    case 'aidKing':
      return kind === 'aid' ? 1.5 : 1;
    case 'balance':
      return kind === 'dev' ? 1.15 : kind === 'trade' ? 1.05 : 1;
    case 'multilateral':
      return kind === 'trade' ? 1.25 : kind === 'aid' ? 1.15 : 1;
    case 'balanceDev':
      return kind === 'dev' ? 1.2 : kind === 'market' ? 1.05 : 1;
    case 'industryPower':
      return kind === 'dev' ? 1.3 : kind === 'contract' ? 1.3 : kind === 'market' ? 1.05 : 1;
    default:
      return 1;
  }
}

/** 상대가 이 조건을 받을 가능성이 아주 낮은가 — 무의미한 반복 제안을 줄인다(확정 답은 아님) */
function likelyAccepted(
  state: GameState,
  ai: Player,
  other: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): boolean {
  const inValue = valueOfRes(state, other, give);
  const outValue = valueOfRes(state, other, want);
  if (outValue <= 0) return false;
  const up = upkeepFor(state, other);
  if (other.res.food - (want.food ?? 0) < up.food && !(give.food ?? 0)) return false;
  if (up.money > 0 && other.res.money - (want.money ?? 0) < up.money && !(give.money ?? 0)) return false;
  const rel = relationOf(state, other.id, ai.id).score;
  const base = other.style === 'rival' ? 1.12 : other.style === 'grow' ? 1.06 : other.style === 'diplomacy' ? 0.95 : 1.02;
  const threshold = base + (rel <= -2 ? 0.2 : rel >= 2 ? -0.06 : 0) - (isAllied(state, other.id, ai.id) ? 0.1 : 0);
  return inValue / outValue >= threshold * 0.9;
}

/* ───────────── 무역 제안 구성 ───────────── */

function makeOffer(
  state: GameState,
  ai: Player,
  other: Player,
): { give: Partial<Resources>; want: Partial<Resources> } | null {
  const mine = tradeDemand(state, ai);
  const theirs = tradeDemand(state, other);

  let wantKey: ResourceKey | null = mine.wants.find((k) => other.res[k] >= (k === 'food' ? 2 : 1)) ?? null;
  if (!wantKey) wantKey = theirs.sells.find((k) => k !== 'money' && other.res[k] >= 2) ?? null;
  if (!wantKey) return null;
  const gap = foodGap(state, ai);
  const wantQty =
    wantKey === 'food'
      ? Math.max(1, Math.min(3, gap > 0 ? gap : 1))
      : Math.min(2, Math.max(1, Math.floor(other.res[wantKey] / 3)));
  if (other.res[wantKey] < wantQty) return null;

  const want: Partial<Resources> = { [wantKey]: wantQty };
  const targetValue = valueOfRes(state, other, want) * 0.95;
  const give: Partial<Resources> = {};
  let value = 0;
  const keys = RES_ORDER.filter((k) => k !== wantKey && surplusOf(state, ai, k) > 0).sort(
    (a, b) => resourceValue(state, other, b) - resourceValue(state, other, a),
  );
  for (const k of keys) {
    if (value >= targetValue) break;
    const unit = resourceValue(state, other, k);
    const need = Math.max(1, Math.ceil((targetValue - value) / Math.max(1, unit)));
    const qty = Math.min(need, surplusOf(state, ai, k));
    if (qty <= 0) continue;
    give[k] = qty;
    value += qty * unit;
  }
  if (!sumPartial(give)) return null;
  if (value < targetValue * 0.8) return null;
  if (give[wantKey]) return null;
  if (!canPay(ai, give) || !canPay(other, want)) return null;
  return { give, want };
}

/* ───────────── 입찰 수량 ───────────── */

/**
 * 입찰 뒤 남는 자원으로 유지비를 감당할 수 있는가 — v8.5.
 *  · 비자금(식량·에너지·기술): 그 자원의 이번 라운드 유지비를 남기는지 본다.
 *  · 자금: 유지비 + (아직 Lv.5 전이면 발전 자금)까지 남기는지 본다 — 자금 입찰이
 *    유지비·발전 재원을 비우면 별 1개를 잃고 판이 끊기기 때문이다.
 */
export function bidReserveRisk(state: GameState, ai: Player, qty: number): boolean {
  const c = state.contract;
  const up = upkeepFor(state, ai);
  const after = ai.res[c.resource] - qty;
  if (c.resource === 'money') {
    const devReserve = ai.dev < RULES.dev.max ? devCost(state, ai).money : 0;
    return after < up.money + devReserve;
  }
  return after < up[c.resource];
}

function bidQty(state: GameState, ai: Player, risk = false): number {
  const c = state.contract;
  const stock = ai.res[c.resource];
  if (stock < c.minBid) return 0;
  const hardReserve = c.resource === 'food' ? upkeepFor(state, ai).food : 0;
  if (stock - hardReserve < c.minBid) {
    // v7.0: 유지비 별 1개를 잃더라도 계약 ⭐3이 더 크면 최소 입찰은 한다(자원은 남아 있어야 함)
    if (risk && stock >= c.minBid) return c.minBid;
    return 0;
  }
  const reserve =
    c.resource === 'food'
      ? upkeepFor(state, ai).food + 1
      : c.resource === 'money'
        ? (ai.dev < RULES.dev.max ? devCost(state, ai).money : 4) + upkeepFor(state, ai).money
        : 1;
  const spare = Math.max(0, stock - reserve);
  const aggressive = ai.style === 'rival' ? 0.5 : ai.style === 'grow' ? 0.42 : ai.style === 'economy' ? 0.35 : 0.4;
  const swing = 0.55 + rand01(state, `bid-${ai.id}-${state.round}`) * 0.9;
  const extra = spare > c.minBid ? Math.floor((spare - c.minBid) * aggressive * swing) : 0;
  return Math.min(stock - hardReserve, c.minBid + extra);
}

/* ───────────── 동맹 평가 (v6.3 다중 동맹·삼각 구도 방지) ───────────── */

/** 내 다른 동맹과 후보가 이미 동맹이면 3:1 삼각 구도 — 후보에서 제외 */
function makesTriangle(state: GameState, ai: Player, candidate: Player): boolean {
  return (ai.allyIds ?? []).some((id) => isAllied(state, candidate.id, id));
}

/** 동맹 후보 가치 — 고립국·약자와 손잡고 선두와는 거리를 둔다 */
function allyCandidateScore(state: GameState, ai: Player, candidate: Player, slot: number): number {
  const spec = country(candidate.country).specialty;
  const perRound = allianceBonusFor(spec, slot);
  const sign = allianceSignBonus(spec, slot);
  const leftRounds = Math.max(0, state.maxRounds - state.round);
  const ranks = starRank(state);
  const leader = ranks[0];
  const behind = ranks.findIndex((p) => p.id === ai.id) > ranks.findIndex((p) => p.id === candidate.id);

  let score = sign * 0.22 + perRound * Math.min(6, leftRounds) * 0.24;
  // 내가 지금 모자란 자원을 주는 동맹은 더 값지다
  const lack = upkeepGap(state, ai);
  if (lack[spec] > 0) score += 0.3;
  if (!candidate.firstAllianceDone) score += 0.55;
  if ((candidate.allyIds ?? []).length === 0) score += 0.5;
  if (behind) score += 0.35;
  if (candidate.id === leader?.id) score -= slot > 0 ? 0.9 : 0.35;
  if (candidate.stars >= ai.stars + 3) score -= 0.45;
  // 선두가 이미 2개 동맹으로 뭉쳤다면 나머지와 손잡아 균형을 만든다
  if ((leader?.allyIds ?? []).length >= 2 && candidate.id !== leader?.id) score += 0.3;
  return score;
}

/**
 * v8.0 — 발전 Lv.3 분기 선택.
 *  · A 경제 성장형: 다음 라운드부터 특화 생산 +1 (라운드가 남을수록 값지다)
 *  · B 국제 영향력형: 즉시 별 +1 (막판·선두 추격일수록 값지다)
 */
export function aiDevBranch(state: GameState, ai: Player): 'growth' | 'influence' {
  const left = Math.max(1, state.maxRounds - state.round + 1);
  const leader = starRank(state)[0];
  const behind = ai.stars + 1 <= (leader?.stars ?? 0);
  // 생산 +1의 잔여 가치 — 남은 라운드만큼 특화 생산이 늘고, 매도가 3(기술·에너지)·2(식량) 기준 대략 0.2별/라운드
  const prodValue = Math.min(left, 6) * 0.2;
  const starValue = BRANCH_INFLUENCE_STAR * (behind ? 1.15 : 1.0) + (state.round >= 8 ? 0.15 : 0);
  const styleBias = ai.style === 'grow' || ai.style === 'economy' ? 0.15 : ai.style === 'rival' ? -0.1 : 0;
  return starValue > prodValue + styleBias ? 'influence' : 'growth';
}

/**
 * v7.1 4종 비밀임무 중 하나를 고른다 — 성향·국가 특화·기대 승점을 함께 본다.
 * 무조건 ⭐3(산업 강국)을 고르지 않도록, 임무별 기대 승점 추정 + 성향 친화도 + 약간의 난수를 쓴다.
 */
export function pickAIMission(p: Player, rand: () => number): string {
  const spec = country(p.country).specialty;
  const style = p.style;
  // 성향 가중치 — 보상 별 × 대략의 달성률을 기본값으로 두고 성향·특화를 더한다.
  // 실측 달성률만 쓰면 다자 협력국(⭐2)에 모두 몰려 AI 임무가 한 가지로 고정되고,
  // 그 별을 잘 받는 자금·식량국이 승률 밴드를 벗어난다. AI는 완전 최적화 대신
  // 성향대로 고르게 임무를 나눠 갖는다(v7.1 E3 시뮬레이션과 같은 분포).
  const base: Record<string, number> = {
    peacemaker: 0.8,
    multilateral: 0.9,
    balanceDev: 0.6,
    industryPower: 0.66,
  };
  const add: Record<string, number> = {
    peacemaker: style === 'diplomacy' ? 0.55 : style === 'balance' ? 0.12 : 0,
    multilateral:
      (style === 'diplomacy' ? 0.45 : style === 'economy' ? 0.3 : 0) +
      (spec === 'money' || spec === 'food' ? 0.15 : 0),
    balanceDev: style === 'balance' ? 0.5 : style === 'grow' ? 0.12 : 0,
    industryPower:
      (style === 'grow' || style === 'rival' ? 0.4 : 0) +
      (spec === 'tech' || spec === 'energy' ? 0.2 : spec === 'food' ? 0.1 : 0),
  };
  let bestId = 'peacemaker';
  let best = -Infinity;
  for (const id of ['peacemaker', 'multilateral', 'balanceDev', 'industryPower']) {
    const score = base[id] + add[id] + rand() * 0.25;
    if (score > best) {
      best = score;
      bestId = id;
    }
  }
  return bestId;
}

/* ───────────── v11.0 두 수 앞 판단 · 견제 ─────────────
 * 상위 4개 후보만 두 번째 행동까지 본다(비용 절제).
 * 판 전체를 복제하지 않고 '행동이 남기는 자원·발전 단계'만 가볍게 계산한다.
 * 동의가 필요한 행동(무역·원조·동맹)은 예상 수락률을 기대값에 넣는다.
 * 기존 성향 가중치(STYLE_W)는 그대로 둔다.
 */
export const LOOKAHEAD_TOP = 4;
export const LOOKAHEAD_W = 0.6;

/** 두 수 앞 판단이 실제로 선택을 바꿔 고른 횟수 — 점검·프로브용(밸런스에 영향 없음) */
export const lookaheadStats = { decisions: 0, changed: 0, byAction: {} as Record<string, number> };

interface LiteAfter {
  res: Resources;
  dev: number;
  partners: string[];
  /** v11.1 — 이 행동 뒤(후속 행동 시점) 이미 입찰을 마쳤는가 — 같은 계약을 또 입찰할 수는 없다 */
  bidSubmitted: boolean;
}

function liteOf(state: GameState, p: Player): LiteAfter {
  return {
    res: { ...p.res },
    dev: p.dev,
    partners: [...p.partners],
    bidSubmitted: state.contract.submitted.includes(p.id),
  };
}

function addRes(res: Resources, delta: Partial<Resources>) {
  for (const k of RES_ORDER) res[k] = Math.max(0, res[k] + (delta[k] ?? 0));
}

/** 행동 하나가 남기는 자원·발전 단계(성사된 경우) — 구조 복제 없이 계산 */
function liteAfter(state: GameState, ai: Player, action: Action): LiteAfter {
  const out = liteOf(state, ai);
  switch (action.type) {
    case 'dev': {
      if (ai.dev >= RULES.dev.max) break;
      const cost = devCost(state, ai);
      addRes(out.res, { money: -cost.money, energy: -cost.energy, tech: -cost.tech });
      out.dev = ai.dev + 1;
      break;
    }
    case 'bid': {
      const k = state.contract.resource;
      out.res[k] = Math.max(0, out.res[k] - Math.floor(action.qty));
      out.bidSubmitted = true;
      break;
    }
    case 'market': {
      let money = out.res.money;
      for (const k of RES_ORDER) {
        const q = Math.floor(action.buys?.[k] ?? 0);
        if (q) {
          money -= marketBuyPrice(state, ai, k) * q;
          out.res[k] += q;
        }
      }
      for (const k of RES_ORDER) {
        const q = Math.floor(action.sells?.[k] ?? 0);
        if (q) {
          money += marketSellPrice(state, ai, k) * q;
          out.res[k] = Math.max(0, out.res[k] - q);
        }
      }
      out.res.money = Math.max(0, money);
      break;
    }
    case 'tradeOffer': {
      if (!canPay(ai, action.give)) break;
      addRes(out.res, { money: (action.want.money ?? 0) - (action.give.money ?? 0), food: (action.want.food ?? 0) - (action.give.food ?? 0), energy: (action.want.energy ?? 0) - (action.give.energy ?? 0), tech: (action.want.tech ?? 0) - (action.give.tech ?? 0) });
      if (!out.partners.includes(action.target) && out.partners.length < RULES.stars.maxPartners) out.partners.push(action.target);
      break;
    }
    case 'aidOffer': {
      addRes(out.res, { money: -(action.give.money ?? 0), food: -(action.give.food ?? 0), energy: -(action.give.energy ?? 0), tech: -(action.give.tech ?? 0) });
      break;
    }
    case 'aidRequest': {
      addRes(out.res, action.want);
      break;
    }
    case 'allianceOffer': {
      const target = playerOf(state, action.target);
      const spec = country(target.country).specialty;
      out.res[spec] += allianceSignBonus(spec, (ai.allyIds ?? []).length);
      break;
    }
    case 'betray': {
      const target = playerOf(state, action.target ?? alliesOf(state, ai)[0]?.id ?? '');
      if (target) {
        const spec = country(target.country).specialty;
        out.res[spec] += Math.min(betrayCapFor(spec), target.res[spec]);
      }
      break;
    }
    default:
      break;
  }
  return out;
}

/**
 * 다음 차례 한 번의 기대 가치 — 발전·입찰·유지비·교역 중 가장 큰 것.
 * 후보 점수와 같은 단위로 돌려준다(0~8).
 */
function followUpValue(state: GameState, ai: Player, after: LiteAfter): number {
  const style = w(ai.style);
  const fake = { ...ai, res: after.res, dev: after.dev } as Player;
  let best = 0;
  if (after.dev < RULES.dev.max) {
    const cost = devCost(state, fake);
    if (after.res.money >= cost.money && after.res.energy >= cost.energy && after.res.tech >= cost.tech) {
      const left = Math.max(0, state.maxRounds - state.round);
      const v = (2.3 + devStarReward(after.dev + 1) * 0.3 + Math.min(3, left) * 0.1) * style.dev * phaseMul(state.round, 'dev') * goalMul(ai, 'dev');
      best = Math.max(best, v);
    }
  }
  // v11.1 — 이번 후보 행동이 입찰이면 후속 시점에는 이미 입찰을 마친 상태다
  if (bidOpen(state) && !after.bidSubmitted) {
    const c = state.contract;
    if (after.res[c.resource] >= c.minBid) {
      const v = (4.9 + c.reward * 0.25) * style.contract * phaseMul(state.round, 'contract') * goalMul(ai, 'contract');
      best = Math.max(best, v);
    }
  }
  const gap = upkeepGap(state, fake);
  if (gap.any) {
    /* v11.1 — 유지비 부족은 '다음 턴에 메워야 할 빚'이다.
     * 예전에는 부족한 자원이 하나라도 생기면 무조건 5.6점의 후속 가치(시장에서 메우기)를 쳤다.
     * 그래서 자원을 써서 오히려 유지비가 모자라게 만든 행동이 높은 후속 이득으로 보였다.
     * 지금은 시장에서 실제로 메울 수 있는 부족일 때만, 수복 비용을 감안한 낮은 가치만 센다. */
    let moneyCost = 0;
    let fixable = true;
    for (const k of RES_ORDER) {
      const shortage = gap[k];
      if (shortage <= 0) continue;
      // 자금은 시장에서 살 수 없다 — 잉여 자원을 팔거나 무역해야 하므로 수복 가치로 치지 않는다
      if (k === 'money') {
        fixable = false;
        break;
      }
      const canBuy = Math.max(0, marketLimitFor(k) - (ai.marketBought?.[k] ?? 0));
      if (shortage > canBuy) {
        fixable = false;
        break;
      }
      moneyCost += marketBuyPrice(state, fake, k) * shortage;
    }
    if (fixable && moneyCost > 0 && after.res.money >= moneyCost) {
      best = Math.max(best, 1.5 * style.market * phaseMul(state.round, 'market'));
    }
  }
  const freshLeft = state.players.some((p) => p.id !== ai.id && !after.partners.includes(p.id));
  if (freshLeft && after.partners.length < RULES.stars.maxPartners) {
    best = Math.max(best, 3.0 * style.trade * phaseMul(state.round, 'trade') * goalMul(ai, 'trade'));
  }
  return Math.min(8, best);
}

/** 상대가 이 조건을 받을 확률(어림) — 판정 함수의 기준선을 그대로 쓴다 */
export function estTradeAccept(
  state: GameState,
  ai: Player,
  other: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): number {
  const inValue = valueOfRes(state, other, give);
  const outValue = valueOfRes(state, other, want);
  if (outValue <= 0) return 0;
  const base =
    other.style === 'rival' ? 1.22 : other.style === 'grow' ? 1.1 : other.style === 'economy' ? 0.97 : other.style === 'diplomacy' ? 0.88 : 1.06;
  const rel = relationOf(state, other.id, ai.id).score;
  let th = base + (rel <= -2 ? 0.22 : rel >= 2 ? -0.06 : 0) - (isAllied(state, other.id, ai.id) ? 0.1 : 0);
  if (other.style === 'rival' && ai.id === starRank(state)[0]?.id) th += 0.05;
  th += memoryEffect(state, other, ai.id).threshold;
  const ratio = inValue / outValue;
  if (ratio >= th) return 0.95;
  if (ratio >= th * 0.68) return 0.5;
  return 0.08;
}

/** 한 계획의 기대 가치 — 첫 행동 점수 + 0.6 × 후속 행동 가치 */
function planValue(state: GameState, ai: Player, action: Action, base: number): number {
  const own = liteOf(state, ai);
  const beforeFu = followUpValue(state, ai, own);
  const needsConsent =
    action.type === 'tradeOffer' || action.type === 'aidOffer' || action.type === 'aidRequest' || action.type === 'allianceOffer';
  if (!needsConsent) {
    return base + LOOKAHEAD_W * (followUpValue(state, ai, liteAfter(state, ai, action)) / 8);
  }
  let p = 0.5;
  if (action.type === 'tradeOffer') {
    p = estTradeAccept(state, ai, playerOf(state, action.target), action.give, action.want);
  } else if (action.type === 'allianceOffer') {
    const t = playerOf(state, action.target);
    p = t.style === 'diplomacy' ? 0.9 : t.style === 'rival' ? 0.45 : 0.7;
  } else {
    p = 0.6;
  }
  const acceptFu = followUpValue(state, ai, liteAfter(state, ai, action));
  return base + LOOKAHEAD_W * ((p * acceptFu + (1 - p) * beforeFu) / 8);
}

/** 지난 2라운드에 별이 3개 이상 급등했는가 — 견제 판단용 */
export function surgedRecently(state: GameState, id: string): boolean {
  const hist = (state.starHistory ?? []).filter((h) => h && h.stars);
  if (hist.length < 2) return false;
  const now = playerOf(state, id)?.stars ?? 0;
  const past = hist[hist.length - 2]?.stars?.[id] ?? now;
  return now - past >= 3;
}

/** 이 무역이 상대를 더 크게 키우는가 — 급등국에 일방적으로 유리한 교역을 가려낸다 */
function favorsOther(state: GameState, ai: Player, other: Player, give: Partial<Resources>, want: Partial<Resources>): boolean {
  const theirs = valueOfRes(state, other, give) - valueOfRes(state, other, want);
  const mine = valueOfRes(state, ai, want) - valueOfRes(state, ai, give);
  return theirs > mine + 0.5;
}

/* ───────────── 행동 선택 ───────────── */

export function chooseAIAction(state: GameState, aiId: string): Action | null {
  const ai = playerOf(state, aiId);
  const style = w(ai.style);
  const gap = foodGap(state, ai);
  const up = upkeepGap(state, ai);
  const cost = devCost(state, ai);
  const ranks = starRank(state);
  const leader = ranks[0];
  const myRank = rankOf(state, ai.id);
  const cands: { score: number; action: Action }[] = [];

  /* 1) 식량 확보 — 라운드 정산 전에 가장 급하다 */
  if (gap > 0) {
    const left = marketLimitFor('food') - (ai.marketBought.food ?? 0);
    const qty = Math.min(gap, left);
    const price = marketBuyPrice(state, ai, 'food') * qty;
    if (qty > 0 && ai.res.money >= price) {
      cands.push({ score: 6.0 * style.market, action: { type: 'market', buys: { food: qty }, sells: {} } });
    } else if (qty > 0) {
      // 사기·팔기는 한 턴에 하나 — 먼저 팔아 자금을 만들고, 식량 매수는 다음 차례에
      const sellKey = RES_ORDER.filter((k) => k !== 'food' && k !== 'money' && surplusOf(state, ai, k) > 0).sort(
        (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
      )[0];
      if (sellKey) {
        const needMoney = price - ai.res.money;
        const sellQty = Math.min(
          surplusOf(state, ai, sellKey),
          sellLeftFor(ai.marketSold, sellKey),
          Math.max(1, Math.ceil(needMoney / Math.max(1, marketSellPrice(state, ai, sellKey)))),
        );
        if (sellQty > 0)
          cands.push({
            score: 5.2 * style.market,
            action: { type: 'market', buys: {}, sells: { [sellKey]: sellQty } },
          });
      }
    }
    // 무역으로 식량 사 오기
    const seller = others(state, ai.id)
      .filter((o) => o.res.food >= Math.max(2, gap + 1))
      .sort((a, b) => b.res.food - a.res.food)[0];
    if (seller) {
      const offer = makeOffer(state, ai, seller);
      if (
        offer &&
        !wasRejected(state, ai, seller.id, offer.give, offer.want) &&
        likelyAccepted(state, ai, seller, offer.give, offer.want)
      ) {
        cands.push({ score: 5.6 * style.trade, action: { type: 'tradeOffer', target: seller.id, ...offer } });
      }
    }
    // 🎁 원조 요청 — 자금도 무역 상대도 마땅치 않으면 잘 사는 나라에 손을 벌린다
    if (ai.aidTaken < RULES.aid.maxTake) {
      const donors = others(state, ai.id)
        .filter((o) => o.id !== leader?.id && o.aidGiven < RULES.aid.maxGive && aidPairAllowed(state, ai, o))
        .sort((a, b) => spareWorth(state, b) - spareWorth(state, a));
      if (BALANCE.aidComposite) {
        // 4자원을 조합해 요청 — 식량만이 아니라 다음 유지비·발전 재료까지 한 번에
        const donor = donors.find((o) => aidRequestBundle(state, ai, o));
        const want = donor ? aidRequestBundle(state, ai, donor) : null;
        if (donor && want) {
          cands.push({ score: 4.6 * style.aid, action: { type: 'aidRequest', target: donor.id, want } });
        }
      } else {
        const donor = donors[0];
        const wantQty = Math.max(4, gap);
        if (donor && donor.res.food >= wantQty + 1) {
          cands.push({
            score: 4.4 * style.aid,
            action: { type: 'aidRequest', target: donor.id, want: { food: wantQty } },
          });
        }
      }
    }
  }

  /* 1b) 6~10R 자금 유지비 — 남는 자원을 팔거나 무역으로 자금을 채운다 */
  if (up.money > 0) {
    if (BALANCE.aiV70) {
      // 필요한 자금(이번·다음 유지비 + 발전)을 계산해 한 번에 판다 — 2개 제한 없음
      const plan = sellPlan(state, ai, moneyShortfall(state, ai));
      if (plan) cands.push({ score: 5.8 * style.market, action: { type: 'market', buys: {}, sells: plan } });
    } else {
      const sellKey = RES_ORDER.filter((k) => k !== 'money' && surplusOf(state, ai, k) > 0).sort(
        (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
      )[0];
      if (sellKey) {
        const qty = Math.min(2, surplusOf(state, ai, sellKey));
        if (qty > 0) {
          cands.push({ score: 5.5 * style.market, action: { type: 'market', buys: {}, sells: { [sellKey]: qty } } });
        }
      }
    }
    for (const other of others(state, ai.id)) {
      if (ai.tradedThisRound.includes(other.id)) continue;
      const offer = makeOffer(state, ai, other);
      if (!offer) continue;
      if ((offer.want.money ?? 0) <= 0) continue;
      if (wasRejected(state, ai, other.id, offer.give, offer.want)) continue;
      if (!likelyAccepted(state, ai, other, offer.give, offer.want)) continue;
      // v11.0 — 지속적 교역 상대는 우선 검토, 지난 2라운드 급등국에 일방 유리한 교역은 신중히
      let score = 5.2 * style.trade + memoryEffect(state, ai, other.id).priority;
      if (surgedRecently(state, other.id) && favorsOther(state, ai, other, offer.give, offer.want)) score *= 0.85;
      cands.push({ score, action: { type: 'tradeOffer', target: other.id, ...offer } });
    }
  }

  /* 2) 국가 발전 — 가장 확실한 별 +2. 자금을 다 쓰면 유지비 별 1개를 잃지만 발전 2~3별이 더 크다 */
  if (ai.dev < RULES.dev.max && canPay(ai, cost)) {
    const leftRounds = state.maxRounds - state.round;
    const reward = devStarReward(ai.dev + 1);
    if (BALANCE.aiV70) {
      // 유지비 부족으로 별 1개를 잃더라도 발전으로 2~3개를 얻는 게 이기면 과감히 실행
      // v8.1 — 발전 후 자원을 '필요한 유지비'(need)와 비교한다. 예전에는 '기존 부족량'(gap)과
      //        비교해 부족량이 0이면 항상 안전으로 판정되던 오류가 있었다.
      const need = upkeepFor(state, ai);
      const risky =
        ai.res.money - cost.money < need.money ||
        ai.res.energy - cost.energy < need.energy ||
        ai.res.tech - cost.tech < need.tech;
      let score = (2.3 + reward * 0.3 + Math.min(3, leftRounds) * 0.1) * style.dev - (gap > 0 ? 2.2 : 0);
      if (risky) score -= 1.15;
      cands.push({
        score,
        action: {
          type: 'dev',
          bonusPick: ai.country === 'ZA' ? zaBonusPick(ai) : undefined,
          branch: ai.dev === 2 ? aiDevBranch(state, ai) : undefined,
        },
      });
    } else if (ai.res.money >= cost.money + upkeepFor(state, ai).money) {
      const score = (2.3 + reward * 0.3 + Math.min(3, leftRounds) * 0.1) * style.dev - (gap > 0 ? 2.2 : 0);
      cands.push({
        score,
        action: { type: 'dev', bonusPick: ai.country === 'ZA' ? zaBonusPick(ai) : undefined },
      });
    }
  }

  /* 3) 특별 계약 비공개 입찰 — 3·6·9라운드 1회 */
  if (bidOpen(state) && !state.contract.submitted.includes(ai.id)) {
    const c = state.contract;
    const qty = bidQty(state, ai, BALANCE.aiV70);
    if (qty > 0) {
      const second = ranks[1]?.stars ?? 0;
      const runaway = ai.stars - second >= 3 ? 0.85 : 1;
      // 유지비를 깨고 입찰하는 경우 별 1개 손실을 감안해도 계약 ⭐3이 크다
      // v8.5 — 자금 입찰도 같은 기준으로 위험을 센다(예전에는 비자금 입찰만 위험으로 셌다)
      const risky = bidReserveRisk(state, ai, qty);
      const score = (4.9 + c.reward * 0.25) * style.contract * runaway - (gap > 0 ? 1.4 : 0) - (risky ? 1.05 : 0);
      cands.push({ score, action: { type: 'bid', qty } });
    }
  }

  /* 4) 발전·입찰 재료를 시장에서 사 모은다 — v10.1: 한 번에 1가지 자원만 산다 */
  if (gap === 0) {
    for (const k of ['energy', 'tech'] as const) {
      const need = ai.dev < RULES.dev.max ? (k === 'energy' ? cost.energy : cost.tech) : 0;
      const missing = Math.max(0, need - ai.res[k]);
      const left = marketLimitFor(k) - (ai.marketBought[k] ?? 0);
      const qty = Math.min(missing, left);
      const price = marketBuyPrice(state, ai, k) * qty;
      if (qty > 0 && ai.res.money - price >= 4 + up.money) {
        cands.push({ score: 2.6 * style.market * style.dev, action: { type: 'market', buys: { [k]: qty }, sells: {} } });
      }
    }
    if (ai.res.money < 6 + up.money) {
      if (BALANCE.aiV70) {
        const plan = sellPlan(state, ai, moneyShortfall(state, ai));
        if (plan) cands.push({ score: 2.4 * style.market, action: { type: 'market', buys: {}, sells: plan } });
      } else {
        const sellKey = RES_ORDER.filter((k) => k !== 'money' && surplusOf(state, ai, k) > 0).sort(
          (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
        )[0];
        if (sellKey) {
          const qty = Math.min(2, surplusOf(state, ai, sellKey));
          cands.push({ score: 2.0 * style.market, action: { type: 'market', buys: {}, sells: { [sellKey]: qty } } });
        }
      }
    }
    // 이번 입찰 재료도 시장에서 보충한다
    if (bidOpen(state) && !state.contract.submitted.includes(ai.id) && state.contract.resource !== 'money') {
      const k = state.contract.resource;
      const missing = Math.max(0, state.contract.minBid - ai.res[k]);
      const left = marketLimitFor(k) - (ai.marketBought[k] ?? 0);
      const qty = Math.min(missing, left);
      const price = marketBuyPrice(state, ai, k) * qty;
      if (qty > 0 && ai.res.money - price >= 3 + up.money) {
        cands.push({ score: 2.8 * style.contract, action: { type: 'market', buys: { [k]: qty }, sells: {} } });
      }
    }
  }

  /* 4b) 다음 입찰 준비 — 예정 계약 자원이 모자라면 미리 사 둔다 */
  if (!bidOpen(state) && state.contract && state.contract.round > state.round && state.contract.resource !== 'money') {
    const c = state.contract;
    const missing = Math.max(0, c.minBid - ai.res[c.resource]);
    const left = marketLimitFor(c.resource) - (ai.marketBought[c.resource] ?? 0);
    const qty = Math.min(missing, left);
    const price = marketBuyPrice(state, ai, c.resource) * qty;
    if (gap === 0 && qty > 0 && ai.res.money - price >= 4 + up.money) {
      cands.push({ score: 2.9 * style.contract, action: { type: 'market', buys: { [c.resource]: qty }, sells: {} } });
    }
  }

  /* 5) 신규 교역 — 처음 거래하는 나라와 양국 ⭐+2 */
  for (const other of others(state, ai.id)) {
    if (ai.partners.includes(other.id)) continue;
    if (ai.tradedThisRound.includes(other.id)) continue;
    if (ai.partners.length >= RULES.stars.maxPartners) break;
    const offer = makeOffer(state, ai, other);
    if (!offer) continue;
    if (wasRejected(state, ai, other.id, offer.give, offer.want)) continue;
    if (!likelyAccepted(state, ai, other, offer.give, offer.want)) continue;
    let score = (3.0 + (myRank > 1 ? 0.3 : 0)) * style.trade + memoryEffect(state, ai, other.id).priority;
    if (surgedRecently(state, other.id) && favorsOther(state, ai, other, offer.give, offer.want)) score *= 0.85;
    cands.push({ score, action: { type: 'tradeOffer', target: other.id, ...offer } });
  }

  /* 6) 이미 거래한 나라와도 필요한 자원은 계속 산다 */
  if (gap === 0) {
    for (const other of others(state, ai.id)) {
      if (!ai.partners.includes(other.id)) continue;
      if (ai.tradedThisRound.includes(other.id)) continue;
      const offer = makeOffer(state, ai, other);
      if (!offer) continue;
      if (wasRejected(state, ai, other.id, offer.give, offer.want)) continue;
      if (!likelyAccepted(state, ai, other, offer.give, offer.want)) continue;
      const needKey = Object.keys(offer.want)[0] as ResourceKey;
      const useful = bidOpen(state) && state.contract.resource === needKey;
      if (useful || ai.dev < RULES.dev.max) {
        cands.push({ score: 2.3 * style.trade + memoryEffect(state, ai, other.id).priority, action: { type: 'tradeOffer', target: other.id, ...offer } });
      }
    }
  }

  /* 6b) 🎁 원조 — 남는 자원을 별로 바꾼다. 선두가 아니고 자원이 남을 때만, 제공 최대 2회 */
  if (ai.aidGiven < RULES.aid.maxGive) {
    if (BALANCE.aidComposite) {
      // 4자원 복합 묶음 — 상대가 지금 아쉬워하는 자원을 골라 가치 7 이상으로
      const targets = aidGiveTargets(state, ai)
        .sort((a, b) => {
          const lead = (x: Player) => (x.id === leader?.id ? 1 : 0);
          return lead(a) - lead(b) || a.stars - b.stars || spareWorth(state, b) - spareWorth(state, a);
        });
      let best: { score: number; bundle: Partial<Resources>; target: Player } | null = null;
      for (const t of targets) {
        const bundle = aidGiveBundle(state, ai, t);
        if (!bundle) continue;
        const needHit = needsOf(state, t).reduce(
          (s, n) => s + Math.min(n.gap, bundle[n.key] ?? 0) * n.weight,
          0,
        );
        const late = state.round >= 6 ? 0.8 : 0;
        const score =
          (1.25 + late + (ai.stars + 2 <= (leader?.stars ?? 0) ? 0.5 : 0)) * style.aid +
          Math.min(1.4, needHit * 0.18);
        if (!best || score > best.score) best = { score, bundle, target: t };
      }
      if (best) cands.push({ score: best.score, action: { type: 'aidOffer', target: best.target.id, give: best.bundle } });
    } else {
      const spare = spareWorth(state, ai);
      if (spare >= 7) {
        const donor = aidGiveTargets(state, ai)
          .sort((a, b) => {
            const lead = (x: Player) => (x.id === leader?.id ? 1 : 0);
            return lead(a) - lead(b) || spareWorth(state, b) - spareWorth(state, a) || a.stars - b.stars;
          })[0];
        if (donor) {
          const pick = RES_ORDER.filter((k) => surplusOf(state, ai, k) >= 2 && k !== 'food').sort(
            (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
          )[0];
          const key = pick ?? 'money';
          const qty = Math.max(2, Math.ceil(RULES.aid.minValue / Math.max(1, resourceValueBase(key))));
          const bundle: Partial<Resources> = { [key]: Math.min(qty, ai.res[key]) };
          if (aidWorth(bundle) >= RULES.aid.minValue && (bundle[key] ?? 0) >= RULES.aid.minQty) {
            const late = state.round >= 6 ? 0.8 : 0;
            cands.push({
              score: (1.25 + late + (ai.stars + 2 <= (leader?.stars ?? 0) ? 0.5 : 0)) * style.aid,
              action: { type: 'aidOffer', target: donor.id, give: bundle },
            });
          }
        }
      }
    }
  }

  /* 6c) 🎁 원조 요청 — 발전 재료가 없고 자금도 마땅치 않으면 잘 사는 나라에 손을 벌린다 */
  if (ai.aidTaken < RULES.aid.maxTake && ai.dev < RULES.dev.max) {
    if (BALANCE.aidComposite) {
      // 유지비·발전·입찰 부족을 4자원으로 조합해 요청 — 제공 한도는 '주는 쪽' 기준으로 따로 본다
      const donors = others(state, ai.id)
        .filter((o) => o.id !== leader?.id && o.aidGiven < RULES.aid.maxGive && aidPairAllowed(state, ai, o))
        .sort((a, b) => spareWorth(state, b) - spareWorth(state, a));
      const donor = donors.find((o) => aidRequestBundle(state, ai, o));
      const want = donor ? aidRequestBundle(state, ai, donor) : null;
      if (donor && want) cands.push({ score: 2.9 * style.aid, action: { type: 'aidRequest', target: donor.id, want } });
    } else {
      const lacks = ai.res.energy < cost.energy || ai.res.tech < cost.tech;
      if (lacks) {
        const donor = others(state, ai.id)
          .filter((o) => o.id !== leader?.id && o.aidGiven < RULES.aid.maxGive && aidPairAllowed(state, ai, o))
          .sort((a, b) => b.res.energy + b.res.tech - (a.res.energy + a.res.tech))[0];
        if (donor) {
          const want: Partial<Resources> =
            donor.res.tech >= RULES.aid.minQty && ai.res.tech < cost.tech ? { tech: RULES.aid.minQty } : { energy: 3 };
          if (canPay(donor, want)) {
            cands.push({ score: 2.6 * style.aid, action: { type: 'aidRequest', target: donor.id, want } });
          }
        }
      }
    }
  }

  /* 7) 동맹 — 최대 2개국. 고립국·약자와 손잡고, 삼각 구도(3:1)는 만들지 않는다 */
  const allySlot = (ai.allyIds ?? []).length;
  if (allySlot < RULES.alliance.max && ai.noAllyUntil < state.round && state.round <= state.maxRounds - 1) {
    const partner = others(state, ai.id)
      .filter(
        (o) =>
          !(ai.allyIds ?? []).includes(o.id) &&
          (o.allyIds ?? []).length < RULES.alliance.max &&
          !makesTriangle(state, ai, o) &&
          relationOf(state, ai.id, o.id).score > -2 &&
          relationOf(state, ai.id, o.id).noAllyUntil < state.round &&
          o.noAllyUntil < state.round &&
          !ai.rejectedOffers.some((r) => r.key === `ally:${o.id}` && state.round - r.round <= 1),
      )
      .sort((a, b) => allyCandidateScore(state, ai, b, allySlot) - allyCandidateScore(state, ai, a, allySlot))[0];
    if (partner) {
      const firstStar = ai.firstAllianceDone ? 0 : RULES.alliance.firstStar;
      let base = 1.35 + allyCandidateScore(state, ai, partner, allySlot);
      /* v11.0 — 동맹 붕괴 뒤 새 협력 검토: 최근 배신의 피해자와는 손잡을 명분이 생긴다.
       * (내가 배신당했으면 새 동맹을 적극적으로 찾는다. 무조건 선두 공격은 하지 않는다) */
      const lastB = state.lastBetrayal;
      if (lastB && state.round - lastB.round <= 2) {
        if (partner.id === lastB.toId && lastB.byId !== ai.id) base += 0.3;
        if (lastB.toId === ai.id) base += 0.2;
      }
      cands.push({
        score: (base + firstStar * 0.9) * style.alliance + (state.round === 1 ? 0.3 : 0),
        action: { type: 'allianceOffer', target: partner.id },
      });
    }
  }

  /* 8) (v8.2 폐지) 동맹 해제 — 동맹을 비우는 길은 배신뿐이다. 선두 동맹국 손절은 아래 배신 후보가 맡는다. */

  /* 9) 배신 — 동맹 중 하나를 골라 특화를 상한까지 탈취(자금 8 · 식량 4 · 에너지 4 · 기술 3) */
  if ((ai.allyIds ?? []).length) {
    const options = alliesOf(state, ai)
      .map((ally) => {
        const spec = country(ally.country).specialty;
        const loot = Math.min(betrayCapFor(spec), ally.res[spec]);
        return { ally, spec, loot, value: loot * resourceValueBase(spec) };
      })
      .sort((a, b) => b.value - a.value);
    const best = options[0];
    const betrayNo = ai.betrayCount + 1;
    const penalty = betrayNo >= 2 ? 1 : 0;
    const ahead = best && best.ally.stars >= ai.stars + 1;
    const hungry = best && ai.res[best.spec] < 3;
    const behind = ai.stars + 2 <= (leader?.stars ?? 0);
    if (
      best &&
      best.loot >= 2 &&
      state.round >= 3 &&
      state.round < state.maxRounds &&
      (ahead || behind || hungry) &&
      chance(state, `betray-${ai.id}-${state.round}`, betrayRate(ai.style))
    ) {
      cands.push({
        score: (2.5 + best.value * 0.065 - penalty * 1.3) * style.betray,
        action: { type: 'betray', target: best.ally.id },
      });
    }
  }

  /* 10) 보복 — 배신당했을 때 내 다음 차례에 1턴을 써서 응징할지 결정.
        동맹이 2개일 때 연속으로 배신당하면 목록에서 가장 응징할 가치가 큰 대상을 고른다. */
  if ((ai.retaliationChoices ?? []).length) {
    const top = starRank(state)[0];
    const urgent = gap > 0 || (bidOpen(state) && !state.contract.submitted.includes(ai.id));
    const lateGame = state.round >= state.maxRounds - 2;
    const styleMul = ai.style === 'rival' ? 1.35 : ai.style === 'diplomacy' ? 0.75 : 1;
    const best = (ai.retaliationChoices ?? [])
      .map((c) => {
        const betrayer = playerOf(state, c.betrayerId);
        const rival = betrayer.stars >= ai.stars + 1 || betrayer.id === top?.id;
        const score = (rival ? 2.7 : 1.4) * styleMul - (urgent ? 1.7 : 0) + (lateGame ? 0.3 : 0);
        return { betrayer, score };
      })
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score > 1.5) {
      cands.push({ score: best.score, action: { type: 'retaliate', yes: true, target: best.betrayer.id } });
    }
  }

  // 라운드 구간(무역·입찰·유지비 대응)과 비밀 목표 가중치를 모든 후보에 반영한다
  for (const c of cands) c.score *= phaseMul(state.round, actionKind(c.action)) * goalMul(ai, actionKind(c.action));

  cands.sort((a, b) => b.score - a.score);
  const bestCand = cands[0];
  if (!bestCand || bestCand.score < 1.4) return null;

  /* v11.0 — 두 수 앞 판단. 상위 4개만 실제로 두 번째 행동을 보정해 고른다.
   *  · 후속 행동 예상 가치 60% 반영
   *  · 무역·원조·동맹은 예상 수락률을 기대값에 넣는다
   *  · 결과가 기존 1등과 사실상 같으면 기존 선택을 유지한다(밸런스 보호) */
  const finalists = cands.slice(0, LOOKAHEAD_TOP).map((c) => ({ c, value: planValue(state, ai, c.action, c.score) }));
  const bestEntry = finalists.find((f) => f.c === bestCand) ?? finalists[0];
  finalists.sort((a, b) => b.value - a.value);
  const chosen = finalists[0];
  lookaheadStats.decisions += 1;
  if (!chosen || chosen.value <= bestEntry.value + 1e-9) return bestCand.action;
  lookaheadStats.changed += 1;
  lookaheadStats.byAction[chosen.c.action.type] = (lookaheadStats.byAction[chosen.c.action.type] ?? 0) + 1;
  return chosen.c.action;}

/** v8.0 — 배신 성향 확률 (경쟁형은 쉽게, 외교형은 거의 안 한다) */
function betrayRate(style: Strategy): number {
  return style === 'rival' ? 0.58 : style === 'diplomacy' ? 0.16 : style === 'economy' ? 0.34 : 0.4;
}

function wasRejected(
  state: GameState,
  ai: Player,
  targetId: string,
  give: Partial<Resources>,
  want: Partial<Resources>,
): boolean {
  const key = `${targetId}:${RES_ORDER.map((k) => `${k}${give[k] ?? 0}`).join('')}:${RES_ORDER.map((k) => `${k}${want[k] ?? 0}`).join('')}`;
  return ai.rejectedOffers.some((r) => r.key === key && state.round - r.round <= 1);
}

/* ───────────── 응답 판정 ───────────── */

export interface TradeVerdict {
  verdict: 'accept' | 'reject' | 'counter';
  give?: Partial<Resources>;
  want?: Partial<Resources>;
  note?: string;
  /** 거절 이유 — 화면의 거절 확인 팝업에 그대로 쓴다 */
  reason?: string;
}

export function aiTradeVerdict(
  state: GameState,
  ai: Player,
  proposer: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): TradeVerdict {
  // v11.2 — 새 판정 시작: 지난 판정의 외교 기억 대사 근거를 지운다(같은 라운드 재사용 방지)
  clearMemoryUse(state);
  const rel = relationOf(state, ai.id, proposer.id);
  const leader = starRank(state)[0];
  const thresholdByStyle: Record<Strategy, number> = {
    economy: 0.97,
    grow: 1.1,
    rival: 1.22,
    diplomacy: 0.88,
    balance: 1.06,
  };
  const base = thresholdByStyle[ai.style] ?? 1;
  let threshold = base;
  if (rel.score <= -2) threshold += 0.22;
  if (rel.score >= 2) threshold -= 0.06;
  if (ai.style === 'rival' && proposer.id === leader?.id) threshold += 0.05;
  if (isAllied(state, ai.id, proposer.id)) threshold -= 0.1;
  // 신규 교역 상대라면 양국 ⭐+2가 걸려 있다 — 조금 더 너그럽다
  const fresh = !ai.partners.includes(proposer.id);
  if (fresh && ai.partners.length < RULES.stars.maxPartners) threshold -= 0.1;
  /* v11.0 — 외교 기억. 실제로 일어난 사건만 반영하고, 합산 상한을 둔다.
   *  · 유지비 위기를 해결해 준 무역 −5% · 위기에서 받은 원조 −10% · 배신 +15%
   *  · relation.score 보정과 합쳐도 최종 총보정은 ±0.3을 넘지 않는다
   * v11.1 — 상한을 '관계 보정이 더해진 threshold'가 아니라 '성향 기본값(base)' 기준으로 잰다.
   *         (예전에는 적대 +0.22 뒤 배신 +0.15가 또 ±0.3 안에서 더해져 총 +0.37까지 열렸다) */
  const relationThreshold = threshold;
  const mem = memoryEffect(state, ai, proposer.id);
  const memoryThreshold = mem.threshold
    ? base + Math.max(-MEMORY_TOTAL_CAP, Math.min(MEMORY_TOTAL_CAP, relationThreshold - base + mem.threshold))
    : relationThreshold;
  threshold = memoryThreshold;

  if (!canPay(ai, want)) {
    const out: Partial<Resources> = {};
    for (const k of RES_ORDER) {
      const q = want[k] ?? 0;
      if (q > 0 && ai.res[k] > 0) out[k] = Math.min(q, Math.max(0, ai.res[k] - (k === 'food' ? 1 : 0)));
    }
    if (!sumPartial(out)) return { verdict: 'reject', reason: '지금은 그 자원이 없습니다.' };
    return { verdict: 'counter', give: out, want: give, note: '지금은 그만큼 없습니다. 이만큼이면 어떠실까요?' };
  }

  /* v11.2 — 유지비를 깨뜨리는 거래는 거절하되, 식량·자금뿐 아니라 4종 자원 모두를
   * 거래 후 순변화량(+(give) - (want))으로 본다. 다만 '내주는 쪽이 더 커서(net < 0)
   * 거래 전에는 버틸 수 있었거나 부족을 악화시키는' 경우만 막는다 — 모든 부족을
   * 기계적으로 거절해 전략 선택지(예: 부족한 자원은 받고 다른 자원을 주는 거래)를
   * 닫아 버리지 않도록 한다. */
  const upNeed = upkeepFor(state, ai);
  const upkeepShortReason: Record<ResourceKey, string> = {
    food: '식량을 내주면 유지비를 못 냅니다.',
    money: '자금 유지비가 남지 않습니다.',
    energy: '에너지를 내주면 유지비를 못 냅니다.',
    tech: '기술을 내주면 유지비를 못 냅니다.',
  };
  for (const k of RES_ORDER) {
    const need = upNeed[k];
    if (need <= 0) continue;
    const net = (give[k] ?? 0) - (want[k] ?? 0);
    if (net < 0 && ai.res[k] + net < need) {
      return { verdict: 'reject', reason: upkeepShortReason[k] };
    }
  }

  const inValue = valueOfRes(state, ai, give);
  const outValue = valueOfRes(state, ai, want);
  if (outValue <= 0) return { verdict: 'reject', reason: '받을 자원이 없습니다.' };
  const ratio = inValue / outValue;
  /* v11.1 — 대사 근거(recordMemoryUse)는 기억 보정이 실제 판정 결과를 뒤집었을 때만 남긴다(원조 판정과 같은 기준).
   * 기억이 있어도 결과가 그대로면 대사에서 기억을 말하지 않는다. */
  const outcome = (th: number): 'accept' | 'counter' | 'reject' =>
    ratio >= th ? 'accept' : ratio >= th * 0.68 ? 'counter' : 'reject';
  const withMemory = outcome(threshold);
  if (mem.threshold !== 0 && withMemory !== outcome(relationThreshold)) {
    recordMemoryUse(state, ai, proposer.id, mem.strongest);
  }
  if (withMemory === 'accept') return { verdict: 'accept' };

  if (withMemory === 'counter') {
    /* v11.3 — 역제안은 제안자(proposer)가 실제로 낼 수 있는 범위(canPay(proposer, extra)) 안에서만 만든다.
     *  ① 제안서(give)에 담긴 자원 중 proposer가 1개 더 낼 수 있는 것에 +1 (AI에게 가치 높은 것부터)
     *  ② 없다면 proposer가 1개 이상 여유 있게 더 낼 수 있는 다른 자원으로 대체
     *  ③ 그래도 없다면 💰+2가 가능한 경우만, 아예 더 낼 자원이 없으면 무리한 역제안 대신 거절 */
    const extra: Partial<Resources> = { ...give };
    let note = '';
    const iconOf = (k: ResourceKey) =>
      k === 'food' ? '🌾' : k === 'energy' ? '⚡' : k === 'tech' ? '🔬' : '💰';
    const bumpKey = RES_ORDER.filter(
      (k) => (give[k] ?? 0) > 0 && (proposer.res[k] ?? 0) > (give[k] ?? 0),
    ).sort((a, b) => resourceValue(state, ai, b) - resourceValue(state, ai, a))[0];
    if (bumpKey) {
      extra[bumpKey] = (extra[bumpKey] ?? 0) + 1;
      note = `${iconOf(bumpKey)} 1개 더 얹어 주시면 수락하겠습니다.`;
    } else {
      const altKey = RES_ORDER.filter(
        (k) => k !== 'money' && (give[k] ?? 0) === 0 && (proposer.res[k] ?? 0) >= 1,
      ).sort((a, b) => resourceValue(state, ai, b) - resourceValue(state, ai, a))[0];
      if (altKey) {
        extra[altKey] = 1;
        note = `${iconOf(altKey)} 1개 더 얹어 주시면 수락하겠습니다.`;
      } else if ((proposer.res.money ?? 0) >= (give.money ?? 0) + 2) {
        extra.money = (give.money ?? 0) + 2;
        note = '💰 2개 더 주시면 수락하겠습니다.';
      } else {
        // proposer가 더 낼 수 있는 자원이 하나도 없다 — 받아낼 수 없는 역제안을 만들지 않는다
        return { verdict: 'reject', reason: '조건이 내게 불리합니다.' };
      }
    }
    if (!canPay(proposer, extra)) return { verdict: 'reject', reason: '조건이 내게 불리합니다.' };
    // counter는 상대 관점으로 뒤집는다: 내가 줄 것(want) ↔ 내가 원할 것(extra)
    return { verdict: 'counter', give: want, want: extra, note };
  }
  return { verdict: 'reject', reason: '조건이 내게 불리합니다.' };
}

export interface AllyVerdict {
  ok: boolean;
  reason: string;
}

export function aiAllianceVerdict(state: GameState, ai: Player, proposer: Player): AllyVerdict {
  // v8.5 — 자리·양쪽 외교 고립·두 나라 관계는 엔진과 같은 한 함수로 본다(allianceBlock)
  const blocked = allianceBlock(state, ai, proposer);
  if (blocked) return { ok: false, reason: blocked };
  const rel = relationOf(state, ai.id, proposer.id).score;
  if (rel <= -2) return { ok: false, reason: '적대 관계입니다.' };
  // 3:1 삼각 구도 방지 — 내 다른 동맹과 이미 엮인 나라와는 손잡지 않는다
  if (makesTriangle(state, ai, proposer)) return { ok: false, reason: '우리 동맹끼리 삼각으로 엮입니다.' };
  const leader = starRank(state)[0];
  const gap = (leader?.stars ?? 0) - ai.stars;
  if (proposer.id === leader?.id && gap >= 3 && (ai.style === 'rival' || ai.style === 'balance')) {
    return { ok: false, reason: '선두와는 손잡지 않습니다.' };
  }
  // 외교형은 거의 수락, 경쟁형은 까다롭다 — v8.0은 성향 차이를 더 크게
  const p =
    ai.style === 'diplomacy' ? 0.97 : ai.style === 'rival' ? 0.45 : ai.style === 'economy' ? 0.7 : ai.style === 'grow' ? 0.78 : 0.75;
  return chance(state, `ally-${ai.id}-${proposer.id}`, p)
    ? { ok: true, reason: '' }
    : { ok: false, reason: '지금은 동맹할 때가 아닙니다.' };
}

export interface AidVerdict {
  ok: boolean;
  reason: string;
}

/**
 * 🎁 원조 판정.
 *  · offer   — 상대가 내게 자원을 준다(상대 ⭐+1). 선두의 원조는 견제, 급한 자원이면 수락.
 *  · request — 내가 상대에게 자원을 준다(내 ⭐+1). 여유가 있고 상대가 선두가 아니면 수락.
 */
export function aiAidVerdict(
  state: GameState,
  ai: Player,
  other: Player,
  kind: 'offer' | 'request',
  give: Partial<Resources>,
  want: Partial<Resources>,
): AidVerdict {
  // v11.2 — 새 판정 시작: 지난 판정의 외교 기억 대사 근거를 지운다
  clearMemoryUse(state);
  const ranks = starRank(state);
  const leader = ranks[0];
  const gap = (leader?.stars ?? 0) - ai.stars;
  const bundle = kind === 'offer' ? give : want;
  const worth = aidWorth(bundle);
  if (!worth) return { ok: false, reason: '원조 품목이 없습니다.' };
  if (!aidPairAllowed(state, ai, other))
    return {
      ok: false,
      reason:
        RULES.aid.allyOnly && !(ai.allyIds ?? []).includes(other.id)
          ? '동맹국이 아닙니다 — 원조는 동맹국끼리만 주고받습니다.'
          : '같은 나라와는 아직 재원조할 수 없습니다.',
    };

  /* v7.0 — 받는 쪽·주는 쪽 모두 '내 별에 생기는 실질 손익'으로 판단한다.
     상대가 1위여도 내가 얻는 이익이 상대 이익(⭐+1)보다 크면 수락한다. */
  if (BALANCE.aiV70) {
    if (kind === 'offer') {
      const mine = bundleBenefit(state, ai, bundle);
      const theirGain = RULES.aid.star;
      if (mine >= theirGain) return { ok: true, reason: '' };
      // v8.0 — 원조를 받는 태도도 성향을 탄다(외교형은 쉽게 받고, 경쟁형은 까다롭다)
      const acceptAt = ai.style === 'diplomacy' ? 0.3 : ai.style === 'rival' ? 0.75 : ai.style === 'economy' ? 0.6 : 0.5;
      if (mine >= theirGain * acceptAt) return { ok: true, reason: '' };
      // v11.0 — 위기에서 건져 준 상대의 원조는 더 쉽게 받는다(기억 −10%)
      const mem = memoryEffect(state, ai, other.id);
      if (mem.threshold < 0) {
        const relaxed = acceptAt * (1 + mem.threshold * 2);
        if (mine >= theirGain * relaxed) {
          recordMemoryUse(state, ai, other.id, mem.strongest);
          return { ok: true, reason: '' };
        }
      }
      // 막판에 선두를 도우면 순위가 굳는다 — 이익이 확실히 클 때만
      if (state.round >= state.maxRounds - 1 && other.id === leader?.id && mine < theirGain + 0.8) {
        return { ok: false, reason: '막판 선두를 도울 수는 없습니다.' };
      }
      if (mine >= theirGain * 0.55) return { ok: true, reason: '' };
      return { ok: false, reason: '지금 받아도 내 별에 이득이 없습니다.' };
    }
    // request — 내가 준다. 내 유지비·발전을 깨지 않으면 받아 준다
    if (ai.aidGiven >= RULES.aid.maxGive) return { ok: false, reason: `원조 제공은 게임당 ${RULES.aid.maxGive}회까지입니다.` };
    const cost = grantCost(state, ai, want);
    const giveTolerance =
      ai.style === 'diplomacy' ? 1.5 : ai.style === 'rival' ? 0.7 : ai.style === 'economy' ? 1.0 : ai.style === 'grow' ? 1.0 : 1.1;
    if (cost >= giveTolerance) return { ok: false, reason: '내 유지비·발전 재료가 부족해집니다.' };
    if (state.round >= state.maxRounds - 1 && other.stars >= ai.stars) {
      return { ok: false, reason: '막판에 경쟁자를 도울 수는 없습니다.' };
    }
    return { ok: true, reason: '' };
  }

  if (kind === 'offer') {
    // 선두가 주는 원조는 선두의 별을 늘린다 — 웬만하면 거절(선두 견제)
    if (other.id === leader?.id && gap >= 1) {
      return { ok: false, reason: '선두를 더 강하게 만들 수는 없습니다.' };
    }
    const foodNeed = Math.max(0, upkeepFor(state, ai).food - ai.res.food);
    const urgentFood = (bundle.food ?? 0) >= Math.max(2, foodNeed) && foodNeed > 0;
    const devNeed = ai.dev < RULES.dev.max ? devCost(state, ai) : null;
    const urgentDev =
      !!devNeed &&
      (((bundle.energy ?? 0) > 0 && ai.res.energy < devNeed.energy) ||
        ((bundle.tech ?? 0) > 0 && ai.res.tech < devNeed.tech) ||
        ((bundle.money ?? 0) > 0 && ai.res.money < devNeed.money));
    const behind = other.stars <= ai.stars;
    if ((urgentFood || urgentDev) && behind) return { ok: true, reason: '' };
    if (gap >= 4 && behind) return { ok: true, reason: '' };
    if (state.round >= state.maxRounds - 1 && behind) return { ok: true, reason: '' };
    if (behind && chance(state, `aid-offer-${ai.id}-${other.id}`, 0.3)) return { ok: true, reason: '' };
    return { ok: false, reason: '지금 받아도 손해입니다.' };
  }

  // request — 내가 준다
  if (ai.aidGiven >= RULES.aid.maxGive) return { ok: false, reason: `원조 제공은 게임당 ${RULES.aid.maxGive}회까지입니다.` };
  if (other.id === leader?.id) return { ok: false, reason: '선두에게 자원을 넘기지 않습니다.' };
  // 내 유지비·발전 재료를 깨는 요청은 거절
  for (const k of RES_ORDER) {
    const q = want[k] ?? 0;
    if (q > 0 && ai.res[k] - q < reserveOf(state, ai, k) - 1) {
      return { ok: false, reason: '내 유지비·발전 재료가 부족해집니다.' };
    }
  }
  // 킹메이킹 방지 — 마지막 두 라운드에는 나와 비슷하거나 앞선 나라를 돕지 않는다
  if (state.round >= state.maxRounds - 1 && other.stars >= ai.stars - 1) {
    return { ok: false, reason: '막판에 경쟁자를 도울 수는 없습니다.' };
  }
  if (worth <= spareWorth(state, ai) + 4) return { ok: true, reason: '' };
  return { ok: false, reason: '내놓을 여유가 없습니다.' };
}
