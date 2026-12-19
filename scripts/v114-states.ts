/**
 * v11.4 배너 배치 시안(내 상태·경고 ↔ 라운드 사건) 검증용 상태 만들기
 * (화면 확인용 — 게임 규칙과 별개로 상태만 조립).
 *  · state-r1-clean.json          — R1 · 라운드 사건 없음 · 유지비 충분(상태 슬롯 없음)
 *  · state-r2-event-next.json     — R2 · 지도 위: 세계 정세 + 다음 계약 R3 풀 문장 2줄
 *  · state-r4-trend-warn.json     — R4 · HUD 아래: 유지비 부족 경고 / 지도 위: 정세 기류 예고
 *  · state-r8-event-warn.json     — R8 · HUD 아래: 유지비 부족 경고 / 지도 위: 세계 정세 + R9 계약 2줄
 *  · state-r7-trend-only.json     — R7 · 지도 위: 정세 기류 예고(나쁨 톤)만
 *  · state-r3-open.json           — R3 · 지도 위: 특별 계약 입찰 중
 *  · state-r10-clean.json         — R10 · 라운드 사건·내 상태 모두 비움
 *  · fit-events.json / fit-contracts.json — 모든 세계 정세·계약 문구가 390px 한 줄에 잘림 없이 들어가는지 검사용
 */
import fs from 'node:fs';
import path from 'node:path';
import { EVENT_POOL } from '../src/data/events';
import { CONTRACT_POOL } from '../src/data/contracts';
import { RULES } from '../src/data/rules';
import { contractForRound, createGame } from '../src/engine/game';
import type { FlowStats, GameState, ResourceKey } from '../src/types';

const OUT = path.resolve('screens/v114-states');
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

/** 지정 라운드·정세·계약·내 자원으로 맞춘다 */
const tone = (
  round: number,
  eventId: string | null,
  contractRound: number,
  res: { money: number; food: number; energy: number; tech: number },
) => {
  const { g, kr } = setup();
  g.round = round;
  g.event = eventId ? EVENT_POOL.find((e) => e.id === eventId) ?? null : null;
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

/** 정세 기류(flowWindow) — 이번 창(직전 정세 이후) 동안의 실제 행동 집계 */
const flowTrades = (g: GameState, trades: number, spec?: Partial<Record<ResourceKey, number>>) => {
  g.flowBase = zeroFlow();
  g.flow = zeroFlow();
  g.flow.trades = trades;
  for (const k of Object.keys(spec ?? {}) as ResourceKey[]) g.flow.spec[k].trade = spec?.[k] ?? 0;
};

/* 1) R1 — 라운드 사건 없음 · 유지비 충분(상태 슬롯 없음) */
{
  const { g } = tone(1, null, 3, { money: 6, food: 5, energy: 2, tech: 3 });
  write('state-r1-clean', g);
}

/* 2) R2 — 세계 정세(호황) + 다음 계약 R3 풀 문장 2줄 */
{
  const { g } = tone(2, 'boom', 3, { money: 6, food: 5, energy: 2, tech: 3 });
  write('state-r2-event-next', g);
}

/* 3) R4 — HUD 아래 유지비 부족 경고(💰·🌾 2종 → ⭐−1) / 지도 위 정세 기류 예고(호황) */
{
  const { g } = tone(4, null, 6, { money: 0, food: 0, energy: 3, tech: 3 });
  // R4 창: 직전 정세 R2 이후 2라운드 → trades 9 = 라운드당 4.5 > 기준 3.5 → '세계 호황' 기류
  flowTrades(g, 9);
  write('state-r4-trend-warn', g);
}

/* 4) R8 — HUD 아래 유지비 부족 경고(💰·🌾 2종) / 지도 위 세계 정세(대풍년) + 다음 계약 R9 풀 문장 2줄 */
{
  const { g } = tone(8, 'harvest', 9, { money: 0, food: 0, energy: 2, tech: 2 });
  write('state-r8-event-warn', g);
}

/* 5) R7 — 지도 위 정세 기류 예고(나쁨 톤 — 세계 불황)만 */
{
  const { g } = tone(7, null, 9, { money: 8, food: 8, energy: 5, tech: 5 });
  // R7 창: 직전 정세 R5 이후 2라운드 → 교역 0(기술 발전 1회만) → 교역 위축으로 '세계 불황' 기류
  flowTrades(g, 0);
  g.flow.spec.tech.dev = 1;
  g.flow.upkeepFails = 0;
  write('state-r7-trend-only', g);
}

/* 6) R3 — 지도 위 특별 계약 입찰 중 */
{
  const { g } = tone(3, null, 3, { money: 6, food: 5, energy: 2, tech: 4 });
  g.contract = { ...g.contract, bids: {}, submitted: [], resolved: false };
  write('state-r3-open', g);
}

/* 7) R10 — 라운드 사건·내 상태 모두 비움 */
{
  const { g } = tone(10, null, 9, { money: 12, food: 12, energy: 6, tech: 8 });
  write('state-r10-clean', g);
}

/* 8) 한 줄 들어감 검사용 — 모든 세계 정세 10종 · 특별 계약 12종 문구 */
fs.writeFileSync(
  path.join(OUT, 'fit-events.json'),
  JSON.stringify(EVENT_POOL.map((e) => ({ id: e.id, title: e.title, icon: e.icon, detail: e.detail, tone: e.tone }))),
);
fs.writeFileSync(
  path.join(OUT, 'fit-contracts.json'),
  JSON.stringify(
    [3, 6, 9].flatMap((round) =>
      CONTRACT_POOL.map((def) => ({
        round,
        id: def.id,
        title: def.title,
        icon: def.icon,
        resource: def.resource,
        minBid: RULES.contract.minBid[def.resource],
        reward: RULES.contract.reward,
        detail: def.detail,
      })),
    ),
  ),
);

const gameSrc = fs.readFileSync('src/engine/game.ts', 'utf8');
const trendTexts = [...gameSrc.matchAll(/trend: "([^"]+)"/g)].map((m) => m[1]);
fs.writeFileSync(path.join(OUT, 'fit-trends.json'), JSON.stringify(trendTexts));
console.log('trends', trendTexts.length);

console.log('done');
