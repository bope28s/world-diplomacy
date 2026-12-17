/**
 * v10.1 검증용 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · state-r1.json  — R1 평상시(상단 배너 빈 슬롯, 6버튼 도크)
 *  · state-r3.json  — R3 입찰 열림(특별 계약 배너 강조 · 클릭 → 입찰 창)
 *  · state-r5.json  — R5 세계 정세(📈 세계 호황 1줄 요약 배너 · 클릭 → 상세)
 *  · state-r2-short.json — R2 유지비 부족(평상시 자리에 작은 경고 배너)
 *  · state-mid.json — 중반: Lv.4/Lv.3 분기 · 동맹 · 교역 · 황금 항로(배지 겹침 확인)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createGame, relKey, stepAITurn } from '../src/engine/game';
import { EVENT_POOL } from '../src/data/events';
import { TIP_DEFS, TIP_ORDER } from '../src/lib/tips';

const OUT = path.resolve('screens/v101-states');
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
  g.turnOrder = [me.id, ...g.players.filter((p) => p.id !== me.id).map((p) => p.id)].flatMap((id) => [id]);
  g.turnOrder = [...g.turnOrder, ...g.turnOrder];
  g.turnIndex = -1;
  g.activeId = me.id;
  g.events = [];
  return me;
}

/* ── R1 평상시 ── */
{
  const g = setup();
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 2;
  me.stars = 3;
  me.res = { money: 14, food: 4, energy: 3, tech: 3 };
  g.round = 1;
  g.event = null;
  g.contract = { ...g.contract, round: 3, submitted: [], bids: {}, resolved: false };
  g.news = [
    { id: 'n1', round: 1, icon: '🌈', text: '세계 정세 · 한국 · 독일 · 중국 · 사우디아라비아 4개국', tone: 'plain', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r1.json'), JSON.stringify(g));
}

/* ── R3 입찰 열림 ── */
{
  const g = advanceTo(setup(), 3);
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.res.money = 12;
  g.event = null;
  // 내 입찰기록을 비워 '입찰하기' 상태로
  g.contract.submitted = g.contract.submitted.filter((id) => id !== me.id);
  delete g.contract.bids[me.id];
  g.contract.resolved = false;
  g.contract.round = 3;
  g.news = [
    { id: 'n1', round: 3, icon: '🏆', text: `R3 ${g.contract.title} 입찰 · 최소 ${g.contract.minBid}개`, tone: 'plain', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r3.json'), JSON.stringify(g));
}

/* ── R5 세계 정세(호황) ── */
{
  const g = advanceTo(setup(), 5);
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  const boom = EVENT_POOL.find((e) => e.id === 'boom')!;
  g.event = boom;
  g.news = [
    { id: 'n1', round: 5, icon: boom.icon, text: `R5 ${boom.title} — ${boom.detail}`, tone: 'good', priority: 1 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r5.json'), JSON.stringify(g));
}

/* ── R2 유지비 부족 경고 ── */
{
  const g = advanceTo(setup(), 2);
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  g.event = null;
  g.round = 4; // 이벤트도 입찰도 없는 라운드에서 유지비 부족
  me.res = { money: 2, food: 0, energy: 0, tech: 3 };
  g.news = [{ id: 'n1', round: 4, icon: '📡', text: 'R4 시작', tone: 'plain', priority: 0 }];
  fs.writeFileSync(path.join(OUT, 'state-r2-short.json'), JSON.stringify(g));
}

/* ── 중반 — 분기·동맹·교역·황금 항로 ── */
{
  let g = advanceTo(setup(), 5);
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
    { id: 'n2', round: 5, icon: '📜', text: '다음 계약 R6 · 반도체 동맹', tone: 'plain' },
  ];
  fs.writeFileSync(path.join(OUT, 'state-mid.json'), JSON.stringify(g));
}

fs.writeFileSync(path.join(OUT, 'tips.json'), JSON.stringify(Object.fromEntries(TIP_ORDER.map((k) => [k, TIP_DEFS[k].text]))));
console.log('saved v10.1 states →', OUT);
