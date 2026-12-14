/**
 * v7.0 종합 시뮬레이션 A~F — 각 2,800판(70조합 × 40판, 동일 시드).
 *
 *   A: v6.5 기준            — 호주 A · v6.4 목표 · 기존 AI · 단일 자원 원조
 *   B: 호주 기술+1/자금보정  — A에서 호주만 B안
 *   C: 호주 식량+1          — A에서 호주만 C안
 *   D: 비밀 목표 개편        — A에서 목표만 v7.0
 *   E: AI+복합 원조 개선     — A에서 AI·원조만 v7.0
 *   F: 최적 조합            — 호주 최종안 + v7.0 목표 + AI + 복합 원조 (계약왕 ⭐3)
 *   F4: F + 계약왕 ⭐4 비교
 *
 * 지표: 국가별 승률(20~30%)·목표별 달성률·기대 승점·R10 잔여 자원·복합 원조 비율·
 *       선두 교체·R8 이후 역전율·유지비 실패율.
 *
 *   npx tsx scripts/sim-v70.ts              # 전부
 *   REPS=5 npx tsx scripts/sim-v70.ts       # 빠른 확인
 *   ONLY=F npx tsx scripts/sim-v70.ts       # 한 변형만
 */
import { BALANCE } from '../src/data/rules';
import { applyAuVariant, applyBrTweaks, DEFAULT_POOL } from '../src/data/countries';
import { applyAction, createGame, playerOf, starRank } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import type { CountryId, GameEvent, GameState, Strategy } from '../src/types';

const REPS = Number(process.env.REPS ?? 40);
const SEED0 = Number(process.env.SEED0 ?? 1);
const ONLY = (process.env.ONLY ?? '')
  .toUpperCase()
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];
const RES = ['money', 'food', 'energy', 'tech'] as const;
const GOALS = ['economy', 'devKing', 'tradeKing', 'contractKing', 'allianceKing', 'peacemaker', 'aidKing', 'balance'];

interface Variant {
  key: string;
  au: 'A' | 'B' | 'C';
  goals: 'v64' | 'v70';
  ai: boolean;
  composite: boolean;
  contractKing: 3 | 4;
  brFood?: number;
  brMoney?: number;
  brProd?: number;
}

const VARIANTS: Variant[] = [
  { key: 'A', au: 'A', goals: 'v64', ai: false, composite: false, contractKing: 3 },
  { key: 'B', au: 'B', goals: 'v64', ai: false, composite: false, contractKing: 3 },
  { key: 'C', au: 'C', goals: 'v64', ai: false, composite: false, contractKing: 3 },
  { key: 'D', au: 'A', goals: 'v70', ai: false, composite: false, contractKing: 3 },
  { key: 'E', au: 'A', goals: 'v64', ai: true, composite: true, contractKing: 3 },
  { key: 'F', au: 'C', goals: 'v70', ai: true, composite: true, contractKing: 3, brMoney: 4 },
  { key: 'F4', au: 'C', goals: 'v70', ai: true, composite: true, contractKing: 4, brMoney: 4 },
];

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1)
          out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

interface Metrics {
  games: number;
  errors: string[];
  wins: Record<string, number>;
  plays: Record<string, number>;
  styleWins: Record<string, number>;
  stylePlays: Record<string, number>;
  upkeepFails: number;
  upkeepRounds: number;
  trades: number;
  tradeOffers: number;
  tradeSuccess: number;
  left: Record<string, number>;
  leftN: number;
  goalHit: Record<string, number>;
  goalPick: Record<string, number>;
  alliances: number;
  betrayals: number;
  aids: number;
  aidBundles: number;
  aidComposite: number;
  winnerStars: number;
  ties: number;
  leaderSwaps: number;
  comebacks: number;
  r8Games: number;
  contract2: number;
  contract2Wins: number;
  contractMaxSwing: number;
  winnerGoal: number;
  winnerGoalN: number;
}

function blank(): Metrics {
  return {
    games: 0,
    errors: [],
    wins: {},
    plays: {},
    styleWins: {},
    stylePlays: {},
    upkeepFails: 0,
    upkeepRounds: 0,
    trades: 0,
    tradeOffers: 0,
    tradeSuccess: 0,
    left: { money: 0, food: 0, energy: 0, tech: 0 },
    leftN: 0,
    goalHit: {},
    goalPick: {},
    alliances: 0,
    betrayals: 0,
    aids: 0,
    aidBundles: 0,
    aidComposite: 0,
    winnerStars: 0,
    ties: 0,
    leaderSwaps: 0,
    comebacks: 0,
    r8Games: 0,
    contract2: 0,
    contract2Wins: 0,
    contractMaxSwing: 0,
    winnerGoal: 0,
    winnerGoalN: 0,
  };
}

const add = (rec: Record<string, number>, k: string, n = 1) => {
  rec[k] = (rec[k] ?? 0) + n;
};

function play(countries: CountryId[], styles: Strategy[], seed: number, m: Metrics): void {
  let g: GameState = createGame({ simulation: true, countries, strategies: styles, seed });
  let guard = 0;
  let lastReport = 0;
  let leader = starRank(g)[0]?.id ?? '';
  let r8Leader: string | null = null;
  const seen = new Set<string>();
  while (g.phase !== 'finished' && guard < 700) {
    guard += 1;
    const active = playerOf(g, g.activeId);
    const action = chooseAIAction(g, active.id) ?? ({ type: 'pass' as const });
    const res = applyAction(g, action, active.id, false);
    if (!res.ok) {
      m.errors.push(`${action.type}: ${res.message}`);
      const fb = applyAction(g, { type: 'pass' }, active.id, false);
      if (!fb.ok) break;
      g = fb.state;
      continue;
    }
    g = res.state;
    // 선두 교체
    const nowLeader = starRank(g)[0]?.id ?? '';
    if (nowLeader !== leader) {
      m.leaderSwaps += 1;
      leader = nowLeader;
    }
    // 사건 기록 — 복합 원조 활용
    for (const e of g.events ?? []) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const ev = e as GameEvent;
      if (ev.kind === 'aidDone') {
        m.aidBundles += 1;
        const kinds = RES.filter((k) => (ev.data?.give?.[k] ?? 0) > 0).length;
        if (kinds >= 2) m.aidComposite += 1;
      }
    }
    if (g.roundReport && g.roundReport.round > lastReport) {
      lastReport = g.roundReport.round;
      for (const ok of Object.values(g.roundReport.upkeep)) {
        m.upkeepRounds += 1;
        if (!ok) m.upkeepFails += 1;
      }
      if (lastReport === 8) r8Leader = starRank(g)[0]?.id ?? null;
    }
  }
  if (g.phase !== 'finished') {
    m.errors.push(`미종료 R${g.round} seed ${seed} ${countries.join(',')}`);
    return;
  }
  m.games += 1;
  m.winnerStars += Math.max(...g.players.map((p) => p.stars));
  if (g.winnerIds.length > 1) m.ties += 1;
  const winnerIds = new Set(g.winnerIds);
  const share = 1 / Math.max(1, g.winnerIds.length);
  if (r8Leader) {
    m.r8Games += 1;
    if (!winnerIds.has(r8Leader)) m.comebacks += 1;
  }
  for (const p of g.players) {
    add(m.plays, p.country);
    add(m.stylePlays, p.style);
    if (winnerIds.has(p.id)) add(m.wins, p.country, share);
    for (const k of RES) m.left[k] += p.res[k];
    m.leftN += 1;
    if (p.goal) {
      add(m.goalPick, p.goal);
      if (g.goalResults?.[p.id]) add(m.goalHit, p.goal);
    }
    m.alliances += p.stats.alliances;
    m.betrayals += p.stats.betrayals;
    m.trades += p.stats.trades;
    m.tradeOffers += p.stats.tradeOffers;
    m.tradeSuccess += p.stats.tradeSuccess;
    m.aids += p.aidGiven;
    if (p.stats.contracts >= 2) {
      m.contract2 += 1;
      if (winnerIds.has(p.id)) m.contract2Wins += 1;
      m.contractMaxSwing = Math.max(m.contractMaxSwing, p.stats.contracts);
    }
  }
  for (const id of g.winnerIds) {
    const p = playerOf(g, id);
    m.winnerGoalN += 1;
    if (g.goalResults?.[p.id]) m.winnerGoal += 1;
  }
}

const combos = combos4();
const results: { v: Variant; m: Metrics }[] = [];
const t0 = Date.now();

for (const v of VARIANTS) {
  if (ONLY.length && !ONLY.includes(v.key)) continue;
  applyAuVariant(v.au);
  BALANCE.goalSet = v.goals;
  BALANCE.aiV70 = v.ai;
  BALANCE.aidComposite = v.composite;
  BALANCE.contractKingBonus = v.contractKing;
  applyBrTweaks({ food: v.brFood ?? 6, money: v.brMoney ?? 7, produceFood: v.brProd ?? 5 });
  const m = blank();
  let gseed = SEED0;
  for (const combo of combos) {
    for (let i = 0; i < REPS; i += 1) {
      const offset = i % STYLES.length;
      const styles = [0, 1, 2, 3].map((k) => STYLES[(offset + k) % STYLES.length]);
      play(combo, styles, gseed++, m);
    }
  }
  results.push({ v, m });
  console.log(`[${v.key}] ${m.games}판 · 오류 ${m.errors.length} · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
const avg = (n: number, d: number) => (n / Math.max(1, d)).toFixed(2);
const head = () => results.map((r) => r.v.key.padStart(7)).join('');

console.log(`\n=== v7.0 A~F 종합 시뮬레이션 · 70조합 × ${REPS}판 × ${results.length}변형 · ${((Date.now() - t0) / 1000).toFixed(0)}s ===`);
console.log('A v6.5 · B 호주기술 · C 호주식량 · D 목표개편 · E AI+복합원조 · F 최적조합 · F4=F+계약왕⭐4');

console.log('\n[국가별 승률] 목표 20~30%');
console.log(`국가    ${head()}`);
for (const c of DEFAULT_POOL) {
  console.log(`${c.padEnd(6)}${results.map((r) => pct(r.m.wins[c] ?? 0, r.m.plays[c] ?? 0).padStart(7)).join('')}`);
}

console.log('\n[핵심 지표]');
const rows: [string, (m: Metrics) => string][] = [
  ['유지비 실패율', (m) => pct(m.upkeepFails, m.upkeepRounds)],
  ['무역 성사율', (m) => pct(m.tradeSuccess, m.tradeOffers)],
  ['무역 건수/판', (m) => avg(m.trades, m.games)],
  ['동맹/판', (m) => avg(m.alliances, m.games)],
  ['배신/판', (m) => avg(m.betrayals, m.games)],
  ['원조 제공/판', (m) => avg(m.aids, m.games)],
  ['복합 원조 비율', (m) => pct(m.aidComposite, m.aidBundles)],
  ['우승 별', (m) => avg(m.winnerStars, m.games)],
  ['공동 우승', (m) => pct(m.ties, m.games)],
  ['선두 교체/판', (m) => avg(m.leaderSwaps, m.games)],
  ['R8 이후 역전', (m) => pct(m.comebacks, m.r8Games)],
  ['계약 2회 수주(명/판)', (m) => avg(m.contract2, m.games)],
  ['그중 우승 비율', (m) => pct(m.contract2Wins, m.contract2)],
  ['우승자 목표 달성률', (m) => pct(m.winnerGoal, m.winnerGoalN)],
  ['목표 전체 달성률', (m) => pct(Object.values(m.goalHit).reduce((a, b) => a + b, 0), Object.values(m.goalPick).reduce((a, b) => a + b, 0))],
];
for (const [label, fn] of rows) console.log(`${label.padEnd(18)}${results.map((r) => fn(r.m).padStart(7)).join('')}`);

console.log('\n[R10 잔여 자원 평균 (참가자당)]');
console.log(`자원    ${head()}`);
for (const k of RES) console.log(`${k.padEnd(7)}${results.map((r) => avg(r.m.left[k] ?? 0, r.m.leftN).padStart(7)).join('')}`);

console.log('\n[비밀 목표별 달성률 / 기대 승점] (괄호=배정 수)');
console.log(`목표        ${head()}`);
for (const gid of GOALS) {
  console.log(
    `${gid.padEnd(12)}${results
      .map((r) => `${pct(r.m.goalHit[gid] ?? 0, r.m.goalPick[gid] ?? 0)}`.padStart(7))
      .join('')}  ${results.map((r) => `(${r.m.goalPick[gid] ?? 0})`).join(' ')}`,
  );
}

console.log('\n[판정]');
for (const r of results) {
  const cw = DEFAULT_POOL.map((c) => ((r.m.wins[c] ?? 0) / Math.max(1, r.m.plays[c] ?? 1)) * 100);
  const au = cw[DEFAULT_POOL.indexOf('AU')];
  const br = cw[DEFAULT_POOL.indexOf('BR')];
  const inBand = cw.filter((x) => x >= 20 && x <= 30).length;
  const goalRate = Object.values(r.m.goalHit).reduce((a, b) => a + b, 0) / Math.max(1, Object.values(r.m.goalPick).reduce((a, b) => a + b, 0));
  console.log(
    `[${r.v.key}] 20~30% 안 ${inBand}/8 · 범위 ${Math.min(...cw).toFixed(1)}~${Math.max(...cw).toFixed(1)}% · 호주 ${au.toFixed(
      1,
    )}% · 브라질 ${br.toFixed(1)}% · 유지비 실패 ${pct(r.m.upkeepFails, r.m.upkeepRounds)} · 복합원조 ${pct(
      r.m.aidComposite,
      r.m.aidBundles,
    )} · 목표 달성 ${(goalRate * 100).toFixed(1)}%`,
  );
  if (r.m.errors.length) console.log('  오류 예시', [...new Set(r.m.errors)].slice(0, 5), '총', r.m.errors.length);
}
