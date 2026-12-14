/**
 * v7.2 바텀시트 하단 여백 검증용 상태 생성.
 *  · tmp-v72-play.json — 2라운드, 내 차례, 자원 넉넉(무역·원조·외교·발전 시트를 모두 열 수 있게)
 *  · tmp-v72-bid.json  — 3라운드(입찰 공개), 내 차례, 자원 넉넉(입찰 시트)
 */
import fs from 'node:fs';
import { createGame, startRound } from '../src/engine/game';

function build(round: number, file: string) {
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 20261214 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const started = startRound(g, round);
  for (const p of started.players) p.res = { money: 30, food: 14, energy: 12, tech: 10 };
  started.activeId = started.myId;
  started.turnIndex = started.turnOrder.indexOf(started.myId);
  started.events = [];
  started.event = null;
  started.pendingDeal = null;
  fs.writeFileSync(file, JSON.stringify(started));
  const open = started.contract.round === started.round && !started.contract.resolved;
  console.log(file, '| round', started.round, '| 계약', started.contract.title, '| 입찰 열림', open);
}

build(2, 'scripts/tmp-v72-play.json');
build(3, 'scripts/tmp-v72-bid.json');
