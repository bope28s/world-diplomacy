/**
 * v10.0 검증용 중반 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · KR(나) Lv.4 경제 성장형 · DE Lv.3 국제 영향력형 · CN Lv.2(배신) · SA Lv.2
 *  · 동맹 KR↔DE, 이번 라운드 교역 KR↔SA, 황금 항로 SA↔KR
 */
import fs from 'node:fs';
import path from 'node:path';
import { createGame, relKey, startRound, stepAITurn } from '../src/engine/game';

const OUT = path.resolve('screens/v100-states');
fs.mkdirSync(OUT, { recursive: true });

let g = createGame({
  simulation: true,
  countries: ['KR', 'DE', 'CN', 'SA'],
  strategies: ['economy', 'grow', 'rival', 'diplomacy'],
  seed: 20261217,
});
let guard = 0;
while (g.round < 5 && g.phase === 'play' && guard < 400) {
  g = stepAITurn(g);
  guard += 1;
}
const me = g.players.find((p) => p.country === 'KR')!;
const de = g.players.find((p) => p.country === 'DE')!;
const cn = g.players.find((p) => p.country === 'CN')!;
const sa = g.players.find((p) => p.country === 'SA')!;

me.isAI = false;
me.name = '나';
me.advisor = true;
me.goal = 'balanceDev';
me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
me.dev = 4;
me.branchChoice = 'growth';
me.stars = 7;
me.starBreak.dev = 4;
me.starBreak.trade = 2;
me.starBreak.alliance = 1;
me.res = { money: 8, food: 4, energy: 3, tech: 5 };
me.partners = [de.id, sa.id];
me.allyIds = [de.id];
me.allySince = { [de.id]: 2 };
me.tradedThisRound = [sa.id];
me.tradeCounts = { [de.id]: 1, [sa.id]: 1 };
me.tradePartners = [de.id, sa.id];

de.dev = 3;
de.branchChoice = 'influence';
de.stars = 6;
de.starBreak.dev = 2;
de.starBreak.alliance = 1;
de.allyIds = [me.id];
de.allySince = { [me.id]: 2 };
de.res = { money: 6, food: 5, energy: 2, tech: 4 };

cn.dev = 2;
cn.branchChoice = undefined;
cn.stars = 5;
cn.res = { money: 4, food: 3, energy: 2, tech: 2 };

sa.dev = 2;
sa.branchChoice = undefined;
sa.stars = 4;
sa.tradedThisRound = [me.id];
sa.tradeCounts = { [me.id]: 1 };
sa.tradePartners = [me.id];
sa.res = { money: 5, food: 4, energy: 4, tech: 1 };

// 배신 관계 — CN이 KR을 배신한 상태(지도에 빨간 점선 + 배신 R7까지)
const rel = g.relations[relKey(me.id, cn.id)];
rel.score = -3;
rel.noAllyUntil = g.round + 2;
g.goldenRoute = [sa.id, me.id];
g.event = null;
g.proposals = [];
g.pendingDeal = null;
g.phase = 'play';
g.myId = me.id;
g.turnOrder = [me.id, de.id, cn.id, sa.id, me.id, de.id, cn.id, sa.id];
g.turnIndex = 0;
g.activeId = me.id;
g.turnSerial = 500;
g.events = [];
g.news = [
  { id: 'n1', round: 5, icon: '✨', text: '황금 항로 🇸🇦사우디 ↔ 🇰🇷한국 · 제안 성사 시 💰+1', tone: 'good', priority: 1 },
  { id: 'n2', round: 5, icon: '📜', text: '다음 계약 R6 · 반도체 동맹', tone: 'plain' },
];

fs.writeFileSync(path.join(OUT, 'state-mid.json'), JSON.stringify(g));
fs.writeFileSync(path.join(OUT, 'state-mid.meta.json'), JSON.stringify({ myId: me.id, ids: { me: me.id, de: de.id, cn: cn.id, sa: sa.id }, round: g.round }, null, 2));
console.log('saved', path.join(OUT, 'state-mid.json'), 'round', g.round, 'golden', g.goldenRoute);
