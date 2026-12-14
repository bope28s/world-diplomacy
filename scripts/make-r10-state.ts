/** 10라운드 배신 불가 UI 확인용 상태 생성 */
import fs from 'node:fs';
import { createGame, playerOf, startRound } from '../src/engine/game';

const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 4242 });
g.phase = 'play';
for (const p of g.players) p.goal = p.goals[0] ?? null;
const me = playerOf(g, g.myId);
const ally = g.players[1];
me.allyIds = [ally.id];
me.allySince = { [ally.id]: 1 };
me.allySince = 9;
ally.allyIds = [me.id];
ally.allySince = { [me.id]: 1 };
ally.allySince = 9;
me.stars = 9;
me.res = { money: 12, food: 6, energy: 3, tech: 2 };
ally.stars = 11;
const started = startRound(g, 10);
started.activeId = started.myId;
started.turnIndex = started.turnOrder.indexOf(started.myId);
fs.writeFileSync('scripts/tmp-r10.json', JSON.stringify(started));
console.log('round', started.round, 'active', started.activeId, 'ally', me.allyIds.join(','));
