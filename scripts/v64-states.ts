/**
 * v6.4 화면 검증용 상태 — 브라우저 localStorage('wd.game.v6', version 8)에 넣고 이어하기로 연다.
 *  tsx scripts/v64-states.ts
 */
import fs from 'node:fs';
import { createGame, startRound, playerOf, zeroRes } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = 'scripts/states';
fs.mkdirSync(OUT, { recursive: true });

function humanGame(seed: number, countries: string[] = ['KR', 'US', 'DE', 'BR']): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: countries.slice(1) as never, seed });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? 'tradeKing';
  return g;
}

function toMyTurn(g: GameState) {
  const idx = g.turnOrder.indexOf(g.myId);
  g.turnIndex = idx;
  g.activeId = g.myId;
  return g;
}

function clearRoundUI(g: GameState) {
  g.news = [];
  g.roundReport = null;
  g.contract.bids = {};
  g.contract.submitted = [];
  if (![3, 6, 9].includes(g.round)) g.contract.resolved = true;
  // 검증은 새 사건만 본다 — 기존 이벤트는 커서가 max로 시작하므로 그대로 둬도 된다
  return g;
}

function save(name: string, g: GameState) {
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(g));
  console.log(name, `R${g.round}`, 'active', g.activeId, 'phase', g.phase);
}

/* 1) 자원 상세 — R7, 기술·에너지 부족(붉은 칸 + 부족 경고) */
{
  const g = startRound(humanGame(20261201), 7);
  const me = playerOf(g, g.myId);
  me.res = { money: 4, food: 2, energy: 0, tech: 0 };
  me.goal = 'balance';
  clearRoundUI(g);
  toMyTurn(g);
  save('st64-res', g);
}

/* 2) 비밀 목표 진행 — R6, 무역왕 9/18·2/3 */
{
  const g = startRound(humanGame(20261202), 6);
  const me = playerOf(g, g.myId);
  me.goal = 'tradeKing';
  me.stats.trades = 9;
  me.tradePartners = g.players.filter((p) => p.id !== me.id).slice(0, 2).map((p) => p.id);
  me.res = { money: 14, food: 6, energy: 4, tech: 4 };
  clearRoundUI(g);
  toMyTurn(g);
  save('st64-goal', g);
}

/* 3) 무역 협상 전망 — R4, 자원 넉넉한 내 차례 */
{
  const g = startRound(humanGame(20261203), 4);
  const me = playerOf(g, g.myId);
  me.res = { money: 20, food: 8, energy: 6, tech: 5 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 9, food: 2, energy: 3, tech: 6 };
  }
  clearRoundUI(g);
  toMyTurn(g);
  save('st64-trade', g);
}

/* 4) 연속 배신 — 보복 대상 2명 */
{
  const g = startRound(humanGame(20261204), 5);
  const me = playerOf(g, g.myId);
  const [us, de] = g.players.filter((p) => p.id !== me.id);
  me.allyIds = [];
  me.allySince = {};
  me.retaliationChoices = [
    { betrayerId: us.id, round: 5 },
    { betrayerId: de.id, round: 5 },
  ];
  me.res = { money: 14, food: 7, energy: 4, tech: 4 };
  g.lastBetrayal = { byId: us.id, toId: me.id, round: 5, serial: g.turnSerial, resource: 'tech', amount: 3 };
  g.starLog = [];
  clearRoundUI(g);
  toMyTurn(g);
  save('st64-betray2', g);
}

/* 5) R3 입찰 공고 */
{
  const g = startRound(humanGame(20261205), 3);
  const me = playerOf(g, g.myId);
  me.res = { money: 18, food: 9, energy: 6, tech: 6 };
  clearRoundUI(g);
  g.events = [];
  g.eventSeq = 0;
  toMyTurn(g);
  save('st64-bid', g);
}

/* 6) 동맹 2개국 — 두 번째 동맹 매 라운드 보상 문구 */
{
  const g = startRound(humanGame(20261206), 6);
  const me = playerOf(g, g.myId);
  const [us, de] = g.players.filter((p) => p.id !== me.id);
  me.allyIds = [us.id, de.id];
  me.allySince = { [us.id]: 4, [de.id]: 5 };
  us.allyIds = [me.id];
  us.allySince = { [me.id]: 4 };
  de.allyIds = [me.id];
  de.allySince = { [me.id]: 5 };
  me.res = { money: 16, food: 9, energy: 6, tech: 6 };
  clearRoundUI(g);
  toMyTurn(g);
  save('st64-ally2', g);
}

/* 7) 유지비 부족 팝업 — R6 마지막 칸, 패스하면 정산 후 R7 시작과 함께 팝업 */
{
  const g = startRound(humanGame(20261207), 6);
  const me = playerOf(g, g.myId);
  me.stars = 12;
  me.res = { money: 2, food: 2, energy: 0, tech: 0 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 8, food: 6, energy: 4, tech: 4 };
  }
  g.news = [];
  g.starLog = [];
  g.contract.resolved = true;
  g.turnIndex = g.turnOrder.length - 1;
  g.activeId = g.turnOrder[g.turnIndex];
  if (g.activeId !== me.id) {
    g.turnOrder[g.turnIndex] = me.id;
    g.activeId = me.id;
  }
  void zeroRes;
  save('st64-upkeep', g);
}

/* 8) Final — R10 마지막 칸, 내가 2위 */
{
  const g = startRound(humanGame(20261208), 10);
  const me = playerOf(g, g.myId);
  const [us, de] = g.players.filter((p) => p.id !== me.id);
  me.stars = 13;
  us.stars = 16;
  de.stars = 11;

  me.res = { money: 9, food: 6, energy: 5, tech: 9 };
  us.res = { money: 12, food: 8, energy: 9, tech: 12 };
  de.res = { money: 6, food: 5, energy: 4, tech: 6 };

  clearRoundUI(g);
  g.contract.resolved = true;
  g.turnIndex = g.turnOrder.length - 1;
  g.activeId = g.turnOrder[g.turnIndex];
  if (g.activeId !== me.id) {
    g.turnOrder[g.turnIndex] = me.id;
    g.activeId = me.id;
  }
  save('st64-final', g);
}
