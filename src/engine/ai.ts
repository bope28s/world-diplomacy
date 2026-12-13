import type { Action, GameState, Player, ResourceKey, Resources, Strategy } from '../types';
import { RULES, RES_ORDER } from '../data/rules';
import {
  activeSanctionOf,
  canPay,
  contractLeader,
  devCost,
  foodGap,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  playerOf,
  rankOf,
  relationOf,
  starRank,
  tradeBlocked,
} from './game';

interface Weights {
  dev: number;
  contract: number;
  trade: number;
  market: number;
  alliance: number;
  sanction: number;
}

const STYLE_W: Record<Strategy, Weights> = {
  economy: { dev: 1.05, contract: 1.02, trade: 1.05, market: 0.9, alliance: 0.7, sanction: 0.5 },
  grow: { dev: 1.72, contract: 1.05, trade: 1.02, market: 0.9, alliance: 0.6, sanction: 0.35 },
  rival: { dev: 0.95, contract: 1.12, trade: 0.9, market: 0.7, alliance: 0.6, sanction: 0.98 },
  diplomacy: { dev: 1.0, contract: 1.02, trade: 1.1, market: 0.75, alliance: 1.0, sanction: 0.3 },
  control: { dev: 1.0, contract: 1.05, trade: 0.9, market: 0.7, alliance: 0.8, sanction: 1.0 },
  isolate: { dev: 1.1, contract: 1.3, trade: 0, market: 0, alliance: 0, sanction: 1.2 },
};

const w = (style: Strategy) => STYLE_W[style] ?? STYLE_W.economy;

function valueOf(state: GameState, p: Player, k: ResourceKey): number {
  if (k === 'money') return 1;
  if (k === 'food') {
    const gap = foodGap(state, p);
    if (gap > 0) return 2.6;
    if (p.res.food <= 4) return 2.0;
    return 1.4;
  }
  if (k === 'energy') return p.dev < RULES.dev.max ? 3.2 : 2.4;
  if (k === 'tech') return p.dev < RULES.dev.max ? 3.4 : 2.6;
  return 1;
}

function resValue(state: GameState, p: Player, r: Partial<Resources>): number {
  return RES_ORDER.reduce((sum, k) => sum + (r[k] ?? 0) * valueOf(state, p, k), 0);
}

function surplusOf(state: GameState, p: Player, k: ResourceKey): number {
  if (k === 'money') return Math.max(0, p.res.money - 6);
  if (k === 'food') return p.res.food - Math.max(3, foodGap(state, p) + 3);
  const keep = p.dev < RULES.dev.max ? 1 : 0;
  return p.res[k] - keep;
}

function hasGap(state: GameState, p: Player, k: ResourceKey): number {
  if (k === 'food') return foodGap(state, p);
  if (k === 'money') return 0;
  if (state.contract?.resource === k) {
    const lead = contractLeader(state);
    const cur = state.contract.bids[p.id] ?? 0;
    return Math.max(0, (lead?.qty ?? 0) + 1 - cur - p.res[k]);
  }
  return 0;
}

function sumPartial(r: Partial<Resources>): number {
  return RES_ORDER.reduce((s, k) => s + (r[k] ?? 0), 0);
}

function offerTerms(
  state: GameState,
  ai: Player,
  partner: Player,
  want: Partial<Resources>,
  budget = 1.0,
): { give: Partial<Resources>; want: Partial<Resources> } | null {
  const wantValue = resValue(state, partner, want) * budget;
  const give: Partial<Resources> = {};
  let value = 0;
  const surpluses = RES_ORDER.filter((k) => k !== 'food' || foodGap(state, ai) === 0)
    .map((k) => ({ k, q: surplusOf(state, ai, k) }))
    .filter((x) => x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { k, q } of surpluses) {
    if (value >= wantValue) break;
    const unit = valueOf(state, partner, k);
    const needQty = Math.ceil((wantValue - value) / Math.max(1, unit));
    const qty = Math.max(1, Math.min(q, needQty));
    give[k] = qty;
    value += qty * unit;
  }
  if (!sumPartial(give)) return null;
  if (value < wantValue * 0.75) return null;
  return { give, want };
}

function bestPartner(
  state: GameState,
  ai: Player,
  key: ResourceKey,
  qty: number,
  exclude: string[] = [],
): Player | null {
  const need = foodGap(state, ai) > 0;
  return (
    state.players
      .filter(
        (o) =>
          o.id !== ai.id &&
          !exclude.includes(o.id) &&
          !tradeBlocked(state, ai.id, o.id) &&
          surplusOf(state, o, key) >= qty,
      )
      .sort((a, b) => {
        const av = surplusOf(state, a, key);
        const bv = surplusOf(state, b, key);
        if (bv !== av) return bv - av;
        // 필요 자원을 서로 채워 주는 상대 우선
        if (need) {
          const aNeed = RES_ORDER.some((k) => k !== key && surplusOf(state, ai, k) > 0 && surplusOf(state, a, k) < 0);
          const bNeed = RES_ORDER.some((k) => k !== key && surplusOf(state, ai, k) > 0 && surplusOf(state, b, k) < 0);
          if (aNeed !== bNeed) return aNeed ? -1 : 1;
        }
        return relationOf(state, ai.id, b.id).score - relationOf(state, ai.id, a.id).score;
      })[0] ?? null
  );
}

export function chooseAIAction(state: GameState, aiId: string): Action | null {
  const ai = playerOf(state, aiId);
  const style = w(ai.style);
  const gap = foodGap(state, ai);
  const lead = contractLeader(state);
  const leader = starRank(state)[0];
  const myRank = rankOf(state, ai.id);
  const c = state.contract;
  const cands: { score: number; action: Action }[] = [];
  const canOffer = ai.offersThisTurn < 2 && ai.style !== 'isolate';

  /* 1) 식량 확보 — 이번 라운드 정산 전에 가장 급하다 */
  if (gap > 0) {
    if (canOffer) {
      const partner = bestPartner(state, ai, 'food', gap);
      if (partner) {
        const offer = offerTerms(state, ai, partner, { food: gap });
        if (offer) {
          const key = `${partner.id}:${RES_ORDER.map((k) => `${k}${offer.give[k] ?? 0}`).join('')}:food${gap}`;
          const rejected = ai.rejectedOffers.some((r) => r.key === key && state.round - r.round <= 1);
          if (!rejected) {
            cands.push({
              score: 5.2 * style.trade - gap * 0.15,
              action: { type: 'tradeOffer', target: partner.id, give: offer.give, want: { food: gap } },
            });
          }
        }
      }
    }
    const unit = marketBuyPrice(state, ai, 'food');
    const left = RULES.market.limitPerRound - (ai.marketBought.food ?? 0);
    const buyQty = Math.min(gap, left);
    const cost = unit * buyQty;
    if (left > 0 && ai.res.money >= cost) cands.push({ score: 4.4 * style.market, action: { type: 'market', resource: 'food', side: 'buy', qty: buyQty } });
    if (ai.res.money < cost) {
      const sellKey = RES_ORDER.filter((k) => k !== 'food' && k !== 'money' && surplusOf(state, ai, k) > 0).sort(
        (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
      )[0];
      if (sellKey) {
        const qty = Math.max(1, Math.min(surplusOf(state, ai, sellKey), Math.ceil((cost - ai.res.money) / Math.max(1, marketSellPrice(state, ai, sellKey)))));
        cands.push({ score: 4.0 * style.market, action: { type: 'market', resource: sellKey, side: 'sell', qty } });
      }
    }
  }

  /* 2) 국가 발전 — 별 +2 + 생산 보너스 */
  if (ai.dev < RULES.dev.max) {
    const cost = devCost(state, ai);
    const remaining = state.maxRounds - state.round + 1;
    if (canPay(ai, cost)) {
      const score = (RULES.stars.dev * 0.9 + (cost.energy + cost.tech) * 0.15 + remaining * 0.06) * style.dev - (gap > 0 ? 2.2 : 0);
      cands.push({ score, action: { type: 'dev' } });
    }
  }

  /* 3) 국제 계약 — 1위가 아니면 선두+1, 최소 입찰 */
  if (c) {
    const top = lead?.qty ?? 0;
    const amLead = lead?.id === ai.id;
    if (!amLead) {
      const want = Math.max(c.minBid, top + 1);
      const reserve = c.resource === 'food' ? RULES.upkeep.food : 0;
      const stock = ai.res[c.resource] - reserve;
      if (stock >= want && (c.bids[ai.id] ?? 0) < want) {
        cands.push({
          score: c.reward * 0.9 * style.contract - want * 0.08,
          action: { type: 'contractBid', qty: want },
        });
      } else if (stock < want && gap === 0 && c.resource !== 'money') {
        const unit = marketBuyPrice(state, ai, c.resource);
        const left = RULES.market.limitPerRound - (ai.marketBought[c.resource] ?? 0);
        const needQty = Math.min(want - stock, left);
        const cost = unit * needQty;
        if (needQty > 0 && ai.res.money - cost >= 6) {
          cands.push({
            score: c.reward * 0.42 * style.market,
            action: { type: 'market', resource: c.resource, side: 'buy', qty: needQty },
          });
        }
      }
    }
  }

  /* 4) 동맹 — 3라운드, 첫 무역 턴 무료 */
  if (!ai.allyId && state.round <= state.maxRounds - 2) {
    const partner = state.players
      .filter((o) => o.id !== ai.id && !o.allyId && !isAllied(state, ai.id, o.id))
      .sort((a, b) => rankOf(state, b.id) - rankOf(state, a.id))[0];
    if (partner) {
      const rel = relationOf(state, ai.id, partner.id).score;
      const leaderGap = (leader?.stars ?? 0) - ai.stars;
      if (rel >= -1 && partner.id !== leader?.id) {
        cands.push({ score: (1.6 + (leaderGap >= 2 ? 0.5 : 0)) * style.alliance, action: { type: 'allianceOffer', target: partner.id } });
      }
    }
  }

  /* 5) 무역 제재 — 선두 견제·보복 */
  if (leader && leader.id !== ai.id && ai.sanctionUsed < RULES.sanction.maxPerGame) {
    const gapToLeader = leader.stars - ai.stars;
    const freeRetaliation = ai.retaliationRound === state.round && ai.retaliationTarget === leader.id;
    const alreadySanctioning = ai.sanctions.some((x) => x.target === leader.id && x.until >= state.round);
    if ((gapToLeader >= 2 || freeRetaliation) && !isAllied(state, ai.id, leader.id) && !alreadySanctioning) {
      const foodDependence = lead?.id === leader.id && c?.resource === 'food' ? 0.4 : 0;
      const score = (0.9 + Math.min(4, gapToLeader) * 0.35 + (freeRetaliation ? 1.6 : 0) - foodDependence) * style.sanction;
      cands.push({ score, action: { type: 'sanction', target: leader.id } });
    }
    // 배신 — 동맹국이 선두로 도약하면
    if (ai.allyId === leader.id && gapToLeader >= 3 && state.round >= 4) {
      cands.push({ score: 1.8 * style.sanction, action: { type: 'betray', target: leader.id } });
    }
  }

  /* 6) 계약 자원·부족 자원을 무역으로 채우기 */
  if (canOffer && gap === 0 && c) {
    const needQty = hasGap(state, ai, c.resource);
    if (needQty > 0) {
      const partner = bestPartner(state, ai, c.resource, Math.min(needQty, 4));
      if (partner) {
        const offer = offerTerms(state, ai, partner, { [c.resource]: Math.min(needQty, 4) } as Partial<Resources>);
        if (offer) {
          const key = `${partner.id}:${RES_ORDER.map((k) => `${k}${offer.give[k] ?? 0}`).join('')}:${c.resource}${Math.min(needQty, 4)}`;
          const rejected = ai.rejectedOffers.some((r) => r.key === key && state.round - r.round <= 1);
          if (!rejected) {
            cands.push({
              score: 2.6 * style.trade * style.contract,
              action: { type: 'tradeOffer', target: partner.id, give: offer.give, want: offer.want },
            });
          }
        }
      }
    }
  }

  /* 7) 잉여 자원 팔아 자금 확보 */
  if (ai.res.money < 8) {
    const sellKey = RES_ORDER.filter((k) => k !== 'food' && k !== 'money' && surplusOf(state, ai, k) > 0).sort(
      (a, b) => surplusOf(state, ai, b) - surplusOf(state, ai, a),
    )[0];
    if (sellKey) {
      cands.push({ score: 1.5 * style.market, action: { type: 'market', resource: sellKey, side: 'sell', qty: Math.min(2, surplusOf(state, ai, sellKey)) } });
    }
  }

  cands.sort((a, b) => b.score - a.score);
  const best = cands[0];
  void myRank;
  if (!best || best.score < 0.6) return null;
  return best.action;
}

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
  // 시뮬레이션 대조군: 무역을 전혀 하지 않는 전략
  if (ai.style === 'isolate') return { verdict: 'reject' };
  const rel = relationOf(state, ai.id, proposer.id);
  const leader = starRank(state)[0];
  const thresholdByStyle: Record<Strategy, number> = {
    economy: 0.98,
    grow: 1.0,
    rival: 1.06,
    diplomacy: 0.9,
    control: 1.0,
    isolate: 1.25,
  };
  let threshold = thresholdByStyle[ai.style] ?? 1;
  if (rel.score <= -2) threshold += 0.15;
  if (rel.score >= 2) threshold -= 0.06;
  if (ai.style === 'rival' && proposer.id === leader?.id) threshold += 0.06;
  if (isAllied(state, ai.id, proposer.id)) threshold -= 0.08;

  if (!canPay(ai, want)) {
    const out: Partial<Resources> = {};
    for (const k of RES_ORDER) {
      const q = want[k] ?? 0;
      if (q > 0 && ai.res[k] > 0) out[k] = Math.min(q, ai.res[k]);
    }
    if (!sumPartial(out)) return { verdict: 'reject' };
    return { verdict: 'counter', give, want: out, note: '지금은 그만큼 없어. 조금 줄여줄래?' };
  }
  // 남의 식량을 빼앗겨 굶게 되는 거래는 거절
  const foodAfter = ai.res.food - (want.food ?? 0);
  if (foodAfter < RULES.upkeep.food && (give.food ?? 0) === 0) return { verdict: 'reject' };

  const inValue = resValue(state, ai, give);
  const outValue = resValue(state, ai, want);
  if (outValue <= 0) return { verdict: 'reject' };
  const ratio = inValue / outValue;
  if (ratio >= threshold) return { verdict: 'accept' };

  if (ratio >= threshold * 0.62) {
    const extraKey = RES_ORDER.filter((k) => (give[k] ?? 0) > 0).sort(
      (a, b) => valueOf(state, ai, b) - valueOf(state, ai, a),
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
    return { verdict: 'counter', give: want, want: extra, note };
  }
  return { verdict: 'reject' };
}

export function aiAllianceVerdict(state: GameState, ai: Player, proposer: Player): boolean {
  if (ai.style === 'isolate') return false;
  if (ai.allyId && ai.allyUntil >= state.round) return false;
  if (isAllied(state, ai.id, proposer.id)) return false;
  const rel = relationOf(state, ai.id, proposer.id).score;
  if (rel <= -2) return false;
  const leader = starRank(state)[0];
  const gap = (leader?.stars ?? 0) - ai.stars;
  if (proposer.id === leader?.id && gap >= 3 && (ai.style === 'rival' || ai.style === 'control')) return false;
  if (activeSanctionOf(state, proposer.id, ai.id)) return ai.style === 'diplomacy';
  return true;
}
