import { createGame, applyAction, myPlayer, resolveEmergency } from '../src/engine/game';
import type { GameState } from '../src/types';

function base(): GameState {
  let g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 5 });
  g = applyAction(g, { type: 'setGoal', goal: myPlayer(g).goals[0] as never }).state;
  return structuredClone(g);
}

let g = base();
g.stability = 20;
g = applyAction(g, { type: 'industry' }).state;
console.log('A stability', g.stability, 'phase', g.phase, 'emg', g.emergency ? 'open' : 'none');
if (g.emergency) {
  g = applyAction(g, { type: 'emergencyVote', approve: true }).state;
  if (g.phase === 'emergency') g = resolveEmergency(g);
  console.log('A resolved', g.emergency?.resolved, 'stability', g.stability, 'phase', g.phase);
}

let h = base();
h.stability = 0;
h = applyAction(h, { type: 'market', resource: 'food', qty: 1, side: 'buy' }).state;
console.log('B collapse', h.stability, h.phase, h.collapsed, h.winnerId);
