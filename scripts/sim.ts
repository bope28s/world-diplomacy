/**
 * 밸런스 시뮬레이션 — 7개국 중 4개국 35조합 × N판
 *  - 국가별 최소 1,000회 참가 (35조합 × 50판 = 1,750판, 각 국가 20조합 × 50 = 1,000회)
 *  - 5가지 전략(경제/발전/경쟁/외교/견제) 고른 경쟁력
 *  - 무역 없는 '고립' 전략은 확실히 불리
 *  - 완주율 100%, 자원 음수/잠금/동기화 오류 0건
 */
import { applyAction, createGame, playerOf, starRank } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, GameState, Strategy } from '../src/types';

const PER_COMBO = Number(process.argv[2] ?? 50);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'control'];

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
  contracts: number;
  sanctions: number;
  alliances: number;
  goals: number;
  winnerStars: number[];
  contractBidders: number[];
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
    contracts: 0,
    sanctions: 0,
    alliances: 0,
    goals: 0,
    winnerStars: [],
    contractBidders: [],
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
  while (g.phase !== 'finished' && guard < 400) {
    guard += 1;
    const active = playerOf(g, g.activeId);
    const action = chooseAIAction(g, active.id) ?? { type: 'pass' as const };
    const res = applyAction(g, action, active.id);
    if (!res.ok) {
      stats.errors.push(`${action.type}: ${res.message}`);
      break;
    }
    g = res.state;
    if (g.turnSerial === prevSerial) stats.errors.push('turnSerial 정지');
    prevSerial = g.turnSerial;
    if (g.roundReport && g.roundReport.round > lastReport) {
      lastReport = g.roundReport.round;
      stats.contractBidders.push(g.roundReport.bidders);
    }
    for (const p of g.players) {
      for (const k of ['money', 'food', 'energy', 'tech'] as const) {
        if (p.res[k] < 0) stats.errors.push(`음수 자원 ${p.country} ${k} ${p.res[k]}`);
        if (!Number.isFinite(p.res[k])) stats.errors.push(`NaN 자원 ${p.country} ${k}`);
      }
      if ((p.locked.money || p.locked.food || p.locked.energy || p.locked.tech) && !g.contract.bids[p.id]) {
        stats.errors.push(`잠금 불일치 ${p.country}`);
      }
    }
  }
  if (g.phase !== 'finished') {
    stats.errors.push(`미종료 R${g.round} ${g.phase} turn ${g.turnIndex}/${g.turnOrder.length} active ${g.activeId} seed ${seed} ${countries.join(',')}`);
    return g;
  }
  stats.games += 1;
  stats.rounds.push(g.round);
  stats.winnerStars.push(Math.max(...g.players.map((p) => p.stars)));
  if (g.round < g.maxRounds) stats.early += 1;
  const winnerIds = new Set(g.winnerIds);
  for (const p of g.players) {
    add(stats.plays, p.style);
    add(stats.starSum, p.style, p.stars);
    if (winnerIds.has(p.id)) add(stats.wins, p.style);
    stats.devs += p.stats.devs;
    stats.trades += p.stats.trades;
    stats.contracts += p.stats.contracts;
    stats.sanctions += p.stats.sanctions;
    stats.alliances += p.stats.alliances;
    if (g.goalResults?.[p.id]) stats.goals += 1;
    // 잠금은 라운드 종료 뒤 0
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
const detail: Record<string, { stars: number; dev: number; contracts: number; trades: number; sanctions: number }> = {};
const t0 = Date.now();
let gseed = 1;

for (const combo of all) {
  for (let i = 0; i < PER_COMBO; i += 1) {
    const offset = i % STYLES.length;
    const styles = [0, 1, 2, 3].map((k) => STYLES[(offset + k) % STYLES.length]);
    const g = play(combo, styles, gseed++, stats);
    if (g.phase !== 'finished') continue;
    // 국가별 집계는 같은 판 결과에서
    const winners = new Set(g.winnerIds);
    for (const p of g.players) {
      add(countryStats.plays, p.country);
      add(countryStats.starSum, p.country, p.stars);
      if (winners.has(p.id)) add(countryStats.wins, p.country);
      const d = (detail[p.country] ??= { stars: 0, dev: 0, contracts: 0, trades: 0, sanctions: 0 });
      d.stars += p.stars;
      d.dev += p.dev;
      d.contracts += p.stats.contracts;
      d.trades += p.stats.trades;
      d.sanctions += p.stats.sanctions;
    }
    countryStats.games += 1;
  }
}

/* 고립 전략 대조군 — 한 자리만 무역/동맹을 전혀 하지 않는다 */
const iso = blank();
const isoCountry: Record<string, { wins: number; plays: number; stars: number }> = {};
for (const combo of all) {
  for (let i = 0; i < Math.max(10, Math.round(PER_COMBO / 5)); i += 1) {
    const styles: Strategy[] = [STYLES[(i + 1) % 5], STYLES[(i + 2) % 5], STYLES[(i + 3) % 5]];
    styles.splice(i % 4, 0, 'isolate');
    const g = play(combo, styles, gseed++, iso);
    if (g.phase !== 'finished') continue;
    const winners = new Set(g.winnerIds);
    for (const p of g.players) {
      add(iso.plays, p.style);
      add(iso.starSum, p.style, p.stars);
      if (winners.has(p.id)) add(iso.wins, p.style);
      const c = (isoCountry[p.country] ??= { wins: 0, plays: 0, stars: 0 });
      c.plays += 1;
      c.stars += p.stars;
      if (winners.has(p.id)) c.wins += 1;
    }
  }
}

console.log(`\n=== ${stats.games}판 (조합 ${all.length} × ${PER_COMBO}) · ${((Date.now() - t0) / 1000).toFixed(1)}s ===`);
console.log(
  `완주 ${stats.games} · 오류 ${stats.errors.length} · 평균 ${avg(stats.rounds)}R · 조기 종료 ${stats.early} (${pct(stats.early, stats.games)}) · 우승 별 ${avg(stats.winnerStars)}`,
);
console.log(
  `평균 계약 참여 ${avg(stats.contractBidders)}개국 · 발전 ${(stats.devs / stats.games).toFixed(1)}/판 · 무역 ${(stats.trades / stats.games).toFixed(1)}/판 · 계약 ${(stats.contracts / stats.games).toFixed(1)}/판 · 동맹 ${(stats.alliances / stats.games).toFixed(1)} · 제재 ${(stats.sanctions / stats.games).toFixed(1)} · 목표 달성 ${pct(stats.goals, stats.games * 4)}`,
);

console.log('\n[전략별] 승률 / 평균 별');
for (const s of STYLES) {
  console.log(
    `${s.padEnd(10)} ${pct(stats.wins[s] ?? 0, stats.plays[s] ?? 0).padStart(6)}  별 ${avg([(stats.starSum[s] ?? 0) / Math.max(1, stats.plays[s] ?? 1)]).padStart(6)}`,
  );
}
console.log('\n[국가별] 승률 (4인전 기준 25%, 목표 20~30%) / 평균 별·발전·계약·무역');
for (const c of DEFAULT_POOL) {
  const n = Math.max(1, countryStats.plays[c] ?? 0);
  const d = detail[c];
  console.log(
    `${c} ${pct(countryStats.wins[c] ?? 0, countryStats.plays[c] ?? 0).padStart(6)} (${String(countryStats.plays[c] ?? 0).padStart(4)}판)  별 ${(d.stars / n).toFixed(2)} · 발전 ${(d.dev / n).toFixed(2)} · 계약 ${(d.contracts / n).toFixed(2)} · 무역 ${(d.trades / n).toFixed(1)}`,
  );
}

console.log('\n[고립 대조군] 승률 — 무역·동맹 전무');
for (const s of ['isolate', ...STYLES]) {
  if (!iso.plays[s]) continue;
  console.log(`${s.padEnd(10)} ${pct(iso.wins[s] ?? 0, iso.plays[s] ?? 0).padStart(6)} (${iso.plays[s]}판)`);
}
console.log('\n[고립 국가별] 승률 / 평균 별');
for (const c of DEFAULT_POOL) {
  const d = isoCountry[c];
  if (!d) continue;
  console.log(`${c} ${pct(d.wins, d.plays).padStart(6)} (${d.plays}판)  별 ${(d.stars / d.plays).toFixed(2)}`);
}

if (stats.errors.length) {
  console.log('\n[오류 예시]', [...new Set(stats.errors)].slice(0, 8));
}
