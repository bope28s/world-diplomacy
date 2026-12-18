/**
 * v11.1 시안용 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · state-r9-living.json  — R9 후반부: 내 동맹(KR–DE, 3R+ 금빛)·AI 동맹(CN–SA, 푸시아 실선)·
 *                            단골 항로 금빛 실선 + 1회 교역 얇은 점선·배신 빗금(SA)·막판 브리핑·배지 유지
 *  · state-r9-chain.json   — 같은 R9이지만 2동맹 체인(KR–DE + DE–CN, SA는 비동맹·배신) — 독일 카드에 미니 국기 2개
 *  · state-r3-bid-poor.json — R3 내 차례 입찰 공고(보유 기술 2 < 최소 4 → [입찰하기] 비활성)
 *  · state-r3-bid-ai.json   — 같은 R3이지만 AI(독일) 차례 — 공고 팝업이 뜨지 않아야 한다
 */
import fs from 'node:fs';
import path from 'node:path';
import { eventById } from '../src/data/events';
import { applyAction, contractForRound, createGame, devCost, stepAITurn } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import type { GameState } from '../src/types';

const OUT = path.resolve('screens/v111-states');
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

/* ── 1) R9 후반부 — 살아 있는 지도 + 막판 브리핑 ── */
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

  // 동맹: 내가 낀 동맹 KR–DE (R4 체결 → R9에 6라운드째 = 금빛 링), AI끼리 동맹 CN–SA (R8 체결 = 보라 점선)
  me.allyIds = [de.id];
  de.allyIds = [me.id];
  cn.allyIds = [sa.id];
  sa.allyIds = [cn.id];
  me.allySince = { [de.id]: 4 };
  de.allySince = { [me.id]: 4 };
  cn.allySince = { [sa.id]: 8 };
  sa.allySince = { [cn.id]: 8 };
  for (const p of g.players) p.firstAllianceDone = true;
  me.alliedEver = [de.id, sa.id];
  de.alliedEver = [me.id];
  cn.alliedEver = [sa.id];
  sa.alliedEver = [me.id, cn.id];

  // 항로(routeCounts): KR–DE 5회(금빛 실선) · CN–SA 4회(금빛 실선) · KR–CN 1회(얇은 점선)
  // 비밀임무용 tradeCounts는 배신당한 KR–SA 3회도 그대로 남아 있다(분리 확인)
  me.routeCounts = { [de.id]: 5, [cn.id]: 1 };
  de.routeCounts = { [me.id]: 5 };
  cn.routeCounts = { [me.id]: 1, [sa.id]: 4 };
  sa.routeCounts = { [cn.id]: 4 };
  me.tradeCounts = { [de.id]: 5, [cn.id]: 1, [sa.id]: 3 };
  de.tradeCounts = { [me.id]: 5 };
  cn.tradeCounts = { [me.id]: 1, [sa.id]: 4 };
  sa.tradeCounts = { [cn.id]: 4, [me.id]: 3 };
  me.tradePartners = [de.id, cn.id, sa.id];
  de.tradePartners = [me.id];
  cn.tradePartners = [me.id, sa.id];
  sa.tradePartners = [cn.id, me.id];

  // 배신: R8 SA가 KR을 배신 → 영토 빗금 + KR 카드 관점 '배신 R11' 표식
  g.lastBetrayal = { byId: sa.id, toId: me.id, round: 8, serial: 77, resource: 'energy', amount: 3 };
  g.relations[[me.id, sa.id].sort().join('|')] = { score: -3, noAllyUntil: 10 };

  // 별 순위 — 막판 브리핑(1위 독일 ★18 · 나와 3별 차)
  de.stars = 18;
  me.stars = 15;
  cn.stars = 13;
  sa.stars = 11;
  me.starBreak = { ...me.starBreak, dev: 3, trade: 3, alliance: 1, goal: 0, contract: 1, upkeep: 0, economy: 0, betray: 0, aid: 0 };
  me.aidGiven = 1;
  me.stats = { ...me.stats, trades: 9, tradeSuccess: 9, devs: 3, alliances: 1, bids: 1 };
  de.stats = { ...de.stats, trades: 7 };
  cn.stats = { ...cn.stats, trades: 5 };
  sa.stats = { ...sa.stats, trades: 3 };

  // 자원 — 유지비·발전 재료가 보이도록, 중국은 다음 발전까지 1개 부족(수 읽기 힌트)
  me.res = { money: 9, food: 5, energy: 3, tech: 5 };
  de.res = { money: 14, food: 6, energy: 4, tech: 6 };
  const cnCost = devCost(g, cn);
  cn.res = { money: Math.max(0, cnCost.money - 1), food: 6, energy: Math.max(cnCost.energy + 1, 5), tech: Math.max(cnCost.tech + 1, 5) };
  sa.res = { money: 4, food: 1, energy: 2, tech: 2 }; // 식량 부족 → ! 배지

  // R9 입찰 — 내가 이미 입찰(팝업 없음 · 🔒 배지 · 상단 배너 완료 톤). 계약 내용은 시드 그대로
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
  g.starHistory = [1, 2, 3, 4, 5, 6, 7, 8].map((r) => ({
    round: r,
    stars: Object.fromEntries(g.players.map((p) => [p.id, Math.max(0, p.stars - (9 - r))])),
  }));
  write('state-r9-living', g);

  /* ── 1b) 같은 R9 · 2동맹 체인 — 독일 카드에 동맹국 미니 국기 2개(한국·중국), 사우디는 비동맹 + 배신 아이콘 칩 ── */
  const h = JSON.parse(JSON.stringify(g)) as GameState;
  const hMe = h.players.find((p) => p.id === me.id)!;
  const hDe = h.players.find((p) => p.id === de.id)!;
  const hCn = h.players.find((p) => p.id === cn.id)!;
  const hSa = h.players.find((p) => p.id === sa.id)!;
  hMe.allyIds = [hDe.id];
  hDe.allyIds = [hMe.id, hCn.id];
  hCn.allyIds = [hDe.id];
  hSa.allyIds = [];
  hMe.allySince = { [hDe.id]: 4 };
  hDe.allySince = { [hMe.id]: 4, [hCn.id]: 8 };
  hCn.allySince = { [hDe.id]: 8 };
  hSa.allySince = {};
  hMe.alliedEver = [hDe.id, hSa.id];
  hDe.alliedEver = [hMe.id, hCn.id];
  hCn.alliedEver = [hDe.id];
  hSa.alliedEver = [hMe.id];
  hMe.routeCounts = { [hDe.id]: 5, [hCn.id]: 1 };
  hDe.routeCounts = { [hMe.id]: 5, [hCn.id]: 4 };
  hCn.routeCounts = { [hMe.id]: 1, [hDe.id]: 4 };
  hSa.routeCounts = {};
  hMe.tradeCounts = { [hDe.id]: 5, [hCn.id]: 1, [hSa.id]: 3 };
  hDe.tradeCounts = { [hMe.id]: 5, [hCn.id]: 4 };
  hCn.tradeCounts = { [hMe.id]: 1, [hDe.id]: 4 };
  hSa.tradeCounts = { [hMe.id]: 3 };
  hMe.tradePartners = [hDe.id, hCn.id, hSa.id];
  hDe.tradePartners = [hMe.id, hCn.id];
  hCn.tradePartners = [hMe.id, hDe.id];
  hSa.tradePartners = [hMe.id];
  h.relations[[hMe.id, hDe.id].sort().join('|')] = { score: 6, noAllyUntil: 0 };
  h.relations[[hDe.id, hCn.id].sort().join('|')] = { score: 6, noAllyUntil: 0 };
  h.relations[[hMe.id, hCn.id].sort().join('|')] = { score: -2, noAllyUntil: 0 };
  h.relations[[hDe.id, hSa.id].sort().join('|')] = { score: -4, noAllyUntil: 5 };
  h.relations[[hCn.id, hSa.id].sort().join('|')] = { score: 0, noAllyUntil: 0 };
  hDe.stats = { ...hDe.stats, trades: 8 };
  hCn.stats = { ...hCn.stats, trades: 5 };
  hSa.stats = { ...hSa.stats, trades: 3 };
  h.goldenRoute = [hMe.id, hSa.id];
  write('state-r9-chain', h);
}

/* ── 2) R3 내 차례 — 입찰 공고(자원 부족: 기술 2 < 최소 4) ── */
{
  const g = advanceTo(setup(), 3);
  const me = seatMe(g);
  me.goal = 'industryPower';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  const c = contractForRound(g.seed, 3);
  g.contract = { ...c, round: 3, resource: 'tech', minBid: 4, reward: 3, bids: {}, submitted: [], resolved: false };
  g.round = 3;
  g.event = null;
  g.lastBetrayal = null;
  me.res = { money: 6, food: 4, energy: 2, tech: 2 }; // 기술 2 < 최소 4 → 자원 부족 2
  g.starHistory = [];
  g.history = [];
  write('state-r3-bid-poor', g);

  // 같은 R3이되 AI(독일) 차례 — 라운드 시작에 공고 팝업이 뜨지 않아야 함
  const h = JSON.parse(JSON.stringify(g)) as GameState;
  const de = h.players.find((p) => p.country === 'DE')!;
  h.turnIndex = 1;
  h.activeId = de.id;
  write('state-r3-bid-ai', h);
}

console.log('done');
void applyAction;
void chooseAIAction;
