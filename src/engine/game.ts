import type {
  CountryId,
  GameState,
  GlobalEvent,
  LogEntry,
  MarketPrice,
  Player,
  Proposal,
  Relation,
  ResourceKey,
  Resources,
  SummitChoice,
} from '../types';
import { country, DEFAULT_POOL } from '../data/countries';
import { EVENT_POOL } from '../data/events';
import { GOALS, type GoalId } from '../data/goals';
import { RULES } from '../data/rules';
import { mulberry32 } from './rng';

export type Action =
  | { type: 'industry' }
  | { type: 'research' }
  | { type: 'market'; resource: ResourceKey; qty: number; side: 'buy' | 'sell' }
  | { type: 'trade'; target: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'alliance'; target: string }
  | { type: 'tariff'; target: string }
  | { type: 'blockade'; target: string }
  | { type: 'aid'; target: string; give: Partial<Resources> }
  | { type: 'summitVote'; choice: SummitChoice }
  | { type: 'emergencyVote'; approve: boolean }
  | { type: 'setGoal'; goal: GoalId }
  | { type: 'pass' }
  | { type: 'accept'; proposalId: string }
  | { type: 'reject'; proposalId: string };

export interface ActionResult {
  ok: boolean;
  state: GameState;
  message: string;
}

const RES_KEYS: ResourceKey[] = ['money', 'food', 'energy', 'tech'];
const RES_ICON: Record<ResourceKey, string> = { money: '💰', food: '🌾', energy: '⚡', tech: '🔬' };
const RES_NAME: Record<ResourceKey, string> = { money: '자금', food: '식량', energy: '에너지', tech: '기술' };

export function relKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function emptyRelation(): Relation {
  return {
    trade: false,
    allianceUntil: 0,
    tariff: 0,
    blockedUntil: 0,
    trust: RULES.pairTrustStart,
    lastBonusRound: 0,
  };
}

export function relationOf(state: GameState, a: string, b: string): Relation {
  return state.relations[relKey(a, b)] ?? emptyRelation();
}

export function isAllied(state: GameState, a: string, b: string): boolean {
  return relationOf(state, a, b).allianceUntil >= state.round;
}

export function playerOf(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`없는 플레이어: ${id}`);
  return p;
}

export function myPlayer(state: GameState): Player {
  return playerOf(state, state.myId);
}

function randResources(rand: () => number, max = 2): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of RES_KEYS) if (rand() < 0.5) out[k] = 1 + Math.floor(rand() * max);
  return out;
}

export function createPlayer(
  id: string,
  countryId: CountryId,
  name: string,
  isAI: boolean,
  aiStyle: Player['aiStyle'],
  support = false,
): Player {
  const def = country(countryId);
  const start = { ...def.start };
  if (support) start.money = Math.round(start.money * RULES.support.startMoney);
  return {
    id,
    country: countryId,
    name,
    isAI,
    aiStyle,
    res: start,
    trust: RULES.trustStart,
    industry: 1,
    research: 1,
    ap: RULES.apPerTurn,
    prosperity: 0,
    banked: 0,
    stats: { aid: 0, alliances: 0, tariffs: 0, blockades: 0, trades: 0 },
    support,
    advisor: support,
    goals: [],
    goal: null,
    blockadeCount: 0,
    blockadeImmuneUntil: 0,
  };
}

export interface HumanSeat {
  id: string;
  name: string;
  country: CountryId;
  support?: boolean;
  advisor?: boolean;
}

export interface CreateOptions {
  myCountry: CountryId;
  myName?: string;
  seed?: number;
  aiCountries?: CountryId[];
  maxRounds?: number;
  support?: boolean;
  advisor?: boolean;
  /** 온라인: 참가하는 사람 자리들(2~4) */
  seats?: HumanSeat[];
  /** 내 플레이어 id(온라인) */
  myId?: string;
}

export function createGame(opts: CreateOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const styles: Player['aiStyle'][] = ['trader', 'hegemon', 'pragmatist'];
  const players: Player[] = [];

  if (opts.seats?.length) {
    for (const s of opts.seats) {
      const p = createPlayer(s.id, s.country, s.name, false, 'pragmatist', !!s.support);
      p.advisor = s.advisor ?? !!s.support;
      players.push(p);
    }
    const used = new Set(players.map((p) => p.country));
    const rest = DEFAULT_POOL.filter((c) => !used.has(c));
    let i = 0;
    while (players.length < RULES.matchSize && rest.length) {
      const c = rest.shift() as CountryId;
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, styles[i % styles.length]));
      i += 1;
    }
  } else {
    const aiCountries =
      opts.aiCountries ?? DEFAULT_POOL.filter((c) => c !== opts.myCountry).slice(0, RULES.matchSize - 1);
    players.push(
      createPlayer('me', opts.myCountry, opts.myName?.trim() || '나', false, 'pragmatist', !!opts.support),
    );
    if (players[0].support && opts.advisor === false) players[0].advisor = false;
    aiCountries.forEach((c, i) => {
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, styles[i % styles.length]));
    });
  }

  const rand = mulberry32(seed);
  for (const p of players) {
    p.goals = drawGoals(rand, p.country, 2);
    p.goal = p.isAI ? p.goals[0] : null;
  }

  const state: GameState = {
    version: 2,
    seed,
    round: 0,
    maxRounds: opts.maxRounds ?? RULES.maxRounds,
    phase: 'action',
    players,
    relations: {},
    activeId: players[0].id,
    myId: opts.myId ?? players[0].id,
    log: [],
    event: null,
    prices: { ...RULES.basePrice },
    proposals: [],
    winnerId: null,
    startedAt: Date.now(),
    stability: RULES.stability.start,
    summit: null,
    emergency: null,
    emergencyUsed: false,
    tradeRegime: null,
    forecast: null,
    collapsed: false,
  };
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      state.relations[relKey(players[i].id, players[j].id)] = emptyRelation();
    }
  }
  const started = startRound(state, 1);
  // 비밀 목표 선택 전에는 행동을 잠근다.
  started.phase = 'goal';
  return started;
}

function drawGoals(rand: () => number, c: CountryId, n: number): GoalId[] {
  const pool = GOALS.filter((g) => !g.exclude.includes(c)).map((g) => g.id);
  const out: GoalId[] = [];
  while (out.length < n && pool.length) {
    const idx = Math.floor(rand() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

function log(state: GameState, kind: LogEntry['kind'], text: string) {
  state.log.push({ round: state.round, kind, text });
}

function clamp(v: number, lo = 0, hi = RULES.trustMax) {
  return Math.max(lo, Math.min(hi, v));
}

function clampStability(v: number) {
  return Math.max(0, Math.min(100, v));
}

function isBoom(state: GameState) {
  return state.stability >= RULES.stability.boomAt;
}
function isBust(state: GameState) {
  return state.stability > 0 && state.stability <= RULES.stability.bustAt;
}

function randEvent(rand: () => number, round: number): GlobalEvent {
  if (round === 1) return EVENT_POOL.find((e) => e.id === 'tourism-boom') ?? EVENT_POOL[0];
  return EVENT_POOL[Math.floor(rand() * EVENT_POOL.length)];
}

export function startRound(state: GameState, round: number): GameState {
  const next: GameState = structuredClone(state);
  next.round = round;
  next.phase = 'action';
  next.proposals = next.proposals.filter((p) => p.round >= round - 1);

  const rand = mulberry32(next.seed + round * 7919);
  const event = randEvent(rand, round);
  next.event = event;

  const prices: MarketPrice = { ...RULES.basePrice };
  for (const k of RES_KEYS) {
    const ev = event.price?.[k] ?? 1;
    prices[k] = Math.round(RULES.basePrice[k] * ev * (0.9 + rand() * 0.25) * 100) / 100;
  }

  // 지난 라운드 예보 적중 처리(적중률 80%)
  if (next.forecast && next.forecast.forRound === round) {
    const f = next.forecast;
    const prev = state.prices[f.resource] ?? RULES.basePrice[f.resource];
    const dir = prices[f.resource] >= prev ? 'up' : 'down';
    let hit = dir === f.direction;
    if (!hit && rand() < RULES.forecast.accuracy) {
      prices[f.resource] = Math.round(prev * (f.direction === 'up' ? 1.18 : 0.84) * 100) / 100;
      hit = true;
    }
    next.forecastHit = hit;
    log(
      next,
      'event',
      `경제 예보 ${hit ? '적중' : '빗나감'} — ${RES_NAME[f.resource]} ${f.direction === 'up' ? '상승' : '하락'} 예상`,
    );
  }
  next.prices = prices;

  // 다음 라운드 예보 생성(모두에게 공개)
  const forecastResource = RES_KEYS[Math.floor(rand() * RES_KEYS.length)];
  next.forecast = {
    resource: forecastResource,
    direction: rand() < 0.5 ? 'up' : 'down',
    forRound: round + 1,
  };

  for (const p of next.players) {
    const def = country(p.country);
    for (const k of RES_KEYS) {
      let amount = def.produce[k] + RULES.baseProduction;
      if (k === 'money') amount += p.industry;
      if (k === 'food') amount += Math.floor(p.industry / 2);
      if (k === 'energy') amount += Math.floor(p.industry / 2);
      if (k === 'tech') amount += p.research;
      amount += event.produce?.[k] ?? 0;
      if (isBust(next)) amount = Math.round(amount * RULES.stability.bustProduce);
      if (p.support) amount += RULES.support.bonusEach;
      p.res[k] += Math.max(0, amount);
    }

    // 무역 항로 수익
    for (const other of next.players) {
      if (other.id === p.id) continue;
      const rel = relationOf(next, p.id, other.id);
      if (rel.trade && rel.blockedUntil < round) {
        let income = RULES.routeIncome - rel.tariff;
        if (next.tradeRegime === 'free') income += RULES.summit.freeRouteBonus;
        if (next.tradeRegime === 'protect') income -= 1;
        if (isBoom(next)) income = Math.round(income * RULES.stability.boomRoute);
        if (p.country === 'JP') income = Math.round(income * 1.15);
        if (p.country === 'ZA' && country(other.country).lon > -30 && country(other.country).lon < 60) income += 1;
        p.res.money += Math.max(0, income);
      }
    }

    // 식량 유지비
    const upkeep = RULES.foodUpkeep;
    if (p.res.food >= upkeep) {
      p.res.food -= upkeep;
    } else {
      p.res.food = 0;
      if (p.country !== 'BR') {
        p.trust = Math.max(0, p.trust - 6);
        log(next, 'event', `${def.name} 기근 — 식량이 모자라 신뢰도가 흔들립니다.`);
      }
    }
    if (event.trust) p.trust = clamp(p.trust + event.trust);

    // 번영도 정산
    let alliances = 0;
    for (const other of next.players) {
      if (other.id !== p.id && isAllied(next, p.id, other.id)) alliances += 1;
    }
    const w = RULES.prosperity;
    const delta =
      p.industry * w.industry +
      p.research * w.research +
      p.trust * w.trustPer +
      alliances * w.alliance +
      p.res.money * w.moneyPer +
      p.res.food * w.foodPer +
      p.res.energy * w.energyPer +
      p.res.tech * w.techPer;
    p.banked += Math.round(delta);
    p.prosperity = p.banked;
    p.ap = RULES.apPerTurn;
  }

  // 봉쇄 만료 정리 + 재봉쇄 면역
  for (const rel of Object.values(next.relations)) {
    if (rel.blockedUntil && rel.blockedUntil < round) {
      rel.blockedUntil = 0;
    }
  }
  for (const p of next.players) {
    if (p.blockadeImmuneUntil && p.blockadeImmuneUntil < round) p.blockadeImmuneUntil = 0;
  }

  next.activeId = next.players[0].id;
  log(next, 'event', `R${round} · ${event.icon} ${event.title} — ${event.detail}`);

  if (round === RULES.summitRound && !next.tradeRegime && !next.summit) {
    next.phase = 'summit';
    next.summit = { round, votes: {}, resolved: null };
    log(next, 'event', `R${round} 세계 정상회담 — 자유무역 vs 보호무역을 표결합니다.`);
  }

  if (next.stability <= 0) {
    next.phase = 'finished';
    next.collapsed = true;
    next.winnerId = null;
    log(next, 'result', '세계 경제 붕괴 — 모든 나라가 함께 패배했습니다.');
  }
  return next;
}

export function industryCost(p: Player, state?: GameState) {
  const discount = p.country === 'CN' ? 1 : 0;
  const base = Math.max(1, RULES.industry.moneyBase + p.industry * RULES.industry.moneyStep - discount);
  return { money: applySupportCost(base, p, state), tech: RULES.industry.tech };
}

export function researchCost(p: Player, state?: GameState) {
  const base = RULES.research.moneyBase + p.research * RULES.research.moneyStep;
  return { money: applySupportCost(base, p, state), energy: RULES.research.energy };
}

function applySupportCost(v: number, p: Player, state?: GameState) {
  let cost = v * (p.support ? RULES.support.costRate : 1);
  if (state && isBust(state)) cost *= 1.2;
  return Math.max(1, Math.round(cost));
}

export function canPay(p: Player, cost: Partial<Resources>): boolean {
  return RES_KEYS.every((k) => p.res[k] >= (cost[k] ?? 0));
}

function pay(p: Player, cost: Partial<Resources>) {
  for (const k of RES_KEYS) p.res[k] -= cost[k] ?? 0;
}

function gain(p: Player, amount: Partial<Resources>) {
  for (const k of RES_KEYS) p.res[k] += amount[k] ?? 0;
}

export function marketBuyPrice(state: GameState, r: ResourceKey): number {
  return Math.round(state.prices[r] * RULES.marketBuy * 10) / 10;
}

export function marketSellPrice(state: GameState, r: ResourceKey): number {
  return Math.round(state.prices[r] * RULES.marketSell * 10) / 10;
}

/** 행동 1회 적용 */
export function applyAction(state: GameState, action: Action): ActionResult {
  let next: GameState = structuredClone(state);
  const actor = playerOf(next, next.activeId);
  const fail = (msg: string): ActionResult => ({ ok: false, state, message: msg });
  const okResult = (msg: string): ActionResult => ({ ok: true, state: checkEmergency(next), message: msg });

  if (action.type === 'setGoal') {
    if (next.phase !== 'goal') return fail('지금은 목표를 고를 수 없습니다.');
    if (!actor.goals.includes(action.goal)) return fail('고를 수 없는 목표입니다.');
    actor.goal = action.goal;
    next.phase = 'action';
    log(next, 'info', `${actor.name} 비밀 목표를 정했습니다.`);
    return okResult('목표를 정했습니다.');
  }

  if (next.phase === 'goal') return fail('먼저 비밀 목표를 골라 주세요.');
  if (next.phase === 'summit' && action.type !== 'summitVote') return fail('정상회담 표결을 먼저 마쳐 주세요.');
  if (next.phase === 'emergency' && action.type !== 'emergencyVote') return fail('긴급 정상회담 표결 중입니다.');
  if (next.phase !== 'action' && next.phase !== 'summit' && next.phase !== 'emergency') {
    return fail('지금은 행동할 수 없습니다.');
  }

  switch (action.type) {
    case 'industry': {
      if (actor.industry >= RULES.industry.max) return fail('산업 레벨이 최대입니다.');
      const cost = industryCost(actor, next);
      if (!canPay(actor, cost)) return fail('자금·기술이 부족합니다.');
      pay(actor, cost);
      actor.industry += 1;
      actor.ap -= 1;
      log(next, 'invest', `${actor.name} 산업 투자 → Lv.${actor.industry}`);
      return okResult('산업 레벨이 올랐습니다.');
    }
    case 'research': {
      if (actor.research >= RULES.research.max) return fail('연구 레벨이 최대입니다.');
      const cost = researchCost(actor, next);
      if (!canPay(actor, cost)) return fail('자금·에너지가 부족합니다.');
      pay(actor, cost);
      actor.research += 1;
      actor.ap -= 1;
      log(next, 'invest', `${actor.name} 기술 연구 → Lv.${actor.research}`);
      return okResult('연구 레벨이 올랐습니다.');
    }
    case 'market': {
      const { resource, qty, side } = action;
      if (qty <= 0 || !Number.isInteger(qty)) return fail('수량을 확인해 주세요.');
      if (side === 'buy') {
        const cost = Math.round(marketBuyPrice(next, resource) * qty);
        if (actor.res.money < cost) return fail('자금이 부족합니다.');
        actor.res.money -= cost;
        actor.res[resource] += qty;
      } else {
        if (actor.res[resource] < qty) return fail('가진 자원이 부족합니다.');
        actor.res[resource] -= qty;
        actor.res.money += Math.round(marketSellPrice(next, resource) * qty);
      }
      actor.res.money = Math.round(actor.res.money);
      actor.ap -= 1;
      log(next, 'trade', `${actor.name} 시장에서 ${RES_NAME[resource]} ${qty} ${side === 'buy' ? '매수' : '매도'}`);
      return okResult('거래를 마쳤습니다.');
    }
    case 'trade': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (!canPay(actor, action.give)) return fail('내줄 자원이 부족합니다.');
      if (!canPay(target, action.want)) return fail('상대에게 요청한 자원이 부족합니다.');
      if (!target.isAI) {
        next.proposals.push({
          id: `p-${next.round}-${actor.id}-${target.id}-${next.proposals.length}`,
          fromId: actor.id,
          toId: target.id,
          kind: 'trade',
          give: action.give,
          want: action.want,
          round: next.round,
          note: '자원을 교환하고 항로를 열자는 제안입니다.',
        });
        log(next, 'trade', `${actor.name}이(가) ${target.name}에게 무역을 제안했습니다.`);
        return okResult(`${target.name}에게 무역을 제안했습니다.`);
      }
      if (!aiAcceptsTrade(next, actor, target, action.give, action.want)) {
        log(next, 'trade', `${target.name}이(가) ${actor.name}의 무역 제안을 거절했습니다.`);
        return okResult(`${target.name}이(가) 제안을 거절했습니다.`);
      }
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      pay(actor, action.give);
      gain(actor, action.want);
      pay(target, action.want);
      gain(target, action.give);
      rel.trade = true;
      const firstThisRound = rel.lastBonusRound !== next.round;
      if (firstThisRound) {
        const bonus = rel.allianceUntil >= next.round ? RULES.tradeBonus * 2 : RULES.tradeBonus;
        actor.res.money += bonus;
        target.res.money += bonus;
        rel.trust = clamp(rel.trust + 6);
        actor.trust = clamp(actor.trust + 3);
        rel.lastBonusRound = next.round;
        actor.stats.trades += 1;
        next.stability = clampStability(next.stability + 1);
      }
      actor.ap = Math.max(0, actor.ap - RULES.apCost.trade);
      log(
        next,
        'trade',
        `${actor.name} ↔ ${target.name} 무역 성사 (항로 개설${firstThisRound ? ', 양측 보너스' : ''})`,
      );
      return okResult(`${target.name}와(과) 무역했습니다.`);
    }
    case 'alliance': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.allianceUntil >= next.round) return fail('이미 동맹 중입니다.');
      if (!target.isAI) {
        next.proposals.push({
          id: `p-${next.round}-${actor.id}-${target.id}-a${next.proposals.length}`,
          fromId: actor.id,
          toId: target.id,
          kind: 'alliance',
          give: {},
          want: {},
          round: next.round,
          note: '동맹을 맺어 서로를 지키자는 제안입니다.',
        });
        actor.ap -= RULES.apCost.alliancePropose;
        log(next, 'alliance', `${actor.name}이(가) ${target.name}에게 동맹을 제안했습니다.`);
        return okResult(`${target.name}에게 동맹을 제안했습니다.`);
      }
      if (!aiAcceptsAlliance(next, actor, target)) {
        actor.ap -= RULES.apCost.alliancePropose;
        log(next, 'alliance', `${target.name}이(가) 동맹 제안을 거절했습니다.`);
        return okResult(`${target.name}이(가) 거절했습니다.`);
      }
      rel.allianceUntil = next.round + RULES.allianceRounds - 1;
      rel.tariff = 0;
      rel.tariffBy = undefined;
      rel.trust = clamp(rel.trust + 8);
      actor.trust = clamp(actor.trust + 4);
      target.trust = clamp(target.trust + 4);
      actor.stats.alliances += 1;
      next.stability = clampStability(next.stability + RULES.stability.alliance);
      actor.ap -= RULES.apCost.alliancePropose;
      log(next, 'alliance', `${actor.name} 🤝 ${target.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
      return okResult(`${target.name}와(과) 동맹을 맺었습니다.`);
    }
    case 'tariff': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.allianceUntil >= next.round) return fail('동맹국에는 관세를 매길 수 없습니다.');
      if (rel.tariff >= RULES.tariff.max) return fail('관세가 이미 최대입니다.');
      const power = actor.country === 'US' ? 1.5 : 1;
      let gainMoney = RULES.tariff.myMoney * power;
      if (next.tradeRegime === 'protect') gainMoney *= 1 + RULES.summit.protectTariffBonus;
      rel.tariff += 1;
      rel.tariffBy = actor.id;
      actor.res.money += Math.round(gainMoney);
      actor.trust = clamp(actor.trust + RULES.tariff.trust);
      target.trust = clamp(target.trust + RULES.tariff.trust / 2);
      rel.trust = clamp(rel.trust - 10);
      actor.stats.tariffs += 1;
      next.stability = clampStability(next.stability + RULES.stability.tariff);
      actor.ap -= RULES.apCost.tariff;
      log(next, 'tariff', `${actor.name} → ${target.name} 관세 ${rel.tariff}단계 (안정도 ${RULES.stability.tariff})`);
      return okResult(`${target.name}에 관세를 부과했습니다.`);
    }
    case 'blockade': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (actor.blockadeCount >= RULES.blockade.maxPerGame) return fail('해상 봉쇄는 게임당 2회까지입니다.');
      if (actor.ap < RULES.apCost.blockade) return fail('행동력이 부족합니다(2AP 필요).');
      if (!canPay(actor, RULES.blockade)) return fail('자금·기술이 부족합니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.blockedUntil >= next.round) return fail('이미 봉쇄 중입니다.');
      if (target.blockadeImmuneUntil >= next.round) return fail('상대는 재봉쇄 면역 상태입니다.');
      if (rel.allianceUntil >= next.round) return fail('동맹국을 봉쇄할 수 없습니다.');
      const defended = next.players.some(
        (p) => p.id !== target.id && p.id !== actor.id && isAllied(next, p.id, target.id),
      );
      pay(actor, RULES.blockade);
      rel.blockedUntil = next.round + 1;
      rel.blockadeBy = actor.id;
      target.blockadeImmuneUntil = next.round + 2;
      actor.stats.blockades += 1;
      actor.blockadeCount += 1;
      actor.trust = clamp(actor.trust + RULES.blockade.trust);
      rel.trust = clamp(rel.trust - 15);
      actor.ap -= RULES.apCost.blockade;
      next.stability = clampStability(next.stability + RULES.stability.blockade);
      if (defended) {
        log(next, 'blockade', `${actor.name} 해상 봉쇄 — ${target.name} 동맹의 공동 방어로 효과 절반`);
      } else {
        log(next, 'blockade', `${actor.name} 🚢 ${target.name} 해상 봉쇄 — 다음 라운드 무역 차단`);
      }
      return okResult('해상 봉쇄를 시작했습니다.');
    }
    case 'aid': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const give = action.give;
      if (Object.values(give).every((v) => !v)) return fail('나눠 줄 자원을 정해 주세요.');
      if (!canPay(actor, give)) return fail('나눠 줄 자원이 부족합니다.');
      const crisis = !!next.event?.crisis;
      pay(actor, give);
      gain(target, give);
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      rel.trust = clamp(rel.trust + (crisis ? 18 : 6));
      actor.trust = clamp(actor.trust + (crisis ? RULES.aid.trustCrisis : RULES.aid.trustNormal));
      target.trust = clamp(target.trust + (crisis ? RULES.aid.targetTrustCrisis : RULES.aid.targetTrustNormal));
      actor.stats.aid += 1;
      next.stability = clampStability(
        next.stability + (crisis ? RULES.stability.aidCrisis : RULES.stability.aidNormal),
      );
      actor.ap -= RULES.apCost.aid;
      const what = Object.entries(give)
        .filter(([, v]) => v)
        .map(([k, v]) => `${RES_ICON[k as ResourceKey]}${v}`)
        .join(' ');
      log(next, 'event', `${actor.name} → ${target.name} 원조 ${what}${crisis ? ' (위기 구호!)' : ''}`);
      return okResult(`${target.name}에 원조를 보냈습니다.`);
    }
    case 'summitVote': {
      if (!next.summit || next.summit.resolved) return fail('지금은 정상회담 표결 중이 아닙니다.');
      next.summit.votes[actor.id] = action.choice;
      const humans = next.players.filter((p) => !p.isAI);
      if (humans.every((p) => next.summit?.votes[p.id])) next = resolveSummit(next);
      return okResult(action.choice === 'free' ? '자유무역에 투표했습니다.' : '보호무역에 투표했습니다.');
    }
    case 'emergencyVote': {
      if (!next.emergency || next.emergency.resolved !== null) return fail('긴급 정상회담 표결 중이 아닙니다.');
      next.emergency.votes[actor.id] = action.approve;
      const humans = next.players.filter((p) => !p.isAI);
      if (humans.every((p) => typeof next.emergency?.votes[p.id] === 'boolean')) next = resolveEmergency(next);
      return okResult(action.approve ? '찬성했습니다.' : '반대했습니다.');
    }
    case 'accept':
    case 'reject': {
      const idx = next.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail('제안을 찾을 수 없습니다.');
      const proposal = next.proposals[idx];
      next.proposals.splice(idx, 1);
      if (action.type === 'accept') {
        return { ok: true, state: checkEmergency(resolveProposal(next, proposal)), message: '제안을 수락했습니다.' };
      }
      log(next, 'info', '제안을 거절했습니다.');
      return okResult('거절했습니다.');
    }
    case 'pass': {
      actor.ap = 0;
      log(next, 'info', `${actor.name} 턴을 넘겼습니다.`);
      return okResult('');
    }
    default:
      return fail('알 수 없는 행동입니다.');
  }
}

function resolveProposal(state: GameState, proposal: Proposal): GameState {
  const from = playerOf(state, proposal.fromId);
  const to = playerOf(state, proposal.toId);
  const rel = (state.relations[relKey(from.id, to.id)] ??= emptyRelation());
  if (proposal.kind === 'trade') {
    if (canPay(to, proposal.want) && canPay(from, proposal.give)) {
      pay(from, proposal.give);
      gain(from, proposal.want);
      pay(to, proposal.want);
      gain(to, proposal.give);
    }
    rel.trade = true;
    if (rel.lastBonusRound !== state.round) {
      from.res.money += RULES.tradeBonus;
      to.res.money += RULES.tradeBonus;
      rel.trust = clamp(rel.trust + 6);
      rel.lastBonusRound = state.round;
      from.stats.trades += 1;
    }
    log(state, 'trade', `${from.name} ↔ ${to.name} 무역 제안 수락 (항로 개설)`);
  } else {
    rel.allianceUntil = state.round + RULES.allianceRounds - 1;
    rel.tariff = 0;
    rel.trust = clamp(rel.trust + 8);
    from.trust = clamp(from.trust + 4);
    to.trust = clamp(to.trust + 4);
    from.stats.alliances += 1;
    state.stability = clampStability(state.stability + RULES.stability.alliance);
    log(state, 'alliance', `${from.name} 🤝 ${to.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
  }
  checkEmergency(state);
  return state;
}

function aiAcceptsTrade(
  state: GameState,
  from: Player,
  to: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): boolean {
  const valueOf = (r: Partial<Resources>) =>
    RES_KEYS.reduce((sum, k) => sum + (r[k] ?? 0) * (state.prices[k] ?? 1), 0);
  const fair = valueOf(give) >= valueOf(want) * (to.aiStyle === 'trader' ? 0.8 : 0.95);
  const rel = relationOf(state, from.id, to.id);
  const trustOk = rel.trust >= (to.aiStyle === 'hegemon' ? 55 : 40);
  return fair && trustOk;
}

function aiAcceptsAlliance(state: GameState, from: Player, to: Player): boolean {
  const leader = [...state.players].sort((a, b) => b.prosperity - a.prosperity)[0];
  if (leader?.id === from.id && to.aiStyle === 'hegemon') return false;
  const rel = relationOf(state, from.id, to.id);
  return rel.trust >= (to.aiStyle === 'pragmatist' ? 40 : 50) && !rel.tariff;
}

/** 안정도 20 이하 → 게임당 1회 긴급 정상회담 */
function checkEmergency(state: GameState): GameState {
  if (state.stability <= RULES.stability.emergencyAt && !state.emergencyUsed && state.phase === 'action') {
    state.emergencyUsed = true;
    state.phase = 'emergency';
    state.emergency = { votes: {}, resolved: null };
    log(state, 'event', '🚨 세계 안정도 위기 — 긴급 정상회담이 소집되었습니다.');
  }
  if (state.stability <= 0) {
    state.phase = 'finished';
    state.collapsed = true;
    state.winnerId = null;
    log(state, 'result', '세계 경제 붕괴 — 모든 나라가 함께 패배했습니다.');
  }
  return state;
}

export function resolveEmergency(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  if (!next.emergency || next.emergency.resolved !== null) return next;
  for (const p of next.players) {
    if (!p.isAI || typeof next.emergency.votes[p.id] === 'boolean') continue;
    next.emergency.votes[p.id] = p.aiStyle !== 'hegemon' || next.stability < 10;
  }
  const approve = Object.values(next.emergency.votes).filter(Boolean).length;
  const passed = approve >= RULES.stability.emergencyApprove;
  next.emergency.resolved = passed;
  if (passed) {
    for (const rel of Object.values(next.relations)) {
      rel.tariff = 0;
      rel.blockedUntil = 0;
    }
    for (const p of next.players) p.res.money = Math.max(0, p.res.money - RULES.stability.emergencyShare);
    next.stability = clampStability(Math.max(RULES.stability.emergencyRestore, next.stability));
    log(next, 'event', `긴급 정상회담 통과 (찬성 ${approve}) — 모든 관세·봉쇄 해제, 안정도 ${next.stability} 회복`);
  } else {
    log(next, 'event', `긴급 정상회담 부결 (찬성 ${approve}) — 관세·봉쇄가 유지됩니다.`);
  }
  next.phase = 'action';
  return next;
}

export function resolveSummit(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  if (!next.summit || next.summit.resolved) return next;
  const votes = { ...next.summit.votes };
  for (const p of next.players) {
    if (!p.isAI || votes[p.id]) continue;
    let v: SummitChoice;
    if (p.aiStyle === 'hegemon') v = 'protect';
    else if (p.aiStyle === 'trader') v = 'free';
    else v = next.stability >= 60 ? 'free' : 'protect';
    votes[p.id] = v;
  }
  let free = 0;
  let protect = 0;
  for (const v of Object.values(votes)) {
    if (v === 'free') free += 1;
    else protect += 1;
  }
  const choice: SummitChoice = free >= protect ? 'free' : 'protect';
  next.summit.votes = votes;
  next.summit.resolved = choice;
  next.tradeRegime = choice;
  next.stability = clampStability(
    next.stability + (choice === 'free' ? RULES.stability.summitFree : RULES.stability.summitProtect),
  );
  next.phase = 'action';
  log(
    next,
    'event',
    `세계 정상회담 결과: ${choice === 'free' ? '자유무역' : '보호무역'} (찬성 ${free} · 반대 ${protect})`,
  );
  return next;
}

/** 다음 플레이어로 넘기고, 모두 끝났으면 라운드 정산 */
export function endTurn(state: GameState): GameState {
  let next: GameState = structuredClone(state);
  if (next.phase !== 'action') return next;
  const human = next.players.find((p) => !p.isAI);
  if (human) human.ap = 0;
  next = runAITurns(next);
  return next;
}

export function finishRound(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  const ranking = [...next.players].sort((a, b) => b.prosperity - a.prosperity);
  if (next.round >= next.maxRounds) {
    next.phase = 'finished';
    next.winnerId = ranking[0].id;
    applyGoals(next);
    log(next, 'result', `최종 우승: ${ranking[0].name} (${ranking[0].prosperity}점)`);
    return next;
  }
  return startRound(next, next.round + 1);
}

/** 종료 시 비밀 목표 평가 → 보너스 점수 */
function applyGoals(state: GameState) {
  const ranking = [...state.players].sort((a, b) => b.prosperity - a.prosperity);
  state.goalResults = {};
  for (const p of state.players) {
    if (!p.goal) {
      state.goalResults[p.id] = false;
      continue;
    }
    const def = GOALS.find((g) => g.id === p.goal);
    const done = !!def && def.done(p, state, ranking);
    state.goalResults[p.id] = done;
    if (done && def) {
      p.prosperity += def.bonus;
      p.banked = p.prosperity;
    }
  }
}

export function aiTurn(state: GameState, aiId: string): GameState {
  let next: GameState = structuredClone(state);
  next.activeId = aiId;
  const ai = playerOf(next, aiId);
  const rand = mulberry32(next.seed + next.round * 131 + aiId.length * 17);
  let guard = 0;

  while (ai.ap > 0 && guard < 4) {
    guard += 1;
    const target = pickTarget(next, ai);

    // 부족한 자원은 시장에서 산다
    const missing = RES_KEYS.find((k) => ai.res[k] <= 1);
    if (missing && ai.res.money >= marketBuyPrice(next, missing) * 2 && ai.ap >= 1) {
      const r = applyAction(next, { type: 'market', resource: missing, qty: 2, side: 'buy' });
      if (r.ok) {
        next = r.state;
        continue;
      }
    }

    // 위기에는 원조로 신뢰를 쌓는다
    if (next.event?.crisis && ai.trust >= 40 && target && ai.res.food > 3 && ai.ap >= 1 && rand() < 0.4) {
      const r = applyAction(next, { type: 'aid', target: target.id, give: { food: 2 } });
      if (r.ok) {
        next = r.state;
        continue;
      }
    }

    // 동맹 제안
    if (
      ai.ap >= 1 &&
      relationOf(next, ai.id, target?.id ?? '').trust > 55 &&
      target &&
      !isAllied(next, ai.id, target.id) &&
      !target.isAI &&
      !next.proposals.some((pr) => pr.fromId === ai.id && pr.round === next.round) &&
      rand() < 0.35
    ) {
      next.proposals.push(makeProposal(next, ai, target, 'alliance'));
      log(next, 'alliance', `${ai.name}이(가) 동맹을 제안했습니다.`);
      ai.ap -= RULES.apCost.alliancePropose;
      continue;
    }

    // 순위 1위 견제
    const leader = [...next.players].sort((a, b) => b.prosperity - a.prosperity)[0];
    if (
      ai.aiStyle === 'hegemon' &&
      ai.ap >= 1 &&
      leader &&
      leader.id !== ai.id &&
      relationOf(next, ai.id, leader.id).tariff === 0 &&
      !isAllied(next, ai.id, leader.id)
    ) {
      const r = applyAction(next, { type: 'tariff', target: leader.id });
      if (r.ok) {
        next = r.state;
        continue;
      }
    }

    // 국내 투자
    const indCost = industryCost(ai, next);
    if (ai.ap >= 1 && ai.industry < 4 && canPay(ai, indCost)) {
      const r = applyAction(next, { type: 'industry' });
      if (r.ok) {
        next = r.state;
        continue;
      }
    }
    const resCost = researchCost(ai, next);
    if (ai.ap >= 1 && ai.research < 4 && canPay(ai, resCost)) {
      const r = applyAction(next, { type: 'research' });
      if (r.ok) {
        next = r.state;
        continue;
      }
    }

    // 무역으로 항로를 연다
    if (target && !relationOf(next, ai.id, target.id).trade) {
      if (target.isAI) {
        const give = randResources(rand);
        const r = applyAction(next, { type: 'trade', target: target.id, give, want: randResources(rand) });
        if (r.ok) {
          next = r.state;
          continue;
        }
      } else if (!next.proposals.some((pr) => pr.fromId === ai.id && pr.round === next.round)) {
        next.proposals.push(makeProposal(next, ai, target, 'trade'));
        log(next, 'trade', `${ai.name}이(가) 무역을 제안했습니다.`);
        ai.ap = Math.max(0, ai.ap - 1);
        continue;
      }
    }

    ai.ap = 0;
  }
  playerOf(next, aiId).ap = 0;
  return next;
}

function pickTarget(state: GameState, ai: Player): Player | undefined {
  const others = state.players.filter((p) => p.id !== ai.id);
  if (!others.length) return undefined;
  if (ai.aiStyle === 'hegemon') return [...others].sort((a, b) => b.prosperity - a.prosperity)[0];
  return [...others].sort((a, b) => relationOf(state, ai.id, b.id).trust - relationOf(state, ai.id, a.id).trust)[0];
}

function makeProposal(state: GameState, from: Player, to: Player, kind: 'trade' | 'alliance'): Proposal {
  const rand = mulberry32(state.seed + from.id.length + to.id.length + state.round);
  return {
    id: `p-${state.round}-${from.id}-${kind}-${Math.floor(rand() * 9999)}`,
    fromId: from.id,
    toId: to.id,
    kind,
    give: kind === 'trade' ? randResources(rand) : {},
    want: kind === 'trade' ? randResources(rand, 1) : {},
    round: state.round,
    note: kind === 'trade' ? '자원을 교환하고 항로를 열자는 제안입니다.' : '동맹을 맺어 서로를 지키자는 제안입니다.',
  };
}

export function runAITurns(state: GameState): GameState {
  let next = state;
  for (const p of state.players) {
    if (p.isAI && p.ap > 0) next = aiTurn(next, p.id);
  }
  return finishRound(next);
}

export interface Titles {
  economy: string | null;
  diplomacy: string | null;
  tech: string | null;
}

export function avgPairTrust(state: GameState, id: string): number {
  const others = state.players.filter((p) => p.id !== id);
  if (!others.length) return 0;
  const sum = others.reduce((acc, o) => acc + relationOf(state, id, o.id).trust, 0);
  return Math.round(sum / others.length);
}

export function computeTitles(state: GameState): Titles {
  const by = (score: (p: Player) => number) =>
    [...state.players].sort((a, b) => score(b) - score(a))[0]?.id ?? null;
  const alliancesOf = (p: Player) =>
    state.players.filter((o) => o.id !== p.id && isAllied(state, p.id, o.id)).length;
  return {
    economy: by((p) => p.res.money + p.industry * 12 + p.stats.trades * 4),
    diplomacy: by((p) => avgPairTrust(state, p.id) + alliancesOf(p) * 20 + p.stats.aid * 15),
    tech: by((p) => p.res.tech + p.research * 15 + p.stats.trades * 2),
  };
}

/** 외교 참모 한 줄 추천 */
export function advisorTip(state: GameState, me: Player): string {
  const lacking = RES_KEYS.filter((r) => me.res[r] <= (r === 'food' ? 3 : 1));
  if (state.event?.crisis && me.res.food >= 4) {
    return '위기 라운드예요. 식량 2개를 원조하면 신뢰도와 세계 안정도가 크게 올라요.';
  }
  if (me.ap <= 0) return '이번 라운드 행동을 마쳤어요. 턴을 종료하고 다음 라운드를 준비하세요.';
  if (lacking.length) {
    const r = lacking[0];
    return `${RES_NAME[r]}이(가) 부족해요. 시장 매수나 ${RES_NAME[r]}이 남는 나라와의 무역을 추천해요.`;
  }
  if (state.stability < 40) return '세계 안정도가 낮아요. 관세·봉쇄를 멈추고 동맹이나 무역으로 안정도를 올려 보세요.';
  if (me.industry < 3) return '산업 투자로 라운드 생산을 늘리면 후반 번영도가 커져요.';
  return '지금은 동맹이나 무역으로 관계를 넓힐 타이밍이에요.';
}

/** 무역 도우미: 시장가 대비 평가와 필요성 */
export function tradeHint(
  state: GameState,
  me: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): string {
  const value = (r: Partial<Resources>) =>
    RES_KEYS.reduce((sum, k) => sum + (r[k] ?? 0) * (state.prices[k] ?? 1), 0);
  const diff = value(want) - value(give);
  const need = RES_KEYS.filter((k) => (want[k] ?? 0) > 0 && me.res[k] <= 1).map((k) => RES_NAME[k]);
  const parts: string[] = [];
  parts.push(
    diff >= 0
      ? `시장가로는 +${diff.toFixed(1)}G 이득이에요.`
      : `시장가로는 ${diff.toFixed(1)}G 손해예요.`,
  );
  if (need.length) parts.push(`${need.join('·')}이(가) 부족해 지금은 유리한 거래예요.`);
  return parts.join(' ');
}
