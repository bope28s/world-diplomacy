/**
 * v9.1 UI 검증용 상태 생성 — scripts/v91-verify.mjs가 읽는다.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/v91-states.ts
 *
 * 매 라운드 별 스냅샷(starHistory)·세계사(history)는 엔진이 쌓은 값 그대로 쓴다.
 */
import { writeFileSync } from 'node:fs';
import { applyAction, createGame, playerOf, turnOrderFor } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { SAVE_VERSION } from '../src/engine/migrate';
import type { GameState } from '../src/types';

function human(seed: number): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'DE', 'BR'], seed, advisor: true });
  g.phase = 'play';
  const me = playerOf(g, g.myId);
  me.goal = me.goals[0] ?? 'peacemaker';
  me.advisor = true;
  // 검증 상태는 항상 내 차례로 시작한다
  const idx = g.turnOrder.indexOf(g.myId);
  g.turnIndex = idx >= 0 ? idx : 0;
  g.activeId = g.turnOrder[g.turnIndex];
  return g;
}

function atRound(g: GameState, round: number): GameState {
  const next = structuredClone(g);
  next.round = round;
  next.turnOrder = turnOrderFor(next, round);
  const idx = next.turnOrder.indexOf(next.myId);
  next.turnIndex = idx >= 0 ? idx : 0;
  next.activeId = next.turnOrder[next.turnIndex];
  next.contract =
    round === 3 || round === 6 || round === 9
      ? { ...next.contract, round, resolved: false, submitted: [], bids: {} }
      : { ...next.contract, resolved: true };
  return next;
}

const r1 = human(91);
// 발전·시장·무역을 바로 시험할 수 있게 자원을 넉넉히 준다(검증용 상태에만 적용)
const me1 = playerOf(r1, r1.myId);
me1.res = { money: 24, food: 12, energy: 6, tech: 6 };

const r4 = atRound(r1, 4);
const r8 = atRound(r1, 8);
r8.event = null;
const r3bid = atRound(r1, 3);
const ai = r4.players.find((p) => p.id !== r4.myId)!;

// AI가 건 즉시 협상 — DealSheet의 지도자 대사 확인용
const deal = structuredClone(r4);
deal.pendingDeal = {
  fromId: ai.id,
  toId: deal.myId,
  kind: 'trade',
  give: { food: 3 },
  want: { money: 2 },
  chain: 0,
  note: '자원을 교환하자는 제안입니다.',
  counterLeft: 1,
};
deal.tradeCounts = { ...(deal.tradeCounts ?? {}) };

// 동맹국 — 원조 미리보기·대사 확인용
const ally = structuredClone(r4);
for (const p of ally.players) {
  if (p.id === ally.myId || p.id === ai.id) {
    p.allyIds = p.id === ally.myId ? [ai.id] : [ally.myId];
    p.allySince = { [p.id === ally.myId ? ai.id : ally.myId]: 2 };
  }
}
ally.aidLastRound = { [ai.id]: 1 };

// 마지막 턴 직전 — 한 번 패스하면 결과 화면(⭐ 추이·세계사)
let g: GameState = createGame({
  simulation: true,
  countries: ['KR', 'US', 'CN', 'DE'],
  strategies: ['economy', 'grow', 'rival', 'diplomacy'],
  seed: 20261215,
});
let guard = 0;
while (g.phase !== 'finished' && guard < 900) {
  guard += 1;
  if (g.round >= 10 && g.turnIndex >= g.turnOrder.length - 1 && !g.pendingDeal) break;
  const active = playerOf(g, g.activeId);
  const action = chooseAIAction(g, active.id) ?? { type: 'pass' as const };
  const res = applyAction(g, action, active.id, false);
  if (!res.ok) {
    const fb = applyAction(g, { type: 'pass' }, active.id, false);
    if (!fb.ok) break;
    g = fb.state;
    continue;
  }
  g = res.state;
}
const finalState = structuredClone(g);
const fme = finalState.players[0];
fme.isAI = false;
fme.advisor = true;
finalState.myId = fme.id;
finalState.activeId = fme.id;
finalState.phase = 'play';
finalState.version = SAVE_VERSION;
if (!fme.goal) fme.goal = fme.goals[0] ?? 'peacemaker';
fme.res = { money: 24, food: 12, energy: 6, tech: 6 };
// 공개상 3종이 모두 계산되도록 지표 보정(검증용)
fme.stats.trades = Math.max(fme.stats.trades, 5);
fme.aidGiven = Math.max(fme.aidGiven, 1);

const out: Record<string, GameState> = { r1, r3bid, r4, r8, deal, ally, final: finalState };
for (const [name, state] of Object.entries(out)) {
  writeFileSync(`scripts/tmp-v91-${name}.json`, JSON.stringify(state));
  console.log(
    name,
    `R${state.round}`,
    `myTurn=${state.activeId === state.myId}`,
    `starHistory=${state.starHistory?.length ?? 0}`,
    `history=${state.history?.length ?? 0}`,
  );
}
