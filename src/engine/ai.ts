import type { Action, GameState, Player, ResourceKey, Resources, Strategy } from '../types';
import { RULES, RES_ORDER, allianceBonusFor, betrayCapFor, devStarReward, upkeepForRound } from '../data/rules';
import { country } from '../data/countries';
import {
  bidOpen,
  canPay,
  devCost,
  foodGap,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  playerOf,
  rankOf,
  relationOf,
  resourceValue,
  starRank,
  sumPartial,
  tradeDemand,
  upkeepGap,
  valueOfRes,
  zaBonusPick,
} from './game';

interface Weights {
  dev: number;
  trade: number;
  contract: number;
  alliance: number;
  betray: number;
  market: number;
}

const STYLE_W: Record<Strategy, Weights> = {
  economy: { dev: 1.0, trade: 1.35, contract: 0.9, alliance: 1.0, betray: 0.7, market: 1.15 },
  grow: { dev: 1.4, trade: 1.32, contract: 1.25, alliance: 1.0, betray: 0.8, market: 1.05 },
  rival: { dev: 0.85, trade: 0.8, contract: 1.55, alliance: 0.85, betray: 1.15, market: 1.0 },
  diplomacy: { dev: 1.0, trade: 1.05, contract: 0.92, alliance: 1.0, betray: 0.28, market: 0.9 },
  balance: { dev: 1.08, trade: 1.08, contract: 1.08, alliance: 1.02, betray: 0.7, market: 1.02 },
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

/** 다음 발전·유지비·입찰에 남겨 둘 자원 */
function reserveOf(state: GameState, p: Player, k: ResourceKey): number {
  const up = upkeepForRound(state.round);
  if (k === 'money') return Math.max(up.money + 1, p.dev < RULES.dev.max ? devCost(state, p).money : 8);
  if (k === 'food') return up.food + 1;
  const need = p.dev < RULES.dev.max ? (k === 'energy' ? devCost(state, p).energy : devCost(state, p).tech) : 0;
  return need + 1;
}

function surplusOf(state: GameState, p: Player, k: ResourceKey): number {
  return Math.max(0, p.res[k] - reserveOf(state, p, k));
}

function others(state: GameState, id: string): Player[] {
  return state.players.filter((p) => p.id !== id);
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

function bidQty(state: GameState, ai: Player): number {
  const c = state.contract;
  const stock = ai.res[c.resource];
  if (stock < c.minBid) return 0;
  const hardReserve = c.resource === 'food' ? RULES.upkeep.food : 0;
  if (stock - hardReserve < c.minBid) return 0;
  const reserve =
    c.resource === 'food'
      ? RULES.upkeep.food + 1
      : c.resource === 'money'
        ? (ai.dev < RULES.dev.max ? devCost(state, ai).money : 4) + upkeepForRound(state.round).money
        : 1;
  const spare = Math.max(0, stock - reserve);
  const aggressive = ai.style === 'rival' ? 0.6 : ai.style === 'grow' ? 0.42 : ai.style === 'economy' ? 0.35 : 0.4;
  const swing = 0.55 + rand01(state, `bid-${ai.id}-${state.round}`) * 0.9;
  const extra = spare > c.minBid ? Math.floor((spare - c.minBid) * aggressive * swing) : 0;
  return Math.min(stock - hardReserve, c.minBid + extra);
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
    const left = RULES.market.limitPerRound - (ai.marketBought.food ?? 0);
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
          Math.max(1, Math.ceil(needMoney / Math.max(1, marketSellPrice(state, ai, sellKey)))),
        );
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
      if (offer && !wasRejected(state, ai, seller.id, offer.give, offer.want)) {
        cands.push({ score: 5.6 * style.trade, action: { type: 'tradeOffer', target: seller.id, ...offer } });
      }
    }
  }

  /* 1b) 6~10R 자금 유지비 — 남는 자원을 팔거나 무역으로 자금을 채운다 */
  if (up.money > 0) {
    const sellKey = RES_ORDER.filter((k) => k !== 'money' && surplusOf(state, ai, k) > 0).sort(
      (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
    )[0];
    if (sellKey) {
      const qty = Math.min(2, surplusOf(state, ai, sellKey));
      if (qty > 0) {
        cands.push({ score: 5.5 * style.market, action: { type: 'market', buys: {}, sells: { [sellKey]: qty } } });
      }
    }
    for (const other of others(state, ai.id)) {
      if (ai.tradedThisRound.includes(other.id)) continue;
      const offer = makeOffer(state, ai, other);
      if (!offer) continue;
      if ((offer.want.money ?? 0) <= 0) continue;
      if (wasRejected(state, ai, other.id, offer.give, offer.want)) continue;
      cands.push({ score: 5.2 * style.trade, action: { type: 'tradeOffer', target: other.id, ...offer } });
    }
  }

  /* 2) 국가 발전 — 가장 확실한 별 +2 */
  if (ai.dev < RULES.dev.max && canPay(ai, cost) && ai.res.money >= cost.money + up.money) {
    const leftRounds = state.maxRounds - state.round;
    const reward = devStarReward(ai.dev + 1);
    const score = (2.3 + reward * 0.3 + Math.min(3, leftRounds) * 0.1) * style.dev - (gap > 0 ? 2.2 : 0);
    cands.push({
      score,
      action: { type: 'dev', bonusPick: ai.country === 'ZA' ? zaBonusPick(ai) : undefined },
    });
  }

  /* 3) 특별 계약 비공개 입찰 — 3·6·9라운드 1회 */
  if (bidOpen(state) && !state.contract.submitted.includes(ai.id)) {
    const c = state.contract;
    const qty = bidQty(state, ai);
    if (qty > 0) {
      const second = ranks[1]?.stars ?? 0;
      const runaway = ai.stars - second >= 3 ? 0.85 : 1;
      const score = (4.9 + c.reward * 0.25) * style.contract * runaway - (gap > 0 ? 1.4 : 0);
      cands.push({ score, action: { type: 'bid', qty } });
    }
  }

  /* 4) 발전·입찰 재료를 시장에서 사 모은다 */
  if (gap === 0) {
    const buys: Partial<Resources> = {};
    let price = 0;
    for (const k of ['energy', 'tech'] as const) {
      const need = ai.dev < RULES.dev.max ? (k === 'energy' ? cost.energy : cost.tech) : 0;
      const missing = Math.max(0, need - ai.res[k]);
      const left = RULES.market.limitPerRound - (ai.marketBought[k] ?? 0);
      const qty = Math.min(missing, left);
      if (qty > 0) {
        buys[k] = qty;
        price += marketBuyPrice(state, ai, k) * qty;
      }
    }
    if (sumPartial(buys) > 0 && ai.res.money - price >= 4 + up.money) {
      cands.push({ score: 2.6 * style.market * style.dev, action: { type: 'market', buys, sells: {} } });
    }
    if (ai.res.money < 6 + up.money) {
      const sellKey = RES_ORDER.filter((k) => k !== 'money' && surplusOf(state, ai, k) > 0).sort(
        (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
      )[0];
      if (sellKey) {
        const qty = Math.min(2, surplusOf(state, ai, sellKey));
        cands.push({ score: 2.0 * style.market, action: { type: 'market', buys: {}, sells: { [sellKey]: qty } } });
      }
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
    cands.push({
      score: (3.0 + (myRank > 1 ? 0.3 : 0)) * style.trade,
      action: { type: 'tradeOffer', target: other.id, ...offer },
    });
  }

  /* 6) 이미 거래한 나라와도 필요한 자원은 계속 산다 */
  if (gap === 0) {
    for (const other of others(state, ai.id)) {
      if (!ai.partners.includes(other.id)) continue;
      if (ai.tradedThisRound.includes(other.id)) continue;
      const offer = makeOffer(state, ai, other);
      if (!offer) continue;
      if (wasRejected(state, ai, other.id, offer.give, offer.want)) continue;
      const needKey = Object.keys(offer.want)[0] as ResourceKey;
      const useful = bidOpen(state) && state.contract.resource === needKey;
      if (useful || ai.dev < RULES.dev.max) {
        cands.push({ score: 2.3 * style.trade, action: { type: 'tradeOffer', target: other.id, ...offer } });
      }
    }
  }

  /* 7) 동맹 — 영구, 체결 즉시 상대 특화(자금 3·나머지 1) · 다음 라운드부터 매 라운드 같은 값 · 첫 동맹 ⭐+1.
        1라운드부터 남은 라운드 생산 이익을 계산해 적극적으로 맺는다. 자금 특화(미국·중국) 동맹은 3배 가치 */
  if (!ai.allyId && ai.noAllyUntil < state.round && state.round <= state.maxRounds - 1) {
    const partner = others(state, ai.id)
      .filter(
        (o) =>
          !o.allyId &&
          relationOf(state, ai.id, o.id).score > -2 &&
          relationOf(state, ai.id, o.id).noAllyUntil < state.round &&
          o.noAllyUntil < state.round &&
          !ai.rejectedOffers.some((r) => r.key === `ally:${o.id}` && state.round - r.round <= 1),
      )
      .sort((a, b) => {
        const lead = (x: Player) => (x.id === leader?.id ? 1 : 0);
        const allyValue = (x: Player) => allianceBonusFor(country(x.country).specialty);
        return lead(a) - lead(b) || allyValue(b) - allyValue(a) || b.res[country(a.country).specialty] - a.res[country(b.country).specialty];
      })[0];
    if (partner && (!partner.isAI || aiAllianceVerdict(state, partner, ai))) {
      const leftRounds = Math.max(0, state.maxRounds - state.round);
      const firstStar = ai.firstAllianceDone ? 0 : RULES.alliance.firstStar;
      const specNeed = ai.res[country(partner.country).specialty] < 3 ? 0.4 : 0;
      const spec = country(partner.country).specialty;
      const gain = allianceBonusFor(spec);
      cands.push({
        score:
          (1.48 + Math.min(5, leftRounds) * 0.21 + (gain - 1) * 0.5 + firstStar * 0.9 + specNeed) * style.alliance +
          (state.round === 1 ? 0.25 : 0),
        action: { type: 'allianceOffer', target: partner.id },
      });
    }
  }

  /* 8) 동맹 해제 — 선두가 된 동맹국과는 손절하고 새 파트너를 찾는다 */
  if (ai.allyId && state.round >= 5) {
    const ally = playerOf(state, ai.allyId);
    if (ally.stars >= ai.stars + 3 && ally.stars >= 6 && chance(state, `release-${ai.id}`, 0.22 * style.betray)) {
      cands.push({ score: 1.1 * style.alliance, action: { type: 'allianceRelease' } });
    }
  }

  /* 9) 배신 — 동맹국 특화를 상한까지 탈취(자금 8 · 식량 4 · 에너지 4 · 기술 3). 횟수 제한 없이 가능하지만 2번째부터 ⭐−1 */
  if (ai.allyId) {
    const ally = playerOf(state, ai.allyId);
    const spec = country(ally.country).specialty;
    const loot = Math.min(betrayCapFor(spec), ally.res[spec]);
    // 탈취 가치는 시장 매도가 기준 — 자금 8개와 기술 3개가 비슷하다
    const lootValue = loot * RULES.economy.value[spec];
    const allyAhead = ally.stars >= ai.stars + 1;
    const hungry = ai.res[spec] < 3;
    const behind = ai.stars + 2 <= (leader?.stars ?? 0);
    const betrayNo = ai.betrayCount + 1;
    const penalty = betrayNo >= 2 ? 1 : 0;
    if (
      loot >= 2 &&
      state.round >= 3 &&
      state.round < state.maxRounds &&
      (allyAhead || behind || hungry) &&
      chance(state, `betray-${ai.id}-${state.round}`, 0.45)
    ) {
      cands.push({
        score: (2.5 + lootValue * 0.065 - penalty * 1.3) * style.betray,
        action: { type: 'betray', target: ally.id },
      });
    }
  }

  /* 10) 보복 — 배신당했을 때 내 다음 차례에 1턴을 써서 응징할지 결정 */
  if (ai.retaliationChoice) {
    const betrayer = playerOf(state, ai.retaliationChoice.betrayerId);
    const leader = starRank(state)[0];
    const rival = betrayer.stars >= ai.stars + 1 || betrayer.id === leader?.id;
    const urgent = gap > 0 || (bidOpen(state) && !state.contract.submitted.includes(ai.id));
    const lateGame = state.round >= state.maxRounds - 2;
    const styleMul = ai.style === 'rival' ? 1.35 : ai.style === 'diplomacy' ? 0.75 : 1;
    const score = (rival ? 2.7 : 1.4) * styleMul - (urgent ? 1.7 : 0) + (lateGame ? 0.3 : 0);
    if (score > 1.5) cands.push({ score, action: { type: 'retaliate', yes: true } });
  }

  cands.sort((a, b) => b.score - a.score);
  const best = cands[0];
  if (!best || best.score < 1.4) return null;
  return best.action;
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
}

export function aiTradeVerdict(
  state: GameState,
  ai: Player,
  proposer: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): TradeVerdict {
  const rel = relationOf(state, ai.id, proposer.id);
  const leader = starRank(state)[0];
  const thresholdByStyle: Record<Strategy, number> = {
    economy: 1.02,
    grow: 1.06,
    rival: 1.12,
    diplomacy: 0.95,
    balance: 1.06,
  };
  let threshold = thresholdByStyle[ai.style] ?? 1;
  if (rel.score <= -2) threshold += 0.22;
  if (rel.score >= 2) threshold -= 0.06;
  if (ai.style === 'rival' && proposer.id === leader?.id) threshold += 0.05;
  if (isAllied(state, ai.id, proposer.id)) threshold -= 0.1;
  // 신규 교역 상대라면 양국 ⭐+2가 걸려 있다 — 조금 더 너그럽다
  const fresh = !ai.partners.includes(proposer.id);
  if (fresh && ai.partners.length < RULES.stars.maxPartners) threshold -= 0.1;

  if (!canPay(ai, want)) {
    const out: Partial<Resources> = {};
    for (const k of RES_ORDER) {
      const q = want[k] ?? 0;
      if (q > 0 && ai.res[k] > 0) out[k] = Math.min(q, Math.max(0, ai.res[k] - (k === 'food' ? 1 : 0)));
    }
    if (!sumPartial(out)) return { verdict: 'reject' };
    return { verdict: 'counter', give: out, want: give, note: '지금은 그만큼 없어. 이만큼이면 어떨까?' };
  }

  // 굶게 되는 거래는 거절
  const foodAfter = ai.res.food - (want.food ?? 0);
  if (foodAfter < RULES.upkeep.food && (give.food ?? 0) === 0) return { verdict: 'reject' };
  const upNeed = upkeepForRound(state.round);
  if (upNeed.money > 0 && ai.res.money - (want.money ?? 0) < upNeed.money && (give.money ?? 0) === 0) {
    return { verdict: 'reject' };
  }

  const inValue = valueOfRes(state, ai, give);
  const outValue = valueOfRes(state, ai, want);
  if (outValue <= 0) return { verdict: 'reject' };
  const ratio = inValue / outValue;
  if (ratio >= threshold) return { verdict: 'accept' };

  if (ratio >= threshold * 0.68) {
    const extraKey = RES_ORDER.filter((k) => (give[k] ?? 0) > 0).sort(
      (a, b) => resourceValue(state, ai, b) - resourceValue(state, ai, a),
    )[0];
    const extra: Partial<Resources> = { ...give };
    let note = '';
    if (extraKey) {
      extra[extraKey] = (extra[extraKey] ?? 0) + 1;
      note = `${extraKey === 'food' ? '🌾' : extraKey === 'energy' ? '⚡' : extraKey === 'tech' ? '🔬' : '💰'} 1개 더 얹으면 수락할게`;
    } else {
      extra.money = (extra.money ?? 0) + 2;
      note = '💰 2 더 주면 수락할게';
    }
    // counter는 상대 관점으로 뒤집는다: 내가 줄 것(want) ↔ 내가 원할 것(extra)
    return { verdict: 'counter', give: want, want: extra, note };
  }
  return { verdict: 'reject' };
}

export function aiAllianceVerdict(state: GameState, ai: Player, proposer: Player): boolean {
  if (ai.allyId) return false;
  if (ai.noAllyUntil >= state.round) return false;
  if (relationOf(state, ai.id, proposer.id).noAllyUntil >= state.round) return false;
  const rel = relationOf(state, ai.id, proposer.id).score;
  if (rel <= -2) return false;
  const leader = starRank(state)[0];
  const gap = (leader?.stars ?? 0) - ai.stars;
  if (proposer.id === leader?.id && gap >= 3 && (ai.style === 'rival' || ai.style === 'balance')) return false;
  // 외교형은 거의 수락, 나머지는 대체로 수락
  const p = ai.style === 'diplomacy' ? 0.94 : ai.style === 'rival' ? 0.6 : 0.78;
  return chance(state, `ally-${ai.id}-${proposer.id}`, p);
}

