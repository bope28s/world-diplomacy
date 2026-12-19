/**
 * v11.7 검증용 상태 만들기
 *  · state-opp-turn.json    — R4 · 상대(독일 AI) 차례(첫 자리) → 한 수 뒤 내 첫 차례(행동 2회)
 *  · state-opp-turn2.json   — R4 · 상대(독일 AI) 차례(두 번째 자리) → 한 수 뒤 내 마지막 차례(행동 1회)
 *  · state-round-done.json  — R4 · 내 두 차례(1·5번 자리)를 모두 쓴 뒤 중국(AI) 차례 → 이번 라운드 차례 소진(예약 불가 · 다음 라운드 안내)
 *  · state-my-turn.json     — R4 · 이미 내 차례(내 차례 1/2) — 내 차례 시트 라벨 비교
 *
 * 세 상태 모두 같은 시드·구성에서 나오며, AI가 나에게 협상(pendingDeal)을 걸지 않아
 * 브라우저에서 그대로 기다리면 결정적으로 내 차례까지 진행된다.
 * (v117-states.ts 안에서 미리 시뮬레이션해 그 경로가 깨끗한 시드를 고른다)
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyAction, contractForRound, createGame, playerOf, stepAITurn } from '../src/engine/game';
import { hasTurnLeftInRound, reservationProblem, snapshotMeta } from '../src/lib/reserve';
import type { FlowStats, GameState } from '../src/types';

const OUT = path.resolve('screens/v117-states');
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

/** 시드 탐색 — DE 한 수 → 내 첫 차례(행동 2회)가 깨끗하게 이어지고, 내 발전 예약이 조건 그대로 실행 가능 */
let chosen: { seed: number; g: GameState; g1: GameState; g2: GameState } | null = null;
for (let k = 0; k < 400 && !chosen; k += 1) {
  const seed = 20261219 + k;
  const g = make(seed);
  const kr = g.players.find((p) => p.country === 'KR')!;
  const g1 = advanceToMe(g);
  if (!g1 || g1.round !== 4) continue;
  if (kr.dev !== 1) continue;
  const devAction = { type: 'dev' as const };
  // 예약 시점(g) 스냅샷으로도 내 첫 차례(g1)에 조건 그대로 실행 가능해야 한다
  if (reservationProblem(g1, { id: 1, action: devAction, label: '발전 Lv.2', meta: snapshotMeta(g, devAction) }) !== null) continue;
  const res1 = applyAction(g1, devAction, g1.myId, false);
  if (!res1.ok || playerOf(res1.state, g1.myId).dev !== 2) continue;
  // 내 발전 예약 실행 뒤 AI 세 수 → 내 두 번째(마지막) 차례까지 협상 없이 깨끗해야 한다
  const later = advanceToMe(res1.state);
  if (!later || later.phase !== 'play' || later.pendingDeal || later.activeId !== later.myId) continue;
  if (later.round !== 4 || !hasTurnLeftInRound(later)) continue;
  chosen = { seed, g, g1, g2: later };
  console.log(`chosen seed ${seed} — R4 DE→KR(2회) · 내 발전 예약 조건 그대로 실행 → AI 3수 → KR(1회)`);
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
    `내 차례 남음 ${hasTurnLeftInRound(s)}`,
    s.players.map((p) => `${p.country}:${p.stars}`).join(' '),
  );
};

/* 1) 상대(독일) 차례 → 한 수 뒤 내 첫 차례(행동 2회) */
write('state-opp-turn', g);

/* 2) 상대(독일) 차례 — 내 마지막 차례 직전(turnIndex 4) → 한 수 뒤 내 차례(행동 1회) */
{
  const g2 = structuredClone(g1);
  g2.turnIndex = 4;
  g2.activeId = g2.turnOrder[4];
  const chk = advanceToMe(g2);
  if (!chk || chk.activeId !== chk.myId) {
    console.error('opp-turn2 경로가 깨졌습니다');
    process.exit(1);
  }
  write('state-opp-turn2', g2);
}

/* 3) 이번 라운드 차례 소진 — 내 두 차례(1·5번 자리) 뒤 중국(AI) 차례(turnIndex 6) */
{
  const gDone = structuredClone(g1);
  gDone.turnIndex = 6;
  gDone.activeId = gDone.turnOrder[6];
  if (hasTurnLeftInRound(gDone) || gDone.activeId === gDone.myId) {
    console.error('round-done 상태가 차례 소진이 아닙니다');
    process.exit(1);
  }
  write('state-round-done', gDone);
}

/* 4) 이미 내 차례(내 차례 1/2) — 내 차례 시트 라벨 비교 */
{
  const gm = structuredClone(g1);
  gm.turnIndex = 1;
  gm.activeId = gm.turnOrder[1];
  write('state-my-turn', gm);
}

console.log('done');
