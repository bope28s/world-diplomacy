import { createGame, applyAction, endTurn, myPlayer, resolveSummit, resolveEmergency } from '../src/engine/game';
import { RULES } from '../src/data/rules';
import type { GameState, ResourceKey } from '../src/types';

function step(g: GameState): GameState {
  let s = g;
  if (s.phase === 'goal') {
    const me = myPlayer(s);
    return applyAction(s, { type: 'setGoal', goal: me.goals[0] as never }).state;
  }
  if (s.phase === 'summit' && s.summit && !s.summit.resolved) {
    s = applyAction(s, { type: 'summitVote', choice: 'free' }).state;
    if (s.phase === 'summit') s = resolveSummit(s);
    return s;
  }
  if (s.phase === 'emergency' && s.emergency && s.emergency.resolved === null) {
    s = applyAction(s, { type: 'emergencyVote', approve: true }).state;
    if (s.phase === 'emergency') s = resolveEmergency(s);
    return s;
  }
  if (s.phase !== 'action') return s;
  let guard = 0;
  while (myPlayer(s).ap > 0 && guard < 6) {
    guard += 1;
    const me = myPlayer(s);
    const others = s.players.filter((p) => p.id !== me.id);
    const t = others[Math.floor(Math.random() * others.length)];
    const roll = Math.random();
    let a;
    if (roll < 0.2) a = { type: 'industry' as const };
    else if (roll < 0.38) a = { type: 'research' as const };
    else if (roll < 0.5) a = { type: 'market' as const, resource: 'food' as ResourceKey, qty: 1, side: 'buy' as const };
    else if (roll < 0.68) a = { type: 'trade' as const, target: t.id, give: { money: 2 }, want: { food: 1 } };
    else if (roll < 0.78) a = { type: 'alliance' as const, target: t.id };
    else if (roll < 0.86) a = { type: 'tariff' as const, target: t.id };
    else if (roll < 0.92) a = { type: 'aid' as const, target: t.id, give: { food: 1 } };
    else a = { type: 'blockade' as const, target: t.id };
    const r = applyAction(s, a);
    if (!r.ok) { s = applyAction(s, { type: 'pass' }).state; break; }
    s = r.state;
    if (s.phase !== 'action') return s;
  }
  return endTurn(s);
}

let g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11 });
const seen = new Set<string>();
let guard = 0;
while (g.phase !== 'finished' && guard < 120) {
  guard += 1;
  seen.add(g.phase);
  g = step(g);
  for (const pr of [...g.proposals]) {
    const r = applyAction(g, { type: Math.random() < 0.6 ? 'accept' : 'reject', proposalId: pr.id } as never);
    if (r.ok) g = r.state;
  }
}
console.log('phases', [...seen].join(','), 'round', g.round, 'collapsed', g.collapsed);
console.log(g.players.map((p) => `${p.name}:${p.prosperity}(자금${p.res.money},신뢰${Math.round(p.trust)})`).join(' | '));
console.log('titles', JSON.stringify(g.goalResults));
console.log('stability', g.stability, 'summit', g.summit?.resolved, 'emergencyUsed', g.emergencyUsed, 'forecast', JSON.stringify(g.forecast));
console.log('log', g.log.length, 'last:', g.log.slice(-3).map((l) => l.text).join(' / '));
