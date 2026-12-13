import { createGame, applyAction, endTurn, myPlayer, playerOf } from '../src/engine/game';
import type { GameState, ResourceKey } from '../src/types';

const KEYS: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

function humanTurn(g: GameState): GameState {
  let s = g;
  let guard = 0;
  while (myPlayer(s).ap > 0 && guard < 6) {
    guard += 1;
    const me = myPlayer(s);
    const others = s.players.filter((p) => p.id !== me.id);
    const t = others[Math.floor(Math.random() * others.length)];
    const roll = Math.random();
    let a;
    if (roll < 0.25) a = { type: 'industry' as const };
    else if (roll < 0.45) a = { type: 'research' as const };
    else if (roll < 0.6) a = { type: 'market' as const, resource: 'food' as ResourceKey, qty: 1, side: 'buy' as const };
    else if (roll < 0.75) a = { type: 'trade' as const, target: t.id, give: { money: 2 }, want: { food: 1 } };
    else if (roll < 0.85) a = { type: 'alliance' as const, target: t.id };
    else if (roll < 0.93) a = { type: 'tariff' as const, target: t.id };
    else a = { type: 'blockade' as const, target: t.id };
    const r = applyAction(s, a);
    if (!r.ok) { s = applyAction(s, { type: 'pass' }).state; break; }
    s = r.state;
  }
  return endTurn(s);
}

let g = createGame({ myCountry: 'KR', seed: 42 });
console.log('start', g.round, g.players.map((p) => `${p.name}:${p.prosperity}`).join(' '));
let guard = 0;
while (g.phase !== 'finished' && guard < 40) {
  guard += 1;
  g = humanTurn(g);
  // AI 제안 처리
  for (const pr of [...g.proposals]) {
    const r = applyAction(g, { type: Math.random() < 0.6 ? 'accept' : 'reject', proposalId: pr.id } as never);
    if (r.ok) g = r.state;
  }
  console.log(`R${g.round}`, g.players.map((p) => `${p.name}:${p.prosperity}(💰${p.res.money}🌾${p.res.food})`).join(' '), 'event:', g.event?.title);
}
console.log('final', g.phase, g.players.map((p) => `${p.name}:${p.prosperity}`).join(' '), 'winner', g.winnerId);
console.log('log lines', g.log.length);
for (const l of g.log.slice(-6)) console.log(' -', l.text);
