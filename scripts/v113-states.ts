/**
 * v11.3 검증용 상태 만들기(화면 확인용 — 게임 규칙과 별개로 상태만 조립).
 *  · state-r1-next.json        — R1 · 세계 정세 없음 → 다음 계약 R3 사전 예고 메인 배너
 *  · state-r2-event-next.json  — R2 · 세계 정세(호황) + 다음 계약 R3 컴팩트 칩 한 줄 공존
 *  · state-r4-next.json        — R4 · 정세 없음 → 다음 계약 R6 사전 예고
 *  · state-r7-warn-next.json   — R7 · 유지비 4종 부족(⭐−2 경고) + 다음 계약 R9 칩 공존
 *  · state-r3-open.json        — R3 · 입찰 라운드(입찰 배너 우선, 다음 계약 예고 없음)
 *  · state-deal-short.json     — R4 · AI 무역 역제안 want(💰7) > 보유(💰3) → [수락] 비활성 + 자원 부족
 */
import fs from 'node:fs';
import path from 'node:path';
import { eventById } from '../src/data/events';
import { contractForRound, createGame } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = path.resolve('screens/v113-states');
fs.mkdirSync(OUT, { recursive: true });

const SEED = 20261219;

const setup = () => {
  const g = createGame({
    simulation: true,
    countries: ['KR', 'DE', 'CN', 'BR'],
    strategies: ['economy', 'grow', 'rival', 'diplomacy'],
    seed: SEED,
  });
  const kr = g.players.find((p) => p.country === 'KR')!;
  g.myId = kr.id;
  kr.isAI = false;
  kr.name = '나';
  for (const p of g.players) {
    p.advisor = false;
    if (!p.goal) p.goal = p.goals[0] ?? 'multilateral';
  }
  g.phase = 'play';
  g.pendingDeal = null;
  g.proposals = [];
  g.events = [];
  g.eventSeq = 0;
  g.roundReport = null;
  g.lastBetrayal = null;
  g.turnOrder = [kr.id, ...g.players.filter((p) => p.id !== kr.id).map((p) => p.id)];
  g.turnOrder = [...g.turnOrder, ...g.turnOrder];
  g.turnIndex = 0;
  g.activeId = kr.id;
  g.starHistory = [];
  g.history = [];
  g.news = [];
  g.log = [];
  g.goldenRoute = null;
  return { g, kr };
};

const write = (name: string, g: GameState) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(g));
  console.log('state', name, `R${g.round}`, `계약 R${g.contract.round}`, g.players.map((p) => `${p.country}:${p.stars}`).join(' '));
};

/** 지정 라운드·정세·계약·내 자원으로 맞춘다 */
const tone = (round: number, eventId: string | null, contractRound: number, res: { money: number; food: number; energy: number; tech: number }) => {
  const { g, kr } = setup();
  g.round = round;
  g.event = eventId ? eventById(eventId) ?? null : null;
  g.contract = contractForRound(g.seed, contractRound);
  kr.res = { ...res };
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const br = g.players.find((p) => p.country === 'BR')!;
  de.res = { money: 10, food: 6, energy: 4, tech: 5 };
  cn.res = { money: 9, food: 6, energy: 4, tech: 5 };
  br.res = { money: 8, food: 7, energy: 4, tech: 4 };
  kr.stars = 8;
  de.stars = 9;
  cn.stars = 7;
  br.stars = 6;
  g.leaderId = de.id;
  return g;
};

/* 1) R1 — 다음 계약 R3 사전 예고(정세 없음) */
{
  const g = tone(1, null, 3, { money: 6, food: 5, energy: 2, tech: 3 });
  write('state-r1-next', g);

  /* 2) R2 — 세계 정세(호황) + 다음 계약 R3 칩 */
  const g2 = tone(2, 'boom', 3, { money: 6, food: 5, energy: 2, tech: 3 });
  write('state-r2-event-next', g2);

  /* 3) R4 — 정세 없음 → 다음 계약 R6 */
  const g4 = tone(4, null, 6, { money: 6, food: 5, energy: 3, tech: 3 });
  write('state-r4-next', g4);

  /* 4) R7 — 유지비 4종 부족(⭐−2) 경고 + 다음 계약 R9 칩 */
  const g7 = tone(7, null, 9, { money: 0, food: 0, energy: 0, tech: 0 });
  write('state-r7-warn-next', g7);

  /* 5) R3 — 입찰 라운드(입찰 배너 우선) */
  const g3 = tone(3, null, 3, { money: 6, food: 5, energy: 2, tech: 4 });
  g3.contract = { ...g3.contract, bids: {}, submitted: [], resolved: false };
  write('state-r3-open', g3);
}

/* 6) R4 — AI 역제안 want(💰7) > 내 보유(💰3) → [수락] 비활성 + '자원 부족' */
{
  const g = tone(4, null, 6, { money: 3, food: 5, energy: 2, tech: 3 });
  const kr = g.players.find((p) => p.country === 'KR')!;
  const de = g.players.find((p) => p.country === 'DE')!;
  g.pendingDeal = {
    originId: kr.id,
    fromId: de.id,
    toId: kr.id,
    kind: 'trade',
    give: { food: 2 },
    want: { money: 7 },
    chain: 1,
    note: '💰 2개 더 주시면 수락하겠습니다.',
    counterLeft: 0,
  };
  write('state-deal-short', g);
}

console.log('done');
