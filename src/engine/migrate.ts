import type { GameState, Player } from '../types';

/**
 * 세이브 형식 v7.0 — version 9.
 * v6.x(version 8) 세이브는 구조가 같아 필드 기본값만 채워 그대로 이어할 수 있다.
 * 그보다 오래된 형식은 규칙이 달라 초기화한다(화면에서 '이어하기'가 사라진다).
 */
export const SAVE_VERSION = 9;

export const SAVE_KEY = 'wd.game.v7';
/** v6.x 시절 키 — 마이그레이션 뒤 지운다 */
export const LEGACY_SAVE_KEY = 'wd.game.v6';

function zero() {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

/** 플레이어 필드 기본값 — v6.x 세이브에 없는 v6.4/v7.0 필드를 채운다 */
function fillPlayer(p: Player): Player {
  return {
    ...p,
    res: { ...zero(), ...p.res },
    locked: { ...zero(), ...(p.locked ?? {}) },
    pendingBonus: p.pendingBonus ?? {},
    prodBonus: { ...zero(), ...(p.prodBonus ?? {}) },
    starBreak: {
      dev: p.starBreak?.dev ?? 0,
      trade: p.starBreak?.trade ?? 0,
      contract: p.starBreak?.contract ?? 0,
      upkeep: p.starBreak?.upkeep ?? 0,
      goal: p.starBreak?.goal ?? 0,
      economy: p.starBreak?.economy ?? 0,
      alliance: p.starBreak?.alliance ?? 0,
      betray: p.starBreak?.betray ?? 0,
      aid: p.starBreak?.aid ?? 0,
    },
    stats: {
      devs: p.stats?.devs ?? 0,
      trades: p.stats?.trades ?? 0,
      tradeOffers: p.stats?.tradeOffers ?? 0,
      tradeSuccess: p.stats?.tradeSuccess ?? 0,
      contracts: p.stats?.contracts ?? 0,
      alliances: p.stats?.alliances ?? 0,
      betrayals: p.stats?.betrayals ?? 0,
      bids: p.stats?.bids ?? 0,
    },
    partners: p.partners ?? [],
    goals: p.goals ?? [],
    goal: p.goal ?? null,
    allyIds: p.allyIds ?? [],
    allySince: p.allySince ?? {},
    aidGiven: p.aidGiven ?? 0,
    aidTaken: p.aidTaken ?? 0,
    aidPairs: p.aidPairs ?? [],
    betrayCount: p.betrayCount ?? 0,
    firstAllianceDone: p.firstAllianceDone ?? false,
    noAllyUntil: p.noAllyUntil ?? 0,
    retaliationChoices: p.retaliationChoices ?? [],
    tradePartners: p.tradePartners ?? [],
    alliedEver: p.alliedEver ?? [],
    alliancePaidPairs: p.alliancePaidPairs ?? [],
    retaliationPenalty: p.retaliationPenalty ?? null,
    marketBought: p.marketBought ?? {},
    tradedThisRound: p.tradedThisRound ?? [],
    rejectedOffers: p.rejectedOffers ?? [],
    foodShort: p.foodShort ?? false,
  };
}

/** 저장된 값을 현재 형식으로 올린다 — 이어할 수 없으면 null */
export function migrateSave(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as GameState;
  if (!Array.isArray(parsed.players) || !parsed.players.length) return null;
  if (parsed.phase === 'finished') return null;
  if (typeof parsed.version !== 'number') return null;
  if (parsed.version > SAVE_VERSION) return null;
  const migrated: GameState = {
    ...parsed,
    version: SAVE_VERSION,
    players: parsed.players.map((p) => fillPlayer(p)),
    proposals: parsed.proposals ?? [],
    pendingDeal: parsed.pendingDeal ?? null,
    news: parsed.news ?? [],
    log: parsed.log ?? [],
    starLog: parsed.starLog ?? [],
    turnOrder: parsed.turnOrder ?? [],
    production: parsed.production ?? {},
    events: parsed.events ?? [],
    eventSeq: parsed.eventSeq ?? 0,
    lastBetrayal: parsed.lastBetrayal ?? null,
    relations: parsed.relations ?? {},
    winnerIds: parsed.winnerIds ?? [],
    myId: parsed.myId ?? parsed.players[0].id,
  };
  if (!migrated.activeId) migrated.activeId = migrated.players[0].id;
  return migrated;
}
