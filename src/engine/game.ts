import type {
  ContractState,
  CountryId,
  GameState,
  GlobalEvent,
  LogEntry,
  MarketPrice,
  NewsItem,
  Player,
  Proposal,
  Relation,
  ResourceKey,
  Resources,
  StarBreak,
  StarEntry,
  Strategy,
  SummitChoice,
} from '../types';
import { CONTRACT_POOL } from '../data/contracts';
import { country, DEFAULT_POOL } from '../data/countries';
import { EVENT_POOL } from '../data/events';
import { GOALS, type GoalId } from '../data/goals';
import { RULES, contractReward } from '../data/rules';
import { mulberry32, shuffle } from './rng';

export type Action =
  | { type: 'industry' }
  | { type: 'research' }
  | { type: 'market'; resource: ResourceKey; qty: number; side: 'buy' | 'sell' }
  | { type: 'trade'; target: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'counter'; proposalId: string; give: Partial<Resources>; want: Partial<Resources> }
  | { type: 'alliance'; target: string }
  | { type: 'betray'; target: string; mode: 'tariff' | 'blockade' }
  | { type: 'tariff'; target: string }
  | { type: 'blockade'; target: string }
  | { type: 'aid'; target: string; give: Partial<Resources> }
  | { type: 'bid'; qty: number }
  | { type: 'summitVote'; choice: SummitChoice }
  | { type: 'emergencyVote'; approve: boolean }
  | { type: 'setGoal'; goal: GoalId }
  | { type: 'endTurn' }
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
const NEED_KEYS: ResourceKey[] = ['food', 'energy', 'tech'];

export function zeroRes(): Resources {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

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

/* ───────────── 유지비 · 별 순위 ───────────── */

export function needOf(p: Player): Resources {
  const extra = p.industry >= RULES.upkeep.industryStepAt ? 1 : 0;
  const mods = country(p.country).mods;
  const food = Math.max(1, RULES.upkeep.foodBase + extra + (mods?.foodUpkeep ?? 0));
  const energy = Math.max(1, RULES.upkeep.energyBase + extra + (mods?.energyUpkeep ?? 0));
  return { money: 0, food, energy, tech: RULES.upkeep.techBase };
}

export interface UpkeepLine {
  key: ResourceKey;
  have: number;
  need: number;
  short: number;
}

export function upkeepLines(_state: GameState, p: Player): UpkeepLine[] {
  const need = needOf(p);
  return NEED_KEYS.map((k) => ({
    key: k,
    have: p.res[k],
    need: need[k],
    short: Math.max(0, need[k] - p.res[k]),
  }));
}

export function upkeepOk(p: Player): boolean {
  const need = needOf(p);
  return NEED_KEYS.every((k) => p.res[k] >= need[k]);
}

function tieScore(p: Player): number {
  return (p.industry + p.research) * 100 + p.res.money + p.res.food + p.res.energy + p.res.tech;
}

/** 별 순위 — 별이 같으면 성장(산업+연구), 그다음 보유 자원 */
export function starRank(state: GameState): Player[] {
  return [...state.players].sort((a, b) => b.stars - a.stars || tieScore(b) - tieScore(a));
}

export function rankOf(state: GameState, id: string): number {
  return starRank(state).findIndex((p) => p.id === id) + 1;
}

export interface RankInfo {
  rank: number;
  total: number;
  leaderId: string;
  leaderStars: number;
  gap: number;
}

export function rankInfo(state: GameState, id: string): RankInfo {
  const rank = starRank(state);
  const idx = rank.findIndex((p) => p.id === id);
  const me = rank[idx] ?? rank[0];
  const leader = rank[0];
  return {
    rank: idx + 1,
    total: rank.length,
    leaderId: leader?.id ?? id,
    leaderStars: leader?.stars ?? 0,
    gap: Math.max(0, (leader?.stars ?? 0) - (me?.stars ?? 0)),
  };
}

export function contractLeader(state: GameState): { id: string; qty: number } | null {
  const c = state.contract;
  if (!c) return null;
  let best: { id: string; qty: number } | null = null;
  for (const [id, qty] of Object.entries(c.bids)) {
    if (qty <= 0) continue;
    if (!best || qty > best.qty || (qty === best.qty && rankOf(state, id) > rankOf(state, best.id))) {
      best = { id, qty };
    }
  }
  return best;
}

/* ───────────── 생성 ───────────── */

export function createPlayer(
  id: string,
  countryId: CountryId,
  name: string,
  isAI: boolean,
  strategy: Strategy,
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
    strategy,
    res: start,
    locked: zeroRes(),
    trust: RULES.trustStart,
    industry: 1,
    research: 1,
    ap: RULES.apPerTurn,
    stars: 0,
    starBreak: { upkeep: 0, industry: 0, research: 0, contract: 0, goal: 0 },
    stats: { aid: 0, alliances: 0, tariffs: 0, blockades: 0, trades: 0, betrayals: 0, contracts: 0 },
    support,
    advisor: support,
    goals: [],
    goal: null,
    allyId: null,
    betrayalUsed: false,
    retaliateRound: 0,
    blockadeCount: 0,
    blockadeImmuneUntil: 0,
    done: false,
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
  /** 시뮬레이션: 4개국 모두 AI */
  simulation?: boolean;
  strategies?: Strategy[];
  countries?: CountryId[];
}

export function createGame(opts: CreateOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const styles: Strategy[] = ['trade', 'attack', 'balance'];
  const players: Player[] = [];

  if (opts.simulation) {
    const countries = opts.countries ?? shuffle(mulberry32(seed + 77), DEFAULT_POOL).slice(0, RULES.matchSize);
    countries.slice(0, RULES.matchSize).forEach((c, i) => {
      const strategy = opts.strategies?.[i] ?? styles[i % styles.length];
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, strategy));
    });
  } else if (opts.seats?.length) {
    for (const s of opts.seats) {
      const p = createPlayer(s.id, s.country, s.name, false, 'balance', !!s.support);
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
      createPlayer('me', opts.myCountry, opts.myName?.trim() || '나', false, 'balance', !!opts.support),
    );
    if (players[0].support && opts.advisor === false) players[0].advisor = false;
    aiCountries.forEach((c, i) => {
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, styles[i % styles.length]));
    });
  }

  const rand = mulberry32(seed);
  for (const p of players) {
    p.goals = drawGoals(rand, p.country, 2);
    p.goal = p.isAI ? (p.goals[0] as GoalId) : null;
  }

  const state: GameState = {
    version: 3,
    seed,
    round: 0,
    maxRounds: opts.maxRounds ?? RULES.maxRounds,
    phase: 'action',
    players,
    relations: {},
    activeId: opts.myId ?? players[0].id,
    myId: opts.myId ?? players[0].id,
    log: [],
    news: [],
    starLog: [],
    event: null,
    prices: { ...RULES.basePrice },
    proposals: [],
    contract: null,
    winnerId: null,
    startedAt: Date.now(),
    stability: RULES.stability.start,
    summit: null,
    summitDone: false,
    emergency: null,
    emergencyUsed: false,
    tradeRegime: null,
    collapsed: false,
    roundReport: null,
  };
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      state.relations[relKey(players[i].id, players[j].id)] = emptyRelation();
    }
  }
  const started = startRound(state, 1);
  started.phase = opts.simulation ? 'action' : 'goal';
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

/* ───────────── 로그 · 속보 ───────────── */

/** 한 사람에게 쌓이는 제안은 최대 2건까지만 남긴다 */
function capProposals(state: GameState, toId: string, keep = 2) {
  const mine = state.proposals.filter((p) => p.toId === toId);
  if (mine.length <= keep) return;
  const drop = new Set(mine.slice(0, mine.length - keep).map((p) => p.id));
  state.proposals = state.proposals.filter((p) => !drop.has(p.id));
}

function log(state: GameState, kind: LogEntry['kind'], text: string) {
  state.log.push({ round: state.round, kind, text });
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
}

function news(state: GameState, text: string, tone: NewsItem['tone'] = 'plain') {
  state.news.push({
    id: `n-${state.round}-${state.news.length}-${Math.random().toString(36).slice(2, 6)}`,
    round: state.round,
    text,
    tone,
  });
  if (state.news.length > 40) state.news.splice(0, state.news.length - 40);
}

function addStars(p: Player, source: keyof StarBreak, delta: number, note: string, state: GameState) {
  p.stars += delta;
  p.starBreak[source] += delta;
  const entry: StarEntry = { round: state.round, source, delta, note };
  state.starLog.push(entry);
  if (state.starLog.length > 80) state.starLog.splice(0, state.starLog.length - 80);
  if (delta !== 0) log(state, 'star', `${country(p.country).flag} ${country(p.country).short} ⭐${delta > 0 ? '+' : ''}${delta} (${note})`);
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

function makeContract(seed: number, round: number): ContractState {
  const order = shuffle(mulberry32(seed + 424242), CONTRACT_POOL);
  const def = order[(round - 1) % order.length];
  return {
    id: def.id,
    round,
    title: def.title,
    icon: def.icon,
    resource: def.resource,
    reward: contractReward(round),
    detail: def.detail,
    bids: {},
  };
}

/* ───────────── 라운드 시작 ───────────── */

export function startRound(state: GameState, round: number): GameState {
  const next: GameState = structuredClone(state);
  next.round = round;
  next.phase = 'action';
  next.proposals = next.proposals.filter((p) => p.round >= round - 1);
  next.roundReport = state.roundReport;

  const rand = mulberry32(next.seed + round * 7919);
  const event = randEvent(rand, round);
  next.event = event;

  const prices: MarketPrice = { ...RULES.basePrice };
  for (const k of RES_KEYS) {
    const ev = event.price?.[k] ?? 1;
    prices[k] = Math.round(RULES.basePrice[k] * ev * (0.9 + rand() * 0.25) * 100) / 100;
  }
  next.prices = prices;
  next.contract = makeContract(next.seed, round);

  for (const p of next.players) {
    const def = country(p.country);
    const income: Resources = {
      money: def.produce.money + Math.ceil(p.industry / 2),
      food: def.produce.food,
      energy: def.produce.energy,
      tech: def.produce.tech + p.research,
    };
    for (const k of RES_KEYS) {
      let amount = income[k] + (event.produce?.[k] ?? 0);
      if (isBust(next)) amount = Math.round(amount * RULES.stability.bustProduce);
      if (p.support && k === 'food') amount += RULES.support.food;
      if (isBoom(next) && k === 'money') amount += RULES.stability.boomMoney;
      p.res[k] += Math.max(0, amount);
    }

    // 무역 항로 수익 (관세는 부과받은 쪽만 깎인다)
    for (const other of next.players) {
      if (other.id === p.id) continue;
      const rel = relationOf(next, p.id, other.id);
      if (!rel.trade || rel.blockedUntil >= round) continue;
      let incomeMoney: number = RULES.routeIncome;
      if (next.tradeRegime === 'free') incomeMoney += RULES.summit.freeRouteBonus;
      if (next.tradeRegime === 'protect') incomeMoney -= 1;
      if (isBoom(next)) incomeMoney = Math.round(incomeMoney * RULES.stability.boomRoute);
      if (rel.tariff > 0 && rel.tariffBy && rel.tariffBy !== p.id) incomeMoney -= rel.tariff;
      p.res.money += Math.max(0, incomeMoney);
    }

    p.locked = zeroRes();
    p.ap = RULES.apPerTurn;
    p.done = false;
    if (p.retaliateRound && p.retaliateRound < round) p.retaliateRound = 0;
  }

  for (const rel of Object.values(next.relations)) {
    if (rel.blockedUntil && rel.blockedUntil < round) rel.blockedUntil = 0;
    if (rel.allianceUntil && rel.allianceUntil < round) {
      rel.allianceUntil = 0;
    }
  }
  for (const p of next.players) {
    if (p.allyId && !isAllied(next, p.id, p.allyId)) p.allyId = null;
    if (p.blockadeImmuneUntil && p.blockadeImmuneUntil < round) p.blockadeImmuneUntil = 0;
  }

  next.activeId = next.players.find((p) => !p.isAI)?.id ?? next.myId;
  log(next, 'event', `R${round} · ${event.icon} ${event.title} — ${event.detail}`);
  news(next, `R${round} ${event.icon} ${event.title}`, 'plain');

  if (round === RULES.summitRound && !next.summitDone) {
    next.phase = 'summit';
    next.summit = { round, votes: {}, resolved: null };
    log(next, 'event', `R${round} 세계 정상회담 — 자유무역 vs 보호무역을 표결합니다.`);
  }
  return next;
}

/* ───────────── 비용 ───────────── */

export function industryCost(p: Player, state?: GameState) {
  const discount = (p.country === 'CN' ? 1 : 0) - (country(p.country).mods?.industryMoney ?? 0);
  const base = Math.max(1, RULES.industry.moneyBase + p.industry * RULES.industry.moneyStep - discount);
  return { money: applySupportCost(base, p, state), tech: RULES.industry.tech };
}

export function researchCost(p: Player, state?: GameState) {
  const discount = (p.country === 'KR' ? 1 : 0) - (country(p.country).mods?.researchMoney ?? 0);
  const base = Math.max(1, RULES.research.moneyBase + p.research * RULES.research.moneyStep - discount);
  return { money: applySupportCost(base, p, state), tech: RULES.research.tech };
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
  const rate = RULES.marketBuyBy[r] ?? RULES.marketBuy;
  return Math.round(state.prices[r] * rate * 10) / 10;
}

export function marketSellPrice(state: GameState, r: ResourceKey): number {
  const rate = RULES.marketSellBy[r] ?? RULES.marketSell;
  return Math.round(state.prices[r] * rate * 10) / 10;
}

function sellPriceFor(state: GameState, p: Player, r: ResourceKey): number {
  let rate = RULES.marketSellBy[r] ?? RULES.marketSell;
  if (p.country === 'SA' && r === 'energy') rate *= 1.2;
  if (p.country === 'KR' && r === 'tech') rate *= 1.2;
  return Math.round(state.prices[r] * rate * 10) / 10;
}

/* ───────────── 행동 ───────────── */

/** 행동 1회 적용 */
export function applyAction(state: GameState, action: Action, actorId?: string): ActionResult {
  let next: GameState = structuredClone(state);
  const actor = playerOf(next, actorId ?? next.activeId);
  const fail = (msg: string): ActionResult => ({ ok: false, state, message: msg });
  const okResult = (msg: string): ActionResult => ({ ok: true, state: checkEmergency(next), message: msg });

  if (action.type === 'setGoal') {
    if (next.phase !== 'goal') return fail('지금은 목표를 고를 수 없습니다.');
    if (!actor.goals.includes(action.goal)) return fail('고를 수 없는 목표입니다.');
    actor.goal = action.goal;
    const humans = next.players.filter((p) => !p.isAI);
    if (humans.every((p) => p.goal)) next.phase = 'action';
    log(next, 'info', `${actor.name} 비밀 목표를 정했습니다.`);
    return okResult('목표를 정했습니다.');
  }

  if (next.phase === 'goal') return fail('먼저 비밀 목표를 골라 주세요.');
  if (action.type !== 'endTurn' && action.type !== 'pass' && action.type !== 'accept' && action.type !== 'reject' && action.type !== 'counter') {
    const humans = next.players.filter((p) => !p.isAI);
    if (humans.length > 1 && actor.done) return fail('이번 라운드 행동을 마쳤습니다. 상대 차례를 기다리세요.');
  }
  if (next.phase === 'summit' && action.type !== 'summitVote') return fail('정상회담 표결을 먼저 마쳐 주세요.');
  if (next.phase === 'emergency' && action.type !== 'emergencyVote') return fail('긴급 정상회담 표결 중입니다.');
  if (next.phase !== 'action' && next.phase !== 'summit' && next.phase !== 'emergency') {
    return fail('지금은 행동할 수 없습니다.');
  }

  switch (action.type) {
    case 'industry': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      if (actor.ap < RULES.apCost.industry) return fail('행동력이 부족합니다.');
      if (actor.industry >= RULES.industry.max) return fail('산업 레벨이 최대입니다.');
      const cost = industryCost(actor, next);
      if (!canPay(actor, cost)) return fail('자금·기술이 부족합니다.');
      pay(actor, cost);
      actor.industry += 1;
      actor.ap -= RULES.apCost.industry;
      addStars(actor, 'industry', RULES.stars.industry, `산업 Lv.${actor.industry}`, next);
      log(next, 'invest', `${actor.name} 산업 투자 → Lv.${actor.industry} ⭐+${RULES.stars.industry}`);
      return okResult(`산업 Lv.${actor.industry} · ⭐+${RULES.stars.industry}`);
    }
    case 'research': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      if (actor.ap < RULES.apCost.research) return fail('행동력이 부족합니다.');
      if (actor.research >= RULES.research.max) return fail('연구 레벨이 최대입니다.');
      const cost = researchCost(actor, next);
      if (!canPay(actor, cost)) return fail('자금·기술이 부족합니다.');
      pay(actor, cost);
      actor.research += 1;
      actor.ap -= RULES.apCost.research;
      addStars(actor, 'research', RULES.stars.research, `연구 Lv.${actor.research}`, next);
      log(next, 'invest', `${actor.name} 기술 연구 → Lv.${actor.research} ⭐+${RULES.stars.research}`);
      return okResult(`연구 Lv.${actor.research} · ⭐+${RULES.stars.research}`);
    }
    case 'market': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      if (actor.ap < RULES.apCost.market) return fail('행동력이 부족합니다.');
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
        actor.res.money += Math.round(sellPriceFor(next, actor, resource) * qty);
      }
      actor.res.money = Math.round(actor.res.money);
      actor.ap -= RULES.apCost.market;
      log(next, 'trade', `${actor.name} 시장에서 ${RES_NAME[resource]} ${qty} ${side === 'buy' ? '매수' : '매도'}`);
      return okResult('거래를 마쳤습니다.');
    }
    case 'bid': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const c = next.contract;
      if (!c) return fail('이번 라운드 계약이 없습니다.');
      const qty = Math.max(0, Math.floor(action.qty));
      const cur = c.bids[actor.id] ?? 0;
      const first = cur <= 0 && qty > 0;
      if (first && actor.ap < RULES.apCost.bid) return fail('입찰 참여에 행동력 1이 필요합니다.');
      const delta = qty - cur;
      if (delta > 0 && actor.res[c.resource] < delta) {
        return fail(`${RES_NAME[c.resource]}이(가) 부족합니다.`);
      }
      if (delta !== 0) {
        actor.res[c.resource] -= delta;
        actor.locked[c.resource] += delta;
      }
      if (qty > 0) c.bids[actor.id] = qty;
      else delete c.bids[actor.id];
      if (first) actor.ap -= RULES.apCost.bid;
      const lead = contractLeader(next);
      if (lead?.id === actor.id) {
        news(
          next,
          `${country(actor.country).flag} ${country(actor.country).short}, ${c.icon}${qty}개 입찰 선두`,
          'plain',
        );
      }
      log(
        next,
        'contract',
        `${actor.name} ${c.title}에 ${RES_ICON[c.resource]}${qty} 입찰${first ? ' (1AP)' : ' (수정 0AP)'}`,
      );
      return okResult(qty > 0 ? `${c.title}에 ${qty}개 입찰` : '입찰을 취소했습니다.');
    }
    case 'trade': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = next.relations[relKey(actor.id, target.id)] ?? emptyRelation();
      if (rel.blockedUntil >= next.round) return fail('해상 봉쇄 중에는 무역할 수 없습니다.');
      if (!canPay(actor, action.give)) return fail('내줄 자원이 부족합니다.');
      if (Object.values(action.give).every((v) => !v)) return fail('내놓을 자원을 정해 주세요.');
      if (Object.values(action.want).every((v) => !v)) return fail('받을 자원을 정해 주세요.');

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
          originId: actor.id,
          feePaid: false,
          chain: 0,
        });
        capProposals(next, target.id);
        log(next, 'trade', `${actor.name}이(가) ${target.name}에게 무역을 제안했습니다.`);
        return okResult(`${target.name}에게 무역을 제안했습니다. (성사 시 1AP)`);
      }

      const verdict = aiTradeVerdict(next, target, actor, action.give, action.want);
      if (verdict.verdict === 'accept') {
        if (actor.ap < RULES.apCost.tradeFinalize) return fail('행동력이 부족합니다(성사 1AP).');
        finalizeTrade(next, actor, target, action.give, action.want);
        actor.ap -= RULES.apCost.tradeFinalize;
        news(next, `${country(actor.country).flag}${country(actor.country).short} ↔ ${country(target.country).flag}${country(target.country).short} 무역 성사`, 'good');
        return okResult(`${target.name}와(과) 무역 성사! (1AP)`);
      }
      if (verdict.verdict === 'counter') {
        next.proposals.push({
          id: `p-${next.round}-${target.id}-${actor.id}-c${next.proposals.length}`,
          fromId: target.id,
          toId: actor.id,
          kind: 'trade',
          give: verdict.give ?? {},
          want: verdict.want ?? {},
          round: next.round,
          note: verdict.note ?? '조건을 조금 바꿔 다시 제안합니다.',
          originId: actor.id,
          feePaid: false,
          chain: 1,
          counter: true,
        });
        capProposals(next, actor.id);
        log(next, 'trade', `${target.name}이(가) ${actor.name}에게 역제안했습니다.`);
        return okResult(`${target.name}의 역제안: ${verdict.note ?? ''}`);
      }
      log(next, 'trade', `${target.name}이(가) ${actor.name}의 무역 제안을 거절했습니다.`);
      return okResult(`${target.name}이(가) 거절했습니다. 제안은 0AP.`);
    }
    case 'counter': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const idx = next.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail('제안을 찾을 수 없습니다.');
      const proposal = next.proposals[idx];
      if (proposal.toId !== actor.id) return fail('내게 온 제안이 아닙니다.');
      if (proposal.chain >= 2) return fail('역제안은 두 번까지입니다.');
      next.proposals.splice(idx, 1);
      const other = playerOf(next, proposal.fromId);
      const counterNote = '조건을 바꿔 다시 제안합니다.';

      if (!other.isAI) {
        next.proposals.push({
          ...proposal,
          id: `${proposal.id}-c${next.proposals.length}`,
          fromId: actor.id,
          toId: other.id,
          give: action.give,
          want: action.want,
          chain: proposal.chain + 1,
          counter: true,
          note: counterNote,
        });
        return okResult('역제안을 보냈습니다.');
      }
      if (!canPay(actor, action.give)) return fail('내줄 자원이 부족합니다.');
      const verdict = aiTradeVerdict(next, other, actor, action.give, action.want);
      if (verdict.verdict === 'accept') {
        if (proposal.originId === actor.id && !proposal.feePaid) {
          if (actor.ap < RULES.apCost.tradeFinalize) return fail('행동력이 부족합니다(성사 1AP).');
          actor.ap -= RULES.apCost.tradeFinalize;
        }
        finalizeTrade(next, actor, other, action.give, action.want);
        return okResult(`${other.name}이(가) 역제안을 수락! 무역 성사`);
      }
      if (verdict.verdict === 'counter') {
        next.proposals.push({
          id: `p-${next.round}-${other.id}-${actor.id}-d${next.proposals.length}`,
          fromId: other.id,
          toId: actor.id,
          kind: 'trade',
          give: verdict.give ?? {},
          want: verdict.want ?? {},
          round: next.round,
          note: verdict.note ?? '이 조건이면 어떨까요?',
          originId: proposal.originId,
          feePaid: proposal.feePaid,
          chain: proposal.chain + 2,
          counter: true,
        });
        return okResult(`${other.name}의 재역제안: ${verdict.note ?? ''}`);
      }
      return okResult(`${other.name}이(가) 역제안을 거절했습니다.`);
    }
    case 'alliance': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      if (actor.ap < RULES.apCost.alliancePropose) return fail('행동력이 부족합니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (isAllied(next, actor.id, target.id)) return fail('이미 동맹 중입니다.');
      if (actor.allyId && actor.allyId !== target.id) {
        return fail('동시에 한 나라와만 동맹할 수 있습니다. 먼저 기존 동맹을 정리하세요.');
      }
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());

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
          originId: actor.id,
          feePaid: true,
          chain: 0,
        });
        actor.ap -= RULES.apCost.alliancePropose;
        log(next, 'alliance', `${actor.name}이(가) ${target.name}에게 동맹을 제안했습니다.`);
        return okResult(`${target.name}에게 동맹을 제안했습니다.`);
      }
      if (target.allyId && target.allyId !== actor.id) {
        actor.ap -= RULES.apCost.alliancePropose;
        return okResult(`${target.name}은(는) 이미 다른 나라와 동맹 중이라 거절했습니다.`);
      }
      if (!aiAcceptsAlliance(next, actor, target)) {
        actor.ap -= RULES.apCost.alliancePropose;
        log(next, 'alliance', `${target.name}이(가) 동맹 제안을 거절했습니다.`);
        return okResult(`${target.name}이(가) 거절했습니다.`);
      }
      rel.allianceUntil = next.round + RULES.allianceRounds - 1;
      rel.tariff = 0;
      rel.tariffBy = undefined;
      rel.trust = clamp(rel.trust + 10);
      actor.allyId = target.id;
      target.allyId = actor.id;
      actor.trust = clamp(actor.trust + 4);
      target.trust = clamp(target.trust + 4);
      actor.stats.alliances += 1;
      next.stability = clampStability(next.stability + RULES.stability.alliance);
      actor.ap -= RULES.apCost.alliancePropose;
      log(next, 'alliance', `${actor.name} 🤝 ${target.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
      news(next, `${country(actor.country).flag}${country(actor.country).short} 🤝 ${country(target.country).flag}${country(target.country).short} 동맹`, 'good');
      return okResult(`${target.name}와(과) 동맹을 맺었습니다.`);
    }
    case 'betray': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      if (actor.betrayalUsed) return fail('배신은 게임당 1회뿐입니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (actor.allyId !== target.id || !isAllied(next, actor.id, target.id)) {
        return fail('동맹 중인 나라만 배신할 수 있습니다.');
      }
      const needAp = action.mode === 'blockade' ? RULES.apCost.blockade : RULES.apCost.tariff;
      if (actor.ap < needAp) return fail(`행동력이 부족합니다(${needAp}AP).`);
      if (action.mode === 'blockade' && !canPay(actor, RULES.blockade)) return fail('자금·기술이 부족합니다.');

      const rel = next.relations[relKey(actor.id, target.id)] ?? emptyRelation();
      rel.allianceUntil = 0;
      actor.allyId = null;
      target.allyId = null;
      actor.betrayalUsed = true;
      actor.stats.betrayals += 1;

      const loot = Math.floor(target.res.money * RULES.betray.lootRate);
      target.res.money -= loot;
      actor.res.money += loot;
      actor.trust = clamp(actor.trust + RULES.betray.trust);
      target.trust = clamp(target.trust + Math.round(RULES.betray.trust / 2));
      rel.trust = clamp(rel.trust + RULES.betray.pairTrust);
      next.stability = clampStability(next.stability + RULES.betray.stability);
      target.retaliateRound = next.round + 1;

      if (action.mode === 'tariff') {
        rel.tariff = RULES.tariff.max;
        rel.tariffBy = actor.id;
        actor.stats.tariffs += 1;
        actor.ap -= needAp;
        log(
          next,
          'betray',
          `🗡️ ${actor.name}, ${target.name} 배신! 동맹 파기 + 관세 2단계 (자금 ${loot} 약탈, 신뢰도 ${RULES.betray.trust})`,
        );
        news(next, `${country(actor.country).flag}${country(actor.country).short}, ${country(target.country).flag}${country(target.country).short}와 동맹 파기`, 'bad');
        return okResult(`배신 성공! 자금 ${loot} 약탈 · 다음 라운드 보복 관세 위험`);
      }
      pay(actor, RULES.blockade);
      rel.blockedUntil = next.round + RULES.blockade.rounds - 1;
      rel.blockadeBy = actor.id;
      target.blockadeImmuneUntil = next.round + 2;
      actor.stats.blockades += 1;
      actor.blockadeCount += 1;
      actor.ap -= needAp;
      log(next, 'betray', `🗡️ ${actor.name}, ${target.name} 배신 봉쇄! (자금 ${loot} 약탈)`);
      news(next, `${country(actor.country).flag}${country(actor.country).short}, ${country(target.country).flag}${country(target.country).short} 봉쇄 배신`, 'bad');
      return okResult(`배신 봉쇄! ${target.name}의 항로를 끊었습니다.`);
    }
    case 'tariff': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.tariffBy && rel.tariffBy !== actor.id) return fail('상대가 나에게 관세를 매긴 상태입니다. 보복은 무료 관세 권한으로만 가능합니다.');
      if (isAllied(next, actor.id, target.id)) return fail('동맹국에는 관세를 매길 수 없습니다. 배신을 써야 합니다.');
      if (rel.tariff >= RULES.tariff.max) return fail('관세가 이미 최대입니다.');
      const free = actor.retaliateRound === next.round && rel.tariffBy !== actor.id;
      const apNeeded = free ? 0 : RULES.apCost.tariff;
      if (actor.ap < apNeeded) return fail('행동력이 부족합니다.');
      const power = actor.country === 'US' ? 1.5 : 1;
      let gainMoney = RULES.tariff.myMoney * power;
      if (next.tradeRegime === 'protect') gainMoney *= 1 + RULES.summit.protectTariffBonus;
      rel.tariff += 1;
      rel.tariffBy = actor.id;
      actor.res.money += Math.round(gainMoney);
      if (!free) {
        actor.trust = clamp(actor.trust + RULES.tariff.trust);
        target.trust = clamp(target.trust + RULES.tariff.trust / 2);
        rel.trust = clamp(rel.trust - 10);
        next.stability = clampStability(next.stability + RULES.stability.tariff);
      } else {
        actor.retaliateRound = 0;
      }
      actor.stats.tariffs += 1;
      actor.ap -= apNeeded;
      log(
        next,
        'tariff',
        `${actor.name} → ${target.name} 관세 ${rel.tariff}단계${free ? ' (무료 보복 관세)' : ''}`,
      );
      news(next, `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 관세 ${rel.tariff}단계`, 'warn');
      return okResult(`${target.name}에 관세 ${rel.tariff}단계${free ? ' (무료 보복)' : ''}`);
    }
    case 'blockade': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (actor.blockadeCount >= RULES.blockade.maxPerGame) return fail('해상 봉쇄는 게임당 2회까지입니다.');
      if (actor.ap < RULES.apCost.blockade) return fail('행동력이 부족합니다(2AP 필요).');
      if (!canPay(actor, RULES.blockade)) return fail('자금·기술이 부족합니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.blockedUntil >= next.round) return fail('이미 봉쇄 중입니다.');
      if (target.blockadeImmuneUntil >= next.round) return fail('상대는 재봉쇄 면역 상태입니다.');
      if (isAllied(next, actor.id, target.id)) return fail('동맹국을 봉쇄할 수 없습니다. 배신을 써야 합니다.');
      const defender = next.players.find(
        (p) => p.id !== target.id && p.id !== actor.id && isAllied(next, p.id, target.id),
      );
      pay(actor, RULES.blockade);
      rel.blockedUntil = defender ? next.round : next.round + RULES.blockade.rounds - 1;
      rel.blockadeBy = actor.id;
      target.blockadeImmuneUntil = next.round + 2;
      actor.stats.blockades += 1;
      actor.blockadeCount += 1;
      actor.trust = clamp(actor.trust + RULES.blockade.trust);
      rel.trust = clamp(rel.trust - 15);
      actor.ap -= RULES.apCost.blockade;
      next.stability = clampStability(next.stability + RULES.stability.blockade);
      if (defender) {
        log(next, 'blockade', `${actor.name} 해상 봉쇄 — ${target.name} 동맹의 공동 방어로 피해 절반`);
        news(next, `${country(defender.country).flag}${country(defender.country).short}, ${country(target.country).flag}${country(target.country).short} 봉쇄를 공동 방어`, 'warn');
        return okResult(`${target.name} 동맹의 공동 방어로 봉쇄 효과가 절반이 되었습니다.`);
      }
      log(next, 'blockade', `${actor.name} 🚢 ${target.name} 해상 봉쇄 — 항로 차단`);
      news(next, `${country(actor.country).flag}${country(actor.country).short} 🚢 ${country(target.country).flag}${country(target.country).short} 해상 봉쇄`, 'warn');
      return okResult(`${target.name}의 항로를 봉쇄했습니다.`);
    }
    case 'aid': {
      if (actor.done) return fail('이번 라운드 행동을 마쳤습니다.');
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const give = action.give;
      if (Object.values(give).every((v) => !v)) return fail('나눠 줄 자원을 정해 주세요.');
      if (actor.ap < RULES.apCost.aid) return fail('행동력이 부족합니다.');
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
      return { ok: true, state: next, message: action.choice === 'free' ? '자유무역에 투표했습니다.' : '보호무역에 투표했습니다.' };
    }
    case 'emergencyVote': {
      if (!next.emergency || next.emergency.resolved !== null) return fail('긴급 정상회담 표결 중이 아닙니다.');
      next.emergency.votes[actor.id] = action.approve;
      const humans = next.players.filter((p) => !p.isAI);
      if (humans.every((p) => typeof next.emergency?.votes[p.id] === 'boolean')) next = resolveEmergency(next);
      return { ok: true, state: next, message: action.approve ? '찬성했습니다.' : '반대했습니다.' };
    }
    case 'accept':
    case 'reject': {
      const idx = next.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail('제안을 찾을 수 없습니다.');
      const proposal = next.proposals[idx];
      if (proposal.toId !== actor.id) return fail('내게 온 제안이 아닙니다.');
      next.proposals.splice(idx, 1);
      if (action.type === 'accept') {
        return resolveProposal(next, proposal);
      }
      // 거절 — AI가 낸 참여비(AP)가 있으면 돌려준다
      if (proposal.feePaid) {
        const origin = playerOf(next, proposal.originId);
        origin.ap = Math.min(RULES.apPerTurn, origin.ap + RULES.apCost.tradeFinalize);
      }
      log(next, 'info', `${actor.name}이(가) ${proposal.fromId}의 제안을 거절했습니다.`);
      return okResult('거절했습니다.');
    }
    case 'endTurn': {
      actor.ap = 0;
      actor.done = true;
      log(next, 'info', `${actor.name} 행동을 마쳤습니다.`);
      const humans = next.players.filter((p) => !p.isAI);
      const nextHuman = humans.find((p) => !p.done);
      if (nextHuman) {
        // 온라인: 다음 사람 차례로 넘긴다(동시 쓰기 충돌 방지)
        next.activeId = nextHuman.id;
        return { ok: true, state: next, message: `${nextHuman.name} 차례` };
      }
      next = runAITurns(next);
      next = settleRound(next);
      return { ok: true, state: next, message: '' };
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

function resolveProposal(state: GameState, proposal: Proposal): ActionResult {
  let next = state;
  const from = playerOf(next, proposal.fromId);
  const to = playerOf(next, proposal.toId);
  if (proposal.kind === 'trade') {
    if (!canPay(from, proposal.give) || !canPay(to, proposal.want)) {
      return { ok: false, state, message: '자원이 부족해 제안이 성사되지 않았습니다.' };
    }
    if (!proposal.feePaid) {
      const origin = playerOf(next, proposal.originId);
      if (origin.ap < RULES.apCost.tradeFinalize) {
        return { ok: false, state, message: '제안국의 행동력이 부족해 성사되지 않았습니다.' };
      }
      origin.ap -= RULES.apCost.tradeFinalize;
    }
    finalizeTrade(next, from, to, proposal.give, proposal.want);
    news(next, `${country(from.country).flag}${country(from.country).short} ↔ ${country(to.country).flag}${country(to.country).short} 무역 성사`, 'good');
    return { ok: true, state: checkEmergency(next), message: `${to.name}와(과) 무역 성사!` };
  }
  if (from.allyId && from.allyId !== to.id) {
    return { ok: false, state, message: `${from.name}은(는) 이미 다른 동맹이 있습니다.` };
  }
  if (to.allyId && to.allyId !== from.id) {
    return { ok: false, state, message: `${to.name}은(는) 이미 다른 동맹이 있습니다.` };
  }
  const rel = (next.relations[relKey(from.id, to.id)] ??= emptyRelation());
  rel.allianceUntil = next.round + RULES.allianceRounds - 1;
  rel.tariff = 0;
  rel.tariffBy = undefined;
  rel.trust = clamp(rel.trust + 10);
  from.allyId = to.id;
  to.allyId = from.id;
  from.trust = clamp(from.trust + 4);
  to.trust = clamp(to.trust + 4);
  from.stats.alliances += 1;
  next.stability = clampStability(next.stability + RULES.stability.alliance);
  log(next, 'alliance', `${from.name} 🤝 ${to.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
  news(next, `${country(from.country).flag}${country(from.country).short} 🤝 ${country(to.country).flag}${country(to.country).short} 동맹`, 'good');
  return { ok: true, state: checkEmergency(next), message: `${to.name}와(과) 동맹을 맺었습니다.` };
}

function finalizeTrade(state: GameState, from: Player, to: Player, give: Partial<Resources>, want: Partial<Resources>) {
  pay(from, give);
  gain(from, want);
  pay(to, want);
  gain(to, give);
  const rel = (state.relations[relKey(from.id, to.id)] ??= emptyRelation());
  rel.trade = true;
  if (rel.lastBonusRound !== state.round) {
    const bonus = RULES.tradeBonus + (from.country === 'DE' || to.country === 'DE' ? 1 : 0);
    from.res.money += bonus;
    to.res.money += bonus;
    rel.trust = clamp(rel.trust + 6);
    from.trust = clamp(from.trust + 3);
    to.trust = clamp(to.trust + 3);
    rel.lastBonusRound = state.round;
    state.stability = clampStability(state.stability + RULES.stability.trade);
  }
  from.stats.trades += 1;
  log(state, 'trade', `${from.name} ↔ ${to.name} 무역 성사 (항로 개설, 신뢰 +6)`);
}

/* ───────────── AI ───────────── */

function resValue(state: GameState, p: Player, r: Partial<Resources>): number {
  const need = needOf(p);
  let total = 0;
  for (const k of RES_KEYS) {
    const qty = r[k] ?? 0;
    if (!qty) continue;
    let mult = 1;
    if (k === 'food' || k === 'energy' || k === 'tech') {
      const deficit = p.res[k] < need[k] + 1;
      if (deficit) mult *= 1.7;
    }
    if (state.contract?.resource === k) mult *= 1.35;
    if (p.res[k] > need[k] * 3) mult *= 0.75;
    total += qty * (state.prices[k] ?? 1) * mult;
  }
  return total;
}

export interface TradeVerdict {
  verdict: 'accept' | 'reject' | 'counter';
  give?: Partial<Resources>;
  want?: Partial<Resources>;
  note?: string;
}

/** AI의 무역 평가 — 단순 거절 대신 조건을 붙인 역제안을 돌려준다 */
export function aiTradeVerdict(
  state: GameState,
  ai: Player,
  proposer: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): TradeVerdict {
  if (!canPay(ai, want)) {
    return { verdict: 'counter', give, want: shrinkToAffordable(ai, want) ?? {}, note: '지금은 그만큼 없어. 조금 줄여줄래?' };
  }
  const inValue = resValue(state, ai, give);
  const outValue = resValue(state, ai, want);
  if (outValue <= 0) return { verdict: 'reject' };
  const rel = relationOf(state, ai.id, proposer.id);
  const thresholdTable: Record<Strategy, number> = {
    trade: 0.85,
    contract: 0.9,
    grow: 0.95,
    balance: 1,
    attack: 1.08,
    self: 1.25,
  };
  let threshold = thresholdTable[ai.strategy];
  if (rel.trust < 30) threshold *= 1.15;
  const leaderId = starRank(state)[0]?.id;
  if (ai.strategy === 'attack' && proposer.id === leaderId) threshold *= 0.92;

  const ratio = inValue / outValue;
  if (ratio >= threshold) return { verdict: 'accept' };

  // 살짝 모자라면 조건을 붙여 역제안
  if (ratio >= threshold * 0.6) {
    const wantMore = RES_KEYS.filter((k) => (give[k] ?? 0) > 0).sort(
      (a, b) => needGap(state, ai, b) - needGap(state, ai, a),
    )[0];
    const extraResource = wantMore && needGap(state, ai, wantMore) > 0 ? wantMore : RES_KEYS.sort(
      (a, b) => needGap(state, ai, b) - needGap(state, ai, a),
    )[0];
    const extra: Partial<Resources> = { ...(give ?? {}), [extraResource]: (give?.[extraResource] ?? 0) + 1 };
    const note = `${RES_NAME[extraResource]} ${((give?.[extraResource] ?? 0) + 1)}개면 수락할게`;
    return { verdict: 'counter', give: extra, want, note };
  }
  return { verdict: 'reject' };
}

function shrinkToAffordable(ai: Player, want: Partial<Resources>): Partial<Resources> | null {
  const out: Partial<Resources> = {};
  let any = false;
  for (const k of RES_KEYS) {
    const q = want[k] ?? 0;
    if (!q) continue;
    const can = Math.min(q, ai.res[k]);
    if (can > 0) {
      out[k] = can;
      any = true;
    }
  }
  return any ? out : null;
}

function needGap(state: GameState, p: Player, k: ResourceKey): number {
  const need = needOf(p);
  let gap = (need[k] ?? 0) - p.res[k];
  if (state.contract?.resource === k) gap += 2;
  if (k === 'money') gap = 4 - p.res.money;
  return gap;
}

function aiAcceptsAlliance(state: GameState, from: Player, to: Player): boolean {
  if (to.allyId) return false;
  const leader = starRank(state)[0];
  if (leader?.id === from.id && to.strategy === 'attack') return false;
  const rel = relationOf(state, from.id, to.id);
  const minTrust = to.strategy === 'balance' ? 40 : 48;
  return rel.trust >= minTrust && !rel.tariff;
}

function isBlockedFor(state: GameState, a: string, b: string): boolean {
  return relationOf(state, a, b).blockedUntil >= state.round;
}

/** AI 한 명의 턴 — 3AP를 전략에 맞게 쓴다 */
export function aiTurn(state: GameState, aiId: string): GameState {
  let next = state;
  let guard = 0;
  while (guard < 8) {
    guard += 1;
    next = { ...next, activeId: aiId };
    const ai = playerOf(next, aiId); // 매번 새로 읽는다(이전 클론 참조 버그 방지)
    if (ai.ap <= 0 || ai.done || next.phase !== 'action') break;
    const action = bestAIAction(next, ai);
    if (!action) {
      const r = applyAction(next, { type: 'pass' });
      next = r.ok ? r.state : next;
      break;
    }
    const r = applyAction(next, action);
    if (!r.ok) {
      const p = applyAction(next, { type: 'pass' });
      next = p.ok ? p.state : next;
      break;
    }
    next = r.state;
  }
  const self = playerOf(next, aiId);
  self.ap = 0;
  self.done = true;
  return next;
}

function bestAIAction(state: GameState, ai: Player): Action | null {
  const s = ai.strategy;
  const need = needOf(ai);
  const others = state.players.filter((p) => p.id !== ai.id);
  const leader = starRank(state)[0];
  const c = state.contract;
  const contractKey = c?.resource;
  const short = NEED_KEYS.filter((k) => ai.res[k] < need[k]);
  const surplusOf = (p: Player, k: ResourceKey) => p.res[k] - (needOf(p)[k] ?? 0);
  const keepForContract = (k: ResourceKey) => (k === contractKey ? 2 : 0);

  /* A. 이번 라운드 유지비가 급하다 → 사 오거나 바꿔 온다 */
  if (short.length && ai.ap >= 1) {
    const wantKey = [...short].sort((a, b) => ai.res[a] - need[a] - (ai.res[b] - need[b]))[0];
    const qty = Math.min(3, need[wantKey] - ai.res[wantKey]);
    const buyCost = Math.round(marketBuyPrice(state, wantKey) * qty);

    // A1. 이웃과 직접 교환 — 시장보다 이득이고, 상대도 이득이면 성사
    if (s !== 'self') {
      const giveKey = RES_KEYS.filter(
        (k) => k !== 'money' && k !== wantKey && surplusOf(ai, k) >= qty + keepForContract(k),
      ).sort((a, b) => surplusOf(ai, b) - surplusOf(ai, a))[0];
      if (giveKey) {
        const partner = [...others]
          .filter((p) => p.id !== ai.id && !isBlockedFor(state, ai.id, p.id) && surplusOf(p, wantKey) >= qty)
          .sort((a, b) => surplusOf(b, wantKey) - surplusOf(a, wantKey))[0];
        if (partner) {
          return { type: 'trade', target: partner.id, give: { [giveKey]: qty }, want: { [wantKey]: qty } };
        }
      }
    }

    // A2. 잉여를 팔아 자금을 만든다
    if (ai.res.money < buyCost + 1) {
      const sellKey = RES_KEYS.filter(
        (k) => k !== 'money' && k !== wantKey && surplusOf(ai, k) >= 1 + keepForContract(k),
      ).sort((a, b) => surplusOf(ai, b) - surplusOf(ai, a))[0];
      if (sellKey) {
        const price = Math.max(0.5, marketSellPrice(state, sellKey));
        const sellQty = Math.max(
          1,
          Math.min(surplusOf(ai, sellKey) - keepForContract(sellKey), Math.ceil((buyCost + 1 - ai.res.money) / price)),
        );
        return { type: 'market', resource: sellKey, qty: sellQty, side: 'sell' };
      }
    }

    // A3. 시장 매수
    if (ai.res.money >= buyCost) {
      return { type: 'market', resource: wantKey, qty, side: 'buy' };
    }
  }

  /* B. 국제 특별 계약 — 자원을 모으고 입찰 */
  if (c) {
    const myBid = c.bids[ai.id] ?? 0;
    const top = Math.max(0, ...Object.values(c.bids));
    const stock = ai.res[c.resource];
    const keep = c.resource === 'food' ? need.food + 1 : c.resource === 'energy' ? need.energy : 0;
    const maxBid = Math.max(0, stock - keep);
    const appetite: Record<Strategy, number> = { self: 0, grow: 1, trade: 1, balance: 2, attack: 2, contract: 3 };
    // 계약 자원을 시장에서 사서라도 경쟁한다 (자금이 넉넉할 때)
    if (s !== 'self' && ai.ap >= 1) {
      const stockBid = stock + myBid;
      const wantStock = Math.max(2, top + 1 + (s === 'contract' ? 1 : 0));
      if (stockBid < wantStock) {
        const qtyBuy = Math.min(3, wantStock - stockBid);
        const price = Math.round(marketBuyPrice(state, c.resource) * qtyBuy);
        if (ai.res.money - price >= 6) {
          return { type: 'market', resource: c.resource, qty: qtyBuy, side: 'buy' };
        }
      }
    }
    let target = Math.min(maxBid, top + appetite[s]);
    if (s === 'self') target = Math.min(maxBid, myBid);
    if (target > myBid && (myBid > 0 || ai.ap >= 1)) {
      return { type: 'bid', qty: target };
    }

    // 계약 자원이 바닥이고 내줄 잉여가 있으면 계약용 교환 (전략형만)
    if (s !== 'self' && stock < 2 && ai.ap >= 1) {
      const giveKey = RES_KEYS.filter((k) => surplusOf(ai, k) >= 3).sort((a, b) => surplusOf(ai, b) - surplusOf(ai, a))[0];
      if (giveKey) {
        const partner = [...others]
          .filter((p) => !isBlockedFor(state, ai.id, p.id) && p.res[c.resource] - needOf(p)[c.resource] >= 2)
          .sort((a, b) => b.res[c.resource] - a.res[c.resource])[0];
        if (partner && state.proposals.length < 3) {
          return { type: 'trade', target: partner.id, give: { [giveKey]: 2 }, want: { [c.resource]: 2 } };
        }
      }
    }
  }

  /* C. 성장 투자 — 유지비 구매 여유는 남겨 둔다 */
  if (ai.ap >= 1) {
    const indCost = industryCost(ai, state);
    const rCost = researchCost(ai, state);
    const reserve = s === 'grow' ? 2 : s === 'self' ? 3 : 5;
    const wantIndustry =
      ai.industry < RULES.industry.max && canPay(ai, indCost) && ai.res.money - indCost.money >= reserve;
    if (wantIndustry) return { type: 'industry' };
    const wantResearch =
      ai.research < RULES.research.max && canPay(ai, rCost) && ai.res.money - rCost.money >= reserve;
    if (wantResearch && (s !== 'attack' || ai.res.money >= 10)) return { type: 'research' };
  }

  /* D. 1위 견제 — 관세·봉쇄·배신 */
  if (leader && leader.id !== ai.id && ai.ap >= 1) {
    const rel = relationOf(state, ai.id, leader.id);
    if (s === 'attack') {
      if (ai.allyId === leader.id && !ai.betrayalUsed && state.round >= 3) {
        return { type: 'betray', target: leader.id, mode: 'tariff' };
      }
      if (!isAllied(state, ai.id, leader.id) && rel.tariffBy !== ai.id && rel.tariff < RULES.tariff.max) {
        return { type: 'tariff', target: leader.id };
      }
      if (
        !isAllied(state, ai.id, leader.id) &&
        rel.blockedUntil < state.round &&
        ai.blockadeCount < RULES.blockade.maxPerGame &&
        ai.ap >= RULES.apCost.blockade &&
        canPay(ai, RULES.blockade) &&
        state.round >= 4
      ) {
        return { type: 'blockade', target: leader.id };
      }
    }
    if (
      s === 'balance' &&
      rel.tariffBy !== ai.id &&
      rel.tariff < RULES.tariff.max &&
      !isAllied(state, ai.id, leader.id) &&
      ai.ap >= 1 &&
      state.round >= 6 &&
      ai.trust > 60
    ) {
      return { type: 'tariff', target: leader.id };
    }
  }

  /* E. 동맹 — 한 나라만, 관계가 좋을 때 */
  if (!ai.allyId && ai.ap >= 2) {
    const friend = others
      .filter((o) => !o.allyId && !isAllied(state, ai.id, o.id) && relationOf(state, ai.id, o.id).trust >= 55)
      .sort((a, b) => relationOf(state, ai.id, b.id).trust - relationOf(state, ai.id, a.id).trust)[0];
    if (friend && (s === 'balance' || s === 'trade')) {
      return { type: 'alliance', target: friend.id };
    }
  }

  /* F. 무역형은 항로를 넓히고, 자금이 마르면 잉여를 판다 */
  if (ai.ap >= 1 && (s === 'trade' || s === 'balance')) {
    const giveKey = RES_KEYS.filter((k) => surplusOf(ai, k) >= 2).sort((a, b) => surplusOf(ai, b) - surplusOf(ai, a))[0];
    const partner = [...others]
      .filter((p) => !isBlockedFor(state, ai.id, p.id) && !relationOf(state, ai.id, p.id).trade)
      .sort((a, b) => relationOf(state, ai.id, a.id).trust - relationOf(state, ai.id, b.id).trust)[0];
    if (giveKey && partner) {
      const wantKey = RES_KEYS.filter((k) => k !== giveKey && k !== 'money').sort(
        (a, b) => surplusOf(partner, b) - surplusOf(partner, a),
      )[0];
      if (wantKey && partner.res[wantKey] > 0) {
        return { type: 'trade', target: partner.id, give: { [giveKey]: 1 }, want: { [wantKey]: 1 } };
      }
    }
  }
  if (ai.ap >= 1 && ai.res.money <= 3) {
    const sellKey = RES_KEYS.filter((k) => k !== 'money' && surplusOf(ai, k) >= 2 + keepForContract(k)).sort(
      (a, b) => surplusOf(ai, b) - surplusOf(ai, a),
    )[0];
    if (sellKey) return { type: 'market', resource: sellKey, qty: 1, side: 'sell' };
  }
  return null;
}

export function runAITurns(state: GameState): GameState {
  let next = state;
  for (const id of state.players.filter((p) => p.isAI).map((p) => p.id)) {
    const p = playerOf(next, id);
    if (p.ap > 0 && !p.done) next = aiTurn(next, id);
    const q = playerOf(next, id);
    q.done = true;
    q.ap = 0;
  }
  return next;
}

/* ───────────── 라운드 정산 ───────────── */

export function settleRound(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  const before = Object.fromEntries(next.players.map((p) => [p.id, p.stars])) as Record<string, number>;
  const c = next.contract;
  const lines: string[] = [];

  // 1) 국제 특별 계약 수주
  let winnerId: string | null = null;
  if (c) {
    const bids = Object.entries(c.bids).filter(([, q]) => q > 0);
    if (bids.length) {
      bids.sort((a, b) => b[1] - a[1] || rankOf(next, b[0]) - rankOf(next, a[0]));
      winnerId = bids[0][0];
    }
    for (const p of next.players) {
      const locked = p.locked[c.resource] ?? 0;
      if (p.id === winnerId) {
        // 잠근 자원은 이미 보유에서 빠져 있다 → 그대로 소모
        addStars(p, 'contract', c.reward, `${c.title} 수주`, next);
        p.stats.contracts += 1;
        lines.push(`${country(p.country).flag}${country(p.country).short} ${c.title} 수주 ⭐+${c.reward}`);
        news(
          next,
          `${country(p.country).flag} ${country(p.country).short}, ${c.title} 수주 ⭐+${c.reward}`,
          'good',
        );
      } else if (locked > 0) {
        p.res[c.resource] += locked;
      }
      p.locked = zeroRes();
    }
    if (!winnerId) {
      lines.push(`${c.title} — 입찰한 나라가 없어 유찰`);
      news(next, `${c.title} 유찰`, 'plain');
    }
  }

  // 2) 국민 유지비 정산 (라운드 종료)
  const upkeep: Record<string, boolean> = {};
  const upkeepNeed: Record<string, Resources> = {};
  for (const p of next.players) {
    const need = needOf(p);
    upkeepNeed[p.id] = need;
    const ok = NEED_KEYS.every((k) => p.res[k] >= need[k]);
    upkeep[p.id] = ok;
    for (const k of NEED_KEYS) p.res[k] = Math.max(0, p.res[k] - need[k]);
    p.lastUpkeepOk = ok;
    addStars(
      p,
      'upkeep',
      ok ? RULES.stars.upkeepOk : RULES.stars.upkeepFail,
      ok ? '국민 유지비 충족' : '국민 유지비 부족',
      next,
    );
  }
  for (const p of next.players) {
    if (!upkeep[p.id]) lines.push(`${country(p.country).flag}${country(p.country).short} 유지비 부족 ⭐-1`);
  }

  const starDelta: Record<string, number> = {};
  for (const p of next.players) starDelta[p.id] = p.stars - (before[p.id] ?? 0);

  next.roundReport = {
    round: next.round,
    upkeep,
    upkeepNeed,
    contractWinnerId: winnerId,
    contractTitle: c?.title ?? '',
    contractIcon: c?.icon ?? '',
    contractReward: c?.reward ?? 0,
    starDelta,
    lines,
  };

  log(next, 'result', `R${next.round} 정산 — ${lines.join(' / ') || '특이사항 없음'}`);

  if (next.stability <= 0) {
    next.phase = 'finished';
    next.collapsed = true;
    next.winnerId = null;
    log(next, 'result', '세계 경제 붕괴 — 모든 나라가 함께 패배했습니다.');
    return next;
  }
  if (next.round >= next.maxRounds) return finishGame(next);
  return startRound(next, next.round + 1);
}

export function finishGame(state: GameState): GameState {
  const next = structuredClone(state);
  applyGoals(next);
  const ranking = starRank(next);
  next.phase = 'finished';
  next.winnerId = ranking[0]?.id ?? null;
  log(next, 'result', `최종 우승: ${ranking[0]?.name} (⭐${ranking[0]?.stars})`);
  return next;
}

/** 종료 시 비밀 목표 평가 → ⭐+5 */
function applyGoals(state: GameState) {
  state.goalResults = {};
  const provisional = starRank(state);
  const pending: Player[] = [];
  for (const p of state.players) {
    if (!p.goal) {
      state.goalResults[p.id] = false;
      continue;
    }
    const def = GOALS.find((g) => g.id === p.goal);
    if (!def) {
      state.goalResults[p.id] = false;
      continue;
    }
    if (def.id === 'top2') {
      pending.push(p);
      continue;
    }
    const done = def.done(p, state, provisional);
    state.goalResults[p.id] = done;
    if (done) addStars(p, 'goal', def.bonus, `비밀 목표: ${def.label}`, state);
  }
  for (const p of pending) {
    const def = GOALS.find((g) => g.id === p.goal);
    if (!def) continue;
    const done = def.done(p, state, provisional);
    state.goalResults[p.id] = done;
    if (done) addStars(p, 'goal', def.bonus, `비밀 목표: ${def.label}`, state);
  }
}

/* ───────────── 정상회담 · 긴급 회담 ───────────── */

function checkEmergency(state: GameState): GameState {
  if (state.stability <= 0 && state.phase !== 'finished') {
    state.phase = 'finished';
    state.collapsed = true;
    state.winnerId = null;
    log(state, 'result', '세계 경제 붕괴 — 모든 나라가 함께 패배했습니다.');
    return state;
  }
  if (
    state.stability <= RULES.stability.emergencyAt &&
    !state.emergencyUsed &&
    state.phase === 'action'
  ) {
    state.emergencyUsed = true;
    state.phase = 'emergency';
    state.emergency = { votes: {}, resolved: null };
    log(state, 'event', '🚨 세계 안정도 위기 — 긴급 정상회담이 소집되었습니다.');
    news(state, '🚨 세계 안정도 위기 — 긴급 정상회담', 'warn');
  }
  return state;
}

export function resolveEmergency(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  if (!next.emergency || next.emergency.resolved !== null) return next;
  for (const p of next.players) {
    if (!p.isAI || typeof next.emergency.votes[p.id] === 'boolean') continue;
    next.emergency.votes[p.id] = p.strategy !== 'attack' || next.stability < 8;
  }
  const approve = Object.values(next.emergency.votes).filter(Boolean).length;
  const passed = approve >= RULES.stability.emergencyApprove;
  next.emergency.resolved = passed;
  if (passed) {
    for (const rel of Object.values(next.relations)) {
      rel.tariff = 0;
      rel.tariffBy = undefined;
      rel.blockedUntil = 0;
    }
    for (const p of next.players) p.res.money = Math.max(0, p.res.money - RULES.stability.emergencyShare);
    next.stability = clampStability(next.stability + RULES.stability.emergencyRestore);
    log(next, 'event', `긴급 정상회담 통과 (찬성 ${approve}) — 모든 관세·봉쇄 해제, 안정도 ${next.stability}`);
    news(next, `긴급 정상회담 통과 — 안정도 ${next.stability}`, 'good');
  } else {
    log(next, 'event', `긴급 정상회담 부결 (찬성 ${approve}) — 관세·봉쇄가 유지됩니다.`);
    news(next, '긴급 정상회담 부결', 'bad');
  }
  next.phase = next.emergency.resolved && next.stability <= 0 ? 'finished' : 'action';
  return next;
}

export function resolveSummit(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  if (!next.summit || next.summit.resolved) return next;
  const votes = { ...next.summit.votes };
  for (const p of next.players) {
    if (!p.isAI || votes[p.id]) continue;
    let v: SummitChoice;
    if (p.strategy === 'attack') v = 'protect';
    else if (p.strategy === 'trade') v = 'free';
    else v = next.stability >= 55 ? 'free' : 'protect';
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
  next.summitDone = true;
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
  news(next, `세계 정상회담 — ${choice === 'free' ? '자유무역' : '보호무역'} 체제`, 'plain');
  return next;
}

/* ───────────── 시뮬레이션 · 도우미 ───────────── */

/** 시뮬레이션·테스트용: 한 라운드를 AI끼리 끝까지 진행 */
export function autoPlayRound(state: GameState): GameState {
  let next = state;
  if (next.phase === 'summit' && next.summit) {
    for (const p of next.players) {
      next = { ...next, activeId: p.id };
      const r = applyAction(next, { type: 'summitVote', choice: p.strategy === 'attack' ? 'protect' : 'free' });
      if (r.ok) next = r.state;
      if (next.phase !== 'summit') break;
    }
    if (next.phase === 'summit') next = resolveSummit(next);
  }
  if (next.phase === 'emergency' && next.emergency) {
    next = resolveEmergency(next);
  }
  for (const id of next.players.map((p) => p.id)) {
    next = { ...next, activeId: id };
    const p = playerOf(next, id);
    if (p.ap > 0) next = aiTurn(next, id);
  }
  return settleRound(next);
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
  if (me.done) return '이번 라운드 행동을 마쳤어요. "턴 종료"를 누르면 정산됩니다.';
  const short = upkeepLines(state, me).filter((l) => l.short > 0);
  if (short.length) {
    const s = short[0];
    return `${RES_NAME[s.key]}이(가) ${s.short}개 모자라요. 이대로면 ⭐-1 — 무역으로 사 오거나 계약 입찰을 줄이세요.`;
  }
  const lead = contractLeader(state);
  if (state.contract && lead?.id !== me.id && me.ap > 0) {
    return `${state.contract.icon} ${state.contract.title} 1위는 ${lead ? country(playerOf(state, lead.id).country).short : '없음'}. ${RES_NAME[state.contract.resource]}을 더 넣으면 ⭐+${state.contract.reward}를 가져올 수 있어요.`;
  }
  if (me.ap >= 1 && me.industry < 3) return '산업 투자는 1회당 ⭐+2예요. 유지비가 늘어나는 만큼 생산도 커집니다.';
  if (me.ap >= 1) return '계약 입찰 수정은 0AP예요. 상대 입찰을 보고 수량을 올려 보세요.';
  return '턴을 종료하면 유지비와 계약이 정산됩니다.';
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
  parts.push(diff >= 0 ? `시세로는 +${diff.toFixed(1)} 이득` : `시세로는 ${diff.toFixed(1)} 손해`);
  if (need.length) parts.push(`${need.join('·')} 부족 — 지금은 이득`);
  const c = state.contract;
  if (c && (want[c.resource] ?? 0) > 0) parts.push(`${c.icon} ${c.title} 입찰 재료`);
  return parts.join(' · ');
}

export function isAllianceShield(state: GameState, targetId: string, attackerId: string): boolean {
  return state.players.some(
    (p) => p.id !== targetId && p.id !== attackerId && isAllied(state, p.id, targetId),
  );
}
