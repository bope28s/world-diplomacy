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
  | { type: 'pass' }
  | { type: 'accept'; proposalId: string }
  | { type: 'reject'; proposalId: string };

export interface ActionResult {
  ok: boolean;
  state: GameState;
  message: string;
}

const RES_KEYS: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

export function relKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function emptyRelation(): Relation {
  return { trade: false, allianceUntil: 0, tariff: 0, blockedUntil: 0 };
}

export function relationOf(state: GameState, a: string, b: string): Relation {
  return state.relations[relKey(a, b)] ?? emptyRelation();
}

export function isAllied(state: GameState, a: string, b: string): boolean {
  const rel = relationOf(state, a, b);
  return rel.allianceUntil >= state.round;
}

export function playerOf(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`없는 플레이어: ${id}`);
  return p;
}

export function myPlayer(state: GameState): Player {
  return playerOf(state, state.myId);
}

function zeroResources(): Resources {
  return { money: 0, food: 0, energy: 0, tech: 0 };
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
): Player {
  const def = country(countryId);
  return {
    id,
    country: countryId,
    name,
    isAI,
    aiStyle,
    res: { ...def.start },
    trust: RULES.trustStart,
    industry: 1,
    research: 1,
    ap: RULES.apPerTurn,
    prosperity: 0,
    banked: 0,
    stats: { aid: 0, alliances: 0, tariffs: 0, blockades: 0, trades: 0 },
  };
}

export interface CreateOptions {
  myCountry: CountryId;
  myName?: string;
  seed?: number;
  aiCountries?: CountryId[];
  maxRounds?: number;
}

export function createGame(opts: CreateOptions): GameState {
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const aiCountries =
    opts.aiCountries ?? DEFAULT_POOL.filter((c) => c !== opts.myCountry).slice(0, 3);
  const players: Player[] = [
    createPlayer('me', opts.myCountry, opts.myName?.trim() || '나', false, 'pragmatist'),
  ];
  const styles: Player['aiStyle'][] = ['trader', 'hegemon', 'pragmatist'];
  aiCountries.forEach((c, i) => {
    players.push(createPlayer(`ai-${i + 1}`, c, country(c).name, true, styles[i % styles.length]));
  });

  const state: GameState = {
    version: 1,
    seed,
    round: 0,
    maxRounds: opts.maxRounds ?? RULES.maxRounds,
    phase: 'action',
    players,
    relations: {},
    activeId: players[0].id,
    myId: 'me',
    log: [],
    event: null,
    prices: { ...RULES.basePrice },
    proposals: [],
    winnerId: null,
    startedAt: Date.now(),
    stability: RULES.stability.start,
    summit: null,
    tradeRegime: null,
  };
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      state.relations[relKey(players[i].id, players[j].id)] = emptyRelation();
    }
  }
  return startRound(state, 1);
}

function log(state: GameState, kind: LogEntry['kind'], text: string) {
  state.log.push({ round: state.round, kind, text });
}

function randEvent(rand: () => number, round: number): GlobalEvent {
  // 1라운드는 잔잔한 이벤트로 시작해 판을 익히게 한다.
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

  // 시세: 기준가 × 이벤트 배율 × 라운드 변동
  const prices: MarketPrice = { ...RULES.basePrice };
  for (const k of RES_KEYS) {
    const ev = event.price?.[k] ?? 1;
    prices[k] = Math.round(RULES.basePrice[k] * ev * (0.9 + rand() * 0.25) * 100) / 100;
  }
  next.prices = prices;

  for (const p of next.players) {
    const def = country(p.country);
    const gained = zeroResources();
    for (const k of RES_KEYS) {
      let amount = def.produce[k] + RULES.baseProduction;
      if (k === 'money') amount += p.industry;
      if (k === 'food') amount += Math.floor(p.industry / 2);
      if (k === 'energy') amount += Math.floor(p.industry / 2);
      if (k === 'tech') amount += p.research;
      amount += event.produce?.[k] ?? 0;
      gained[k] = Math.max(0, amount);
      p.res[k] += gained[k];
    }

    // 무역 항로 수익
    for (const other of next.players) {
      if (other.id === p.id) continue;
      const rel = relationOf(next, p.id, other.id);
      if (rel.trade && rel.blockedUntil < round) {
        let income = RULES.routeIncome - rel.tariff;
        if (next.tradeRegime === 'free') income += RULES.summit.freeRouteBonus;
        if (next.tradeRegime === 'protect') income -= 1;
        if (p.country === 'JP') income = Math.round(income * 1.15);
        if (p.country === 'ZA' && country(other.country).lon < 60 && country(other.country).lon > -30) {
          income += 1; // 아프리카·인접 거점 보너스
        }
        p.res.money += Math.max(0, income);
      }
    }

    // 식량 유지비
    const upkeep = RULES.foodUpkeep;
    if (p.res.food >= upkeep) {
      p.res.food -= upkeep;
    } else {
      const famineImmune = p.country === 'BR';
      p.res.food = 0;
      if (!famineImmune) {
        p.trust = Math.max(0, p.trust - 6);
        log(next, 'event', `${def.name} 기근 — 식량이 모자라 신뢰도가 흔들립니다.`);
      }
    }
    if (event.trust) p.trust = clamp(p.trust + event.trust);

    // 번영도 정산(라운드 시작 시점 자원·투자·관계 반영)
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
    let swing = 0;
    if (next.stability >= RULES.stability.boomAt) swing = RULES.stability.boomBonus;
    if (next.stability <= RULES.stability.bustAt) swing = -RULES.stability.bustPenalty;
    p.banked += Math.round(delta) + swing;
    p.prosperity = p.banked;
    p.ap = RULES.apPerTurn;
  }

  // 봉쇄 만료 정리
  for (const rel of Object.values(next.relations)) {
    if (rel.blockedUntil && rel.blockedUntil < round) rel.blockedUntil = 0;
  }

  next.activeId = next.players[0].id;
  log(next, 'event', `R${round} · ${event.icon} ${event.title} — ${event.detail}`);

  if (round === RULES.summitRound && !next.tradeRegime) {
    next.phase = 'summit';
    next.summit = { round, votes: {}, resolved: null };
    log(next, 'event', `R${round} 세계 정상회담 — 자유무역 vs 보호무역을 표결합니다.`);
  }
  return next;
}

function clamp(v: number, lo = 0, hi = RULES.trustMax) {
  return Math.max(lo, Math.min(hi, v));
}

function clampStability(v: number) {
  return Math.max(0, Math.min(100, v));
}

const RES_ICON: Record<ResourceKey, string> = { money: '💰', food: '🌾', energy: '⚡', tech: '🔬' };

/** 정상회담 표결: AI 표를 더하고 다수결로 결정한다. */
export function resolveSummit(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  if (!next.summit || next.summit.resolved) return next;
  const votes = { ...next.summit.votes };
  for (const p of next.players) {
    if (!p.isAI || votes[p.id]) continue;
    // 패권형은 보호무역, 상인형은 자유무역, 실리형은 안정도에 따라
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
    `세계 정상회담 결과: ${choice === 'free' ? '자유무역' : '보호무역'} (찬성 ${free} · 반대 ${protect})` +
      (choice === 'free' ? ' — 무역 수익 증가, 관세 효과 감소' : ' — 관세 효과 강화, 무역 수익 감소'),
  );
  return next;
}

export interface Titles {
  economy: string | null;
  diplomacy: string | null;
  tech: string | null;
}

/** 분야별 칭호(경제왕·외교왕·기술왕) */
export function computeTitles(state: GameState): Titles {
  const by = (score: (p: Player) => number) =>
    [...state.players].sort((a, b) => score(b) - score(a))[0]?.id ?? null;
  const alliancesOf = (p: Player) =>
    state.players.filter((o) => o.id !== p.id && isAllied(state, p.id, o.id)).length;
  return {
    economy: by((p) => p.res.money + p.industry * 12 + p.stats.trades * 4),
    diplomacy: by((p) => p.trust + alliancesOf(p) * 20 + p.stats.aid * 15),
    tech: by((p) => p.res.tech + p.research * 15 + p.stats.trades * 2),
  };
}

export function industryCost(p: Player) {
  const discount = p.country === 'CN' ? 1 : 0;
  return {
    money: Math.max(1, RULES.industry.moneyBase + p.industry * RULES.industry.moneyStep - discount),
    tech: RULES.industry.tech,
  };
}

export function researchCost(p: Player) {
  return {
    money: RULES.research.moneyBase + p.research * RULES.research.moneyStep,
    energy: RULES.research.energy,
  };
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

  if (next.phase !== 'action') return fail('지금은 행동할 수 없습니다.');
  if (actor.ap <= 0) return fail('행동력을 모두 썼습니다.');

  switch (action.type) {
    case 'industry': {
      if (actor.industry >= RULES.industry.max) return fail('산업 레벨이 최대입니다.');
      const cost = industryCost(actor);
      if (!canPay(actor, cost)) return fail('자금·기술이 부족합니다.');
      pay(actor, cost);
      actor.industry += 1;
      actor.ap -= 1;
      log(next, 'invest', `${actor.name} 산업 투자 → Lv.${actor.industry} (생산 증가)`);
      return { ok: true, state: next, message: '산업 레벨이 올랐습니다.' };
    }
    case 'research': {
      if (actor.research >= RULES.research.max) return fail('연구 레벨이 최대입니다.');
      const cost = researchCost(actor);
      if (!canPay(actor, cost)) return fail('자금·에너지가 부족합니다.');
      pay(actor, cost);
      actor.research += 1;
      actor.ap -= 1;
      log(next, 'invest', `${actor.name} 기술 연구 → Lv.${actor.research} (기술 생산·번영도 증가)`);
      return { ok: true, state: next, message: '연구 레벨이 올랐습니다.' };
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
      const label = { money: '자금', food: '식량', energy: '에너지', tech: '기술' }[resource];
      log(next, 'trade', `${actor.name} 시장에서 ${label} ${qty} ${side === 'buy' ? '매수' : '매도'}`);
      return { ok: true, state: next, message: '거래를 마쳤습니다.' };
    }
    case 'trade': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (!canPay(actor, action.give)) return fail('내줄 자원이 부족합니다.');
      if (!canPay(target, action.want)) return fail('상대에게 요청한 자원이 부족합니다.');
      if (target.isAI) {
        if (!aiAcceptsTrade(next, target, action.give, action.want)) {
          log(next, 'trade', `${target.name}이(가) ${actor.name}의 무역 제안을 거절했습니다.`);
          actor.ap -= 1;
          return { ok: true, state: next, message: `${target.name}이(가) 제안을 거절했습니다.` };
        }
      }
      pay(actor, action.give);
      gain(actor, action.want);
      pay(target, action.want);
      gain(target, action.give);
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      rel.trade = true;
      const bonus = rel.allianceUntil >= next.round ? RULES.tradeBonus * 2 : RULES.tradeBonus;
      actor.res.money += bonus;
      target.res.money += bonus;
      actor.trust = clamp(actor.trust + 3);
      actor.stats.trades += 1;
      next.stability = clampStability(next.stability + 1);
      actor.ap -= 1;
      log(next, 'trade', `${actor.name} ↔ ${target.name} 무역 성사 (항로 개설, 양측 +${bonus} 자금)`);
      return { ok: true, state: next, message: `${target.name}와(과) 무역했습니다.` };
    }
    case 'alliance': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.allianceUntil >= next.round) return fail('이미 동맹 중입니다.');
      if (target.isAI && !aiAcceptsAlliance(next, actor, target)) {
        actor.ap -= 1;
        log(next, 'alliance', `${target.name}이(가) 동맹 제안을 거절했습니다.`);
        return { ok: true, state: next, message: `${target.name}이(가) 거절했습니다.` };
      }
      rel.allianceUntil = next.round + RULES.allianceRounds - 1;
      rel.tariff = 0;
      actor.trust = clamp(actor.trust + 4);
      target.trust = clamp(target.trust + 4);
      actor.stats.alliances += 1;
      next.stability = clampStability(next.stability + RULES.stability.alliance);
      actor.ap -= 1;
      log(next, 'alliance', `${actor.name} 🤝 ${target.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
      return { ok: true, state: next, message: `${target.name}와(과) 동맹을 맺었습니다.` };
    }
    case 'tariff': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      if (rel.allianceUntil >= next.round) return fail('동맹국에는 관세를 매길 수 없습니다.');
      if (rel.tariff >= RULES.tariff.max) return fail('관세가 이미 최대입니다.');
      const power = actor.country === 'US' ? 1.5 : 1;
      let gain = RULES.tariff.myMoney * power;
      if (next.tradeRegime === 'protect') gain *= 1 + RULES.summit.protectTariffBonus;
      rel.tariff += 1;
      actor.res.money += Math.round(gain);
      actor.trust = clamp(actor.trust + RULES.tariff.trust);
      target.trust = clamp(target.trust + RULES.tariff.trust / 2);
      actor.stats.tariffs += 1;
      next.stability = clampStability(next.stability + RULES.stability.tariff);
      actor.ap -= 1;
      log(
        next,
        'tariff',
        `${actor.name} → ${target.name} 관세 ${rel.tariff}단계 (세계 안정도 ${RULES.stability.tariff})`,
      );
      return { ok: true, state: next, message: `${target.name}에 관세를 부과했습니다.` };
    }
    case 'blockade': {
      const target = next.players.find((p) => p.id === action.target);
      if (!target) return fail('상대를 찾을 수 없습니다.');
      if (!canPay(actor, RULES.blockade)) return fail('자금·기술이 부족합니다.');
      const rel = (next.relations[relKey(actor.id, target.id)] ??= emptyRelation());
      const defended = next.players.some(
        (p) => p.id !== target.id && p.id !== actor.id && isAllied(next, p.id, target.id),
      );
      pay(actor, RULES.blockade);
      rel.blockedUntil = next.round + 1;
      actor.stats.blockades += 1;
      next.stability = clampStability(next.stability + RULES.stability.blockade);
      const resist = target.country === 'JP' && (next.seed + next.round) % 2 === 0;
      actor.trust = clamp(actor.trust + RULES.blockade.trust);
      actor.ap -= 1;
      if (defended || resist) {
        rel.blockedUntil = next.round; // 다음 라운드까지만, 절반 효과
        log(next, 'blockade', `${actor.name} 해상 봉쇄 시도 — ${target.name} 동맹/저항으로 효과 절반`);
      } else {
        log(next, 'blockade', `${actor.name} 🚢 ${target.name} 해상 봉쇄 — 다음 라운드 무역 차단`);
      }
      return { ok: true, state: next, message: '해상 봉쇄를 시작했습니다.' };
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
      actor.trust = clamp(actor.trust + (crisis ? RULES.aid.trustCrisis : RULES.aid.trustNormal));
      target.trust = clamp(
        target.trust + (crisis ? RULES.aid.targetTrustCrisis : RULES.aid.targetTrustNormal),
      );
      actor.stats.aid += 1;
      next.stability = clampStability(
        next.stability + (crisis ? RULES.stability.aidCrisis : RULES.stability.aidNormal),
      );
      actor.ap -= 1;
      const what = Object.entries(give)
        .filter(([, v]) => v)
        .map(([k, v]) => `${RES_ICON[k as ResourceKey]}${v}`)
        .join(' ');
      log(
        next,
        'event',
        `${actor.name} → ${target.name} 원조 ${what}${crisis ? ' (위기 구호! 신뢰도·안정도 상승)' : ''}`,
      );
      return { ok: true, state: next, message: `${target.name}에 원조를 보냈습니다.` };
    }
    case 'summitVote': {
      if (!next.summit || next.summit.resolved) return fail('지금은 정상회담 표결 중이 아닙니다.');
      next.summit.votes[actor.id] = action.choice;
      const humans = next.players.filter((p) => !p.isAI);
      if (humans.every((p) => next.summit?.votes[p.id])) {
        next = resolveSummit(next);
      }
      return { ok: true, state: next, message: action.choice === 'free' ? '자유무역에 투표했습니다.' : '보호무역에 투표했습니다.' };
    }
    case 'pass': {
      actor.ap = 0;
      log(next, 'info', `${actor.name} 턴을 넘겼습니다.`);
      return { ok: true, state: next, message: '' };
    }
    case 'accept':
    case 'reject': {
      const idx = next.proposals.findIndex((p) => p.id === action.proposalId);
      if (idx < 0) return fail('제안을 찾을 수 없습니다.');
      const proposal = next.proposals[idx];
      next.proposals.splice(idx, 1);
      if (action.type === 'accept') return { ok: true, state: resolveProposal(next, proposal), message: '제안을 수락했습니다.' };
      log(next, 'info', `${proposal.fromId === next.myId ? '나' : '상대'}의 제안을 거절했습니다.`);
      return { ok: true, state: next, message: '거절했습니다.' };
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
    from.res.money += RULES.tradeBonus;
    to.res.money += RULES.tradeBonus;
    log(state, 'trade', `${from.name} ↔ ${to.name} 무역 제안 수락 (항로 개설)`);
  } else {
    rel.allianceUntil = state.round + RULES.allianceRounds - 1;
    rel.tariff = 0;
    from.trust = clamp(from.trust + 4);
    to.trust = clamp(to.trust + 4);
    log(state, 'alliance', `${from.name} 🤝 ${to.name} 동맹 체결 (${RULES.allianceRounds}라운드)`);
  }
  return state;
}

function aiAcceptsTrade(
  state: GameState,
  to: Player,
  give: Partial<Resources>,
  want: Partial<Resources>,
): boolean {
  const valueOf = (r: Partial<Resources>) =>
    RES_KEYS.reduce((sum, k) => sum + (r[k] ?? 0) * (state.prices[k] ?? 1), 0);
  const fair = valueOf(give) >= valueOf(want) * (to.aiStyle === 'trader' ? 0.8 : 0.95);
  const trustOk = to.trust >= (to.aiStyle === 'hegemon' ? 55 : 40);
  return fair && trustOk;
}

function aiAcceptsAlliance(state: GameState, from: Player, to: Player): boolean {
  const leader = [...state.players].sort((a, b) => b.prosperity - a.prosperity)[0];
  if (leader?.id === from.id && to.aiStyle === 'hegemon') return false;
  return to.trust >= (to.aiStyle === 'pragmatist' ? 38 : 48) && !relationOf(state, from.id, to.id).tariff;
}

/** 다음 플레이어로 넘기고, 모두 끝났으면 라운드 정산 */
export function endTurn(state: GameState): GameState {
  let next: GameState = structuredClone(state);
  const human = next.players.find((p) => !p.isAI);
  if (human) human.ap = 0;
  next = runAITurns(next);
  return next;
}

/** 라운드 종료 → 다음 라운드 또는 최종 결과 */
export function finishRound(state: GameState): GameState {
  const next: GameState = structuredClone(state);
  const ranking = [...next.players].sort((a, b) => b.prosperity - a.prosperity);
  if (next.round >= next.maxRounds) {
    next.phase = 'finished';
    next.winnerId = ranking[0].id;
    log(next, 'result', `최종 우승: ${ranking[0].name} (${ranking[0].prosperity}점)`);
    return next;
  }
  return startRound(next, next.round + 1);
}

/** AI 한 명의 턴을 진행한다(사람 플레이어에게 제안도 보낸다). */
export function aiTurn(state: GameState, aiId: string): GameState {
  let next = structuredClone(state);
  next.activeId = aiId;
  const ai = playerOf(next, aiId);
  const rand = mulberry32(next.seed + next.round * 131 + aiId.length * 17);
  let guard = 0;

  while (ai.ap > 0 && guard < 4) {
    guard += 1;
    const target = pickTarget(next, ai);

    // 1) 부족한 자원은 시장에서 산다
    const missing = RES_KEYS.find((k) => ai.res[k] <= 1);
    if (missing && ai.res.money >= marketBuyPrice(next, missing) * 2) {
      const r = applyAction(next, { type: 'market', resource: missing, qty: 2, side: 'buy' });
      next = r.state;
      continue;
    }

    // 2) 동맹이 없고 신뢰가 높으면 사람에게 동맹 제안
    if (ai.trust > 55 && target && !isAllied(next, ai.id, target.id) && rand() < 0.35) {
      if (target.isAI) {
        const r = applyAction(next, { type: 'alliance', target: target.id });
        next = r.state;
        continue;
      }
      next.proposals.push(makeProposal(next, ai, target, 'alliance'));
      log(next, 'alliance', `${ai.name}이(가) 동맹을 제안했습니다.`);
      ai.ap -= 1;
      continue;
    }

    // 3) 순위 1위를 견제(관세)
    const leader = [...next.players].sort((a, b) => b.prosperity - a.prosperity)[0];
    if (
      ai.aiStyle === 'hegemon' &&
      leader &&
      leader.id !== ai.id &&
      relationOf(next, ai.id, leader.id).tariff === 0 &&
      !isAllied(next, ai.id, leader.id)
    ) {
      const r = applyAction(next, { type: 'tariff', target: leader.id });
      next = r.state;
      continue;
    }

    // 4) 여유가 있으면 국내 투자
    const indCost = industryCost(ai);
    if (ai.industry < 4 && canPay(ai, indCost)) {
      const r = applyAction(next, { type: 'industry' });
      next = r.state;
      continue;
    }
    const resCost = researchCost(ai);
    if (ai.research < 4 && canPay(ai, resCost)) {
      const r = applyAction(next, { type: 'research' });
      next = r.state;
      continue;
    }

    // 5) 무역 거래로 항로를 연다
    if (target && !relationOf(next, ai.id, target.id).trade) {
      if (target.isAI) {
        const give = randResources(rand);
        const r = applyAction(next, { type: 'trade', target: target.id, give, want: randResources(rand) });
        next = r.state;
      } else {
        next.proposals.push(makeProposal(next, ai, target, 'trade'));
        log(next, 'trade', `${ai.name}이(가) 무역을 제안했습니다.`);
        ai.ap -= 1;
      }
      continue;
    }

    ai.ap = 0;
  }
  playerOf(next, aiId).ap = 0;
  return next;
}

function pickTarget(state: GameState, ai: Player): Player | undefined {
  const others = state.players.filter((p) => p.id !== ai.id);
  if (!others.length) return undefined;
  if (ai.aiStyle === 'hegemon') {
    return [...others].sort((a, b) => b.prosperity - a.prosperity)[0];
  }
  return [...others].sort((a, b) => b.trust - a.trust)[0];
}

function makeProposal(state: GameState, from: Player, to: Player, kind: 'trade' | 'alliance'): Proposal {
  const rand = mulberry32(state.seed + from.id.length + to.id.length);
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

/** 남은 라운드 전체를 AI끼리 마무리한다(사람 턴 사이 호출). */
export function runAITurns(state: GameState): GameState {
  let next = state;
  for (const p of state.players) {
    if (p.isAI && p.ap > 0) next = aiTurn(next, p.id);
  }
  return finishRound(next);
}
