/**
 * v11.1 동맹 표시 3안 비교용 상태 만들기.
 *  시나리오(2동맹 체인): 한국–독일 동맹(R4) + 독일–중국 동맹(R8), 사우디는 비동맹 + R8에 한국을 배신(빗금).
 *  → 독일만 동맹이 2개(한국·중국), 나머지는 1개 또는 0개.
 *  저장: screens/v111-compare-states/state-chain.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { eventById } from '../src/data/events';
import { contractForRound, createGame, devCost, stepAITurn } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = path.resolve('screens/v111-compare-states');
fs.mkdirSync(OUT, { recursive: true });

const setup = () =>
  createGame({
    simulation: true,
    countries: ['KR', 'DE', 'CN', 'SA'],
    strategies: ['economy', 'grow', 'rival', 'diplomacy'],
    seed: 20261218,
  });

function advanceTo(g: GameState, round: number): GameState {
  let s = g;
  let guard = 0;
  while (s.round < round && s.phase === 'play' && guard < 900) {
    s = stepAITurn(s);
    guard += 1;
  }
  return s;
}

function seatMe(g: GameState) {
  const me = g.players.find((p) => p.country === 'KR')!;
  me.isAI = false;
  me.name = '나';
  me.advisor = true;
  g.myId = me.id;
  g.phase = 'play';
  g.pendingDeal = null;
  g.proposals = [];
  g.turnOrder = [...g.players.map((p) => p.id), ...g.players.map((p) => p.id)];
  g.turnIndex = 0;
  g.activeId = me.id;
  g.events = [];
  g.eventSeq = 0;
  g.roundReport = null;
  return me;
}

{
  const g = advanceTo(setup(), 9);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'multilateral';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];

  // 발전 단계·분기 배지 — 💰 경제(KR·DE·SA) / ⭐ 외교(CN)
  me.dev = 4;
  me.branchChoice = 'growth';
  de.dev = 5;
  de.branchChoice = 'growth';
  cn.dev = 4;
  cn.branchChoice = 'influence';
  sa.dev = 3;
  sa.branchChoice = 'growth';

  // 동맹 체인: KR–DE(R4 체결 → R9에 6라운드째 = 금빛 링), DE–CN(R8 체결 = 2라운드)
  // 사우디는 비동맹 · R8에 한국을 배신(빗금 + '배신 R11')
  me.allyIds = [de.id];
  de.allyIds = [me.id, cn.id];
  cn.allyIds = [de.id];
  sa.allyIds = [];
  me.allySince = { [de.id]: 4 };
  de.allySince = { [me.id]: 4, [cn.id]: 8 };
  cn.allySince = { [de.id]: 8 };
  sa.allySince = {};
  for (const p of g.players) p.firstAllianceDone = true;
  me.alliedEver = [de.id, sa.id];
  de.alliedEver = [me.id, cn.id];
  cn.alliedEver = [de.id];
  sa.alliedEver = [me.id];

  // 항로(routeCounts): KR–DE 5회(금빛 실선) · DE–CN 4회(금빛 실선) · KR–CN 1회(얇은 점선) · 사우디 없음
  me.routeCounts = { [de.id]: 5, [cn.id]: 1 };
  de.routeCounts = { [me.id]: 5, [cn.id]: 4 };
  cn.routeCounts = { [me.id]: 1, [de.id]: 4 };
  sa.routeCounts = {};
  me.tradeCounts = { [de.id]: 5, [cn.id]: 1, [sa.id]: 3 };
  de.tradeCounts = { [me.id]: 5, [cn.id]: 4 };
  cn.tradeCounts = { [me.id]: 1, [de.id]: 4 };
  sa.tradeCounts = { [me.id]: 3 };
  me.tradePartners = [de.id, cn.id, sa.id];
  de.tradePartners = [me.id, cn.id];
  cn.tradePartners = [me.id, de.id];
  sa.tradePartners = [me.id];

  // 배신: R8 SA가 KR을 배신 → SA 영토 빗금 + KR 관점 '배신 R11' 표식
  g.lastBetrayal = { byId: sa.id, toId: me.id, round: 8, serial: 77, resource: 'energy', amount: 3 };
  g.relations[[me.id, sa.id].sort().join('|')] = { score: -3, noAllyUntil: 10 };
  g.relations[[me.id, de.id].sort().join('|')] = { score: 6, noAllyUntil: 0 };
  g.relations[[de.id, cn.id].sort().join('|')] = { score: 6, noAllyUntil: 0 };
  g.relations[[me.id, cn.id].sort().join('|')] = { score: -2, noAllyUntil: 0 };
  g.relations[[de.id, sa.id].sort().join('|')] = { score: -4, noAllyUntil: 5 };
  g.relations[[cn.id, sa.id].sort().join('|')] = { score: 0, noAllyUntil: 0 };

  // 별 순위 — 막판 브리핑(1위 독일 ★18 · 나와 3별 차)
  de.stars = 18;
  me.stars = 15;
  cn.stars = 13;
  sa.stars = 11;
  me.starBreak = { ...me.starBreak, dev: 3, trade: 3, alliance: 1, goal: 0, contract: 1, upkeep: 0, economy: 0, betray: 0, aid: 0 };
  me.aidGiven = 1;
  me.stats = { ...me.stats, trades: 9, tradeSuccess: 9, devs: 3, alliances: 1, bids: 1 };
  de.stats = { ...de.stats, trades: 8 };
  cn.stats = { ...cn.stats, trades: 5 };
  sa.stats = { ...sa.stats, trades: 3 };

  // 자원 — 유지비·발전 재료가 보이도록, 중국은 다음 발전까지 1개 부족(수 읽기 힌트)
  me.res = { money: 9, food: 5, energy: 3, tech: 5 };
  de.res = { money: 14, food: 6, energy: 4, tech: 6 };
  const cnCost = devCost(g, cn);
  cn.res = { money: Math.max(0, cnCost.money - 1), food: 6, energy: Math.max(cnCost.energy + 1, 5), tech: Math.max(cnCost.tech + 1, 5) };
  sa.res = { money: 4, food: 1, energy: 2, tech: 2 }; // 식량 부족 → ! 배지

  // R9 입찰 — 내가 이미 입찰(팝업 없음 · 🔒 배지 · 상단 배너 완료 톤)
  const c = contractForRound(g.seed, 9);
  g.contract = {
    ...c,
    round: 9,
    bids: { [me.id]: c.minBid, [de.id]: c.minBid + 1 },
    submitted: [me.id, de.id],
    resolved: false,
  };
  g.round = 9;
  g.maxRounds = 10;
  g.event = eventById('boom') ?? null; // 따뜻한 바다(호황)
  g.flow = undefined;
  g.flowBase = undefined;
  g.goldenRoute = [me.id, sa.id]; // 황금 항로는 비동맹 사우디–한국(동맹 색과 겹치지 않게)
  g.starHistory = [1, 2, 3, 4, 5, 6, 7, 8].map((r) => ({
    round: r,
    stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - (9 - r))])),
  }));

  fs.writeFileSync(path.join(OUT, 'state-chain.json'), JSON.stringify(g));
  console.log(
    'state-chain',
    `R${g.round}`,
    g.players.map((p) => `${p.country}:${p.stars}★\u00b7ally[${p.allyIds.join(',')}]`).join(' '),
  );
}

console.log('done');
