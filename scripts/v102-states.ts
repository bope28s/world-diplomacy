/**
 * v10.2 검증용 상태 만들기 — 화면 확인용(게임 규칙과 별개로 상태만 조립).
 *  · state-r1.json         — R1 첫 진입(세계 정세 브리핑이 가장 먼저 떠야 한다)
 *  · state-r1-deal.json    — R1 + AI가 건 협상(pendingDeal)이 이미 있는 상태 — 브리핑이 먼저, [확인] 뒤 협상 창
 *  · state-deal-counter.json — R4 AI 역제안(코멘트에 ⚡ 토큰) — 심플 무역/역제안 모달
 *  · state-allies.json     — R5 동맹국(DE) 있음 — 팝업 [배신] 버튼 · 외교 확인 패널
 *  · state-levels.json     — KR(나) Lv.4 · DE Lv.1 · CN Lv.2 · SA Lv.3 — Lv.1~4 지도 + 발전 시트에서 Lv.4→5
 *  · state-r5.json         — R5 세계 호황(💰 토큰이 든 세계 정세) — 자원 아이콘 통일 확인
 *  · state-bid-ai.json     — R3 첨단 AI 프로젝트 입찰 열림(🔬→기술 톱니) — 입찰 창 아이콘
 */
import fs from 'node:fs';
import path from 'node:path';
import { createGame, relKey, stepAITurn } from '../src/engine/game';
import { EVENT_POOL } from '../src/data/events';
import { CONTRACT_POOL } from '../src/data/contracts';
import { RULES } from '../src/data/rules';
import { TIP_DEFS, TIP_ORDER } from '../src/lib/tips';

const OUT = path.resolve('screens/v102-states');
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
  g.turnIndex = 0;
  g.activeId = me.id;
  g.events = [];
  g.news = [];
  return me;
}

/* ── R1 첫 진입 (브리핑) ── */
{
  const g = setup();
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 1;
  me.stars = 0;
  me.res = { money: 8, food: 4, energy: 3, tech: 3 };
  g.round = 1;
  g.event = null;
  g.contract = { ...g.contract, round: 3, submitted: [], bids: {}, resolved: false };
  g.news = [
    { id: 'n1', round: 1, icon: '🌈', text: '세계 정세 · 한국 · 독일 · 중국 · 사우디아라비아 4개국', tone: 'plain', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r1.json'), JSON.stringify(g));
}

/* ── R1 + AI 협상이 이미 걸려 있는 상태 (브리핑 [확인] 뒤에 협상 창이 떠야 한다) ── */
{
  const g = setup();
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 1;
  me.stars = 0;
  me.res = { money: 8, food: 4, energy: 3, tech: 3 };
  g.round = 1;
  g.event = null;
  g.contract = { ...g.contract, round: 3, submitted: [], bids: {}, resolved: false };
  g.pendingDeal = {
    fromId: de.id,
    toId: me.id,
    kind: 'trade',
    give: { food: 2, energy: 1 },
    want: { money: 3, tech: 1 },
    chain: 0,
    note: '',
    counterLeft: 1,
  };
  g.news = [
    { id: 'n1', round: 1, icon: '🌈', text: '세계 정세 · 한국 · 독일 · 중국 · 사우디아라비아 4개국', tone: 'plain', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r1-deal.json'), JSON.stringify(g));
}

/* ── R4 AI 역제안 (코멘트 1줄 + 자원 토큰) ── */
{
  const g = advanceTo(setup(), 4);
  const me = seatMe(g);
  const cn = g.players.find((p) => p.country === 'CN')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 3;
  me.res = { money: 9, food: 4, energy: 3, tech: 4 };
  g.event = null;
  g.contract = { ...g.contract, round: 6, submitted: [], bids: {}, resolved: false };
  g.pendingDeal = {
    fromId: cn.id,
    toId: me.id,
    kind: 'trade',
    give: { food: 1, tech: 1 },
    want: { energy: 2 },
    chain: 1,
    note: '⚡ 1개 더 얹어 주시면 수락하겠습니다.',
    counterLeft: 0,
  };
  g.news = [
    { id: 'n1', round: 4, icon: '↩️', text: '중국, 한국 제안에 역제안 — ⚡ 1개 더 얹어 주시면 수락하겠습니다.', tone: 'warn', priority: 2 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-deal-counter.json'), JSON.stringify(g));
}

/* ── R5 동맹국 있음 — 팝업 [배신] · 외교 확인 패널 ── */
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
  me.retaliationChoices = [];

  // 시뮬레이션 중 생긴 다른 동맹·보복 기록을 지우고 '나 ↔ 독일' 동맹만 남긴다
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
  const relDe = g.relations[relKey(me.id, de.id)];
  relDe.score = 3;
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

/* ── Lv.1~4·5 건물 — KR(나) Lv.4 · DE Lv.1 · CN Lv.2 · SA Lv.3 ── */
{
  const g = advanceTo(setup(), 5);
  const me = seatMe(g);
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.dev = 4;
  me.branchChoice = 'growth';
  me.stars = 7;
  me.res = { money: 12, food: 5, energy: 5, tech: 6 };
  de.dev = 1;
  de.stars = 2;
  de.allyIds = [];
  de.allySince = {};
  cn.dev = 2;
  cn.stars = 4;
  sa.dev = 3;
  sa.stars = 5;
  for (const p of g.players) {
    p.pendingBonus = { money: 0, food: 0, energy: 0, tech: 0 };
  }
  for (const p of g.players) {
    p.allyIds = [];
    p.allySince = {};
    p.retaliationChoices = [];
    p.partners = [];
    p.tradePartners = [];
    p.tradeCounts = {};
  }
  g.event = null;
  g.pendingDeal = null;
  g.proposals = [];
  g.events = [];
  g.round = 5;
  g.contract = { ...g.contract, round: 6, submitted: [], bids: {}, resolved: false };
  g.news = [{ id: 'n1', round: 5, icon: '🏭', text: '건물 성장 — 한국 Lv.4 · 사우디 Lv.3 · 중국 Lv.2 · 독일 Lv.1', tone: 'plain', priority: 0 }];
  fs.writeFileSync(path.join(OUT, 'state-levels.json'), JSON.stringify(g));
}

/* ── R5 세계 호황 — 💰 토큰이 든 세계 정세·속보 ── */
{
  const g = advanceTo(setup(), 5);
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  const boom = EVENT_POOL.find((e) => e.id === 'boom')!;
  g.event = boom;
  g.news = [
    { id: 'n1', round: 5, icon: boom.icon, text: `R5 ${boom.title} — ${boom.detail}`, tone: 'good', priority: 1 },
    { id: 'n2', round: 5, icon: '⚡', text: 'R5 에너지 혁명 — 모든 나라 ⚡ 생산 +2 · ⚡ 매도 +1', tone: 'good', priority: 0 },
  ];
  fs.writeFileSync(path.join(OUT, 'state-r5.json'), JSON.stringify(g));
}

/* ── R3 첨단 AI 프로젝트 입찰 열림 (🔬 → 기술 톱니) ── */
{
  const g = advanceTo(setup(), 3);
  const me = seatMe(g);
  me.goal = 'balanceDev';
  me.goals = ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'];
  me.res = { money: 12, food: 4, energy: 4, tech: 6 };
  const def = CONTRACT_POOL.find((c) => c.id === 'ai-project')!;
  g.contract = {
    id: def.id,
    round: 3,
    title: def.title,
    icon: def.icon,
    resource: def.resource,
    minBid: RULES.contract.minBid[def.resource],
    reward: RULES.contract.reward,
    detail: def.detail,
    bids: {},
    submitted: [],
    resolved: false,
  };
  g.event = null;
  g.news = [{ id: 'n1', round: 3, icon: '🏆', text: `R3 ${def.title} 입찰 · 최소 ${g.contract.minBid}개`, tone: 'plain', priority: 0 }];
  fs.writeFileSync(path.join(OUT, 'state-bid-ai.json'), JSON.stringify(g));
}

fs.writeFileSync(path.join(OUT, 'tips.json'), JSON.stringify(Object.fromEntries(TIP_ORDER.map((k) => [k, TIP_DEFS[k].text]))));
console.log('saved v10.2 states →', OUT);
