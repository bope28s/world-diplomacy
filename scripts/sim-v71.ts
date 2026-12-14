/**
 * v7.1 확정 규칙 밸런스 시뮬레이션 — 70조합 × 40판 = 2,800판.
 *
 *   npx tsx scripts/sim-v71.ts              # 2,800판 (기본 시드 1)
 *   SEED0=9001 npx tsx scripts/sim-v71.ts   # 다른 시드로 재검증
 *   REPS=5 npx tsx scripts/sim-v71.ts       # 빠른 확인
 *   SELFTEST=1 npx tsx scripts/sim-v71.ts   # 규칙 자기 점검만
 *
 * src의 규칙 상수(스위치 없음)를 그대로 쓴다 — 배포되는 규칙과 같은 코드다.
 */
import {
  RULES,
  aidEligible,
  devStarReward,
  marketLimitFor,
  marketSellLimitFor,
  resourceValueBase,
  upkeepForRound,
  upkeepValue,
} from '../src/data/rules';
import { COUNTRIES, DEFAULT_POOL } from '../src/data/countries';
import { GOALS, goalDefs } from '../src/data/goals';
import { applyAction, createGame, devCost, economyWorth, playerOf, starRank } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import type { CountryId, GameEvent, GameState, Player, ResourceKey, Strategy } from '../src/types';

const REPS = Number(process.env.REPS ?? 40);
const SEED0 = Number(process.env.SEED0 ?? 1);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];
const RES: ResourceKey[] = ['money', 'food', 'energy', 'tech'];
const MISSION_IDS = GOALS.map((g) => g.id as string);
const MISSION_BONUS: Record<string, number> = Object.fromEntries(GOALS.map((g) => [g.id, g.bonus]));

/* ───────────── 규칙 자기 점검 ───────────── */
function selftest(): string[] {
  const fails: string[] = [];
  const ok = (cond: boolean, name: string) => {
    if (!cond) fails.push(name);
    console.log(`  ${cond ? '✔' : '✘'} ${name}`);
  };
  console.log('\n[v7.1 확정 규칙 자기 점검]');
  ok(goalDefs() === GOALS, 'goalDefs()가 v7.1 세트를 돌려준다');
  ok(GOALS.length === 4, '비밀임무 4종');
  ok(MISSION_IDS.join(',') === 'peacemaker,multilateral,balanceDev,industryPower', '임무 구성(평화·다자·균형·산업)');
  ok(GOALS.reduce((s, g) => s + g.bonus, 0) === 8, '보상 합계 ⭐1+2+2+3');
  ok([2, 3, 4, 5].map((lv) => devStarReward(lv)).join(',') === '1,1,2,2', '발전 별 1/1/2/2 (합계 ⭐6)');
  ok(RULES.dev.maxStars === 6, '발전 별 최대 ⭐6');
  ok(RES.map((k) => resourceValueBase(k)).join(',') === '1,2,3,3', '통일 가치표 💰1 🌾2 ⚡3 🔬3');
  ok(economyWorth({ money: 1, food: 1, energy: 1, tech: 1 }) === 9, '경제력 환산 1+2+3+3 = 9');
  ok(RES.slice(1).map((k) => marketLimitFor(k)).join(',') === '4,3,3', '시장 매수 한도 🌾4 ⚡3 🔬3');
  ok(RES.slice(1).map((k) => marketSellLimitFor(k)).join(',') === '4,3,3', '시장 매도 한도 🌾4 ⚡3 🔬3');
  ok(!aidEligible({ tech: 2 }) && aidEligible({ tech: 3 }), '원조 기준 🔬2=6점 미달 · 🔬3=9점 충족');
  ok(upkeepValue(upkeepForRound(9)) === 24 && upkeepValue(upkeepForRound(10)) === 33, 'R9·R10 유지비 가치 24·33 (v7.3)');
  ok(
    upkeepForRound(9).energy === 2 && upkeepForRound(9).tech === 3 && upkeepForRound(10).energy === 4 && upkeepForRound(10).tech === 4,
    'R9 ⚡2·🔬3 · R10 ⚡4·🔬4 (v7.3)',
  );
  ok(RULES.aid.allyOnly === true && RULES.aid.cooldownRounds === 3, 'v7.3 원조 — 동맹국 한정 · 3R 쿨타임');
  ok(COUNTRIES.DE.start.food === 5, '독일 시작 식량 5');
  ok(
    COUNTRIES.US.produce.tech === 3 && COUNTRIES.CN.produce.tech === 3 && COUNTRIES.ZA.produce.tech === 2,
    '기본 생산은 v7.0 그대로(생산 −1 없음)',
  );
  ok(COUNTRIES.BR.produce.energy === 2 && COUNTRIES.AU.produce.energy === 2, '브라질·호주 에너지 생산 2 유지');

  // 8개국 모두 시작 자원 + R1 생산으로는 Lv.2 발전을 바로 못 한다
  const g0 = createGame({ simulation: true, countries: ['KR', 'DE', 'ZA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 4242 });
  for (const c of DEFAULT_POOL) {
    const cost = devCost(g0, { ...playerOf(g0, g0.players[0].id), country: c } as Player);
    const st = COUNTRIES[c].start;
    const pr = COUNTRIES[c].produce;
    const after = { money: st.money + pr.money, energy: st.energy + pr.energy, tech: st.tech + pr.tech };
    ok(
      after.money < cost.money || after.energy < cost.energy || after.tech < cost.tech,
      `1턴 발전 불가 — ${COUNTRIES[c].short} (💰${after.money} ⚡${after.energy} 🔬${after.tech})`,
    );
  }

  // 모든 국가에 같은 4장이 주어지고 AI가 하나를 고른다
  const g1 = createGame({ simulation: true, countries: ['KR', 'US', 'CN', 'BR'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 777 });
  ok(g1.players.every((p) => p.goals.length === 4), '모든 국가에 4장 제시');
  ok(g1.players.every((p) => !!p.goal && p.goals.includes(p.goal)), 'AI가 4장 중 1장을 고름');

  // 미션 판정 — 가짜 플레이어
  const mk = (over: Partial<Player>) =>
    ({
      tradePartners: [],
      tradeCounts: {},
      aidGiven: 0,
      aidTaken: 0,
      aidPairs: [],
      betrayCount: 0,
      allyIds: [],
      dev: 1,
      res: { money: 0, food: 0, energy: 0, tech: 0 },
      stats: { contracts: 0 },
      country: 'KR',
      ...over,
    }) as unknown as Player;
  const CTX = { opponents: 3 };
  const def = (id: string) => GOALS.find((g) => g.id === id)!;
  ok(!def('multilateral').done(mk({ tradePartners: ['a', 'b', 'c'], tradeCounts: { a: 3, b: 3, c: 2 }, aidGiven: 1 }), CTX), '다자 — 한 상대 2회면 미달');
  ok(def('multilateral').done(mk({ tradePartners: ['a', 'b', 'c'], tradeCounts: { a: 3, b: 3, c: 3 }, aidGiven: 1 }), CTX), '다자 — 상대마다 3회 + 원조 제공');
  ok(!def('balanceDev').done(mk({ dev: 4, res: { money: 3, food: 3, energy: 3, tech: 2 } })), '균형 — 4종 모두 3개 필요');
  ok(def('balanceDev').done(mk({ dev: 4, res: { money: 3, food: 3, energy: 3, tech: 3 } })), '균형 — Lv.4 + 4종 3개');
  ok(def('industryPower').done(mk({ dev: 5, res: { money: 0, food: 0, energy: 0, tech: 8 }, stats: { contracts: 1 } })), '산업 — Lv.5 + 계약 + 특화 8');
  ok(def('peacemaker').done(mk({ allyIds: ['a', 'b'], betrayCount: 0 })), '평화 — 무배신 + 동맹 2');

  console.log(fails.length ? `\n자기 점검 실패 ${fails.length}개: ${fails.join(' / ')}` : '\n자기 점검 모두 통과 ✔');
  return fails;
}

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
  upkeepFails: number;
  upkeepRounds: number;
  trades: number;
  alliances: number;
  betrayals: number;
  aids: number;
  winnerStars: number;
  ties: number;
  leaderSwaps: number;
  comebacks: number;
  r8Games: number;
  left: Record<string, number>;
  leftN: number;
  goalHit: Record<string, number>;
  goalPick: Record<string, number>;
  awardWins: Record<string, Record<string, number>>;
  awardSolo: Record<string, number>;
  awardTie: Record<string, number>;
  awardStars: number;
  dev5: number;
  dev4: number;
  starsTotal: number;
  winnerMissionHit: number;
  winnerMissionN: number;
  cGoalPick: Record<string, Record<string, number>>;
  cGoalHit: Record<string, Record<string, number>>;
}

function blank(): Metrics {
  return {
    games: 0,
    errors: [],
    wins: {},
    plays: {},
    upkeepFails: 0,
    upkeepRounds: 0,
    trades: 0,
    alliances: 0,
    betrayals: 0,
    aids: 0,
    winnerStars: 0,
    ties: 0,
    leaderSwaps: 0,
    comebacks: 0,
    r8Games: 0,
    left: { money: 0, food: 0, energy: 0, tech: 0 },
    leftN: 0,
    goalHit: {},
    goalPick: {},
    awardWins: { economy: {}, trade: {}, aid: {} },
    awardSolo: { economy: 0, trade: 0, aid: 0 },
    awardTie: { economy: 0, trade: 0, aid: 0 },
    awardStars: 0,
    dev5: 0,
    dev4: 0,
    starsTotal: 0,
    winnerMissionHit: 0,
    winnerMissionN: 0,
    cGoalPick: {},
    cGoalHit: {},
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
    const nowLeader = starRank(g)[0]?.id ?? '';
    if (nowLeader !== leader) {
      m.leaderSwaps += 1;
      leader = nowLeader;
    }
    for (const e of g.events ?? []) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if ((e as GameEvent).kind === 'aidDone') m.aids += 1;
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
  const maxStars = Math.max(...g.players.map((p) => p.stars));
  m.winnerStars += maxStars;
  m.starsTotal += g.players.reduce((s, p) => s + p.stars, 0);
  if (g.winnerIds.length > 1) m.ties += 1;
  const winnerIds = new Set(g.winnerIds);
  const share = 1 / Math.max(1, g.winnerIds.length);
  if (r8Leader) {
    m.r8Games += 1;
    if (!winnerIds.has(r8Leader)) m.comebacks += 1;
  }

  for (const key of ['economy', 'trade', 'aid'] as const) {
    const a = g.awards?.[key];
    if (!a || !a.ids.length) continue;
    m.awardStars += a.star * a.ids.length;
    if (a.tie) m.awardTie[key] += 1;
    else m.awardSolo[key] += 1;
    const each = 1 / a.ids.length;
    for (const id of a.ids) add(m.awardWins[key], playerOf(g, id).country, each);
  }

  for (const p of g.players) {
    add(m.plays, p.country);
    if (winnerIds.has(p.id)) add(m.wins, p.country, share);
    for (const k of RES) m.left[k] += p.res[k];
    m.leftN += 1;
    if (p.dev >= 5) m.dev5 += 1;
    if (p.dev >= 4) m.dev4 += 1;
    if (p.goal) {
      add(m.goalPick, p.goal);
      const hit = !!g.goalResults?.[p.id];
      if (hit) add(m.goalHit, p.goal);
      m.cGoalPick[p.country] = m.cGoalPick[p.country] ?? {};
      m.cGoalHit[p.country] = m.cGoalHit[p.country] ?? {};
      add(m.cGoalPick[p.country], p.goal);
      if (hit) add(m.cGoalHit[p.country], p.goal);
    }
    m.alliances += p.stats.alliances;
    m.betrayals += p.stats.betrayals;
    m.trades += p.stats.trades;
  }
  for (const id of g.winnerIds) {
    m.winnerMissionN += 1;
    if (g.goalResults?.[id]) m.winnerMissionHit += 1;
  }
}

if (process.env.SELFTEST === '1') {
  const fails = selftest();
  process.exit(fails.length ? 1 : 0);
}
selftest();

/* ───────────── 본 시뮬레이션 ───────────── */
const combos = combos4();
const m = blank();
const t0 = Date.now();
let gseed = SEED0;
for (const combo of combos) {
  for (let i = 0; i < REPS; i += 1) {
    const offset = i % STYLES.length;
    const styles = [0, 1, 2, 3].map((k) => STYLES[(offset + k) % STYLES.length]);
    play(combo, styles, gseed++, m);
  }
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
const avg = (n: number, d: number) => (n / Math.max(1, d)).toFixed(2);
const secs = ((Date.now() - t0) / 1000).toFixed(0);

console.log(`\n=== v7.1 확정 규칙 밸런스 시뮬레이션 · 70조합 × ${REPS}판 = ${m.games}판 · SEED0=${SEED0} · ${secs}s ===`);
console.log(`시뮬레이션 오류 ${m.errors.length}건${m.errors.length ? ` — 예: ${[...new Set(m.errors)].slice(0, 3).join(' / ')}` : ''}`);

console.log('\n[국가별 승률] 목표 20~30%');
const cws = DEFAULT_POOL.map((c) => ((m.wins[c] ?? 0) / Math.max(1, m.plays[c] ?? 1)) * 100);
DEFAULT_POOL.forEach((c, i) => {
  const band = cws[i] >= 20 && cws[i] <= 30 ? '  ✔' : '';
  console.log(`${COUNTRIES[c].short.padEnd(7)}${pct(m.wins[c] ?? 0, m.plays[c] ?? 1).padStart(8)}${band}`);
});
const inBand = cws.filter((v) => v >= 20 && v <= 30).length;
console.log(`밴드 ${inBand}/8 · 범위 ${Math.min(...cws).toFixed(1)}~${Math.max(...cws).toFixed(1)}%`);

console.log('\n[핵심 지표]');
const rows: [string, string][] = [
  ['유지비 실패율', pct(m.upkeepFails, m.upkeepRounds)],
  ['무역 건수/판', avg(m.trades, m.games)],
  ['동맹/판', avg(m.alliances, m.games)],
  ['배신/판', avg(m.betrayals, m.games)],
  ['원조/판', avg(m.aids, m.games)],
  ['우승 별', avg(m.winnerStars, m.games)],
  ['4인 총 별/판', avg(m.starsTotal, m.games)],
  ['공개상 별/판', avg(m.awardStars, m.games)],
  ['공동 우승', pct(m.ties, m.games)],
  ['선두 교체/판', avg(m.leaderSwaps, m.games)],
  ['R8 이후 역전', pct(m.comebacks, m.r8Games)],
  ['Lv.5 달성률', pct(m.dev5, m.leftN)],
  ['Lv.4+ 달성률', pct(m.dev4, m.leftN)],
  ['임무 전체 달성률', pct(Object.values(m.goalHit).reduce((a, b) => a + b, 0), Object.values(m.goalPick).reduce((a, b) => a + b, 0))],
  ['우승자 임무 달성률', pct(m.winnerMissionHit, m.winnerMissionN)],
];
for (const [label, v] of rows) console.log(`${label.padEnd(18)}${v.padStart(8)}`);

console.log('\n[R10 잔여 자원 평균 (참가자당)]');
for (const k of RES) console.log(`${k.padEnd(7)}${avg(m.left[k] ?? 0, m.leftN).padStart(8)}`);

console.log('\n[공개상 3종 — 국가별 수상 비율 (동률 분할)]');
for (const key of ['economy', 'trade', 'aid'] as const) {
  const label = key === 'economy' ? '경제 1위(자원 환산)' : key === 'trade' ? '무역 1위(교역 성사)' : '원조 1위(제공+요청)';
  console.log(`\n${label} · 단독 ${m.awardSolo[key]}판 / 동률 ${m.awardTie[key]}판`);
  for (const c of DEFAULT_POOL) console.log(`${COUNTRIES[c].short.padEnd(7)}${pct(m.awardWins[key]?.[c] ?? 0, m.plays[c] ?? 0).padStart(8)}`);
}

console.log('\n[비밀임무 — 선택률 / 선택자 달성률 / 기대 승점]');
const totalPicks = Object.values(m.goalPick).reduce((a, b) => a + b, 0);
for (const id of MISSION_IDS) {
  const bonus = MISSION_BONUS[id];
  const pick = m.goalPick[id] ?? 0;
  const hit = m.goalHit[id] ?? 0;
  console.log(
    `${id.padEnd(14)}${`${pct(pick, totalPicks)} / ${pct(hit, pick)} / ${((hit / Math.max(1, totalPicks)) * bonus).toFixed(2)}`.padStart(26)}`,
  );
}

console.log('\n[국가별 임무 분포 — 선택률 / 달성률]');
for (const c of DEFAULT_POOL) {
  console.log(`\n${COUNTRIES[c].short} (${COUNTRIES[c].specialty})`);
  for (const id of MISSION_IDS) {
    const pick = m.cGoalPick[c]?.[id] ?? 0;
    const hit = m.cGoalHit[c]?.[id] ?? 0;
    console.log(`${'  ' + id.padEnd(13)}${`${pct(pick, m.plays[c] ?? 1)} / ${pct(hit, pick)}`.padStart(16)}`);
  }
}
