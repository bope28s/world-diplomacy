import type { GameState, Player } from '../types';
import { EVENT_POOL } from '../data/events';
import { goalDefs } from '../data/goals';
import { resolveDifficulty } from '../data/rules';
import { goldenRouteFor } from './golden';

/**
 * 세이브 형식 v11.2 — version 17.
 *  · version 17에서 늘어난 필드: `Player.difficulty`(3단계 난이도)·`PendingDeal.originId`(최초 제안자)·
 *    `GameState.lastEventId`(직전 정세 — R3·R4처럼 이벤트 없는 라운드에도 보존).
 *    예전 세이브의 `support`는 `support ? 'easy' : 'normal'`로 바꿔 이어한다.
 *
 * 세이브 형식 v11.1 — version 16.
 *  · version 16에서 늘어난 필드: `Player.routeCounts`(지도 단골 항로 표시용 누적 교역).
 *    예전 세이브의 `tradeCounts`가 있으면 `routeCounts` 초기값으로 복사한다(항로 표시 유지).
 *
 * 세이브 형식 v11.0 — version 15.
 *  · version 15에서 늘어난 필드: `Player.memory`(외교 기억)·`flow`/`flowBase`(정세 연동 집계)·`memoryUse`.
 *    예전 세이브는 빈 값으로 시작한다(기억·집계 없이 이어서 진행 — 규칙·밸런스에 영향 없음).
 *
 * 세이브 형식 v9.1 — version 13.
 * v8.x(version 12) 이하 세이브는 구조가 같아 필드 기본값만 채워 그대로 이어할 수 있다.
 *  · version 13에서 늘어난 필드: `starHistory`(라운드별 별 스냅샷)·`history`(세계사 타임라인).
 *    예전 세이브는 빈 배열로 시작하고, 결과 화면은 추이 차트·타임라인을 숨긴다(진행 중 판은 영향 없음).
 *  · version 12: `branchChoice`(v8.0 Lv.3 전략 분기), version 11: `aidLastRound`,
 *    version 10: `marketSold`·`tradeCounts`.
 * 그보다 오래된 형식은 규칙이 달라 초기화한다(화면에서 '이어하기'가 사라진다).
 */
export const SAVE_VERSION = 17;

export const SAVE_KEY = 'wd.game.v7';
/** v6.x 시절 키 — 마이그레이션 뒤 지운다 */
export const LEGACY_SAVE_KEY = 'wd.game.v6';

function zero() {
  return { money: 0, food: 0, energy: 0, tech: 0 };
}

/** 플레이어 필드 기본값 — v6.x 세이브에 없는 v6.4/v7.0 필드를 채운다 */
function fillPlayer(p: Player): Player {
  const difficulty = resolveDifficulty(p.difficulty, p.support);
  return {
    ...p,
    difficulty,
    support: difficulty === 'easy',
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
    aidLastRound: p.aidLastRound ?? {},
    betrayCount: p.betrayCount ?? 0,
    firstAllianceDone: p.firstAllianceDone ?? false,
    noAllyUntil: p.noAllyUntil ?? 0,
    retaliationChoices: p.retaliationChoices ?? [],
    tradePartners: p.tradePartners ?? [],
    // v8.0 — 이전 세이브는 발전마다 생산 +1을 받았으므로 Lv.3 이상은 성장형으로 본다
    branchChoice: p.branchChoice ?? (p.dev >= 3 ? 'growth' : undefined),
    tradeCounts: p.tradeCounts ?? {},
    // v11.1 — 예전 세이브의 누적 교역 횟수를 단골 항로 표시용 초기값으로 복사한다
    routeCounts: p.routeCounts ?? { ...(p.tradeCounts ?? {}) },
    alliedEver: p.alliedEver ?? [],
    alliancePaidPairs: p.alliancePaidPairs ?? [],
    retaliationPenalty: p.retaliationPenalty ?? null,
    marketBought: p.marketBought ?? {},
    marketSold: p.marketSold ?? {},
    tradedThisRound: p.tradedThisRound ?? [],
    rejectedOffers: p.rejectedOffers ?? [],
    foodShort: p.foodShort ?? false,
    memory: p.memory ?? [],
  };
}

/** v11.2 — 예전 세이브에서 직전 정세 id를 찾는다: 이벤트 중이면 그 id, 아니면 최근 속보에서 제목으로. */
function lastEventFromNews(raw: GameState): string | undefined {
  for (let i = (raw.news ?? []).length - 1; i >= 0; i -= 1) {
    const n = raw.news[i];
    if (typeof n.round !== 'number' || n.round >= raw.round) continue;
    for (const e of EVENT_POOL) {
      if (n.text.includes(`R${n.round} ${e.title}`)) return e.id;
    }
  }
  return undefined;
}

/** 저장된 값을 현재 형식으로 올린다 — 이어할 수 없으면 null */
export function migrateSave(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as GameState;
  if (!Array.isArray(parsed.players) || !parsed.players.length) return null;
  if (parsed.phase === 'finished') return null;
  if (typeof parsed.version !== 'number') return null;
  if (parsed.version > SAVE_VERSION) return null;
  const missionIds = goalDefs().map((g) => g.id as string);
  const migrated: GameState = {
    ...parsed,
    version: SAVE_VERSION,
    players: parsed.players.map((p) => {
      const filled = fillPlayer(p);
      // v7.0에서 아직 임무를 고르지 않은 세이브는 v7.1 4장을 다시 제시한다
      if (parsed.version < 10 && parsed.phase === 'goal' && !filled.goal) filled.goals = missionIds;
      return filled;
    }),
    proposals: parsed.proposals ?? [],
    pendingDeal: parsed.pendingDeal
      ? { ...parsed.pendingDeal, originId: parsed.pendingDeal.originId ?? parsed.pendingDeal.fromId }
      : null,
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
    // v9.1 — 예전 세이브는 빈 배열(결과 화면이 차트·타임라인을 숨긴다)
    starHistory: parsed.starHistory ?? [],
    history: parsed.history ?? [],
    // v10.0 — 예전 세이브에는 황금 항로가 없다. 지금 라운드 기준으로 시드·순서에서 다시 계산한다
    goldenRoute: parsed.goldenRoute ?? goldenRouteFor(parsed.seed, parsed.round, parsed.players.map((p) => p.id)),
    // v11.2 — 직전 정세 id(연속 중복 제외). 예전 세이브는 이벤트/속보에서 살린다
    lastEventId: parsed.lastEventId ?? parsed.event?.id ?? lastEventFromNews(parsed),
    // v11.0 — 예전 세이브는 집계·기억 없이 시작한다
    flow: parsed.flow ?? { trades: 0, upkeepFails: 0, betrayals: 0, spec: {
      money: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      food: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      energy: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      tech: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    } },
    flowBase: parsed.flowBase ?? undefined,
    memoryUse: parsed.memoryUse ?? null,
  };
  if (!migrated.activeId) migrated.activeId = migrated.players[0].id;
  return migrated;
}
