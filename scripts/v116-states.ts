/**
 * v11.6 검증용 상태 만들기
 *  · state-opp-turn.json   — R4 · 상대(독일 AI) 차례 → 한 수 뒤 내 첫 차례(행동 2회)로 넘어온다
 *  · state-opp-turn2.json  — R4 · 상대(독일 AI) 차례(내 두 번째 행동 직전) → 내 차례(행동 1회)
 *  · state-my-turn.json    — R4 · 이미 내 차례(내 차례 1/2) — 정적 강조 비교·내 차례 시트 라벨 확인
 *
 * 세 상태 모두 같은 시드·구성에서 나오며, AI가 나에게 협상(pendingDeal)을 걸지 않아
 * 브라우저에서 그대로 기다리면 결정적으로 내 차례까지 진행된다.
 * (v116-states.ts 안에서 미리 시뮬레이션해 그 경로가 깨끗한 시드를 고른다)
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyAction, contractForRound, createGame, playerOf, stepAITurn } from '../src/engine/game';
import { reservationProblem, snapshotMeta } from '../src/lib/reserve';
import type { FlowStats, GameState } from '../src/types';

const OUT = path.resolve('screens/v116-states');
fs.mkdirSync(OUT, { recursive: true });

const zeroFlow = (): FlowStats => ({
  trades: 0,
  upkeepFails: 0,
  betrayals: 0,
  spec: {
    money: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    food: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    energy: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    tech: { dev: 0, trade: 0, aid: 0, alliance: 0 },
  },
});

const STRATEGIES = ['economy', 'grow', 'rival', 'diplomacy'];

const make = (seed: number): GameState => {
  const g = createGame({ simulation: true, countries: ['KR', 'DE', 'CN', 'BR'], strategies: STRATEGIES, seed });
  const kr = g.players.find((p) => p.country === 'KR')!;
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const br = g.players.find((p) => p.country === 'BR')!;
  g.myId = kr.id;
  kr.isAI = false;
  kr.name = '나';
  for (const p of g.players) {
    p.advisor = false;
    if (!p.goal) p.goal = p.goals[0] ?? 'multilateral';
  }
  g.phase = 'play';
  g.pendingDeal = null;
  g.proposals = [];
  g.events = [];
  g.eventSeq = 0;
  g.roundReport = null;
  g.lastBetrayal = null;
  g.starHistory = [];
  g.history = [];
  g.news = [];
  g.log = [];
  g.goldenRoute = null;
  g.flow = zeroFlow();
  g.flowBase = zeroFlow();
  g.round = 4;
  g.event = null;
  g.lastEventId = 'boom';
  g.contract = contractForRound(g.seed, 6);
  // 자원 — 내 차례에 발전(Lv.1→2) · 시장 매수 여유, 유지비 충분
  kr.dev = 1;
  kr.res = { money: 24, food: 14, energy: 12, tech: 12 };
  kr.stars = 7;
  de.dev = 2;
  de.res = { money: 12, food: 12, energy: 10, tech: 10 };
  de.stars = 8;
  cn.dev = 2;
  cn.res = { money: 12, food: 12, energy: 10, tech: 10 };
  cn.stars = 6;
  br.dev = 2;
  br.res = { money: 12, food: 14, energy: 10, tech: 10 };
  br.stars = 5;
  g.leaderId = de.id;
  // R4 회전 — [독일, 한국, 중국, 브라질] ×2 (한국이 2번째 자리 → 첫 차례가 '행동 2회', 두 번째 차례가 '행동 1회')
  g.turnOrder = [de.id, kr.id, cn.id, br.id, de.id, kr.id, cn.id, br.id];
  g.turnIndex = 0;
  g.activeId = de.id;
  return g;
};

/** AI 한 수씩 진행해 내 차례가 될 때까지 (도중 협상이 걸리면 null) */
const advanceToMe = (start: GameState): GameState | null => {
  let s = start;
  for (let guard = 0; guard < 12; guard += 1) {
    if (s.phase !== 'play') return null;
    if (s.pendingDeal) return null;
    if (s.activeId === s.myId) return s;
    const p = s.players.find((x) => x.id === s.activeId);
    if (!p?.isAI) return null;
    const next = stepAITurn(s);
    if (next === s) return null;
    s = next;
  }
  return null;
};

/** 시드 탐색 — DE 한 수 → 내 첫 차례(행동 2회), 그 뒤 내 발전 1회 → AI 세 수 → 내 두 번째 차례까지 깨끗하게 이어진다 */
let chosen: { seed: number; g: GameState; g1: GameState; g2: GameState } | null = null;
for (let k = 0; k < 400 && !chosen; k += 1) {
  const seed = 20261219 + k;
  const g = make(seed);
  const kr = g.players.find((p) => p.country === 'KR')!;
  const g1 = advanceToMe(g);
  if (!g1 || g1.round !== 4) continue;
  // 내 첫 차례 — 발전 예약이 조건 그대로 실행 가능해야 한다
  const r1 = snapshotMeta(g1, { type: 'dev' });
  const devAction = { type: 'dev' as const };
  if (reservationProblem(g1, { id: 1, action: devAction, label: '발전 Lv.2', meta: snapshotMeta(g, devAction) }) !== null) continue;
  if (kr.dev !== 1) continue;
  // 예약 시점(g) 기준 스냅샷 — 발전 목표 Lv.2
  const res1 = applyAction(g1, devAction, g1.myId, false);
  if (!res1.ok || playerOf(res1.state, g1.myId).dev !== 2) continue;
  const g2 = advanceToMe(res1.state);
  if (!g2 || g2.pendingDeal || g2.phase !== 'play') continue;
  // 두 번째 예약(같은 '발전 Lv.2' 스냅샷)은 목표 레벨이 달라져 자동 취소돼야 한다
  const stale = reservationProblem(g2, { id: 2, action: devAction, label: '발전 Lv.2', meta: r1 });
  if (!stale) continue;
  chosen = { seed, g, g1, g2 };
  console.log(`chosen seed ${seed} — R4 DE→KR(2회) → 내 발전 Lv.2 실행 → AI 3수 → KR(1회) 취소사유: ${stale}`);
}

if (!chosen) {
  console.error('적합한 시드를 찾지 못했습니다');
  process.exit(1);
}

const { g, g1 } = chosen;
const write = (name: string, s: GameState) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(s));
  console.log(
    'state',
    name,
    `R${s.round}`,
    `turnIndex ${s.turnIndex}`,
    `active ${playerOf(s, s.activeId).country}`,
    `계약 R${s.contract.round}(${s.contract.title})`,
    s.players.map((p) => `${p.country}:${p.stars}`).join(' '),
  );
};

/* 1) 상대(독일) 차례 → 한 수 뒤 내 첫 차례(행동 2회) */
write('state-opp-turn', g);

/* 2) 상대(독일) 차례 — 내 두 번째 행동 직전(turnIndex 4) → 한 수 뒤 내 차례(행동 1회) */
{
  const g2 = structuredClone(g1);
  g2.turnIndex = 4;
  g2.activeId = g2.turnOrder[4];
  // 이 상태에서도 DE 한 수 뒤 내 차례가 되는지 확인
  const chk = advanceToMe(g2);
  if (!chk || chk.activeId !== chk.myId) {
    console.error('opp-turn2 경로가 깨졌습니다');
    process.exit(1);
  }
  write('state-opp-turn2', g2);
}

/* 3) 이미 내 차례(내 차례 1/2) — 정적 강조 비교·내 차례 시트(실행 라벨) */
{
  const gm = structuredClone(g1);
  gm.turnIndex = 1;
  gm.activeId = gm.turnOrder[1];
  write('state-my-turn', gm);
}

console.log('done');
