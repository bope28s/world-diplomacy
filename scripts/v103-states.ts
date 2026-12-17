/**
 * v10.3 시안·검증용 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · state-allies.json    — R5 동맹국(DE) 있음 · 비동맹(CN 적대·재동맹 금지, SA 황금 항로)
 *                           → 팝업 [배신]/[동맹]/[원조 비활성], 지도→무역·동맹·배신·원조 1:1
 *  · state-dock-poor.json — R6 발전 자원 부족(자금 2·에너지 2·기술 1) · 동맹 0/2
 *                           → 도크 발전 버튼 어두운 비활성 + [자원 부족], 외교 부제 [동맹 0/2]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createGame, relKey, stepAITurn } from '../src/engine/game';

const OUT = path.resolve('screens/v103-states');
fs.mkdirSync(OUT, { recursive: true });

const setup = () =>
  createGame({
    simulation: true,
    countries: ['KR', 'DE', 'CN', 'SA'],
    strategies: ['economy', 'grow', 'rival', 'diplomacy'],
    seed: 20261217,
  });

function advanceTo(g: ReturnType<typeof setup>, round: number) {
  let s = g;
  let guard = 0;
  while (s.round < round && s.phase === 'play' && guard < 600) {
    s = stepAITurn(s);
    guard += 1;
  }
  return s;
}

/** 공통 — 내 자리(KR)를 사람으로 돌리고 내 차례·대기 없는 상태로 맞춘다 */
function seatMe(g: ReturnType<typeof setup>) {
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
  g.news = [];
  return me;
}

/* ── R5 동맹국(독일) 있음 — 지도 팝업·1:1 전용 시안 ── */
{
  const g = advanceTo(setup(), 5);
  const me = g.players.find((p) => p.country === 'KR')!;
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  seatMe(g);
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
  me.retaliationChoices = [];

  for (const p of g.players) {
    if (p.id !== me.id && p.id !== de.id) {
      p.allyIds = [];
      p.allySince = {};
      p.retaliationChoices = [];
    }
  }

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

  const rel = g.relations[relKey(me.id, cn.id)];
  rel.score = -3;
  rel.noAllyUntil = g.round + 2;
  g.relations[relKey(me.id, de.id)].score = 3;
  g.goldenRoute = [sa.id, me.id];
  g.event = null;
  g.proposals = [];
  g.pendingDeal = null;
  g.phase = 'play';
  g.myId = me.id;
  g.events = [];
  g.turnSerial = 500;
  g.news = [
    { id: 'n1', round: 5, icon: '✨', text: '황금 항로 🇸🇦사우디 ↔ 🇰🇷한국 · 제안 성사 시 💰+1', tone: 'good', priority: 1 },
    { id: 'n2', round: 5, icon: '🌾', text: 'R5 대풍년 — 모든 나라 🌾 생산 +3 · 🌾 매도 −1', tone: 'good', priority: 0 },
    { id: 'n3', round: 5, icon: '📜', text: '다음 계약 R6 · 한국 ↔ 독일 교역 성사 · 신규 교역 ⭐+2', tone: 'plain', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-allies.json'), JSON.stringify(g));
}

/* ── R6 발전 자원 부족 — 도크 발전 비활성 + 동맹 0/2 ── */
{
  const g = advanceTo(setup(), 6);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 3; // 다음 발전 비용 자금 8 · 에너지 3 · 기술 3
  me.branchChoice = 'growth';
  me.stars = 5;
  me.res = { money: 6, food: 6, energy: 1, tech: 2 }; // 자금 2 · 에너지 2 · 기술 1 부족
  me.allyIds = [];
  me.allySince = {};
  me.partners = [de.id];
  me.pendingBonus = { money: 0, food: 0, energy: 0, tech: 0 };
  me.retaliationChoices = [];

  de.dev = 3;
  de.stars = 7;
  de.res = { money: 7, food: 5, energy: 3, tech: 4 };
  cn.dev = 4;
  cn.stars = 8;
  cn.res = { money: 9, food: 5, energy: 4, tech: 5 };
  sa.dev = 2;
  sa.stars = 4;
  sa.res = { money: 4, food: 4, energy: 5, tech: 2 };

  for (const p of g.players) {
    if (p.id !== me.id) {
      p.allyIds = [];
      p.allySince = {};
      p.retaliationChoices = [];
    }
  }

  g.event = null;
  g.proposals = [];
  g.pendingDeal = null;
  g.phase = 'play';
  g.myId = me.id;
  g.events = [];
  g.goldenRoute = [];
  g.contract = { ...g.contract, round: 9, submitted: [], bids: {}, resolved: false };
  g.news = [
    { id: 'n1', round: 6, icon: '🤝', text: 'R6 동맹 없음 — 외교에서 동맹을 맺으면 매 라운드 특화 자원을 받습니다', tone: 'plain', priority: 0 },
    { id: 'n2', round: 6, icon: '⚡', text: 'R6 에너지 유지비 상승 — 이번 라운드 ⚡1 필요', tone: 'warn', priority: 1 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-dock-poor.json'), JSON.stringify(g));
}

/* ── 한국 Lv.2 동네 — 지도에서 kr-2를 바로 보고, 발전 시트 Lv.2→3 ── */
{
  const g = advanceTo(setup(), 4);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 2;
  me.res = { money: 9, food: 5, energy: 3, tech: 3 };
  me.stars = 3;
  me.allyIds = [];
  me.allySince = {};
  me.retaliationChoices = [];
  me.pendingBonus = { money: 0, food: 0, energy: 0, tech: 0 };
  de.dev = 1;
  de.stars = 2;
  cn.dev = 3;
  cn.stars = 5;
  sa.dev = 5;
  sa.stars = 9;
  for (const p of g.players) {
    p.allyIds = [];
    p.allySince = {};
    p.retaliationChoices = [];
  }
  g.event = null;
  g.proposals = [];
  g.pendingDeal = null;
  g.phase = 'play';
  g.myId = me.id;
  g.events = [];
  g.goldenRoute = [];
  g.round = 4;
  g.contract = { ...g.contract, round: 6, submitted: [], bids: {}, resolved: false };
  g.news = [{ id: 'n1', round: 4, icon: '🏭', text: '건물 성장 — 한국 Lv.2 · 중국 Lv.3 · 사우디 Lv.5 · 독일 Lv.1', tone: 'plain', priority: 0 }];
  fs.writeFileSync(path.join(OUT, 'state-kr-lv2.json'), JSON.stringify(g));
}

/* ── Lv.4 → Lv.5 비교 — 기존 v10.2 state-levels를 그대로 복사 ── */
{
  const srcPath = path.resolve('screens/v102-states/state-levels.json');
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(OUT, 'state-levels.json'));
  }
}

/* ── R8 유지비 부족 — 자원 칸 오른쪽 위 빨간 [부족] 배지(2칸) + 노란 [주의] 배지(2칸) ── */
{
  const g = advanceTo(setup(), 8);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 3;
  me.branchChoice = 'growth';
  me.stars = 5;
  // R8 유지비 자금3·식량3·에너지1·기술1 → 자금·식량은 부족(빨강), 에너지·기술은 1개 남아 주의
  me.res = { money: 2, food: 2, energy: 2, tech: 1 };
  me.pendingBonus = { money: 0, food: 0, energy: 0, tech: 0 };
  me.allyIds = [];
  me.allySince = {};
  me.partners = [de.id];
  me.retaliationChoices = [];

  de.dev = 4;
  de.stars = 7;
  de.res = { money: 7, food: 6, energy: 4, tech: 5 };
  cn.dev = 4;
  cn.stars = 8;
  cn.res = { money: 9, food: 5, energy: 5, tech: 6 };
  sa.dev = 3;
  sa.stars = 6;
  sa.res = { money: 4, food: 5, energy: 6, tech: 2 };

  for (const p of g.players) {
    if (p.id !== me.id) {
      p.allyIds = [];
      p.allySince = {};
      p.retaliationChoices = [];
    }
  }

  g.round = 8;
  g.event = null;
  g.proposals = [];
  g.pendingDeal = null;
  g.phase = 'play';
  g.myId = me.id;
  g.events = [];
  g.goldenRoute = [];
  g.contract = { ...g.contract, round: 9, submitted: [], bids: {}, resolved: false };
  g.news = [
    { id: 'n1', round: 8, icon: '💰', text: 'R8 유지비 상승 — 자금 3 · 식량 3 · 에너지 1 · 기술 1', tone: 'warn', priority: 1 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-res-shortage.json'), JSON.stringify(g));
}

console.log(`v10.3 상태 생성 완료 → ${OUT}`);
