/**
 * 밸런스 시뮬레이션 — v6.1 (8개국 4인 · 결정 중심 턴 · 별 20 + 비밀 목표)
 *  - 8개국 중 4개국 70조합 × N판 (기본 40판 = 2,800판, 국가별 1,400회 참가)
 *  - 5가지 전략(경제/발전/경쟁/외교/균형) 고른 경쟁력
 *  - 무역 성공률·동맹·배신·평균 종료 라운드·오류 0건
 *  - `SEED0=90000 npm run sim 40` 처럼 시드 시작점을 바꾸면 독립 표본으로 한 번 더 검증된다.
 */
import { applyAction, createGame, playerOf, starRank } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, GameState, Strategy } from '../src/types';

const PER_COMBO = Number(process.argv[2] ?? 50);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1)
          out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

interface Stats {
  games: number;
  wins: Record<string, number>;
  plays: Record<string, number>;
  starSum: Record<string, number>;
  rounds: number[];
  early: number;
  errors: string[];
  devs: number;
  trades: number;
  offers: number;
  offerWins: number;
  contracts: number;
  alliances: number;
  betrayals: number;
  goals: number;
  winnerStars: number[];
  bidders: number[];
  ties: number;
  winBreak: { dev: number; trade: number; contract: number; upkeep: number; goal: number; economy: number; alliance: number; betray: number };
  devCounts: number[];
  winnerCount: number;
  /** 최종 별 동점 → 경제력으로 우승이 갈린 판 */
  tiebreaks: number;
  /** 경제력 1위 보너스를 받은 횟수(참가자 기준) */
  econBonuses: number;
  /** v6.3 — 1라운드 행동 분포·1턴 발전·자원 인플레·원조 */
  r1Actions: Record<string, number>;
  devTurn1: number;
  econR1: number;
  econR1n: number;
  econR10: number;
  econR10n: number;
  aidsGiven: number;
  aidsTaken: number;
  aidStars: number;
  allies2: number;
  styleBreak: Record<string, { dev: number; trade: number; contract: number; upkeep: number; goal: number; economy: number; alliance: number; betray: number; contracts: number }>;
}

function blank(): Stats {
  return {
    games: 0,
    wins: {},
    plays: {},
    starSum: {},
    rounds: [],
    early: 0,
    errors: [],
    devs: 0,
    trades: 0,
    offers: 0,
    offerWins: 0,
    contracts: 0,
    alliances: 0,
    betrayals: 0,
    goals: 0,
    winnerStars: [],
    bidders: [],
    ties: 0,
    winBreak: { dev: 0, trade: 0, contract: 0, upkeep: 0, goal: 0, economy: 0, alliance: 0, betray: 0 },
    devCounts: [],
    winnerCount: 0,
    tiebreaks: 0,
    econBonuses: 0,
    r1Actions: {},
    devTurn1: 0,
    econR1: 0,
    econR1n: 0,
    econR10: 0,
    econR10n: 0,
    aidsGiven: 0,
    aidsTaken: 0,
    aidStars: 0,
    allies2: 0,
    styleBreak: {},
  };
}

function add(rec: Record<string, number>, key: string, n = 1) {
  rec[key] = (rec[key] ?? 0) + n;
}

function play(countries: CountryId[], styles: Strategy[], seed: number, stats: Stats): GameState {
  let g: GameState = createGame({ simulation: true, countries, strategies: styles, seed });
  let guard = 0;
  let lastReport = 0;
  let prevSerial = -1;
  while (g.phase !== 'finished' && guard < 600) {
    guard += 1;
    const active = playerOf(g, g.activeId);
    const action = chooseAIAction(g, active.id) ?? { type: 'pass' as const };
    const idxBefore = g.turnIndex;
    const roundBefore = g.round;
    const res = applyAction(g, action, active.id, false);
    if (!res.ok) {
      // 규칙상 불가능한 선택은 패스로 넘기고 계속한다(게임이 멈추지 않게)
      stats.errors.push(`${action.type}: ${res.message}`);
      const fb = applyAction(g, { type: 'pass' }, active.id, false);
      if (!fb.ok) break;
      g = fb.state;
      continue;
    }
    g = res.state;
    // 1라운드 첫 순환(4칸)에서 발전이 나오는가 — '1턴 발전' 지표
    if (roundBefore === 1 && idxBefore < g.players.length && action.type === 'dev') stats.devTurn1 += 1;
    if (roundBefore === 1 && action.type !== 'pass') add(stats.r1Actions, action.type);
    // R1 정산 직후 자원 가치 표본
    if (res.state.roundReport?.round === 1 && lastReport === 0) {
      for (const p of g.players) {
        stats.econR1 += p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4;
        stats.econR1n += 1;
      }
    }
    if (g.turnSerial === prevSerial) stats.errors.push('turnSerial 정지');
    prevSerial = g.turnSerial;
    if (g.roundReport && g.roundReport.round > lastReport) {
      lastReport = g.roundReport.round;
      if (g.roundReport.contractBidders > 0) stats.bidders.push(g.roundReport.contractBidders);
    }
    for (const p of g.players) {
      for (const k of ['money', 'food', 'energy', 'tech'] as const) {
        if (!Number.isFinite(p.res[k]) || p.res[k] < 0) stats.errors.push(`자원 오류 ${p.country} ${k} ${p.res[k]}`);
        if (!Number.isFinite(p.locked[k]) || p.locked[k] < 0) stats.errors.push(`잠금 오류 ${p.country} ${k}`);
      }
      for (const v of Object.values(p.pendingBonus)) {
        if (!Number.isFinite(v) || (v as number) < 0) stats.errors.push(`보너스 오류 ${p.country}`);
      }
    }
  }
  if (g.phase !== 'finished') {
    stats.errors.push(
      `미종료 R${g.round} ${g.phase} turn ${g.turnIndex}/${g.turnOrder.length} active ${g.activeId} seed ${seed} ${countries.join(',')}`,
    );
    return g;
  }
  for (const p of g.players) {
    stats.aidsGiven += p.aidGiven;
    stats.aidsTaken += p.aidTaken;
    stats.aidStars += p.starBreak.aid;
    if ((p.allyIds ?? []).length >= 2) stats.allies2 += 1;
    stats.econR10 += p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4;
    stats.econR10n += 1;
  }
  stats.games += 1;
  stats.rounds.push(g.round);
  stats.winnerStars.push(Math.max(...g.players.map((p) => p.stars)));
  if (g.round < g.maxRounds) stats.early += 1;
  if (g.winnerIds.length > 1) stats.ties += 1;
  if (g.tiebreak?.reason === 'economy') stats.tiebreaks += 1;
  const winnerIds = new Set(g.winnerIds);
  const share = 1 / Math.max(1, g.winnerIds.length);
  stats.winnerCount += g.winnerIds.length;
  for (const id of g.winnerIds) {
    const p = g.players.find((x) => x.id === id)!;
    stats.winBreak.dev += p.starBreak.dev;
    stats.winBreak.trade += p.starBreak.trade;
    stats.winBreak.contract += p.starBreak.contract;
    stats.winBreak.upkeep += p.starBreak.upkeep;
    stats.winBreak.goal += p.starBreak.goal;
    stats.winBreak.economy += p.starBreak.economy;
    stats.winBreak.alliance += p.starBreak.alliance;
    stats.winBreak.betray += p.starBreak.betray;
    stats.devCounts.push(p.dev);
  }
  for (const p of g.players) {
    add(stats.plays, p.style);
    add(stats.starSum, p.style, p.stars);
    if (winnerIds.has(p.id)) add(stats.wins, p.style, share);
    const sb = (stats.styleBreak[p.style] ??= { dev: 0, trade: 0, contract: 0, upkeep: 0, goal: 0, economy: 0, alliance: 0, betray: 0, contracts: 0 });
    sb.dev += p.starBreak.dev;
    sb.trade += p.starBreak.trade;
    sb.contract += p.starBreak.contract;
    sb.upkeep += p.starBreak.upkeep;
    sb.goal += p.starBreak.goal;
    sb.economy += p.starBreak.economy;
    sb.alliance += p.starBreak.alliance;
    sb.betray += p.starBreak.betray;
    if (p.starBreak.economy > 0) stats.econBonuses += 1;
    sb.contracts += p.stats.contracts;
    stats.devs += p.stats.devs;
    stats.trades += p.stats.trades;
    stats.offers += p.stats.tradeOffers;
    stats.offerWins += p.stats.tradeSuccess;
    stats.contracts += p.stats.contracts;
    stats.alliances += p.stats.alliances;
    stats.betrayals += p.stats.betrayals;
    if (g.goalResults?.[p.id]) stats.goals += 1;
    if (p.locked.money || p.locked.food || p.locked.energy || p.locked.tech) stats.errors.push(`종료 잠금 ${p.country}`);
  }
  return g;
}

function pct(n: number, d: number): string {
  return `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
}
function avg(a: number[]): string {
  return a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : '-';
}

const all = combos4();
const stats = blank();
const countryStats = blank();
const detail: Record<string, { stars: number; dev: number; contracts: number; trades: number; betrayal: number }> = {};
const t0 = Date.now();
let gseed = Number(process.env.SEED0 ?? 1);

for (const combo of all) {
  for (let i = 0; i < PER_COMBO; i += 1) {
    const offset = i % STYLES.length;
    const styles = [0, 1, 2, 3].map((k) => STYLES[(offset + k) % STYLES.length]);
    const g = play(combo, styles, gseed++, stats);
    if (g.phase !== 'finished') continue;
    const winners = new Set(g.winnerIds);
    for (const p of g.players) {
      add(countryStats.plays, p.country);
      add(countryStats.starSum, p.country, p.stars);
      if (winners.has(p.id)) add(countryStats.wins, p.country, 1 / Math.max(1, g.winnerIds.length));
      const d = (detail[p.country] ??= { stars: 0, dev: 0, contracts: 0, trades: 0, betrayal: 0 });
      d.stars += p.stars;
      d.dev += p.dev;
      d.contracts += p.stats.contracts;
      d.trades += p.stats.trades;
      d.betrayal += p.stats.betrayals;
    }
    countryStats.games += 1;
  }
}

const rounds = stats.rounds;
const rMin = rounds.length ? Math.min(...rounds) : 0;
const rMax = rounds.length ? Math.max(...rounds) : 0;

console.log(`\n=== ${stats.games}판 (조합 ${all.length} × ${PER_COMBO}) · ${((Date.now() - t0) / 1000).toFixed(1)}s ===`);
console.log(
  `완주 ${stats.games} · 오류 ${stats.errors.length} · 평균 ${avg(rounds)}R (${rMin}~${rMax}) · 조기 종료 ${stats.early} (${pct(stats.early, stats.games)}) · 우승 별 ${avg(stats.winnerStars)}`,
);
console.log(
  `무역 성공률 ${pct(stats.offerWins, stats.offers)} (성사 ${stats.offerWins} / 제안 ${stats.offers}) · 동맹 ${(stats.alliances / Math.max(1, stats.games)).toFixed(2)}/판 · 배신 ${(stats.betrayals / Math.max(1, stats.games)).toFixed(2)}/판 · 발전 ${(stats.devs / Math.max(1, stats.games)).toFixed(2)} · 계약 ${(stats.contracts / Math.max(1, stats.games)).toFixed(2)}`,
);
console.log(
  `계약 입찰 참여 ${avg(stats.bidders)}개국 · 비밀 목표 달성 ${pct(stats.goals, stats.games * 4)} · 공동 우승 ${pct(stats.ties, stats.games)} · 우승자 발전 Lv ${avg(stats.devCounts)}`,
);
console.log(
  `경제력 보너스 ${(stats.econBonuses / Math.max(1, stats.games)).toFixed(2)}개/판 · 경제력 타이브레이크로 우승 결정 ${stats.tiebreaks}판 (${pct(stats.tiebreaks, stats.games)})`,
);
console.log(
  `우승자 별 구성 — 발전 ${(stats.winBreak.dev / Math.max(1, stats.winnerCount)).toFixed(1)} · 교역 ${(stats.winBreak.trade / Math.max(1, stats.winnerCount)).toFixed(1)} · 계약 ${(stats.winBreak.contract / Math.max(1, stats.winnerCount)).toFixed(1)} · 유지 ${(stats.winBreak.upkeep / Math.max(1, stats.winnerCount)).toFixed(1)} · 목표 ${(stats.winBreak.goal / Math.max(1, stats.winnerCount)).toFixed(1)} · 경제 ${(stats.winBreak.economy / Math.max(1, stats.winnerCount)).toFixed(1)} · 동맹 ${(stats.winBreak.alliance / Math.max(1, stats.winnerCount)).toFixed(1)} · 배신 ${(stats.winBreak.betray / Math.max(1, stats.winnerCount)).toFixed(1)}`,
);

console.log('\n[v6.3 검증] 1턴 발전·행동 분포·자원 인플레·원조·다중 동맹');
{
  const total = Math.max(1, stats.games * 4 * 1);
  const firstRound = Object.entries(stats.r1Actions);
  const sumFirst = firstRound.reduce((a, [, v]) => a + v, 0);
  console.log(
    `1순환(첫 턴) 발전 ${stats.devTurn1}회 (${pct(stats.devTurn1, total)}) · 원조 제공 ${(stats.aidsGiven / Math.max(1, stats.games)).toFixed(2)}/판 · 요청 성공 ${(stats.aidsTaken / Math.max(1, stats.games)).toFixed(2)}/판 · 원조 별 ${(stats.aidStars / Math.max(1, stats.games)).toFixed(2)}/판`,
  );
  console.log(
    `1라운드 행동 분포 — ${firstRound
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${pct(v, sumFirst)}`)
      .join(' · ')}`,
  );
  console.log(
    `자원 인플레 — R1 평균 환산 ${(stats.econR1 / Math.max(1, stats.econR1n)).toFixed(1)} → R10 ${(
      stats.econR10 / Math.max(1, stats.econR10n)
    ).toFixed(1)} (증가 ${(((stats.econR10 / Math.max(1, stats.econR10n)) / Math.max(0.01, stats.econR1 / Math.max(1, stats.econR1n)) - 1) * 100).toFixed(0)}%) · 동맹 2개국 ${pct(stats.allies2, stats.games * 4)}`,
  );
}

console.log('\n[전략별] 승률 / 평균 별');
for (const s of STYLES) {
  console.log(
    `${s.padEnd(10)} ${pct(stats.wins[s] ?? 0, stats.plays[s] ?? 0).padStart(6)}  별 ${avg([(stats.starSum[s] ?? 0) / Math.max(1, stats.plays[s] ?? 1)]).padStart(6)}`,
  );
}

console.log('\n[전략별 별 구성] 발전/교역/계약/유지/목표/경제/동맹/배신 · 계약 수주');
for (const st of STYLES) {
  const b = stats.styleBreak[st];
  const n = Math.max(1, stats.plays[st] ?? 1);
  if (!b) continue;
  console.log(
    `${st.padEnd(10)} ${(b.dev / n).toFixed(2)} / ${(b.trade / n).toFixed(2)} / ${(b.contract / n).toFixed(2)} / ${(b.upkeep / n).toFixed(2)} / ${(b.goal / n).toFixed(2)} / ${(b.economy / n).toFixed(2)} / ${(b.alliance / n).toFixed(2)} / ${(b.betray / n).toFixed(2)} · 계약 ${(b.contracts / n).toFixed(2)}`,
  );
}

console.log('\n[국가별] 승률 (4인전 기준 25%, 목표 20~30%) / 평균 별·발전·계약·무역·배신');
for (const c of DEFAULT_POOL) {
  const n = Math.max(1, countryStats.plays[c] ?? 0);
  const d = detail[c];
  console.log(
    `${c} ${pct(countryStats.wins[c] ?? 0, countryStats.plays[c] ?? 0).padStart(6)} (${String(countryStats.plays[c] ?? 0).padStart(4)}판)  별 ${(d.stars / n).toFixed(2)} · 발전 ${(d.dev / n).toFixed(2)} · 계약 ${(d.contracts / n).toFixed(2)} · 무역 ${(d.trades / n).toFixed(1)} · 배신 ${(d.betrayal / n).toFixed(2)}`,
  );
}

if (stats.errors.length) {
  console.log('\n[오류 예시]', [...new Set(stats.errors)].slice(0, 10));
  console.log('오류 총', stats.errors.length);
}
