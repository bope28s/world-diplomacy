/**
 * v11.0 검증용 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · state-living-warm.json — R5 · 3라운드 지속 동맹(금빛 배지) · 단골 교역 항로 · 배신 빗금 · 호황(따뜻한 바다)
 *  · state-living-cold.json — 같은 판에서 정세만 불황(차가운 바다)
 *  · state-endgame.json     — R9 · 막판 브리핑(1위와의 격차·공개상 선두) · AI 수 읽기 힌트
 *  · state-bid-result.json  — R9 마지막 턴 직전(입찰 결과 순차 공개 확인용)
 *  · state-result.json      — 완주한 판(결정적 순간 타임라인)
 */
import fs from 'node:fs';
import path from 'node:path';
import { eventById } from '../src/data/events';
import { applyAction, createGame, playerOf, starRank, stepAITurn } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import type { GameState } from '../src/types';

const OUT = path.resolve('screens/v11-states');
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

/** 내 자리(KR)를 사람으로 돌리고 내 차례·대기 없는 상태로 맞춘다 */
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

const write = (name: string, g: GameState) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(g));
  console.log('state', name, `R${g.round}`, g.players.map((p) => `${p.country}:${p.stars}`).join(' '));
};

/* ── 1) R5 — 살아 있는 지도(따뜻한 바다 · 금빛 동맹 · 단골 항로 · 배신 빗금) ── */
{
  const g = advanceTo(setup(), 5);
  const me = playerOf(g, g.players.find((p) => p.country === 'KR')!.id);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  seatMe(g);
  me.goal = 'multilateral';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];

  // 동맹: KR–DE (R2 체결 → 4라운드째 = 금빛), KR–CN (이번 라운드 체결 = 은빛)
  me.allyIds = [de.id, cn.id];
  de.allyIds = [me.id];
  cn.allyIds = [me.id];
  me.allySince = { [de.id]: 2, [cn.id]: 5 };
  de.allySince = { [me.id]: 2 };
  cn.allySince = { [me.id]: 5 };
  me.firstAllianceDone = true;
  de.firstAllianceDone = true;
  cn.firstAllianceDone = true;
  me.alliedEver = [de.id, cn.id];
  de.alliedEver = [me.id];
  cn.alliedEver = [me.id];

  // 단골 교역 항로 — KR–DE 5회, DE–CN 3회
  me.tradeCounts = { [de.id]: 5, [cn.id]: 2 };
  de.tradeCounts = { [me.id]: 5, [cn.id]: 3 };
  cn.tradeCounts = { [de.id]: 3, [me.id]: 2 };

  // 배신 빗금 — SA가 R4에 배신해 R6까지 동맹 금지
  sa.noAllyUntil = 6;
  me.noAllyUntil = 0;
  const rel = g.relations[[me.id, sa.id].sort().join('|')];
  if (rel) rel.noAllyUntil = 6;

  g.event = eventById('boom') ?? null;
  g.lastBetrayal = { byId: sa.id, toId: cn.id, round: 4, serial: 3, resource: 'energy', amount: 3 };
  g.starHistory = [
    { round: 1, stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - 4)])) },
    { round: 2, stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - 3)])) },
    { round: 3, stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - 2)])) },
    { round: 4, stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - 1)])) },
  ];
  me.res = { money: 12, food: 6, energy: 4, tech: 5 };
  me.stars = Math.max(me.stars, 11);
  cn.stars = Math.max(cn.stars, 9);
  write('state-living-warm', g);

  // 같은 상태에서 정세만 불황 — 바다 색온도 비교용
  const cold = JSON.parse(JSON.stringify(g)) as GameState;
  cold.event = eventById('recession') ?? null;
  write('state-living-cold', cold);
}

/* ── 2) R9 — 막판 브리핑 + AI 수 읽기 힌트 ── */
{
  const g = advanceTo(setup(), 9);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'industryPower';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.stars = 15;
  de.stars = 18;
  cn.stars = 13;
  sa.stars = 11;
  me.aidGiven = 2;
  de.stats.trades = 7;
  cn.stats.trades = 5;
  sa.stats.trades = 3;
  // AI 두 나라는 다음 발전을 노리고 자원을 모으는 상태(부족 1~2개)
  de.dev = 3;
  de.res = { money: 10, food: 5, energy: 3, tech: 3 };
  cn.dev = 4;
  cn.res = { money: 15, food: 6, energy: 6, tech: 4 };
  me.res = { money: 9, food: 5, energy: 3, tech: 4 };
  g.event = null;
  g.contract = { ...g.contract, resolved: true };
  write('state-endgame', g);

  /* ── 3) 입찰 결과 — R9 마지막 턴 직전, 모두 입찰을 마친 상태 ── */
  const b = advanceTo(setup(), 9);
  const bme = seatMe(b);
  b.contract = {
    ...b.contract,
    round: 9,
    resolved: false,
    resource: 'tech',
    minBid: 4,
    reward: 3,
    bids: {},
    submitted: [],
  };
  const ids = b.players.map((p) => p.id);
  b.contract.bids = { [ids[0]]: 4, [ids[1]]: 7, [ids[2]]: 5, [ids[3]]: 9 };
  b.contract.submitted = [...ids];
  for (const p of b.players) {
    p.locked = { money: 0, food: 0, energy: 0, tech: b.contract.bids[p.id] ?? 0 };
  }
  bme.stars = 14;
  b.turnIndex = 7;
  b.activeId = b.turnOrder[7];
  if (b.activeId !== b.myId) {
    // 마지막 칸이 내가 아니면 순서를 바꿔 내가 마지막에 서게 한다
    const order = [...b.turnOrder];
    const mine = order.indexOf(b.myId);
    const last = order[7];
    order[7] = b.myId;
    order[mine] = last;
    b.turnOrder = order;
    b.activeId = b.myId;
  }
  b.events = [];
  b.eventSeq = 0;
  write('state-bid-result', b);
}

/* ── 4) 결과 화면 — R10 마지막 턴 직전(한 번 넘기면 완주·정산) ── */
{
  let g = setup();
  let guard = 0;
  while (g.phase === 'play' && !(g.round >= 10 && g.turnIndex >= 6) && guard < 900) {
    guard += 1;
    const act = chooseAIAction(g, g.activeId) ?? ({ type: 'pass' as const });
    const r = applyAction(g, act, g.activeId, false);
    if (!r.ok) {
      const fb = applyAction(g, { type: 'pass' }, g.activeId, false);
      if (!fb.ok) break;
      g = fb.state;
      continue;
    }
    g = r.state;
  }
  const me = seatMe(g);
  g.round = 10;
  g.turnIndex = 7;
  g.activeId = me.id;
  g.turnOrder = [...g.turnOrder];
  g.turnOrder[7] = me.id;
  g.phase = 'play';
  g.events = [];
  g.eventSeq = 0;
  console.log(
    'r10 ranks',
    starRank(g).map((p) => `${p.country}:${p.stars}`).join(' '),
    'history',
    (g.history ?? []).length,
  );
  write('state-r10-final', g);
}
