/**
 * v11.2 검증용 상태 만들기(화면 확인용 — 게임 규칙과 별개로 상태만 조립).
 *  · state-golden-me.json — R4 내 차례 · 내가 낀 황금 항로(BR↔US) · 브라질(나)이 미국(money)과 동맹 → 💰+3
 *                            · KR–DE AI 동맹(미니 국기 줄) · 별 12 동점 3국이 경제력으로 2·3·4위
 *  · state-golden-ai.json — 같은 상태이지만 황금 항로가 AI끼리(KR↔DE) → 지도에 금빛 점선만, 배지 없음
 */
import fs from 'node:fs';
import path from 'node:path';
import { contractForRound, createGame } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = path.resolve('screens/v112-states');
fs.mkdirSync(OUT, { recursive: true });

const g = createGame({
  simulation: true,
  countries: ['KR', 'US', 'BR', 'DE'],
  strategies: ['economy', 'grow', 'rival', 'diplomacy'],
  seed: 20261219,
});
const kr = g.players.find((p) => p.country === 'KR')!;
const us = g.players.find((p) => p.country === 'US')!;
const br = g.players.find((p) => p.country === 'BR')!;
const de = g.players.find((p) => p.country === 'DE')!;

g.round = 4;
g.phase = 'play';
g.event = null;
g.lastEventId = 'boom';
g.pendingDeal = null;
g.proposals = [];
g.events = [];
g.eventSeq = 0;
g.roundReport = null;
g.lastBetrayal = null;
g.winnerIds = [];
g.myId = br.id;
br.isAI = false;
br.name = '나';
br.advisor = false;
for (const p of g.players) p.advisor = false;

// 발전 단계·분기 배지
kr.dev = 3;
us.dev = 4;
br.dev = 4;
de.dev = 5;
kr.branchChoice = 'influence';
us.branchChoice = 'growth';
br.branchChoice = 'growth';
de.branchChoice = 'growth';

// 동맹: 나(BR)–US(money 특화 → 내 카드에 💰+3), AI끼리 KR–DE(미니 국기 줄)
for (const p of g.players) {
  p.allyIds = [];
  p.allySince = {};
  p.alliedEver = [];
  p.alliancePaidPairs = [];
  p.firstAllianceDone = true;
}
br.allyIds = [us.id];
us.allyIds = [br.id];
br.allySince = { [us.id]: 2 };
us.allySince = { [br.id]: 2 };
br.alliedEver = [us.id];
us.alliedEver = [br.id];
br.alliancePaidPairs = [us.id];
us.alliancePaidPairs = [br.id];
kr.allyIds = [de.id];
de.allyIds = [kr.id];
kr.allySince = { [de.id]: 2 };
de.allySince = { [kr.id]: 2 };
kr.alliedEver = [de.id];
de.alliedEver = [kr.id];
kr.alliancePaidPairs = [de.id];
de.alliancePaidPairs = [kr.id];

// 별: DE 14(1위) · BR·US·KR 12 동점 → 경제력으로 BR(2) > US(3) > KR(4). 옛 id 사전순(KR>US>BR)과 다르다
de.stars = 14;
br.stars = 12;
us.stars = 12;
kr.stars = 12;
de.starBreak = { ...de.starBreak, dev: 5 };
br.starBreak = { ...br.starBreak, dev: 3 };
us.starBreak = { ...us.starBreak, dev: 3 };
kr.starBreak = { ...kr.starBreak, dev: 2 };

// 자원(경제력 환산 = money + food*2 + energy*3 + tech*3) — BR 51 > US 32 > KR 28
de.res = { money: 16, food: 6, energy: 3, tech: 6 };
br.res = { money: 12, food: 6, energy: 4, tech: 5 };
us.res = { money: 9, food: 4, energy: 2, tech: 3 };
kr.res = { money: 5, food: 4, energy: 1, tech: 4 };

// 이번 라운드 황금 항로: 내가 낀 쌍(BR↔US)
g.goldenRoute = [br.id, us.id];

// 내 차례(1번째 행동)로 고정 — canAct 참
g.turnOrder = [br.id, kr.id, us.id, de.id, br.id, kr.id, us.id, de.id];
g.turnIndex = 0;
g.activeId = br.id;
g.startSeat = 0;
g.turnSerial = 22;
g.contract = contractForRound(g.seed, 6);
g.starHistory = [];
g.history = [];
g.news = [];
g.log = [];
g.leaderId = de.id;

const write = (name: string, state: GameState) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(state));
  console.log('state', name, `R${state.round}`, state.players.map((p) => `${p.country}:${p.stars}`).join(' '));
};

write('state-golden-me', g);

// AI끼리 황금 항로(KR↔DE) — 지도에는 금빛 점선만, 배지는 없어야 한다
const h = JSON.parse(JSON.stringify(g)) as GameState;
const hKr = h.players.find((p) => p.country === 'KR')!;
const hDe = h.players.find((p) => p.country === 'DE')!;
h.goldenRoute = [hKr.id, hDe.id];
write('state-golden-ai', h);

console.log('done');
