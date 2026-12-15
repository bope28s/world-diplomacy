/**
 * v8.0 UI 검증용 상태 생성.
 *  · tmp-v80-play.json   — R4, 발전 Lv.2/3/4/5가 섞인 판(지도 건물 단계·공개상 현황 확인)
 *  · tmp-v80-branch.json — R5, 내 발전 Lv.2(다음 발전이 Lv.3 → 분기 선택 확인), 자원 충분
 */
import fs from 'node:fs';
import { createGame, startRound } from '../src/engine/game';

function build(round: number): ReturnType<typeof startRound> {
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'SA', 'AU'], seed: 20261215 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const started = startRound(g, round);
  for (const p of started.players) p.res = { money: 30, food: 14, energy: 14, tech: 14 };
  started.activeId = started.myId;
  started.turnIndex = started.turnOrder.indexOf(started.myId);
  started.events = [];
  started.event = null;
  started.pendingDeal = null;
  return started;
}

const play = build(4);
const devs: Record<string, number> = { KR: 2, DE: 3, SA: 4, AU: 5 };
for (const p of play.players) {
  p.dev = devs[p.country];
  p.stars = 6 + p.dev;
  p.stats.trades = p.country === 'DE' ? 5 : p.country === 'KR' ? 3 : 1;
  p.aidGiven = p.country === 'SA' ? 2 : 0;
}
fs.writeFileSync('scripts/tmp-v80-play.json', JSON.stringify(play));
console.log('tmp-v80-play.json | round', play.round, '| devs', play.players.map((p) => `${p.country}:${p.dev}`).join(' '));

const branch = build(5);
for (const p of branch.players) {
  p.dev = 2;
  p.stars = 5;
}
fs.writeFileSync('scripts/tmp-v80-branch.json', JSON.stringify(branch));
console.log('tmp-v80-branch.json | round', branch.round, '| 내 dev', branch.players.find((p) => p.id === branch.myId)?.dev);
