import type {
  Action,
  ActionResult,
  ContractState,
  CountryId,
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
import { GOALS, goalDef, type GoalId } from '../data/goals';
import { RULES, RES_ORDER, contractReward } from '../data/rules';
import { mulberry32, shuffle } from './rng';

export const RES_KEYS: ResourceKey[] = RES_ORDER;
export const RES_ICON: Record<ResourceKey, string> = { money: '💰', food: '🌾', energy: '⚡', tech: '🔬' };
export const RES_NAME: Record<ResourceKey, string> = { money: '자금', food: '식량', energy: '에너지', tech: '기술' };

export function zeroRes(): Resources {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

export function relKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function emptyRelation(): Relation {
  return { score: 0, allianceUntil: 0 };
}

export function relationOf(state: GameState, a: string, b: string): Relation {
  return state.relations[relKey(a, b)] ?? emptyRelation();
}

/** 우호 😊 / 보통 😐 / 적대 😠 */
export function relationship(state: GameState, a: string, b: string): 'friendly' | 'neutral' | 'hostile' {
  const s = relationOf(state, a, b).score;
  if (s >= 2) return 'friendly';
  if (s <= -2) return 'hostile';
  return 'neutral';
}

export const REL_ICON = { friendly: '😊', neutral: '😐', hostile: '😠' } as const;

export function isAllied(state: GameState, a: string, b: string): boolean {
  const p = playerOf(state, a);
  return p.allyId === b && p.allyUntil >= state.round;
}

export function playerOf(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`없는 플레이어: ${id}`);
  return p;
}

export function myPlayer(state: GameState): Player {
  return playerOf(state, state.myId);
}

/* ───────────── 유지비 · 순위 ───────────── */

export function foodNeed(): number {
  return RULES.upkeep.food;
}

export function foodGap(state: GameState, p: Player): number {
  void state;
  return Math.max(0, RULES.upkeep.food - p.res.food);
}

export function upkeepLine(p: Player): { need: number; have: number; short: number } {
  const need = RULES.upkeep.food;
  return { need, have: p.res.food, short: Math.max(0, need - p.res.food) };
}

export function totalRes(r: Resources): number {
  return r.money + r.food + r.energy + r.tech;
}

export function starRank(state: GameState): Player[] {
  return [...state.players].sort(
    (a, b) =>
      b.stars - a.stars ||
      b.dev - a.dev ||
      b.stats.contracts - a.stats.contracts ||
      totalRes(b.res) - totalRes(a.res),
  );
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

/** 계약 최다 입찰 1개국 — 동률이면 별 낮은 나라, 그다음 순환 우선순위 */
export function contractLeader(state: GameState): { id: string; qty: number } | null {
  const c = state.contract;
  if (!c) return null;
  const rotation = new Map<string, number>();
  state.turnOrder.forEach((id, i) => {
    if (!rotation.has(id)) rotation.set(id, i);
  });
  const entries = Object.entries(c.bids).filter(([, q]) => q >= c.minBid);
  entries.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    const starsDiff = playerOf(state, a[0]).stars - playerOf(state, b[0]).stars;
    if (starsDiff !== 0) return starsDiff;
    return (rotation.get(a[0]) ?? 99) - (rotation.get(b[0]) ?? 99);
  });
  return entries.length ? { id: entries[0][0], qty: entries[0][1] } : null;
}

export function contractBidCount(state: GameState): number {
  return Object.values(state.contract?.bids ?? {}).filter((q) => q > 0).length;
}

/* ───────────── 제재 ───────────── */

export function activeSanctionOf(state: GameState, fromId: string, toId: string): boolean {
  const p = playerOf(state, fromId);
  return p.sanctions.some((s) => s.target === toId && s.until >= state.round);
}

/** 나를 제재 중인 나라들 */
export function sanctionedBy(state: GameState, targetId: string): string[] {
  return state.players
    .filter((p) => p.sanctions.some((s) => s.target === targetId && s.until >= state.round))
    .map((p) => p.id);
}

export function tradeBlocked(state: GameState, a: string, b: string): boolean {
  if (isAllied(state, a, b)) return false;
  return activeSanctionOf(state, a, b) || activeSanctionOf(state, b, a);
}

/** 제재국↔대상국 직접 거래 금지 안내 */
export function sanctionBetween(state: GameState, a: string, b: string): boolean {
  return activeSanctionOf(state, a, b) || activeSanctionOf(state, b, a);
}

/* ───────────── 비용 · 가격 ───────────── */

export interface DevCost {
  money: number;
  energy: number;
  tech: number;
}

export function devCost(state: GameState, p: Player): DevCost {
  const level = p.dev + 1;
  const base = RULES.dev.cost[level] ?? RULES.dev.cost[5];
  let money = base.money;
  if (p.country === 'CN') money -= 2;
  if (p.support) money = Math.ceil(money * RULES.support.devCost);
  if (state.event?.devCostRate) money = Math.ceil(money * state.event.devCostRate);
  return { money: Math.max(1, money), energy: base.energy, tech: base.tech };
}

export function marketBuyPrice(state: GameState, p: Player, r: ResourceKey): number {
  if (r === 'money') return 1;
  let price = RULES.market.buy[r as 'food' | 'energy' | 'tech'] + (state.event?.buyMod?.[r] ?? 0);
  if (p.country === 'US') price -= 1;
  const by = sanctionedBy(state, p.id);
  if (by.length) {
    const allied = state.players.some((o) => o.id !== p.id && isAllied(state, p.id, o.id));
    price = price * (allied ? RULES.sanction.allyMarketRate : RULES.sanction.marketRate);
  }
  return Math.max(1, Math.round(price));
}

export function marketSellPrice(state: GameState, p: Player, r: ResourceKey): number {
  if (r === 'money') return 1;
  let price = RULES.market.sell[r as 'food' | 'energy' | 'tech'] + (state.event?.sellMod?.[r] ?? 0);
  if (p.country === 'KR' && r === 'tech') price += 2;
  if (p.country === 'SA' && r === 'energy') price += 1;
  return Math.max(1, Math.round(price));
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

export function sumPartial(r: Partial<Resources>): number {
  return RES_KEYS.reduce((s, k) => s + (r[k] ?? 0), 0);
}

export function resToText(r: Partial<Resources>): string {
  return RES_KEYS.filter((k) => (r[k] ?? 0) > 0)
    .map((k) => `${RES_ICON[k]}${r[k]}`)
    .join(' ');
}

/* ───────────── 생성 ───────────── */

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
  seats?: HumanSeat[];
  myId?: string;
  simulation?: boolean;
  strategies?: Strategy[];
  countries?: CountryId[];
  /** 시뮬레이션에서 사람 자리도 AI처럼 진행 */
  humanGoal?: GoalId;
}

const AI_STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'control'];

export function createPlayer(
  id: string,
  countryId: CountryId,
  name: string,
  isAI: boolean,
  style: Strategy,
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
    style,
    res: start,
    locked: zeroRes(),
    dev: 1,
    pendingBonus: {},
    prodBonus: zeroRes(),
    stars: 0,
    starBreak: { dev: 0, contract: 0, goal: 0, upkeep: 0 },
    stats: { devs: 0, contracts: 0, trades: 0, alliances: 0, sanctions: 0, betrayals: 0 },
    support,
    advisor: support,
    goals: [],
    goal: null,
    allyId: null,
    allyUntil: 0,
    allyTradeFreeRound: 0,
    sanctions: [],
    sanctionUsed: 0,
    retaliationRound: 0,
    retaliationTarget: null,
    turnDebt: 0,
    rejectedOffers: [],
    offersThisTurn: 0,
    marketBought: {},
    foodShort: false,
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
      const p = createPlayer(s.id, s.country, s.name, false, 'economy', !!s.support);
      p.advisor = s.advisor ?? !!s.support;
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
    const me = createPlayer('me', opts.myCountry, opts.myName?.trim() || '나', false, 'economy', !!opts.support);
    me.advisor = opts.advisor === undefined ? !!opts.support : opts.advisor;
    players.push(me);
    aiCountries.forEach((c, i) => {
      players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, AI_STYLES[i % AI_STYLES.length]));
    });
  }

  const rand = mulberry32(seed + 13);
  for (const p of players) {
    p.goals = drawGoals(rand, p.country, 2);
    if (p.isAI) p.goal = pickAIGoal(p);
  }
  if (opts.simulation && opts.humanGoal) {
    players[0].goal = opts.humanGoal;
  }

  const state: GameState = {
    version: 4,
    seed,
    round: 0,
    maxRounds: opts.maxRounds ?? RULES.maxRounds,
    phase: opts.simulation ? 'play' : 'goal',
    players,
    relations: {},
    proposals: [],
    contract: {
      id: '',
      round: 0,
      title: '',
      icon: '',
      resource: 'food',
      minBid: 4,
      reward: 3,
      detail: '',
      bids: {},
    },
    event: EVENT_POOL[0],
    news: [],
    log: [],
    starLog: [],
    roundReport: null,
    turnOrder: [],
    turnIndex: 0,
    activeId: players[0]?.id ?? '',
    turnSerial: 0,
    myId: opts.myId ?? players[0]?.id ?? '',
    winnerIds: [],
    targetStars: RULES.targetStars,
  };
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      state.relations[relKey(players[i].id, players[j].id)] = emptyRelation();
    }
  }
  const started = startRound(state, 1);
  if (!opts.simulation) started.phase = 'goal';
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

/** AI는 자기 자원·성향에 맞는 목표를 고른다 */
function pickAIGoal(p: Player): GoalId {
  const score = (id: GoalId): number => {
    switch (id) {
      case 'economy':
        return p.style === 'economy' ? 5 : 1;
      case 'tradeKing':
        return p.style === 'diplomacy' || p.style === 'economy' ? 4 : 2;
      case 'devKing':
        return p.style === 'grow' ? 5 : 2;
      case 'contractKing':
        return p.style === 'rival' || p.style === 'control' ? 4 : 3;
      case 'allianceKing':
        return p.style === 'diplomacy' ? 5 : 1;
      case 'peacemaker':
        return p.style === 'diplomacy' ? 3 : 1;
      case 'techPower':
        return p.res.tech >= 2 ? 3 : 1;
      case 'energyPower':
        return p.res.energy >= 3 ? 3 : 1;
      default:
        return 1;
    }
  };
  return [...(p.goals as GoalId[])].sort((a, b) => score(b) - score(a))[0];
}

/* ───────────── 기록 ───────────── */

function log(state: GameState, kind: LogEntry['kind'], text: string) {
  state.log.push({ round: state.round, kind, text });
  if (state.log.length > 240) state.log.splice(0, state.log.length - 240);
}

function news(state: GameState, icon: string, text: string, tone: NewsItem['tone'] = 'plain') {
  state.news.push({
    id: `n-${state.round}-${state.news.length}-${Math.random().toString(36).slice(2, 6)}`,
    round: state.round,
    icon,
    text,
    tone,
  });
  if (state.news.length > 60) state.news.splice(0, state.news.length - 60);
}

function addStars(state: GameState, p: Player, source: keyof StarBreak, delta: number, note: string) {
  p.stars += delta;
  p.starBreak[source] += delta;
  state.starLog.push({ round: state.round, playerId: p.id, source, delta, note });
  if (state.starLog.length > 120) state.starLog.splice(0, state.starLog.length - 120);
  if (delta !== 0) {
    log(state, 'star', `${country(p.country).flag} ${country(p.country).short} ⭐${delta > 0 ? '+' : ''}${delta} (${note})`);
  }
}

/* ───────────── 라운드 ───────────── */

export function turnOrderFor(state: GameState, round: number): string[] {
  const n = state.players.length;
  const start = (round - 1) % n;
  const one: string[] = [];
  for (let i = 0; i < n; i += 1) one.push(state.players[(start + i) % n].id);
  return [...one, ...one];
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
    minBid: RULES.contract.minBid[def.resource],
    reward: contractReward(round),
    detail: def.detail,
    bids: {},
  };
}

function pickEvent(seed: number, round: number, previousId: string | null): WorldEvent {
  const rand = mulberry32(seed + round * 7919);
  const positive = EVENT_POOL.filter((e) => e.tone === 'good');
  const pool = EVENT_POOL.filter((e) => e.id !== previousId);
  if (round === 1) {
    const first = positive.filter((e) => e.id !== previousId);
    return first[Math.floor(rand() * first.length)] ?? EVENT_POOL[0];
  }
  return pool[Math.floor(rand() * pool.length)] ?? EVENT_POOL[0];
}

export function startRound(state: GameState, round: number): GameState {
  const next: GameState = structuredClone(state);
  next.round = round;
  next.phase = 'play';
  next.proposals = [];
  next.turnOrder = turnOrderFor(next, round);
  next.turnIndex = -1;
  next.activeId = next.turnOrder[0];

  const event = pickEvent(next.seed, round, next.event?.id ?? null);
  next.event = event;
  next.contract = makeContract(next.seed, round);

  for (const p of next.players) {
    // 지난 라운드 발전 보너스를 이번 라운드부터 적용
    for (const k of RES_KEYS) {
      const add = p.pendingBonus[k] ?? 0;
      if (add) p.prodBonus[k] += add;
    }
    p.pendingBonus = {};

    const def = country(p.country);
    for (const k of RES_KEYS) {
      let amount = def.produce[k] + p.prodBonus[k];
      let ev = event.produce?.[k] ?? 0;
      if (k === 'food' && ev < 0 && event.climateImmune === p.country) ev = 0;
      amount += ev;
      if (p.support && k === 'food') amount += RULES.support.food;
      p.res[k] = Math.max(0, p.res[k] + Math.max(0, amount));
    }

    p.locked = zeroRes();
    p.offersThisTurn = 0;
    p.marketBought = {};
    p.rejectedOffers = p.rejectedOffers.filter((r) => round - r.round <= 1);
    p.foodShort = p.res.food < RULES.upkeep.food;
    if (p.allyUntil && p.allyUntil < round) {
      p.allyId = null;
      p.allyUntil = 0;
    }
    if (p.retaliationRound && p.retaliationRound < round) {
      p.retaliationRound = 0;
      p.retaliationTarget = null;
    }
  }
  for (const rel of Object.values(next.relations)) {
    if (rel.allianceUntil < round) rel.allianceUntil = 0;
  }

  log(next, 'event', `R${round} · ${event.icon} ${event.title} — ${event.detail}`);
  news(next, event.icon, `R${round} ${event.title} — ${event.detail}`, event.tone);

  return advanceTurn(next);
}

export function advanceTurn(state: GameState): GameState {
  const s = state;
  let guard = 0;
  while (guard < 20) {
    guard += 1;
    s.turnIndex += 1;
    if (s.turnIndex >= s.turnOrder.length) {
      return settleRound(s);
    }
    const id = s.turnOrder[s.turnIndex];
    const p = playerOf(s, id);
    p.offersThisTurn = 0;
    if (p.turnDebt > 0) {
      p.turnDebt -= 1;
      log(s, 'info', `${p.name} — 무역 체결 대금으로 이번 차례를 넘깁니다.`);
      news(s, '⏭', `${country(p.country).flag}${country(p.country).short}, 무역 대금으로 차례를 넘김`, 'plain');
      continue;
    }
    s.activeId = id;
    return s;
  }
  return s;
}

export function settleRound(state: GameState): GameState {
  const next = structuredClone(state);
  const c = next.contract;
  const before: Record<string, number> = {};
  for (const p of next.players) before[p.id] = p.stars;
  const lines: string[] = [];

  // 1) 국제 특별 계약
  let winnerId: string | null = null;
  const bidderCount = Object.values(c.bids).filter((q) => q > 0).length;
  const lead = contractLeader(next);
  if (lead) winnerId = lead.id;
  for (const p of next.players) {
    const locked = p.locked[c.resource] ?? 0;
    if (p.id === winnerId) {
      addStars(next, p, 'contract', c.reward, `${c.title} 수주`);
      p.stats.contracts += 1;
      lines.push(`${country(p.country).flag}${country(p.country).short} ${c.title} 수주 ⭐+${c.reward}`);
      news(next, '🏆', `${country(p.country).flag} ${country(p.country).short}, ${c.title} 수주 ⭐+${c.reward}`, 'good');
    } else if (locked > 0) {
      p.res[c.resource] += locked;
    }
    p.locked = zeroRes();
  }
  if (!winnerId) {
    lines.push(`${c.title} — 입찰한 나라가 없어 유찰`);
    news(next, c.icon, `${c.title} 유찰`, 'plain');
  }

  // 2) 국민 유지비 — 식량 3
  const upkeep: Record<string, boolean> = {};
  for (const p of next.players) {
    const short = Math.max(0, RULES.upkeep.food - p.res.food);
    const ok = short === 0;
    upkeep[p.id] = ok;
    p.res.food = Math.max(0, p.res.food - RULES.upkeep.food);
    p.foodShort = !ok;
    if (!ok) {
      const penalty = short >= 2 ? 2 : 1;
      addStars(next, p, 'upkeep', RULES.stars.upkeepFail * penalty, `식량 ${short} 부족`);
      lines.push(`${country(p.country).flag}${country(p.country).short} 식량 ${short} 부족 ⭐−${penalty}`);
      news(next, '⚠️', `${country(p.country).flag} ${country(p.country).short}, 식량 ${short} 부족 ⭐−${penalty}`, 'bad');
    }
  }

  const starDelta: Record<string, number> = {};
  for (const p of next.players) starDelta[p.id] = p.stars - (before[p.id] ?? 0);

  const report: RoundReport = {
    round: next.round,
    contractWinnerId: winnerId,
    contractTitle: c.title,
    contractReward: c.reward,
    bidders: bidderCount,
    upkeep,
    starDelta,
    lines,
  };
  next.roundReport = report;
  log(next, 'result', `R${next.round} 정산 — ${lines.join(' / ') || '특이사항 없음'}`);

  // 3) 조기 종료 / 다음 라운드
  const reached = next.players.filter((p) => p.stars >= next.targetStars);
  if (reached.length) return finishGame(next, 'stars');
  if (next.round >= next.maxRounds) return finishGame(next, 'rounds');
  return startRound(next, next.round + 1);
}

export function finishGame(state: GameState, reason: 'stars' | 'rounds'): GameState {
  const next = structuredClone(state);
  next.goalResults = {};
  for (const p of next.players) {
    const def = goalDef(p.goal);
    const done = def ? def.done(p) : false;
    next.goalResults[p.id] = done;
    if (done && def) addStars(next, p, 'goal', def.bonus, `비밀 목표: ${def.label}`);
  }
  const max = Math.max(...next.players.map((p) => p.stars));
  next.winnerIds = next.players.filter((p) => p.stars === max).map((p) => p.id);
  next.phase = 'finished';
  next.endedReason = reason;
  const names = next.winnerIds.map((id) => `${country(playerOf(next, id).country).flag}${country(playerOf(next, id).country).short} ⭐${playerOf(next, id).stars}`);
  log(next, 'result', `최종 결과: ${names.join(' · ')} (${reason === 'stars' ? '목표 별 달성' : '10라운드 종료'})`);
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

const failResult = (state: GameState, message: string): ActionResult => ({ ok: false, state, message });

export function applyAction(state: GameState, action: Action, actorId?: string): ActionResult {
  const work = structuredClone(state);
  const step = performAction(work, action, actorId ?? state.activeId);
  if (!step.ok) return failResult(state, step.message);
  let next = step.state;
  if (step.major) {
    next = advanceTurn(next);
    next = runAITurns(next);
  }
  next.turnSerial = state.turnSerial + 1;
  return { ok: true, state: next, message: step.message };
}

function performAction(state: GameState, action: Action, actorId: string): Step {
  const s = state;
  const actor = playerOf(s, actorId);

  if (action.type === 'setGoal') {
    if (s.phase !== 'goal') return fail(s, '지금은 목표를 고를 수 없습니다.');
    if (!actor.goals.includes(action.goal)) return fail(s, '고를 수 없는 목표입니다.');
    actor.goal = action.goal;
    log(s, 'goal', `${actor.name} 비밀 목표를 정했습니다.`);
    const humans = s.players.filter((p) => !p.isAI);
    if (humans.every((p) => p.goal)) {
      s.phase = 'play';
      if (playerOf(s, s.activeId).isAI) {
        const after = runAITurns(s);
        return { ok: true, state: after, message: '목표를 정했습니다.', major: false };
      }
    }
    return { ok: true, state: s, message: '목표를 정했습니다.', major: false };
  }

  if (s.phase !== 'play') return fail(s, '지금은 행동할 수 없습니다.');
  if (actor.id !== s.activeId) return fail(s, '다른 나라 차례입니다.');

  switch (action.type) {
    case 'pass': {
      log(s, 'info', `${actor.name} 차례를 넘겼습니다.`);
      news(s, '⏭', `${country(actor.country).flag}${country(actor.country).short} 차례를 넘김`, 'plain');
      return { ok: true, state: s, message: '차례를 넘겼습니다.', major: true };
    }

    case 'dev': {
      if (actor.dev >= RULES.dev.max) return fail(s, '국가 발전이 이미 최대(Lv.5)입니다.');
      const cost = devCost(s, actor);
      if (!canPay(actor, cost)) return fail(s, `발전 비용이 부족합니다 (💰${cost.money} ⚡${cost.energy} 🔬${cost.tech}).`);
      pay(actor, cost);
      actor.dev += 1;
      actor.stats.devs += 1;
      const special = specialtyFor(actor, s);
      const bonusQty = actor.country === 'DE' ? 2 : actor.country === 'ZA' ? (actor.dev === 2 ? 1 : 0) : 1;
      actor.pendingBonus[special] = (actor.pendingBonus[special] ?? 0) + bonusQty;
      if (actor.country === 'DE' && actor.dev === 2) actor.pendingBonus.food = (actor.pendingBonus.food ?? 0) + 1;
      addStars(s, actor, 'dev', RULES.stars.dev, `국가 발전 Lv.${actor.dev}`);
      log(
        s,
        'dev',
        `${actor.name} 국가 발전 → Lv.${actor.dev} ⭐+${RULES.stars.dev} · 다음 라운드부터 ${RES_NAME[special]} 생산 +${actor.country === 'DE' ? 2 : 1}`,
      );
      news(
        s,
        '🏭',
        `${country(actor.country).flag} ${country(actor.country).short}, 발전 Lv.${actor.dev} ⭐+${RULES.stars.dev}`,
        'good',
      );
      return { ok: true, state: s, message: `국가 발전 Lv.${actor.dev} · ⭐+${RULES.stars.dev}`, major: true };
    }

    case 'contractBid': {
      const c = s.contract;
      const qty = Math.max(0, Math.floor(action.qty));
      const cur = c.bids[actor.id] ?? 0;
      if (qty === cur) return fail(s, '입찰 수량이 그대로입니다.');
      if (qty > 0 && qty < c.minBid) return fail(s, `최소 ${c.minBid}개부터 입찰할 수 있습니다.`);
      const delta = qty - cur;
      if (delta > 0 && actor.res[c.resource] < delta) {
        return fail(s, `${RES_NAME[c.resource]}이(가) ${delta - actor.res[c.resource]}개 부족합니다.`);
      }
      if (delta !== 0) {
        actor.res[c.resource] -= delta;
        actor.locked[c.resource] += delta;
      }
      if (qty > 0) c.bids[actor.id] = qty;
      else delete c.bids[actor.id];
      const lead = contractLeader(s);
      if (qty > 0 && lead?.id === actor.id) {
        news(s, '📜', `${country(actor.country).flag} ${country(actor.country).short}, ${c.title} ${qty}개 선두`, 'plain');
      }
      log(
        s,
        'contract',
        `${actor.name} ${c.title} ${RES_ICON[c.resource]}${qty} 입찰${delta > 0 ? ' (턴 소모)' : ' (수정 무료)'}`,
      );
      return {
        ok: true,
        state: s,
        message: qty > 0 ? `${c.title}에 ${qty}개 입찰` : '입찰을 취소했습니다.',
        major: delta > 0,
      };
    }

    case 'market': {
      const { resource, side } = action;
      const qty = Math.floor(action.qty);
      if (resource === 'money') return fail(s, '자금은 시장에서 사고팔 수 없습니다.');
      if (!Number.isFinite(qty) || qty <= 0) return fail(s, '수량을 확인해 주세요.');
      if (side === 'buy') {
        const bought = actor.marketBought[resource] ?? 0;
        if (bought + qty > RULES.market.limitPerRound) {
          return fail(s, `시장 매수는 자원별 라운드당 ${RULES.market.limitPerRound}개까지입니다 (남은 ${Math.max(0, RULES.market.limitPerRound - bought)}개).`);
        }
        const unit = marketBuyPrice(s, actor, resource);
        const total = unit * qty;
        if (actor.res.money < total) return fail(s, `자금이 부족합니다 (필요 💰${total}).`);
        actor.res.money -= total;
        actor.res[resource] += qty;
        actor.marketBought[resource] = bought + qty;
        log(s, 'market', `${actor.name} 시장에서 ${RES_NAME[resource]} ${qty} 매수 (💰${total})`);
        return { ok: true, state: s, message: `${RES_NAME[resource]} ${qty}개 매수 · 💰${total}`, major: true };
      }
      if (actor.res[resource] < qty) return fail(s, `${RES_NAME[resource]}이(가) 부족합니다.`);
      const unit = marketSellPrice(s, actor, resource);
      const total = unit * qty;
      actor.res[resource] -= qty;
      actor.res.money += total;
      log(s, 'market', `${actor.name} 시장에서 ${RES_NAME[resource]} ${qty} 매도 (+💰${total})`);
      return { ok: true, state: s, message: `${RES_NAME[resource]} ${qty}개 매도 · +💰${total}`, major: true };
    }

    case 'tradeOffer': {
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '상대를 찾을 수 없습니다.');
      if (tradeBlocked(s, actor.id, target.id)) return fail(s, '무역 제재로 이 나라와 직접 거래할 수 없습니다.');
      if (actor.offersThisTurn >= 3) return fail(s, '한 차례에 무역 제안은 3번까지입니다.');
      if (!canPay(actor, action.give)) return fail(s, '내줄 자원이 부족합니다.');
      if (RES_KEYS.every((k) => !(action.give[k] ?? 0))) return fail(s, '내놓을 자원을 정해 주세요.');
      if (RES_KEYS.every((k) => !(action.want[k] ?? 0))) return fail(s, '받을 자원을 정해 주세요.');
      actor.offersThisTurn += 1;

      if (!target.isAI) {
        s.proposals.push({
          id: `p-${s.turnSerial}-${s.proposals.length}-${Math.random().toString(36).slice(2, 5)}`,
          round: s.round,
          fromId: actor.id,
          toId: target.id,
          kind: 'trade',
          give: action.give,
          want: action.want,
          originId: actor.id,
          chain: 0,
          note: '자원을 교환하자는 제안입니다.',
        });
        capProposals(s, target.id);
        log(s, 'trade', `${actor.name} → ${target.name} 무역 제안: ${resToText(action.give)} ↔ ${resToText(action.want)}`);
        news(s, '🤝', `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 무역 제안`, 'plain');
        return { ok: true, state: s, message: `${target.name}에게 제안했습니다. (제안은 턴을 쓰지 않습니다)`, major: false };
      }

      const verdict = aiTradeVerdict(s, target, actor, action.give, action.want);
      if (verdict.verdict === 'accept') {
        const charge = finalizeTrade(s, actor, target, action.give, action.want, actor.id, null);
        return { ok: true, state: s, message: `${target.name}이(가) 수락! 무역 성사${charge ? ' (내 턴 소모)' : ''}`, major: charge };
      }
      if (verdict.verdict === 'counter') {
        s.proposals.push({
          id: `p-${s.turnSerial}-${s.proposals.length}-c1`,
          round: s.round,
          fromId: target.id,
          toId: actor.id,
          kind: 'trade',
          give: verdict.give ?? {},
          want: verdict.want ?? {},
          originId: actor.id,
          chain: 1,
          note: verdict.note ?? '조건을 조금 바꿔 보자.',
        });
        log(s, 'trade', `${target.name} → ${actor.name} 역제안: ${verdict.note ?? ''}`);
        news(s, '↩️', `${country(target.country).flag}${country(target.country).short} 역제안 — ${verdict.note ?? ''}`, 'plain');
        return { ok: true, state: s, message: `${target.name}의 역제안: ${verdict.note ?? ''}`, major: false };
      }
      target.rejectedOffers.push({ key: offerKey(actor.id, action.give, action.want), round: s.round });
      log(s, 'trade', `${target.name}이(가) ${actor.name}의 무역 제안을 거절했습니다.`);
      news(s, '❌', `${country(target.country).flag}${country(target.country).short}, ${country(actor.country).flag}${country(actor.country).short} 제안 거절`, 'plain');
      return { ok: true, state: s, message: `${target.name}이(가) 거절했습니다. 제안은 턴을 쓰지 않습니다.`, major: false };
    }

    case 'tradeAccept':
    case 'tradeReject': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      if (proposal.kind !== 'trade') return fail(s, '무역 제안이 아닙니다.');
      s.proposals.splice(idx, 1);
      if (action.type === 'tradeReject') {
        relationOf(s, proposal.fromId, proposal.toId).score = Math.max(-6, relationOf(s, proposal.fromId, proposal.toId).score - 1);
        const from = playerOf(s, proposal.fromId);
        if (from.isAI) {
          from.rejectedOffers.push({ key: offerKey(actor.id, proposal.want, proposal.give), round: s.round });
        }
        log(s, 'trade', `${actor.name}이(가) ${from.name}의 무역 제안을 거절했습니다.`);
        return { ok: true, state: s, message: '거절했습니다.', major: false };
      }
      const from = playerOf(s, proposal.fromId);
      if (!canPay(from, proposal.give) || !canPay(actor, proposal.want)) {
        return fail(s, '자원이 부족해 성사되지 않았습니다.');
      }
      const charge = finalizeTrade(s, from, actor, proposal.give, proposal.want, proposal.originId, proposal);
      return {
        ok: true,
        state: s,
        message: `무역 성사!${charge ? ' 제안국인 내 턴을 씁니다.' : ' 수락은 턴을 쓰지 않습니다.'}`,
        major: charge,
      };
    }

    case 'tradeCounter': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      if (proposal.kind !== 'trade') return fail(s, '무역 제안이 아닙니다.');
      if (proposal.chain >= RULES.maxCounterChain) return fail(s, '역제안은 두 번까지입니다.');
      if (!canPay(actor, action.give)) return fail(s, '내줄 자원이 부족합니다.');
      s.proposals.splice(idx, 1);
      const other = playerOf(s, proposal.fromId);

      if (!other.isAI) {
        s.proposals.push({
          id: `${proposal.id}-c${proposal.chain + 1}`,
          round: s.round,
          fromId: actor.id,
          toId: other.id,
          kind: 'trade',
          give: action.give,
          want: action.want,
          originId: proposal.originId,
          chain: proposal.chain + 1,
          note: '조건을 바꿔 다시 제안합니다.',
        });
        return { ok: true, state: s, message: '역제안을 보냈습니다.', major: false };
      }

      const verdict = aiTradeVerdict(s, other, actor, action.give, action.want);
      if (verdict.verdict === 'accept') {
        const charge = finalizeTrade(s, actor, other, action.give, action.want, proposal.originId, null);
        return { ok: true, state: s, message: `${other.name}이(가) 역제안을 수락! 무역 성사`, major: charge };
      }
      if (verdict.verdict === 'counter' && proposal.chain + 1 <= RULES.maxCounterChain) {
        s.proposals.push({
          id: `p-${s.turnSerial}-c${proposal.chain + 2}`,
          round: s.round,
          fromId: other.id,
          toId: actor.id,
          kind: 'trade',
          give: verdict.give ?? {},
          want: verdict.want ?? {},
          originId: proposal.originId,
          chain: proposal.chain + 2,
          note: verdict.note ?? '이 조건이면 어떨까?',
        });
        return { ok: true, state: s, message: `${other.name}의 재역제안: ${verdict.note ?? ''}`, major: false };
      }
      log(s, 'trade', `${other.name}이(가) 역제안을 거절했습니다.`);
      return { ok: true, state: s, message: `${other.name}이(가) 거절했습니다.`, major: false };
    }

    case 'allianceOffer': {
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '상대를 찾을 수 없습니다.');
      if (isAllied(s, actor.id, target.id)) return fail(s, '이미 동맹 중입니다.');
      if (actor.allyId && actor.allyUntil >= s.round) return fail(s, '동시에 한 나라와만 동맹할 수 있습니다.');
      if (target.allyId && target.allyUntil >= s.round) return fail(s, `${target.name}은(는) 이미 동맹이 있습니다.`);

      if (!target.isAI) {
        s.proposals.push({
          id: `a-${s.turnSerial}-${s.proposals.length}`,
          round: s.round,
          fromId: actor.id,
          toId: target.id,
          kind: 'alliance',
          give: {},
          want: {},
          originId: actor.id,
          chain: 0,
          note: '동맹을 맺어 서로를 지키자는 제안입니다.',
        });
        capProposals(s, target.id);
        log(s, 'alliance', `${actor.name} → ${target.name} 동맹 제안`);
        news(s, '🤝', `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 동맹 제안`, 'good');
        return { ok: true, state: s, message: `${target.name}에게 동맹을 제안했습니다.`, major: true };
      }
      if (!aiAllianceVerdict(s, target, actor)) {
        log(s, 'alliance', `${target.name}이(가) ${actor.name}의 동맹 제안을 거절했습니다.`);
        news(s, '❌', `${country(target.country).flag}${country(target.country).short}, 동맹 제안 거절`, 'plain');
        return { ok: true, state: s, message: `${target.name}이(가) 거절했습니다.`, major: true };
      }
      formAlliance(s, actor, target);
      return { ok: true, state: s, message: `${target.name}와(과) 동맹! (${RULES.alliance.rounds}라운드)`, major: true };
    }

    case 'allianceAccept': {
      const idx = s.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail(s, '제안을 찾을 수 없습니다.');
      const proposal = s.proposals[idx];
      if (proposal.toId !== actor.id) return fail(s, '내게 온 제안이 아닙니다.');
      if (proposal.kind !== 'alliance') return fail(s, '동맹 제안이 아닙니다.');
      const from = playerOf(s, proposal.fromId);
      if (actor.allyId && actor.allyUntil >= s.round) return fail(s, '먼저 기존 동맹을 정리해야 합니다.');
      if (from.allyId && from.allyUntil >= s.round && from.allyId !== actor.id) return fail(s, '제안국의 동맹이 이미 바뀌었습니다.');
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

    case 'betray': {
      const target = s.players.find((p) => p.id === action.target);
      if (!target) return fail(s, '상대를 찾을 수 없습니다.');
      if (actor.allyId !== target.id || actor.allyUntil < s.round) return fail(s, '동맹 중인 나라만 배신할 수 있습니다.');
      actor.allyId = null;
      actor.allyUntil = 0;
      target.allyId = null;
      target.allyUntil = 0;
      const rel = relationOf(s, actor.id, target.id);
      rel.allianceUntil = 0;
      rel.score = RULES.betray.hostileScore;
      actor.stats.betrayals += 1;
      target.retaliationRound = s.round + 1;
      target.retaliationTarget = actor.id;
      log(s, 'betray', `🗡️ ${actor.name}, ${target.name} 동맹 파기 — 다음 라운드 무료 보복 제재`);
      news(s, '🗡️', `${country(actor.country).flag}${country(actor.country).short}, ${country(target.country).flag}${country(target.country).short} 배신!`, 'bad');
      return { ok: true, state: s, message: `배신! ${target.name}이(가) 다음 라운드 무료 보복 제재를 얻습니다.`, major: true };
    }

    case 'sanction': {
      const target = s.players.find((p) => p.id === action.target);
      if (!target || target.id === actor.id) return fail(s, '상대를 찾을 수 없습니다.');
      if (isAllied(s, actor.id, target.id)) return fail(s, '동맹국에는 제재를 매길 수 없습니다. 배신을 써야 합니다.');
      if (actor.sanctions.some((x) => x.target === target.id && x.until >= s.round)) {
        return fail(s, `${target.name}은(는) 이미 제재 중입니다.`);
      }
      if (actor.sanctionUsed >= RULES.sanction.maxPerGame) return fail(s, '무역 제재는 게임당 2회까지입니다.');
      const free = actor.retaliationRound === s.round && actor.retaliationTarget === target.id;
      actor.sanctions = actor.sanctions.filter((x) => x.until >= s.round);
      actor.sanctions.push({ target: target.id, until: s.round + RULES.sanction.rounds - 1 });
      actor.sanctionUsed += 1;
      actor.stats.sanctions += 1;
      if (free) {
        actor.retaliationRound = 0;
        actor.retaliationTarget = null;
      }
      const rel = relationOf(s, actor.id, target.id);
      rel.score = Math.max(-6, rel.score - 3);
      log(
        s,
        'sanction',
        `${actor.name} 🚫 ${target.name} 무역 제재${free ? ' (무료 보복)' : ''} — R${s.round + RULES.sanction.rounds - 1}까지`,
      );
      news(s, '🚫', `${country(actor.country).flag}${country(actor.country).short} → ${country(target.country).flag}${country(target.country).short} 무역 제재`, 'warn');
      return { ok: true, state: s, message: `${target.name}에 무역 제재${free ? ' (무료 보복)' : ''}`, major: !free };
    }

    default:
      return fail(s, '알 수 없는 행동입니다.');
  }
}

/** 한 사람에게 쌓이는 제안은 최근 2건만 남긴다 */
function capProposals(s: GameState, toId: string, keep = 2) {
  const mine = s.proposals.filter((p) => p.toId === toId);
  if (mine.length <= keep) return;
  const drop = new Set(mine.slice(0, mine.length - keep).map((p) => p.id));
  s.proposals = s.proposals.filter((p) => !drop.has(p.id));
}

function offerKey(fromId: string, give: Partial<Resources>, want: Partial<Resources>): string {
  const g = RES_KEYS.map((k) => `${k}${give[k] ?? 0}`).join('');
  const w = RES_KEYS.map((k) => `${k}${want[k] ?? 0}`).join('');
  return `${fromId}:${g}:${w}`;
}

export function specialtyFor(p: Player, state: GameState): ResourceKey {
  if (p.country !== 'ZA') return country(p.country).specialty;
  // 남아공: 에너지/기술 중 더 부족한 쪽
  const needEnergy = p.res.energy < 4 ? 1 : 0;
  const needTech = p.res.tech < 4 ? 1 : 0;
  if (needEnergy !== needTech) return needEnergy ? 'energy' : 'tech';
  return state.contract?.resource === 'tech' ? 'tech' : 'energy';
}

function finalizeTrade(
  s: GameState,
  from: Player,
  to: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
  originId: string,
  proposal: Proposal | null,
): boolean {
  pay(from, give);
  gain(from, want);
  pay(to, want);
  gain(to, give);
  const rel = relationOf(s, from.id, to.id);
  rel.score = Math.min(6, rel.score + 1);
  from.stats.trades += 1;
  to.stats.trades += 1;
  const bonus = RULES.tradeBonus + Math.min(RULES.tradeBonusCap, sumPartial(give) + sumPartial(want)) + (s.event?.tradeBonus ?? 0);
  if (bonus) {
    from.res.money += bonus;
    to.res.money += bonus;
  }
  log(s, 'trade', `${from.name} ↔ ${to.name} 무역 성사 (${resToText(give)} ↔ ${resToText(want)}${bonus ? `, 무역 보너스 +💰${bonus}` : ''})`);
  news(s, '🤝', `${country(from.country).flag}${country(from.country).short} ↔ ${country(to.country).flag}${country(to.country).short} 무역 성사`, 'good');
  if (proposal) {
    const idx = s.proposals.findIndex((p) => p.id === proposal.id);
    if (idx >= 0) s.proposals.splice(idx, 1);
  }

  const origin = playerOf(s, originId);
  const partner = origin.id === from.id ? to : from;
  const allied = isAllied(s, origin.id, partner.id);
  const freeAllied = allied && origin.allyTradeFreeRound !== s.round;
  if (freeAllied) {
    origin.allyTradeFreeRound = s.round;
    partner.allyTradeFreeRound = s.round;
    log(s, 'alliance', `동맹 무역 — ${origin.name}의 이번 라운드 첫 무역은 턴을 쓰지 않습니다.`);
    return false;
  }
  if (origin.id !== s.activeId) {
    origin.turnDebt += 1;
    return false;
  }
  return true;
}

function formAlliance(s: GameState, a: Player, b: Player) {
  a.allyId = b.id;
  b.allyId = a.id;
  a.allyUntil = s.round + RULES.alliance.rounds - 1;
  b.allyUntil = a.allyUntil;
  a.stats.alliances += 1;
  b.stats.alliances += 1;
  const rel = relationOf(s, a.id, b.id);
  rel.allianceUntil = a.allyUntil;
  rel.score = Math.min(6, rel.score + 3);
  log(s, 'alliance', `${a.name} 🤝 ${b.name} 동맹 체결 (${RULES.alliance.rounds}라운드)`);
  news(s, '🤝', `${country(a.country).flag}${country(a.country).short} 🤝 ${country(b.country).flag}${country(b.country).short} 동맹`, 'good');
}

/* ───────────── AI 실행 ───────────── */

import { chooseAIAction, aiAllianceVerdict, aiTradeVerdict } from './ai';

export function runAITurns(state: GameState): GameState {
  let s = state;
  let guard = 0;
  while (s.phase === 'play' && guard < 40) {
    guard += 1;
    const active = playerOf(s, s.activeId);
    if (!active.isAI) break;
    s = aiTakeTurn(s, active.id);
  }
  return s;
}

function aiTakeTurn(state: GameState, aiId: string): GameState {
  let s: GameState = state;
  let guard = 0;
  while (s.phase === 'play' && s.activeId === aiId && guard < 3) {
    guard += 1;
    const action = chooseAIAction(s, aiId) ?? ({ type: 'pass' } as Action);
    const step = performAction(structuredClone(s), action, aiId);
    if (!step.ok) {
      const fallback = performAction(structuredClone(s), { type: 'pass' }, aiId);
      s = fallback.state;
      if (fallback.major) s = advanceTurn(s);
      break;
    }
    s = step.state;
    if (step.major) {
      s = advanceTurn(s);
      break;
    }
  }
  return s;
}

/* ───────────── 화면 도우미 ───────────── */

export function incomingProposals(state: GameState, id: string): Proposal[] {
  return state.proposals.filter((p) => p.toId === id);
}

export function allianceOf(state: GameState, p: Player): Player | null {
  if (!p.allyId || p.allyUntil < state.round) return null;
  return state.players.find((x) => x.id === p.allyId) ?? null;
}

export function advisorTip(state: GameState, me: Player): string {
  const gap = foodGap(state, me);
  if (gap > 0) {
    const market = marketBuyPrice(state, me, 'food') * gap;
    return `🌾 식량 ${gap}개 부족 — 이대로면 ⭐−${gap >= 2 ? 2 : 1}. 시장에서 💰${market}로 사거나, 남는 자원과 바꾸세요. 발전(⭐+2)보다 급해요.`;
  }
  if (me.dev < RULES.dev.max && canPay(me, devCost(state, me))) {
    return '🏭 발전하면 ⭐+2 + 다음 라운드부터 특화 생산 +1. 대신 계약 입찰(⭐+3~5)만큼 즉시 점수는 아니에요.';
  }
  const lead = contractLeader(state);
  if (state.contract && lead?.id !== me.id) {
    const need = lead ? Math.max(state.contract.minBid, lead.qty + 1) : state.contract.minBid;
    return `🏆 ${state.contract.title} 1위는 ${lead ? country(playerOf(state, lead.id).country).short : '없음'}. ${RES_NAME[state.contract.resource]} ${need}개면 ⭐+${state.contract.reward}를 가져옵니다.`;
  }
  return '무역 제안·검토는 턴을 쓰지 않아요. 원하는 조건을 여러 번 던져 보세요.';
}

export function tradeHint(state: GameState, me: Player, give: Partial<Resources>, want: Partial<Resources>): string {
  const value = (r: Partial<Resources>) =>
    RES_KEYS.reduce((sum, k) => sum + (r[k] ?? 0) * Math.max(1, marketSellPrice(state, me, k)), 0);
  const diff = value(want) - value(give);
  const grade = diff >= 3 ? '유리' : diff <= -3 ? '불리' : '보통';
  const parts: string[] = [`${grade} · 시세로 ${diff >= 0 ? '+' : ''}${diff}`];
  if ((want.food ?? 0) > 0 && foodGap(state, me) > 0) parts.push('식량 부족 해결');
  if (state.contract && (want[state.contract.resource] ?? 0) > 0) parts.push('계약 입찰 재료');
  if (isAllied(state, me.id, me.allyId ?? '')) parts.push('동맹: 이번 라운드 첫 무역 턴 무료');
  return parts.join(' · ');
}

export { GOALS };
