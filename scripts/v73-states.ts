/**
 * v7.3 UI 검증용 상태 생성.
 *  · tmp-v73-ally.json — R4, 나 ↔ 독일·중국 동맹, 독일과는 R2에 원조(→ R5부터 재원조), 중국은 R1 원조(→ R4 지금 가능)
 *  · tmp-v73-r9.json   — R9, 자원 상세에서 다음 라운드 R10 유지비(💰3 🌾3 ⚡4 🔬4) 표기를 확인
 */
import fs from 'node:fs';
import { createGame, startRound } from '../src/engine/game';

function build(round: number, file: string) {
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 20261214 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const started = startRound(g, round);
  for (const p of started.players) p.res = { money: 26, food: 14, energy: 12, tech: 10 };
  started.activeId = started.myId;
  started.turnIndex = started.turnOrder.indexOf(started.myId);
  started.events = [];
  started.event = null;
  started.pendingDeal = null;
  return started;
}

const ally = build(4, 'scripts/tmp-v73-ally.json');
const me = ally.players.find((p) => p.id === ally.myId)!;
const de = ally.players.find((p) => p.country === 'DE')!;
const cn = ally.players.find((p) => p.country === 'CN')!;
const link = (a: typeof me, b: typeof me, round: number) => {
  a.allyIds = [...a.allyIds, b.id];
  b.allyIds = [...b.allyIds, a.id];
  a.allySince = { ...a.allySince, [b.id]: round };
  b.allySince = { ...b.allySince, [a.id]: round };
};
link(me, de, 1);
link(me, cn, 1);
me.aidGiven = 1;
me.aidPairs = [de.id, cn.id];
me.aidLastRound = { [de.id]: 2, [cn.id]: 1 };
de.aidTaken = 1;
de.aidPairs = [me.id];
de.aidLastRound = { [me.id]: 2 };
cn.aidTaken = 1;
cn.aidPairs = [me.id];
cn.aidLastRound = { [me.id]: 1 };
me.starBreak.aid = 1;
me.stars = 8;
fs.writeFileSync('scripts/tmp-v73-ally.json', JSON.stringify(ally));
console.log('tmp-v73-ally.json | round', ally.round, '| 동맹', me.allyIds.length, '| aidLastRound', JSON.stringify(me.aidLastRound));

const r9 = build(9, 'scripts/tmp-v73-r9.json');
fs.writeFileSync('scripts/tmp-v73-r9.json', JSON.stringify(r9));
console.log('tmp-v73-r9.json | round', r9.round);
