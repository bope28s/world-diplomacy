/**
 * 결과 화면 검증용 — 10라운드 마지막 턴 직전 상태를 만든다.
 * 이 상태를 localStorage(`wd.game.v7`)에 넣고 한 번 패스하면 결과 화면이 뜬다.
 *
 *   npx tsx scripts/make-final-state.ts > log/final-state.json
 */
import { applyAction, createGame, playerOf } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import type { GameState } from '../src/types';

let g: GameState = createGame({
  simulation: true,
  countries: ['KR', 'US', 'CN', 'DE'],
  strategies: ['economy', 'grow', 'rival', 'diplomacy'],
  seed: 20261214,
});
let guard = 0;
while (g.phase !== 'finished' && guard < 700) {
  guard += 1;
  // 10라운드 마지막 턴이 사람 차례로 오면 멈춘다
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

const me = g.players[0];
me.isAI = false;
me.advisor = true;
g.myId = me.id;
g.activeId = me.id;
g.phase = 'play';
g.version = 10;
if (!me.goal) me.goal = me.goals[0] ?? 'peacemaker';
// 공개상 3종이 모두 나오도록 지표를 심어 둔다
me.stats.trades = Math.max(me.stats.trades, 6);
me.aidGiven = Math.max(me.aidGiven, 1);
me.res.money += 6;
g.players[1].stats.trades = Math.max(g.players[1].stats.trades, 3);
g.players[2].aidGiven = Math.max(g.players[2].aidGiven, 2);

process.stdout.write(JSON.stringify(g));
