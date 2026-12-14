/**
 * v6.3 화면 검증용 상태 생성 — 브라우저 localStorage('wd.game.v6')에 넣어 이어하기로 연다.
 *  tsx scripts/v63-states.ts
 */
import fs from 'node:fs';
import { createGame, startRound, playerOf, zeroRes } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = 'scripts/states';
fs.mkdirSync(OUT, { recursive: true });

function humanGame(seed: number, countries: ['KR', 'US', 'DE', 'BR'] | string[] = ['KR', 'US', 'DE', 'BR']): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: countries.slice(1) as never, seed });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? 'tradeKing';
  return g;
}

/** 내 차례로 맞춘다 */
function toMyTurn(g: GameState) {
  const idx = g.turnOrder.indexOf(g.myId);
  g.turnIndex = idx;
  g.activeId = g.myId;
  return g;
}

function save(name: string, g: GameState) {
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(g));
  console.log(name, `R${g.round}`, 'active', g.activeId, 'phase', g.phase);
}

/* 1) R3 입찰 공고 — 라운드 3, 내 차례 */
{
  const g = startRound(humanGame(20260301), 3);
  const me = playerOf(g, g.myId);
  me.res = { money: 18, food: 9, energy: 6, tech: 6 };
  g.contract.bids = {};
  g.contract.submitted = [];
  g.contract.resolved = false;
  g.news = [];
  g.roundReport = null;
  toMyTurn(g);
  save('st-r3', g);
}

/* 2) 원조 — 라운드 3, 자원 넉넉한 내 차례 */
{
  const g = startRound(humanGame(20260302), 3);
  const me = playerOf(g, myIdOf(g));
  me.res = { money: 22, food: 12, energy: 8, tech: 7 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 10, food: 7, energy: 4, tech: 4 };
  }
  g.contract.bids = {};
  g.contract.submitted = [];
  g.contract.resolved = false;
  g.news = [];
  toMyTurn(g);
  save('st-aid', g);
}

/* 3) 다중 동맹 — 라운드 6, 동맹 2개국 */
{
  const g = startRound(humanGame(20260303), 6);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.allyIds = [us.id, de.id];
  me.allySince = { [us.id]: 4, [de.id]: 5 };
  us.allyIds = [me.id];
  us.allySince = { [me.id]: 4 };
  de.allyIds = [me.id];
  de.allySince = { [me.id]: 5 };
  me.res = { money: 16, food: 9, energy: 6, tech: 6 };
  void br;
  g.contract.bids = {};
  g.contract.submitted = [];
  g.contract.resolved = false;
  g.news = [];
  toMyTurn(g);
  save('st-ally2', g);
}

/* 4) 배신당함 — 라운드 5, 방금 배신 + 보복 기회 */
{
  const g = startRound(humanGame(20260304), 5);
  const me = playerOf(g, g.myId);
  const us = g.players.find((p) => p.id !== me.id)!;
  me.allyIds = [];
  me.allySince = {};
  me.retaliationChoice = { betrayerId: us.id, round: 5 };
  me.res = { money: 14, food: 7, energy: 4, tech: 4 };
  g.lastBetrayal = { byId: us.id, toId: me.id, round: 5, serial: g.turnSerial, resource: 'tech', amount: 3 };
  g.starLog = [];
  g.news = [];
  toMyTurn(g);
  save('st-betray', g);
}

/* 5) 타국 동맹 체결 배너 — 라운드 4, 최근 뉴스에 동맹 flash */
{
  const g = startRound(humanGame(20260305), 4);
  const me = playerOf(g, g.myId);
  const [us, de] = g.players.filter((p) => p.id !== me.id);
  g.news = [
    {
      id: 'n-4-flash',
      round: 4,
      icon: '🤝',
      text: '🇺🇸 미국 🤝 🇩🇪 독일 동맹 — 즉시 🔬 +1 · 🔬 +1',
      tone: 'good',
      priority: 2,
      flash: { kind: 'alliance', aId: us.id, bId: de.id },
    },
  ];
  me.res = { money: 12, food: 8, energy: 5, tech: 5 };
  g.contract.bids = {};
  g.contract.submitted = [];
  g.contract.resolved = false;
  toMyTurn(g);
  save('st-allyflash', g);
}

/* 6) Final — 라운드 10 마지막 칸, 패스하면 정산·종료 (내가 2위) */
{
  const g = startRound(humanGame(20260306), 10);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.stars = 13;
  us.stars = 16;
  de.stars = 11;
  br.stars = 9;
  me.res = { money: 9, food: 6, energy: 5, tech: 9 };
  us.res = { money: 12, food: 8, energy: 9, tech: 12 };
  de.res = { money: 6, food: 5, energy: 4, tech: 6 };
  br.res = { money: 4, food: 9, energy: 3, tech: 3 };
  me.starLog = [];
  g.news = [];
  g.contract.bids = {};
  g.contract.submitted = [];
  g.contract.resolved = true;
  g.turnIndex = g.turnOrder.length - 1;
  g.activeId = g.turnOrder[g.turnIndex];
  if (g.activeId !== me.id) {
    g.turnOrder[g.turnIndex] = me.id;
    g.activeId = me.id;
  }
  void zeroRes;
  save('st-final', g);
}

function myIdOf(g: GameState): string {
  return g.myId;
}
