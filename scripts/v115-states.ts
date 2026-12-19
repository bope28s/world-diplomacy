/**
 * v11.5 검증용 상태 만들기
 *  · state-r2-regress.json     — R2 · 세계 정세(호황) + 다음 계약 R3 2줄 · 유지비 충분 (레이아웃 회귀)
 *  · state-r2-prep-ok.json     — R2 · 다음 계약 R3 입찰 준비(예상 = 최소 +1 → is-ok '최소 수량 충족')
 *  · state-r5-prep-short.json  — R5 · 다음 계약 R6 입찰 준비(예상 = 최소 −2 → is-short '2개 더 필요')
 *  · state-r8-regress.json     — R8 · 유지비 부족 경고 + 세계 정세(대풍년) + 다음 계약 R9 2줄 (레이아웃 회귀)
 *  · state-note-trade.json     — R4 · AI(독일) 무역 제안 대기 → 수락 시 tradeDone 결과 알림(2.5초)
 *  · state-note-aid.json       — R4 · AI(중국) 원조 제안 대기 → 수락 시 aidDone 결과 알림(2.5초)
 *  · state-note-alliance.json  — R4 · AI(브라질) 동맹 제안 대기 → 수락 시 allianceOther 결과 알림(2.5초)
 */
import fs from 'node:fs';
import path from 'node:path';
import { EVENT_POOL } from '../src/data/events';
import { contractForRound, createGame, nextProductionOf, upkeepFor } from '../src/engine/game';
import type { FlowStats, GameState } from '../src/types';

const OUT = path.resolve('screens/v115-states');
fs.mkdirSync(OUT, { recursive: true });

const SEED = 20261219;

const zeroFlow = (): FlowStats => ({
  trades: 0,
  upkeepFails: 0,
  betrayals: 0,
  spec: {
    money: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    food: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    energy: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    tech: { dev: 0, trade: 0, aid: 0, alliance: 0 },
  },
});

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
  g.flow = zeroFlow();
  g.flowBase = zeroFlow();
  return { g, kr };
};

const write = (name: string, g: GameState) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(g));
  console.log(
    'state',
    name,
    `R${g.round}`,
    `계약 R${g.contract.round}(${g.contract.title})`,
    g.players.map((p) => `${p.country}:${p.stars}`).join(' '),
  );
};

const tone = (
  round: number,
  eventId: string | null,
  contractRound: number,
  res: { money: number; food: number; energy: number; tech: number },
) => {
  const { g, kr } = setup();
  g.round = round;
  g.event = eventId ? EVENT_POOL.find((e) => e.id === eventId) ?? null : null;
  g.lastEventId = eventId ?? g.lastEventId;
  g.contract = contractForRound(g.seed, contractRound);
  if (round >= 10) g.contract.resolved = true;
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
  return { g, kr, de, cn, br };
};

/* 1) R2 레이아웃 회귀 — 세계 정세(호황) + 다음 계약 R3 2줄 */
{
  const { g } = tone(2, 'boom', 3, { money: 6, food: 5, energy: 2, tech: 3 });
  write('state-r2-regress', g);
}

/* 2) R2 입찰 준비(충족) — 보유 < 최소여도 다음 라운드 예상은 최소를 넘긴다 */
{
  const { g, kr } = tone(2, 'boom', 3, { money: 6, food: 5, energy: 2, tech: 3 });
  const c = g.contract;
  const need = upkeepFor(g, kr)[c.resource];
  const prod = nextProductionOf(g, kr)[c.resource];
  const stock = Math.max(0, c.minBid + 1 - prod + need);
  kr.res[c.resource] = stock;
  const expected = Math.max(0, stock - need) + prod;
  console.log(`  prep-ok: ${c.resource} 보유 ${stock} − 유지비 ${need} + 생산 ${prod} = 예상 ${expected} / 최소 ${c.minBid}`);
  write('state-r2-prep-ok', g);
}

/* 3) R5 입찰 준비(부족) — 다음 계약 R6. 예상이 최소보다 2개 모자란다 */
{
  const { g, kr } = tone(5, 'boom', 6, { money: 6, food: 6, energy: 3, tech: 3 });
  const c = g.contract;
  const need = upkeepFor(g, kr)[c.resource];
  const prod = nextProductionOf(g, kr)[c.resource];
  const target = c.minBid - 2;
  const stock = Math.max(0, target >= prod ? target + need - prod : Math.max(0, need - target));
  kr.res[c.resource] = stock;
  const expected = Math.max(0, stock - need) + prod;
  console.log(`  prep-short: ${c.resource} 보유 ${stock} − 유지비 ${need} + 생산 ${prod} = 예상 ${expected} / 최소 ${c.minBid}`);
  write('state-r5-prep-short', g);
}

/* 4) R8 레이아웃 회귀 — 유지비 부족 경고 + 세계 정세(대풍년) + 다음 계약 R9 2줄 */
{
  const { g } = tone(8, 'harvest', 9, { money: 0, food: 0, energy: 2, tech: 2 });
  write('state-r8-regress', g);
}

/* 알림 바 검증 상태는 상대 3국을 사람 좌석(isAI=false)으로 둔다.
 * 수락하면 dealClosed → advanceTurn + runAITurns가 이어지는데, AI가 새 제안을 띄우면
 * 그 모달이 알림 바를 덮어 버려 알림 자체를 확인할 수 없다(게임 규칙과 무관한 화면 검증용 조립). */
const humanOpponents = (g: GameState) => {
  for (const p of g.players) if (p.id !== g.myId) p.isAI = false;
  return g;
};

/* 5) R4 — AI 무역 제안 대기 → 수락하면 tradeDone 결과 알림(2.5초 · 무역 톤) */
{
  const { g, kr, de } = tone(4, null, 6, { money: 6, food: 5, energy: 2, tech: 3 });
  g.pendingDeal = {
    originId: de.id,
    fromId: de.id,
    toId: kr.id,
    kind: 'trade',
    give: { food: 1 },
    want: { money: 2 },
    chain: 0,
    note: '',
    counterLeft: 1,
  };
  write('state-note-trade', humanOpponents(g));
}

/* 6) R4 — AI 원조 제안 대기 → 수락하면 aidDone 결과 알림(2.5초 · 원조 톤) */
{
  const { g, kr, cn } = tone(4, null, 6, { money: 6, food: 5, energy: 2, tech: 3 });
  g.pendingDeal = {
    originId: cn.id,
    fromId: cn.id,
    toId: kr.id,
    kind: 'aid',
    aidKind: 'offer',
    give: { tech: 3 },
    want: {},
    chain: 0,
    note: '',
    counterLeft: 0,
  };
  write('state-note-aid', humanOpponents(g));
}

/* 7) R4 — AI 동맹 제안 대기 → 수락하면 allianceOther 결과 알림(2.5초 · 동맹 톤) */
{
  const { g, kr, br } = tone(4, null, 6, { money: 6, food: 5, energy: 2, tech: 3 });
  g.pendingDeal = {
    originId: br.id,
    fromId: br.id,
    toId: kr.id,
    kind: 'alliance',
    give: {},
    want: {},
    chain: 0,
    note: '',
    counterLeft: 0,
  };
  write('state-note-alliance', humanOpponents(g));
}

console.log('done');
