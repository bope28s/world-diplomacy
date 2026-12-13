/**
 * 1,000회 밸런스 시뮬레이션
 *  6가지 전략(자급자족·무역·계약·성장·공격·균형)을 무작위로 맞붙여
 *  - 자급자족(self) 전략이 실제로 약한지
 *  - 7개국 승률이 고른지(4인전 기준 25% 근처)
 *  를 수치로 검증한다.
 */
import { autoPlayRound, createGame, starRank } from '../src/engine/game';
import { DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, GameState, Strategy } from '../src/types';

const STRATS: Strategy[] = ['self', 'trade', 'contract', 'grow', 'attack', 'balance'];
const GAMES = Number(process.argv[2] ?? 1000);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const winByStrat: Record<string, number> = {};
const playByStrat: Record<string, number> = {};
const winByCountry: Record<string, number> = {};
const playByCountry: Record<string, number> = {};
const starsByStrat: Record<string, number[]> = {};
const tradeCount: Record<string, number[]> = {};
const contractWins: Record<string, number> = {};
let finished = 0;
let collapsed = 0;
let roundsTotal = 0;
const winnerStars: number[] = [];
let goalPhaseSeen = 0;
let negativeStars = 0;

for (let i = 0; i < GAMES; i += 1) {
  const rand = rng(1000 + i * 7919);
  const countries = [...DEFAULT_POOL];
  for (let k = countries.length - 1; k > 0; k -= 1) {
    const j = Math.floor(rand() * (k + 1));
    [countries[k], countries[j]] = [countries[j], countries[k]];
  }
  const lineup = countries.slice(0, 4) as CountryId[];
  // 전략은 6가지 중 무작위(중복 허용) — 네 자리가 서로 다른 전략을 갖도록 셔플 후 4개
  const strats = [...STRATS];
  for (let k = strats.length - 1; k > 0; k -= 1) {
    const j = Math.floor(rand() * (k + 1));
    [strats[k], strats[j]] = [strats[j], strats[k]];
  }
  const assigned = strats.slice(0, 4);

  let g: GameState = createGame({ simulation: true, seed: 1000 + i, countries: lineup, strategies: assigned });
  if (g.phase === 'goal') goalPhaseSeen += 1;

  let guard = 0;
  while (g.phase !== 'finished' && guard < 15) {
    guard += 1;
    g = autoPlayRound(g);
  }
  if (g.phase !== 'finished') {
    console.log('미종료 게임', i, g.round, g.phase);
    continue;
  }
  finished += 1;
  roundsTotal += g.round;
  if (g.collapsed) collapsed += 1;
  const winner = g.players.find((p) => p.id === g.winnerId);
  winnerStars.push(winner?.stars ?? 0);
  for (const p of g.players) {
    playByStrat[p.strategy] = (playByStrat[p.strategy] ?? 0) + 1;
    playByCountry[p.country] = (playByCountry[p.country] ?? 0) + 1;
    (starsByStrat[p.strategy] ??= []).push(p.stars);
    (tradeCount[p.strategy] ??= []).push(p.stats.trades);
    contractWins[p.strategy] = (contractWins[p.strategy] ?? 0) + p.stats.contracts;
    if (p.stars < 0) negativeStars += 1;
    if (p.id === g.winnerId) {
      winByStrat[p.strategy] = (winByStrat[p.strategy] ?? 0) + 1;
      winByCountry[p.country] = (winByCountry[p.country] ?? 0) + 1;
    }
  }
  if (starRank(g)[0].id !== g.winnerId) console.log('우승자 불일치!', i);
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
const avg = (a: number[]) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : '-');

console.log(`\n=== ${GAMES}회 시뮬레이션 (완주 ${finished}, 붕괴 ${collapsed}, 평균 ${(roundsTotal / finished).toFixed(1)}R) ===`);
console.log(`우승팀 평균 별 ${avg(winnerStars)} · 음수 별 플레이어 ${negativeStars}건 · goal phase ${goalPhaseSeen}`);
console.log('\n[전략별] 승률 / 평균 별 / 평균 무역 / 평균 계약');
for (const s of STRATS) {
  console.log(
    `${s.padEnd(9)} ${pct(winByStrat[s] ?? 0, playByStrat[s] ?? 0).padStart(6)}  별 ${avg(starsByStrat[s] ?? []).padStart(6)}  무역 ${avg(tradeCount[s] ?? []).padStart(5)}  계약 ${((contractWins[s] ?? 0) / Math.max(1, playByStrat[s] ?? 1)).toFixed(2)}`,
  );
}
console.log('\n[국가별] 승률 (4인전 균형 기준 25%)');
for (const c of DEFAULT_POOL) {
  console.log(`${c} ${pct(winByCountry[c] ?? 0, playByCountry[c] ?? 0).padStart(6)} (${playByCountry[c] ?? 0}판)`);
}
