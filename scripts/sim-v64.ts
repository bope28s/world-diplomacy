/**
 * v6.4 A/B/C/D 비교 시뮬레이션 — 점진적 유지비 × 두 번째 동맹 생산 보상.
 *
 *   A: 기존 유지비(v6.3) / 두 번째 동맹 생산 보상 없음
 *   B: 점진적 유지비     / 두 번째 동맹 생산 보상 없음
 *   C: 기존 유지비(v6.3) / 두 번째 동맹 생산 보상 있음
 *   D: 점진적 유지비     / 두 번째 동맹 생산 보상 있음
 *
 * 동일한 70조합(8개국 중 4개국) × 40판 = 2,800판씩, 같은 시드를 쓴다(총 11,200판).
 * 지표: 국가별 승률(목표 20~30%)·전략별 승률·R10 잔여 자원(기술/에너지 잉여)·유지비 실패율·
 *       무역 성사율·비밀 목표별 달성률·동맹/배신/원조 빈도.
 *
 *   npx tsx scripts/sim-v64.ts            # 4개 변형 전부 (2,800판씩)
 *   REPS=5 npx tsx scripts/sim-v64.ts     # 빠른 확인 (70×5)
 *   ONLY=D npx tsx scripts/sim-v64.ts     # 한 변형만
 */
import { BALANCE } from '../src/data/rules';
import { applyAction, createGame, playerOf } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, GameState, Strategy } from '../src/types';

const REPS = Number(process.env.REPS ?? 40);
const SEED0 = Number(process.env.SEED0 ?? 1);
const ONLY = (process.env.ONLY ?? '').toUpperCase();
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];
const RES = ['money', 'food', 'energy', 'tech'] as const;

interface Variant {
  key: 'A' | 'B' | 'C' | 'D';
  upkeep: 'legacy' | 'progressive';
  second: boolean;
}

const VARIANTS: Variant[] = [
  { key: 'A', upkeep: 'legacy', second: false },
  { key: 'B', upkeep: 'progressive', second: false },
  { key: 'C', upkeep: 'legacy', second: true },
  { key: 'D', upkeep: 'progressive', second: true },
];

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1) out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

interface Metrics {
  games: number;
  errors: string[];
  wins: Record<string, number>;
  plays: Record<string, number>;
  styleWins: Record<string, number>;
  stylePlays: Record<string, number>;
  styleStars: Record<string, number>;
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
  allies2: number;
  aids: number;
  winnerStars: number;
  ties: number;
  tiebreaks: number;
  contracts: number;
  bids: number;
  econR1: number;
  econR1n: number;
  devs: number;
}

function blank(): Metrics {
  return {
    games: 0,
    errors: [],
    wins: {},
    plays: {},
    styleWins: {},
    stylePlays: {},
    styleStars: {},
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
    allies2: 0,
    aids: 0,
    winnerStars: 0,
    ties: 0,
    tiebreaks: 0,
    contracts: 0,
    bids: 0,
    econR1: 0,
    econR1n: 0,
    devs: 0,
  };
}

const add = (rec: Record<string, number>, k: string, n = 1) => {
  rec[k] = (rec[k] ?? 0) + n;
};

function play(countries: CountryId[], styles: Strategy[], seed: number, m: Metrics): GameState {
  let g: GameState = createGame({ simulation: true, countries, strategies: styles, seed });
  let guard = 0;
  let lastReport = 0;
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
    if (g.roundReport && g.roundReport.round > lastReport) {
      lastReport = g.roundReport.round;
      for (const ok of Object.values(g.roundReport.upkeep)) {
        m.upkeepRounds += 1;
        if (!ok) m.upkeepFails += 1;
      }
      if (lastReport === 1) {
        for (const p of g.players) {
          m.econR1 += p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4;
          m.econR1n += 1;
        }
      }
    }
    for (const p of g.players) {
      for (const k of RES) {
        if (!Number.isFinite(p.res[k]) || p.res[k] < 0) m.errors.push(`자원 오류 ${p.country} ${k} ${p.res[k]}`);
      }
    }
  }
  if (g.phase !== 'finished') {
    m.errors.push(`미종료 R${g.round} seed ${seed} ${countries.join(',')}`);
    return g;
  }
  m.games += 1;
  m.winnerStars += Math.max(...g.players.map((p) => p.stars));
  if (g.winnerIds.length > 1) m.ties += 1;
  if (g.tiebreak?.reason === 'economy') m.tiebreaks += 1;
  const winnerIds = new Set(g.winnerIds);
  const share = 1 / Math.max(1, g.winnerIds.length);
  for (const p of g.players) {
    add(m.plays, p.country);
    add(m.stylePlays, p.style);
    add(m.styleStars, p.style, p.stars);
    if (winnerIds.has(p.id)) {
      add(m.wins, p.country, share);
      add(m.styleWins, p.style, share);
    }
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
    m.contracts += p.stats.contracts;
    m.bids += p.stats.bids;
    m.aids += p.aidGiven;
    m.devs += p.stats.devs;
    if ((p.allyIds ?? []).length >= 2) m.allies2 += 1;
  }
  return g;
}

const combos = combos4();
const results: { v: Variant; m: Metrics }[] = [];
const t0 = Date.now();

for (const v of VARIANTS) {
  if (ONLY && v.key !== ONLY) continue;
  BALANCE.upkeep = v.upkeep;
  BALANCE.secondAlliancePerRound = v.second;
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
  console.log(
    `[${v.key}] ${m.games}판 · 오류 ${m.errors.length} · ${((Date.now() - t0) / 1000).toFixed(0)}s`,
  );
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
const avg = (n: number, d: number) => (n / Math.max(1, d)).toFixed(2);

console.log(`\n=== v6.4 A/B/C/D 비교 · 70조합 × ${REPS}판 × ${results.length}변형 · ${((Date.now() - t0) / 1000).toFixed(0)}s ===`);
console.log('A=기존유지비/두번째동맹없음 · B=점진유지비/없음 · C=기존/있음 · D=점진/있음');

console.log('\n[국가별 승률] 목표 20~30%');
console.log(`국가   ${results.map((r) => r.v.key.padStart(6)).join('')}`);
for (const c of DEFAULT_POOL) {
  console.log(`${c}    ${results.map((r) => pct(r.m.wins[c] ?? 0, r.m.plays[c] ?? 0).padStart(6)).join('')}`);
}

console.log('\n[전략별 승률 / 평균 별]');
console.log(`전략      ${results.map((r) => r.v.key.padStart(6)).join('')}`);
for (const st of STYLES) {
  console.log(
    `${st.padEnd(10)}${results
      .map((r) => pct(r.m.styleWins[st] ?? 0, r.m.stylePlays[st] ?? 0).padStart(6))
      .join('')}   별 ${results.map((r) => avg(r.m.styleStars[st] ?? 0, r.m.stylePlays[st] ?? 0).padStart(5)).join(' / ')}`,
  );
}

console.log('\n[핵심 지표]');
const rows: [string, (m: Metrics) => string][] = [
  ['유지비 실패율', (m) => pct(m.upkeepFails, m.upkeepRounds)],
  ['무역 성사율', (m) => pct(m.tradeSuccess, m.tradeOffers)],
  ['무역 건수/판', (m) => avg(m.trades, m.games)],
  ['동맹/판', (m) => avg(m.alliances, m.games)],
  ['배신/판', (m) => avg(m.betrayals, m.games)],
  ['동맹 2개국', (m) => pct(m.allies2, m.leftN)],
  ['원조 제공/판', (m) => avg(m.aids, m.games)],
  ['계약 수주/판', (m) => avg(m.contracts, m.games)],
  ['우승 별', (m) => avg(m.winnerStars, m.games)],
  ['공동 우승', (m) => pct(m.ties, m.games)],
  ['경제력 타이브레이크', (m) => pct(m.tiebreaks, m.games)],
  ['R1 자원가치', (m) => avg(m.econR1, m.econR1n)],
];
for (const [label, fn] of rows) {
  console.log(`${label.padEnd(16)}${results.map((r) => fn(r.m).padStart(8)).join('')}`);
}

console.log('\n[R10 잔여 자원 평균 (판당·참가자)]');
console.log(`자원      ${results.map((r) => r.v.key.padStart(8)).join('')}`);
for (const k of RES) {
  console.log(`${k.padEnd(8)}${results.map((r) => avg(r.m.left[k] ?? 0, r.m.leftN).padStart(8)).join('')}`);
}
console.log(
  `가치합    ${results
    .map((r) => {
      const v = r.m.left.money + r.m.left.food * 2 + r.m.left.energy * 3 + r.m.left.tech * 4;
      return avg(v, r.m.leftN).padStart(8);
    })
    .join('')}`,
);
console.log(
  `기술 잉여 ${results.map((r) => avg(r.m.left.tech ?? 0, r.m.leftN).padStart(8)).join('')}  (R10 남은 기술 — 높을수록 인플레)`,
);

console.log('\n[비밀 목표별 달성률] (괄호는 배정 수)');
const goals = ['economy', 'devKing', 'tradeKing', 'contractKing', 'allianceKing', 'peacemaker', 'aidKing', 'balance'];
console.log(`목표        ${results.map((r) => r.v.key.padStart(8)).join('')}`);
for (const gid of goals) {
  console.log(
    `${gid.padEnd(11)}${results
      .map((r) => `${pct(r.m.goalHit[gid] ?? 0, r.m.goalPick[gid] ?? 0)}`.padStart(8))
      .join('')}   ${results.map((r) => `(${r.m.goalPick[gid] ?? 0})`).join(' ')}`,
  );
}

for (const r of results) {
  const cw = DEFAULT_POOL.map((c) => ((r.m.wins[c] ?? 0) / Math.max(1, r.m.plays[c] ?? 1)) * 100);
  const inBand = cw.filter((x) => x >= 20 && x <= 30).length;
  console.log(
    `\n[${r.v.key} 판정] 국가 승률 20~30% 안: ${inBand}/8 · 범위 ${Math.min(...cw).toFixed(1)}~${Math.max(...cw).toFixed(
      1,
    )}% · 유지비 실패 ${pct(r.m.upkeepFails, r.m.upkeepRounds)} · 기술 잉여 ${avg(
      r.m.left.tech ?? 0,
      r.m.leftN,
    )} · 목표 달성 ${pct(
      Object.values(r.m.goalHit).reduce((a, b) => a + b, 0),
      Object.values(r.m.goalPick).reduce((a, b) => a + b, 0),
    )}`,
  );
  if (r.m.errors.length) console.log('  오류 예시', [...new Set(r.m.errors)].slice(0, 5), '총', r.m.errors.length);
}
