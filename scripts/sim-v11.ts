/**
 * v11.0 밸런스 시뮬레이션 — 70조합 × 40판 = 2,800판. **배포 코드 그대로** 돌린다(스위치 없음).
 * v11.0에서 더해진 것도 그대로 지나간다 — AI 두 수 앞 판단 · 외교 기억 · 행동 연동 정세 가중 추첨.
 *
 *   npx tsx scripts/sim-v11.ts               # 2,800판 (기본 시드 1)
 *   SEED0=9001 npx tsx scripts/sim-v11.ts    # 다른 시드로 재검증
 *   REPS=10 npx tsx scripts/sim-v11.ts       # 빠른 확인 (700판)
 *   SELFTEST=1 npx tsx scripts/sim-v11.ts    # 규칙 자기 점검만
 */
import { RULES, aidEligible, devStarReward, marketLimitFor, marketSellLimitFor, resourceValueBase, upkeepForRound, upkeepValue } from '../src/data/rules';
import { COUNTRIES, DEFAULT_POOL } from '../src/data/countries';
import { GOALS, goalDefs } from '../src/data/goals';
import { EVENT_POOL } from '../src/data/events';
import {
  BRANCH_INFLUENCE_STAR,
  DE_UPKEEP_TECH_LV,
  KR_TECH_TRADE_MIN_QTY,
  applyAction,
  createGame,
  devCost,
  economyWorth,
  playerOf,
  starRank,
  upkeepFor,
} from '../src/engine/game';
import { chooseAIAction, lookaheadStats } from '../src/engine/ai';
import type { CountryId, GameEvent, GameState, Player, ResourceKey, Strategy } from '../src/types';

const REPS = Number(process.env.REPS ?? 40);
const SEED0 = Number(process.env.SEED0 ?? 1);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];
const RES: ResourceKey[] = ['money', 'food', 'energy', 'tech'];
const MISSION_IDS = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
const MISSION_BONUS: Record<string, number> = Object.fromEntries(GOALS.map((g) => [g.id, g.bonus]));

/* ───────────── 규칙 자기 점검 ───────────── */

function selftest(): string[] {
  const fails: string[] = [];
  const ok = (cond: boolean, name: string) => {
    if (!cond) fails.push(name);
    console.log(`  ${cond ? '✔' : '✘'} ${name}`);
  };
  console.log('\n[v11.0 배포 코드 자기 점검]');
  ok(goalDefs() === GOALS && GOALS.length === 4, '비밀임무 4종');
  ok([2, 3, 4, 5].map((lv) => devStarReward(lv)).join(',') === '1,1,2,2', '발전 별 1/1/2/2');
  ok(RES.map((k) => resourceValueBase(k)).join(',') === '1,2,3,3', '통일 가치표 💰1 🌾2 ⚡3 🔬3');
  ok(RES.slice(1).map((k) => marketLimitFor(k)).join(',') === '4,3,3', '시장 매수 한도 🌾4 ⚡3 🔬3');
  ok(RES.slice(1).map((k) => marketSellLimitFor(k)).join(',') === '4,3,3', '시장 매도 한도 🌾4 ⚡3 🔬3');
  ok(upkeepForRound(10).energy === 4 && upkeepForRound(10).tech === 4, 'R10 유지비 ⚡4·🔬4');
  ok(RULES.aid.allyOnly === true && RULES.aid.cooldownRounds === 3, '원조 — 동맹국 한정 · 3R 쿨타임');
  ok(aidEligible({ tech: 3 }) && aidEligible({ food: 4 }) && !aidEligible({ tech: 2 }), 'v8.0 원조 — 가치 7 이상(🔬3 통과 · 🔬2 미달)');

  const g0 = createGame({ simulation: true, countries: ['KR', 'DE', 'ZA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 4242 });
  // 1턴 발전 불가
  for (const c of DEFAULT_POOL) {
    const cost = devCost(g0, { ...playerOf(g0, g0.players[0].id), country: c } as Player);
    const st = COUNTRIES[c].start;
    const pr = COUNTRIES[c].produce;
    const after = { money: st.money + pr.money, energy: st.energy + pr.energy, tech: st.tech + pr.tech };
    ok(after.money < cost.money || after.energy < cost.energy || after.tech < cost.tech, `1턴 발전 불가 — ${COUNTRIES[c].short} (💰${after.money} ⚡${after.energy} 🔬${after.tech} / 필요 💰${cost.money} ⚡${cost.energy} 🔬${cost.tech})`);
  }
  // 독일 능력
  const de = { ...playerOf(g0, g0.players[0].id), country: 'DE' as CountryId, dev: 3 } as Player;
  ok(
    upkeepFor(g0, de).tech === Math.max(0, upkeepForRound(g0.round).tech - 1),
    `독일 Lv.3 유지비 기술 ${upkeepForRound(g0.round).tech} → ${upkeepFor(g0, de).tech}`,
  );
  ok(COUNTRIES.DE.start.tech === 3, '독일 시작 기술 3');
  // 미션 판정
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
  const def = (id: string) => GOALS.find((g) => g.id === id)!;
  ok(!def('balanceDev').done(mk({ dev: 4, res: { money: 2, food: 2, energy: 2, tech: 1 } })), '균형 — Lv.4 + 4종 2개(🔬1이면 미달)');
  ok(def('balanceDev').done(mk({ dev: 4, res: { money: 2, food: 2, energy: 2, tech: 2 } })), '균형 — Lv.4 + 4종 모두 2개');
  ok(EVENT_POOL.length === 10, '세계 이벤트 10종');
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
  substantiveTrades: number;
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
  memory: Record<string, number>;
  eventWinners: Record<string, number>;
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
  branchPick: Record<string, number>;
  branchCountry: Record<string, Record<string, number>>;
  ability: Record<string, number>;
  eventRounds: number;
  eventCount: Record<string, number>;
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
    substantiveTrades: 0,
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
    memory: {},
    eventWinners: {},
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
    branchPick: {},
    branchCountry: {},
    ability: {},
    eventRounds: 0,
    eventCount: {},
  };
}

const add = (rec: Record<string, number>, k: string, n = 1) => {
  rec[k] = (rec[k] ?? 0) + n;
};

const substantive = (give: Partial<Record<ResourceKey, number>>, want: Partial<Record<ResourceKey, number>>) => {
  const sum = (r: Partial<Record<ResourceKey, number>>) => RES.reduce((s, k) => s + (r[k] ?? 0), 0);
  const same = RES.every((k) => (give[k] ?? 0) === (want[k] ?? 0));
  return sum(give) >= 1 && sum(want) >= 1 && !same;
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
      const ev = e as GameEvent;
      if (ev.kind === 'aidDone') {
        m.aids += 1;
        if (ev.data?.aId && playerOf(g, ev.data.aId).country === 'AU') add(m.ability, 'AU 원조 💰');
      }
      if (ev.kind === 'tradeDone' && ev.data?.give && ev.data?.want) {
        const a = ev.data.aId ? playerOf(g, ev.data.aId) : null;
        const b = ev.data.bId ? playerOf(g, ev.data.bId) : null;
        if (substantive(ev.data.give, ev.data.want)) m.substantiveTrades += 1;
        if (a && b) {
          // 한국 보너스는 실제 발동 조건(기술 **순수출** 2개 이상)으로 센다 — v8.5
          if (a.country === 'KR' && (ev.data.give.tech ?? 0) - (ev.data.want.tech ?? 0) >= KR_TECH_TRADE_MIN_QTY)
            add(m.ability, 'KR 기술무역 💰');
          if (b.country === 'KR' && (ev.data.want.tech ?? 0) - (ev.data.give.tech ?? 0) >= KR_TECH_TRADE_MIN_QTY)
            add(m.ability, 'KR 기술무역 💰');
        }
      }
    }
    if (g.roundReport && g.roundReport.round > lastReport) {
      lastReport = g.roundReport.round;
      for (const ok of Object.values(g.roundReport.upkeep)) {
        m.upkeepRounds += 1;
        if (!ok) m.upkeepFails += 1;
      }
      // 사우디 에너지 계약 보너스
      if (g.roundReport.contractWinnerId && g.roundReport.contractResource === 'energy') {
        const w = playerOf(g, g.roundReport.contractWinnerId);
        if (w.country === 'SA') add(m.ability, 'SA 에너지계약 💰');
      }
      // 독일 유지비 기술 절감 (Lv.2 이상 · 기술 유지비가 있는 라운드)
      for (const p of g.players) {
        if (p.country === 'DE' && p.dev >= DE_UPKEEP_TECH_LV && upkeepForRound(g.roundReport.round).tech > 0) {
          add(m.ability, 'DE 유지비 절감(라운드)');
        }
      }
      if (g.event?.id) add(m.eventCount, g.event.id);
      if (g.event?.id && g.event.tone) add(m.eventWinners, `${g.event.tone}:${g.event.id}`);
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
    for (const mem of p.memory ?? []) add(m.memory, mem.kind);
    add(m.plays, p.country);
    if (winnerIds.has(p.id)) add(m.wins, p.country, share);
    for (const k of RES) m.left[k] += p.res[k];
    m.leftN += 1;
    if (p.dev >= 5) m.dev5 += 1;
    if (p.dev >= 4) m.dev4 += 1;
    if (p.branchChoice) {
      add(m.branchPick, p.branchChoice);
      m.branchCountry[p.country] = m.branchCountry[p.country] ?? {};
      add(m.branchCountry[p.country], p.branchChoice);
    }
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

if (REPS >= 40) selftest();
console.log(`\n=== v11.0 (배포 코드) · 70조합 × ${REPS}판 = ${m.games}판 · SEED0=${SEED0} · ${secs}s ===`);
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
  ['무역 건수/판(양국 합계)', avg(m.trades, m.games)],
  ['실질 교역 비율', pct(m.substantiveTrades, m.trades / 2)],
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

console.log('\n[Lv.3 전략 분기]');
const branchTotal = (m.branchPick.growth ?? 0) + (m.branchPick.influence ?? 0);
console.log(`성장형 ${pct(m.branchPick.growth ?? 0, branchTotal)} · 영향력형 ${pct(m.branchPick.influence ?? 0, branchTotal)} (분기 도달 ${branchTotal}명)`);
for (const c of DEFAULT_POOL) {
  const g = m.branchCountry[c]?.growth ?? 0;
  const i = m.branchCountry[c]?.influence ?? 0;
  if (g + i > 0) console.log(`${COUNTRIES[c].short.padEnd(7)}성장 ${pct(g, g + i).padStart(7)} · 영향력 ${pct(i, g + i).padStart(7)}`);
}

console.log('\n[국가 능력 발동 — 판당 횟수]');
for (const k of ['KR 기술무역 💰', 'SA 에너지계약 💰', 'AU 원조 💰', 'DE 유지비 절감(라운드)']) {
  console.log(`${k.padEnd(20)}${avg(m.ability[k] ?? 0, m.games).padStart(8)}`);
}

console.log('\n[R10 잔여 자원 평균 (참가자당)]');
for (const k of RES) console.log(`${k.padEnd(7)}${avg(m.left[k] ?? 0, m.leftN).padStart(8)}`);
console.log(`경제력 환산 평균 ${avg(RES.reduce((s, k) => s + (m.left[k] ?? 0) * resourceValueBase(k), 0), m.leftN)}`);

console.log('\n[v11.0 두 수 앞 판단]');
console.log(
  `후보 4개 · 후속 가치 60% — 선택을 바꾼 비율 ${pct(lookaheadStats.changed, lookaheadStats.decisions)} (${lookaheadStats.changed}/${lookaheadStats.decisions})`,
);
console.log('\n[v11.0 외교 기억 — 판당 기록 건수]');
for (const k of ['tradeCrisis', 'aidCrisis', 'steadyTrade', 'betrayal']) {
  console.log(`${k.padEnd(13)}${avg(m.memory[k] ?? 0, m.games).padStart(8)}`);
}

console.log('\n[세계 이벤트 분포]');
for (const [id, n] of Object.entries(m.eventCount).sort((a, b) => b[1] - a[1])) console.log(`${id.padEnd(18)}${pct(n, m.games).padStart(8)}`);

console.log('\n[공개상 3종 — 국가별 수상 비율 (동률 분할)]');
for (const key of ['economy', 'trade', 'aid'] as const) {
  const label =
    key === 'economy'
      ? '경제 1위(자원 환산)'
      : key === 'trade'
        ? '무역 1위(교역 성사)'
        : '원조 1위(제공만)';
  console.log(`\n${label} · 단독 ${m.awardSolo[key]}판 / 동률 ${m.awardTie[key]}판`);
  for (const c of DEFAULT_POOL) console.log(`${COUNTRIES[c].short.padEnd(7)}${pct(m.awardWins[key]?.[c] ?? 0, m.plays[c] ?? 0).padStart(8)}`);
}

console.log('\n[비밀임무 — 선택률 / 선택자 달성률 / 기대 승점]');
const totalPicks = Object.values(m.goalPick).reduce((a, b) => a + b, 0);
for (const id of MISSION_IDS) {
  const bonus = MISSION_BONUS[id];
  const pick = m.goalPick[id] ?? 0;
  const hit = m.goalHit[id] ?? 0;
  console.log(`${id.padEnd(14)}${`${pct(pick, totalPicks)} / ${pct(hit, pick)} / ${((hit / Math.max(1, totalPicks)) * bonus).toFixed(2)}`.padStart(26)}`);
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
void upkeepValue;
void economyWorth;
