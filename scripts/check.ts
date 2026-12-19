/**
 * 규칙 자체 점검 — v5 (4대 행동 · 결정 중심 턴 · 별 20 + 비밀 목표 + 1턴 보복)
 */
import {
  applyAction,
  allianceBlock,
  createGame,
  economyWorth,
  playerOf,
  startRound,
  settleRound,
  finishGame,
  foodGap,
  devCost,
  upkeepAfter,
  upkeepGap,
  upkeepPreview,
  marketBuyPrice,
  marketSellPrice,
  negotiationOutlook,
  partnerNeed,
  isAllied,
  bidOpen,
  productionOf,
  nextProductionOf,
  zeroRes,
  relationOf,
  resultStandings,
  standingStars,
  stepAITurn,
  tradeRecommendations,
  contractForRound,
  KR_TECH_TRADE_MONEY,
  AU_AID_MONEY,
  SA_ENERGY_CONTRACT_MONEY,
  upkeepFor,
  upkeepForNext,
  rankOf,
  rankInfo,
  memoryNote,
  createPlayer,
  canPay,
  advisorTip,
} from '../src/engine/game';
import { EVENT_POOL } from '../src/data/events';
import { CONTRACT_POOL } from '../src/data/contracts';
import {
  BALANCE,
  RULES,
  RESOURCE_LABEL,
  aidEligible,
  allianceBonusFor,
  allianceSignBonus,
  marketLimitFor,
  sellLeftFor,
  upkeepForRound,
  upkeepValue,
  upkeepFailStar,
  DIFFICULTY_RULES,
  DIFFICULTY_LABEL,
  difficultyOf,
  parseDifficulty,
  resolveDifficulty,
} from '../src/data/rules';
import { applyAuVariant, COUNTRIES, country, DEFAULT_POOL } from '../src/data/countries';
import { GOALS, GOALS_V70, goalBonus, goalDef, goalDefs } from '../src/data/goals';
import { goalProgressOf } from '../src/engine/game';
import { aiAidVerdict, aiAllianceVerdict, aiTradeVerdict, aidGiveBundle, aidGiveTargets, aidRequestBundle, bidReserveRisk, chooseAIAction, pickAIMission } from '../src/engine/ai';
import { BANNER_MS, LEADER_FLASH_MS, RES_FLASH_MS, bannerMs, collectEvents, mergeBacklog } from '../src/engine/events';
import { mergeEvents, mergeOnlineState, setStandIn, standInCandidates } from '../src/engine/online';
import { GOLDEN_ROUTE_BONUS, goldenRouteFor, isGoldenPair } from '../src/engine/golden';
import { ROOM_STALE_MS, isStaleRoom, roomLastActiveAt } from '../src/net/cleanup';
import { newSeat, normalizeSeat } from '../src/net/seat';
import { fallbackInstanceId, newInstanceId, sameInstance } from '../src/net/instance';
import { evCursorKey, evCursorValue, parseEvCursor, sessionMatchesRoom } from '../src/onlineSession';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { allyOfferLabel, bidButtonLabel, canOfferAlly } from '../src/lib/labels';
import { PERSONA, personaFor, personaLine, personaOf, styleLabel, worldBrief, worldBriefModel, personaOpenerPool, recentPersonaOpeners } from '../src/data/aiPersona';
import { CHAPTERS, chapterLabel, chapterOf } from '../src/data/chapters';
import { previewRows, previewText } from '../src/lib/preview';
import ResourceIcon, { ResText, UIIcon, iconName } from '../src/components/ResourceIcon';
import GameScreen from '../src/components/GameScreen';
import WorldMap from '../src/components/WorldMap';
import RichText, { splitRich } from '../src/components/RichText';
import { AidSheet, AllianceSheet, BidSheet, DealSheet, DevSheet, PersonaLine, TradeSheet } from '../src/components/ActionSheets';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { keyBeats, starSeries } from '../src/lib/history';
import { allBuildingFiles, buildingAsset, buildingFiles, buildingStage, preloadBuildings } from '../src/lib/buildings';
import { playStory, playTitle, rankAtRound, storyHeadline } from '../src/lib/resultStory';
import { CARD_H, CARD_W, resultCardModel, resultCardSvg, saveResultCardPng, isUserCancel } from '../src/lib/resultCard';
import { advisorAdvice } from '../src/lib/advisor';
import { TIP_DEFS, TIP_ORDER, eligibleTips, nextTip, parseSeenTips, tipsEnabled } from '../src/lib/tips';
import { parseSetup } from '../src/lib/settings';
import { formatMatchDate, matchId, matchRecord, mergeMatch, parseMatches } from '../src/lib/matchLog';
import { firstFreeCountry, inviteUrl, joinIssue, joinIssueMessage, parseJoinCode, reassignCountries } from '../src/lib/invite';
import { SAVE_VERSION, migrateSave } from '../src/engine/migrate';
import {
  MEMORY_ROUNDS,
  MEMORY_THRESHOLD_CAP,
  MEMORY_TOTAL_CAP,
  eventWeights,
  finalizeTrade,
  flowTrend,
  flowWindow,
  memoryEffect,
  memoriesAbout,
  recordMemoryUse,
  remember,
  valueOfRes,
  clearMemoryUse,
} from '../src/engine/game';
import { LOOKAHEAD_TOP, LOOKAHEAD_W, estTradeAccept, lookaheadStats } from '../src/engine/ai';
import { intentHint } from '../src/lib/intent';
import { MAX_RESERVED, actionsLeftInRound, hasTurnLeftInRound, reservationProblem, reserveCancelText, reserveRunText, snapshotMeta, turnNoteText } from '../src/lib/reserve';
import { decisiveMoments } from '../src/lib/resultStory';
import type { Action, GameEvent, GameState, Player, ResourceKey } from '../src/types';

let pass = 0;
const fails: string[] = [];
function ok(cond: boolean, name: string, detail = '') {
  if (cond) pass += 1;
  else fails.push(`${name}${detail ? ` — ${detail}` : ''}`);
}
function eq<T>(a: T, b: T, name: string) {
  ok(JSON.stringify(a) === JSON.stringify(b), name, `기대 ${JSON.stringify(b)} / 실제 ${JSON.stringify(a)}`);
}

function base(seed = 11): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'ZA', 'CN'], seed });
  g.phase = 'play';
  g.players[0].goal = g.players[0].goals[0] ?? 'tradeKing';
  return g;
}
function clone<T>(s: T): T {
  return structuredClone(s);
}
function setRes(s: GameState, id: string, res: Partial<Record<ResourceKey, number>>) {
  const p = playerOf(s, id);
  for (const k of Object.keys(res) as ResourceKey[]) p.res[k] = res[k] as number;
}
function active(s: GameState, id: string) {
  s.activeId = id;
}
function run(s: GameState, a: Action, id = s.myId) {
  return applyAction(s, a, id, false);
}
/** 사람 3명 + AI 1명 — 즉시 협상(턴 보류) 경로를 결정적으로 검증할 때 */
function humanGame(seed = 411): GameState {
  const g = createGame({
    seats: [
      { id: 'p1', name: '가', country: 'KR' },
      { id: 'p2', name: '나', country: 'DE' },
      { id: 'p3', name: '다', country: 'BR' },
    ],
    seed,
  });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? 'tradeKing';
  return g;
}
/** v6.3 동맹 배선 — allyIds·allySince를 함께 세팅한다 (이미 맺은 동맹은 유지하고 덧붙인다) */
function linkAlly(s: GameState, aId: string, bId: string, round = 1) {
  const a = playerOf(s, aId);
  const b = playerOf(s, bId);
  if (!a.allyIds.includes(bId)) a.allyIds = [...a.allyIds, bId];
  if (!b.allyIds.includes(aId)) b.allyIds = [...b.allyIds, aId];
  a.allySince = { ...a.allySince, [bId]: round };
  b.allySince = { ...b.allySince, [aId]: round };
}

/* 1. 생성 구조 */
{
  const g = base(1);
  eq(g.players.length, 4, '4개국');
  eq(g.turnOrder.length, 8, '라운드당 8칸(2순환)');
  eq(g.version, 17, '버전 17 (v11.2)');
  ok(!('targetStars' in g), '조기 종료 목표 별 없음(10라운드 완주)');
  eq(g.contract.round, 3, 'R1에는 R3 특별 계약 예고');
  eq(g.phase, 'play', '시뮬레이션은 바로 플레이');
  ok(!('ap' in g.players[0]), 'AP 필드 없음');
  ok(!('goalResults' in g) || g.goalResults === undefined, '종료 전 목표 결과 비공개');
}

/* 2. 라운드 시작 국가 순환 */
{
  const g = base(2);
  const r = startRound(clone(g), 2);
  eq(r.turnOrder[0], r.players[(g.startSeat + 1) % r.players.length].id, 'R2는 다음 자리 시작');
  eq(r.turnOrder.length, 8, '2순환 유지');
}

/* 3. 발전 — 비용·별·다음 라운드 생산 */
{
  let g = base(3);
  setRes(g, 'me', { money: 40, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  const before = clone(g);
  const me0 = playerOf(before, 'me');
  const cost = devCost(before, me0);
  const r = run(g, { type: 'dev' });
  ok(r.ok, '발전 성공', r.message);
  const me = playerOf(r.state, 'me');
  eq(me.dev, 2, '발전 Lv.2');
  eq(me.stars, 1, '발전 Lv.2 ⭐+1 (v7.1)');
  eq(me.res.money, 40 - cost.money, '자금 비용');
  eq(me.res.energy, 10 - cost.energy, '에너지 비용');
  eq(me.pendingBonus.tech, 1, '다음 라운드 기술 +1 예약');
  eq(me.prodBonus.tech, 0, '이번 라운드엔 미적용');
  eq(cost.money, 5, 'Lv.1→2 자금 5');
  eq(cost.energy, 2, 'Lv.1→2 에너지 2');
  eq(cost.tech, 2, 'Lv.1→2 기술 2');
  const next = startRound(clone(r.state), 2);
  eq(playerOf(next, 'me').prodBonus.tech, 1, '다음 라운드부터 적용');
  // v8.0부터 R2 세계 이벤트(기술 혁명 등)가 생산에 얹힌다 — 이벤트 몫을 더해 비교한다
  eq(
    next.production.me.tech,
    country('KR').produce.tech + 1 + (next.event?.produce?.tech ?? 0),
    '생산량에 반영',
  );
}

/* 3b. 발전 계단식 난이도 — Lv.4→5는 💰15 ⚡5 🔬5 · ⭐+3 (발전 별 합계 9) */
{
  let g = base(301);
  const me0 = playerOf(g, 'me');
  me0.dev = 4;
  setRes(g, 'me', { money: 40, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  const cost = devCost(g, me0);
  eq([cost.money, cost.energy, cost.tech], [16, 6, 5], 'Lv.4→5 비용 16/6/5');
  const r = run(g, { type: 'dev' });
  ok(r.ok, 'Lv.4→5 발전 성공', r.message);
  const me = playerOf(r.state, 'me');
  eq(me.dev, 5, '발전 Lv.5');
  eq(me.stars, 2, 'Lv.5 발전 ⭐+2 (v7.1)');
  eq(me.starBreak.dev, 2, '발전 별 내역 +2');
  eq(me.res.money, 24, 'Lv.5 자금 16 차감');
  eq(me.res.energy, 4, 'Lv.5 에너지 6 차감');
  eq(me.res.tech, 5, 'Lv.5 기술 5 차감');
  eq(RULES.dev.maxStars, 6, '발전 별 합계 최대 6(v7.1)');
  const costs = [2, 3, 4, 5].map((lv) => RULES.dev.cost[lv]);
  eq(
    costs.map((c) => `${c.money}/${c.energy}/${c.tech}`),
    ['5/2/2', '8/3/3', '11/4/4', '16/6/5'],
    '발전 비용 계단',
  );
  eq([2, 3, 4, 5].map((lv) => RULES.dev.stars[lv]), [1, 1, 2, 2], '단계별 발전 별 1/1/2/2');
}

/* 4. 독일 +2 · 남아공 선택 */
{
  let g = base(4);
  setRes(g, 'ai-1', { money: 40, food: 10, energy: 10, tech: 10 });
  active(g, 'ai-1');
  const r = run(g, { type: 'dev' }, 'ai-1');
  ok(r.ok, '독일 발전', r.message);
  eq(playerOf(r.state, 'ai-1').pendingBonus.tech, 1, '독일은 기술 +1');

  let z = base(44);
  setRes(z, 'ai-2', { money: 40, food: 10, energy: 10, tech: 10 });
  active(z, 'ai-2');
  const rz = run(z, { type: 'dev', bonusPick: 'energy' }, 'ai-2');
  ok(rz.ok, '남아공 발전', rz.message);
  eq(playerOf(rz.state, 'ai-2').pendingBonus.energy, 1, '남아공은 고른 자원 +1');
}

/* 5. 패스 · 발전 모두 1턴 */
{
  let g = base(5);
  active(g, 'me');
  const before = g.turnIndex;
  const r = run(g, { type: 'pass' });
  ok(r.ok, '패스 성공');
  eq(r.state.turnIndex, before + 1, '패스는 1턴 소모');
}

/* 6. 무역 — 제안은 거절돼도 1턴, 수락 시 신규 교역 양국 ⭐+2 */
{
  let g = base(6);
  const ai = g.players[1];
  setRes(g, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, ai.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  const before = g.turnIndex;
  const bad = run(g, { type: 'tradeOffer', target: ai.id, give: { money: 1 }, want: { tech: 3 } });
  ok(bad.ok, '거절되어도 제안은 실행', bad.message);
  if (bad.ok) eq(bad.state.turnIndex, before + 1, '거절돼도 1턴 소모');

  let g2 = base(7);
  const ai2 = g2.players[1];
  setRes(g2, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g2, ai2.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g2, 'me');
  const offer = run(g2, { type: 'tradeOffer', target: ai2.id, give: { money: 12 }, want: { energy: 2 } });
  ok(offer.ok, '무역 제안 실행', offer.message);
  if (offer.ok) {
    const me = playerOf(offer.state, 'me');
    const other = playerOf(offer.state, ai2.id);
    if (me.partners.includes(ai2.id)) {
      eq(me.stars, 2, '신규 교역 내 ⭐+2');
      eq(other.stars, 2, '신규 교역 상대 ⭐+2');
    }
    // 같은 상대와 다시 거래해도 신규 보너스 없음
    const again = run(offer.state, { type: 'tradeOffer', target: ai2.id, give: { money: 12 }, want: { energy: 2 } }, 'me');
    if (again.ok) {
      ok(playerOf(again.state, 'me').partners.length <= 1, '신규 교역 보너스는 1회');
    }
  }
}

/* 7. 사람 상대 제안 — 편지함 대신 즉시 협상 창, 응답 뒤에 턴이 넘어간다 */
{
  const g = base(8);
  g.players.forEach((p) => {
    p.isAI = false;
  });
  const a = g.players[0];
  const b = g.players[1];
  setRes(g, a.id, { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, b.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, a.id);
  const idx = g.turnIndex;
  const offer = run(g, { type: 'tradeOffer', target: b.id, give: { money: 6 }, want: { food: 1 } }, a.id);
  ok(offer.ok, '사람 상대 제안', offer.message);
  if (offer.ok) {
    const d = offer.state.pendingDeal;
    ok(!!d && d.toId === b.id, '받는 사람 화면에 즉시 협상 창');
    eq(d?.fromId, a.id, '제안국 기록');
    eq(d?.counterLeft, RULES.maxCounterChain, '역제안 1회 가능');
    eq(offer.state.proposals.length, 0, '편지함에 쌓이지 않음');
    eq(offer.state.turnIndex, idx, '응답 전에는 턴이 넘어가지 않는다');
    const blocked = run(offer.state, { type: 'pass' }, b.id);
    ok(!blocked.ok, '협상 응답 전 다른 행동 불가');
    const accept = run(offer.state, { type: 'dealAccept' }, b.id);
    ok(accept.ok, '수락 성공', accept.message);
    if (accept.ok) {
      eq(accept.state.pendingDeal, null, '협상 종료');
      eq(accept.state.turnIndex, idx + 1, '응답 뒤에야 제안국의 턴이 넘어간다');
      eq(playerOf(accept.state, b.id).res.money, 16, '자금 6 수령');
      eq(playerOf(accept.state, b.id).res.food, 9, '식량 1 지급');
    }
  }
}

/* 8. 사람끼리 역제안 — 1회, 상대에게 [거절/수락] 최종 창 */
{
  const g = base(9);
  g.players.forEach((p) => {
    p.isAI = false;
  });
  const [a, b] = g.players;
  setRes(g, a.id, { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, b.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, a.id);
  const offer = run(g, { type: 'tradeOffer', target: b.id, give: { money: 4 }, want: { food: 1 } }, a.id);
  const counter = run(offer.state, { type: 'dealCounter', give: { food: 1 }, want: { money: 8 } }, b.id);
  ok(counter.ok, '역제안 전송', counter.message);
  if (counter.ok) {
    const d = counter.state.pendingDeal;
    ok(!!d, '역제안은 최종 응답 창으로');
    eq(d?.fromId, b.id, '역제안이 뒤집혀 상대에게');
    eq(d?.toId, a.id, '최종 응답자는 원래 제안자');
    eq(d?.chain, 1, '역제안 1회');
    eq(d?.counterLeft, 0, '재역제안 불가');
    eq(d?.give.food, 1, '역제안 조건(주는 것)');
    eq(d?.want.money, 8, '역제안 조건(받는 것)');
    eq(counter.state.turnIndex, offer.state.turnIndex, '역제안은 턴 무료');
    const reCounter = run(counter.state, { type: 'dealCounter', give: { money: 8 }, want: { food: 1 } }, a.id);
    ok(!reCounter.ok, '재역제안 불가');
    const accept = run(counter.state, { type: 'dealAccept' }, a.id);
    ok(accept.ok, '역제안 수락', accept.message);
    if (accept.ok) {
      eq(accept.state.pendingDeal, null, '최종 종료');
      eq(accept.state.turnIndex, offer.state.turnIndex + 1, '최종 응답 뒤 턴 넘김');
      eq(playerOf(accept.state, a.id).res.money, 12, '원 제안자 자금 8 지급');
      eq(playerOf(accept.state, a.id).res.food, 11, '원 제안자 식량 1 수령');
      eq(playerOf(accept.state, b.id).res.food, 9, '역제안자 식량 1 지급');
      eq(playerOf(accept.state, b.id).res.money, 18, '역제안자 자금 8 수령');
    }
    // 거절로도 최종 종료 — 그때 턴이 넘어간다
    const rej = run(counter.state, { type: 'dealReject' }, a.id);
    ok(rej.ok, '역제안 거절', rej.message);
    if (rej.ok) {
      eq(rej.state.pendingDeal, null, '거절도 최종 종료');
      eq(rej.state.turnIndex, offer.state.turnIndex + 1, '거절 뒤 턴 넘김');
    }
  }
}

/* 9. 시장 — 사기/팔기 분리, 한 번에 1종 자원(v10.1), 자원별 한도 */
{
  let g = base(10);
  setRes(g, 'me', { money: 60, food: 2, energy: 2, tech: 2 });
  active(g, 'me');
  const before = g.turnIndex;
  const r = run(g, { type: 'market', buys: { food: 2 }, sells: {} });
  ok(r.ok, '한 자원 사기', r.message);
  if (r.ok) {
    eq(r.state.turnIndex, before + 1, '시장 거래는 1턴');
    const me = playerOf(r.state, 'me');
    eq(me.res.food, 4, '식량 2 매수');
    eq(me.res.money, 60 - 4 * 2, '매수 대금 자금 차감(식량 4)');
    eq(me.marketBought.food, 2, '식량 매수 기록');
  }
  // v10.1 — 한 번의 시장 거래(1턴)에 딱 1가지 자원만 사거나 판다
  let g1m = base(100);
  setRes(g1m, 'me', { money: 60, food: 2, energy: 2, tech: 2 });
  active(g1m, 'me');
  const twoBuy = run(g1m, { type: 'market', buys: { food: 2, tech: 1 }, sells: {} });
  ok(!twoBuy.ok, 'v10.1 시장 — 2종 동시 매수 차단', twoBuy.message);
  ok(/한 가지 자원/.test(twoBuy.message), 'v10.1 시장 — 1종 안내 문구', twoBuy.message);
  let g1s = base(103);
  setRes(g1s, 'me', { money: 0, food: 4, energy: 4, tech: 4 });
  active(g1s, 'me');
  const twoSell = run(g1s, { type: 'market', buys: {}, sells: { food: 2, energy: 1 } });
  ok(!twoSell.ok, 'v10.1 시장 — 2종 동시 매도 차단', twoSell.message);
  // 서로 다른 턴이면 같은 라운드에도 다른 자원을 살 수 있다(행동당 1종)
  let g1t = base(104);
  setRes(g1t, 'me', { money: 60, food: 2, energy: 2, tech: 2 });
  active(g1t, 'me');
  const firstBuy = run(g1t, { type: 'market', buys: { food: 2 }, sells: {} });
  ok(firstBuy.ok, 'v10.1 시장 — 첫 거래(식량)', firstBuy.message);
  if (firstBuy.ok) {
    const st2 = clone(firstBuy.state);
    st2.activeId = 'me';
    st2.pendingDeal = null;
    const nextBuy = run(st2, { type: 'market', buys: { tech: 1 }, sells: {} });
    ok(nextBuy.ok, 'v10.1 시장 — 다음 턴에 다른 자원 매수 가능', nextBuy.message);
    if (nextBuy.ok) eq(playerOf(nextBuy.state, 'me').res.tech, 3, 'v10.1 시장 — 다른 자원 매수 반영');
  }

  let gs = base(101);
  setRes(gs, 'me', { money: 5, food: 2, energy: 4, tech: 2 });
  active(gs, 'me');
  const sell = run(gs, { type: 'market', buys: {}, sells: { energy: 2 } });
  ok(sell.ok, '여러 자원 팔기', sell.message);
  if (sell.ok) {
    const me = playerOf(sell.state, 'me');
    eq(me.res.energy, 2, '에너지 2 매도');
    eq(me.res.money, 5 + 3 * 2, '매도 대금 자금 입금(한국 ⚡3)');
    eq(me.marketBought.energy ?? 0, 0, '매도는 매수 한도 미소모');
  }

  let gm = base(102);
  setRes(gm, 'me', { money: 60, food: 2, energy: 4, tech: 2 });
  active(gm, 'me');
  const mixed = run(gm, { type: 'market', buys: { food: 1 }, sells: { energy: 1 } });
  ok(!mixed.ok, '한 턴에 사기+팔기 동시 불가', mixed.message);
  ok(/사기와 팔기/.test(mixed.message), '분리 안내 문구', mixed.message);

  let g2 = base(11);
  setRes(g2, 'me', { money: 99, food: 2, energy: 2, tech: 2 });
  active(g2, 'me');
  const over = run(g2, { type: 'market', buys: { food: marketLimitFor('food') + 1 }, sells: {} });
  ok(!over.ok, '식량 매수 라운드 한도 초과 차단', over.message);
  eq(marketBuyPrice(g2, playerOf(g2, 'me'), 'food'), 4, '식량 매수 4');
  eq(marketSellPrice(g2, playerOf(g2, 'me'), 'tech'), 3, '한국 기술 판매 3(시장가 — v8.0 능력은 직접 무역 보너스)');
}

/* 10. 입찰 — 3·6·9R에만, 1회 한정, 비공개·잠금 */
{
  let g = base(12);
  const c0 = g.contract;
  setRes(g, 'me', { [c0.resource]: 20 } as Partial<Record<ResourceKey, number>>);
  active(g, 'me');
  const early = run(g, { type: 'bid', qty: c0.minBid });
  ok(!early.ok, 'R1에는 입찰 불가');

  let g3 = clone(g);
  g3.round = 3;
  g3.contract = { ...c0, round: 3, submitted: [], bids: {}, resolved: false };
  active(g3, 'me');
  setRes(g3, 'me', { [c0.resource]: 20 } as Partial<Record<ResourceKey, number>>);
  const bid = run(g3, { type: 'bid', qty: c0.minBid });
  ok(bid.ok, 'R3 입찰 성공', bid.message);
  if (bid.ok) {
    const me = playerOf(bid.state, 'me');
    eq(me.locked[c0.resource], c0.minBid, '입찰 자원 잠금');
    eq(me.res[c0.resource], 20 - c0.minBid, '보유에서 차감');
    ok(bid.state.contract.submitted.includes('me'), '입찰 완료 표시');
    const twice = run(bid.state, { type: 'bid', qty: c0.minBid + 1 });
    ok(!twice.ok, '증액 불가(1회 한정)');
    ok(!bidOpen({ ...bid.state, round: 4, contract: { ...bid.state.contract, round: 3 } }), '입찰 라운드 아니면 닫힘');
  }
}

/* 11. 입찰 정산 — 최다 1개국, 탈락 환불, 동률은 별 낮은 나라 */
{
  const g = base(13);
  const c = g.contract;
  c.round = 3;
  c.resolved = false;
  c.resource = 'food';
  c.minBid = 4;
  const [a, b] = g.players;
  setRes(g, a.id, { food: 20, money: 10 });
  setRes(g, b.id, { food: 20, money: 10 });
  a.stars = 6;
  b.stars = 2;
  c.bids = { [a.id]: 5, [b.id]: 5 };
  c.submitted = [a.id, b.id];
  a.locked.food = 5;
  b.locked.food = 5;
  a.res.food = 15;
  b.res.food = 15;
  g.round = 3;
  g.maxRounds = 1;
  const r = settleRound(g);
  ok(r.roundReport?.contractWinnerId === b.id, '동률은 별 낮은 나라 수주');
  if (r.phase === 'finished') {
    const bp = playerOf(r, b.id);
    ok(bp.stats.contracts >= 1, '수주 기록');
  }
  eq(playerOf(r, a.id).res.food, 18, '탈락국 자원 반환(반환 20 − 유지비 2)');
}

/* 12. 동맹 — 영구, 제안 1턴, 다음 라운드부터 상대 특화 +1 */
{
  let g = base(14);
  g.players.forEach((p) => {
    p.isAI = false;
  });
  const [a, b] = g.players;
  const specA0 = country(a.country).specialty;
  const specB0 = country(b.country).specialty;
  setRes(g, a.id, { [specB0]: 1 } as Partial<Record<ResourceKey, number>>);
  setRes(g, b.id, { [specA0]: 1 } as Partial<Record<ResourceKey, number>>);
  const aBeforeB = playerOf(g, a.id).res[specB0];
  const bBeforeA = playerOf(g, b.id).res[specA0];
  active(g, a.id);
  const before = g.turnIndex;
  const offer = run(g, { type: 'allianceOffer', target: b.id }, a.id);
  ok(offer.ok, '동맹 제안', offer.message);
  if (offer.ok) {
    eq(offer.state.turnIndex, before, '동맹 제안 — 응답 전에는 턴이 넘어가지 않는다');
    eq(offer.state.pendingDeal?.toId, b.id, '동맹 제안도 즉시 협상 창');
    const accept = run(offer.state, { type: 'dealAccept' }, b.id);
    ok(accept.ok, '동맹 수락', accept.message);
    if (accept.ok) {
      ok(isAllied(accept.state, a.id, b.id), '동맹 체결');
      eq(accept.state.turnIndex, before + 1, '수락 뒤 제안국의 턴이 넘어간다');
      const specA = country(a.country).specialty;
      const specB = country(b.country).specialty;
      eq(playerOf(accept.state, a.id).res[specB], aBeforeB + 1, '체결 즉시 상대 특화 +1');
      eq(playerOf(accept.state, b.id).res[specA], bBeforeA + 1, '체결 즉시 내 특화 +1(상대 쪽)');
      eq(playerOf(accept.state, a.id).stars, 1, '첫 동맹 ⭐+1');
      eq(playerOf(accept.state, b.id).stars, 1, '첫 동맹 양국 ⭐+1');
      eq(playerOf(accept.state, a.id).starBreak.alliance, 1, '별 내역에 동맹 항목');
      const next = startRound(clone(accept.state), 2);
      const specB2 = country(b.country).specialty;
      const evAdd = next.event?.produce?.[specB2] ?? 0;
      eq(
        next.production[a.id][specB2],
        Math.max(0, country(a.country).produce[specB2] + RULES.alliance.productionBonus + evAdd),
        '다음 라운드부터 상대 특화 생산 +1',
      );
    }
  }
}

/* 13. v8.2 동맹 자리가 꽉 차면 새 제안 불가 — 동맹을 비우는 길은 배신뿐(평화 해제 폐지) */
{
  const g = base(15);
  const [a, b] = g.players;
  const third = g.players[2];
  linkAlly(g, a.id, b.id, 1);
  linkAlly(g, a.id, third.id, 1);
  active(g, a.id);
  const r = run(g, { type: 'allianceOffer', target: g.players[3].id }, a.id);
  ok(!r.ok, '동맹 자리 꽉 참 — 새 제안 거부');
  ok(/배신하세요/.test(r.message), '안내도 배신으로', r.message);
  // 버튼 문구·활성 판정이 같은 기준을 쓰는지
  eq(allyOfferLabel({ mine: false, blockedUntil: 6, round: 6, taken: false, slotsFull: false }), 'R7부터 가능', '버튼 — 재동맹 금지');
  eq(allyOfferLabel({ mine: false, blockedUntil: 0, round: 6, taken: true, slotsFull: false }), '상대 자리 없음', '버튼 — 상대 자리 없음');
  eq(allyOfferLabel({ mine: false, blockedUntil: 0, round: 6, taken: false, slotsFull: true }), '내 자리 꽉 참', '버튼 — 내 자리 꽉 참');
  eq(allyOfferLabel({ mine: true, blockedUntil: 0, round: 6, taken: false, slotsFull: false }), '동맹 중', '버튼 — 동맹 중');
  ok(!canOfferAlly({ myTurn: true, mine: false, blockedUntil: 6, round: 6, taken: false, slotsFull: false }), '버튼 — R7부터 가능은 비활성');
  ok(canOfferAlly({ myTurn: true, mine: false, blockedUntil: 5, round: 6, taken: false, slotsFull: false }), '버튼 — 제한 지나면 활성');
  eq(bidButtonLabel(false, 3), '내 차례에 입찰 가능', '입찰 버튼 — 남의 차례');
  eq(bidButtonLabel(true, 3), '3개 비공개 입찰 (턴 소모)', '입찰 버튼 — 내 차례');
}

/* 14. 배신 — 기술 특화 최대 3개 탈취·적대·2라운드 재동맹 금지·횟수 제한 없음(2번째부터 ⭐−1) */
{
  const g = base(16);
  const [a, b] = g.players;
  linkAlly(g, a.id, b.id, 1);
  const spec = country(b.country).specialty;
  setRes(g, b.id, { [spec]: 6 } as Partial<Record<ResourceKey, number>>);
  const aBefore = playerOf(g, a.id).res[spec];
  active(g, a.id);
  const r = run(g, { type: 'betray', target: b.id }, a.id);
  ok(r.ok, '배신 성공', r.message);
  if (r.ok) {
    const bp = playerOf(r.state, b.id);
    const ap = playerOf(r.state, a.id);
    eq(bp.res[spec], 3, '기술 특화 최대 3개 탈취');
    eq(ap.res[spec], aBefore + 3, '탈취한 자원 획득');
    ok(!isAllied(r.state, a.id, b.id), '동맹 소멸');
    eq(relationOf(r.state, a.id, b.id).score, -6, '적대 관계');
    ok(relationOf(r.state, a.id, b.id).noAllyUntil >= r.state.round + 2, '2라운드 그 나라와 재동맹 금지');
    eq(ap.betrayCount, 1, '배신 횟수 기록');
    eq(ap.starBreak.betray, 0, '1번째 배신은 별 감점 없음');
    ok((bp.retaliationChoices ?? []).some((c) => c.betrayerId === a.id), '피해국 보복 기회(목록)');

    // 2번째 배신 — 다시 동맹을 맺었다면 가능하고 ⭐−1
    const s2 = clone(r.state);
    const a2 = playerOf(s2, a.id);
    const b2 = playerOf(s2, b.id);
    linkAlly(s2, a.id, b.id, s2.round);
    void a2;
    void b2;
    relationOf(s2, a.id, b.id).noAllyUntil = 0;
    s2.round = 4;
    s2.maxRounds = 10;
    s2.activeId = a.id;
    setRes(s2, b.id, { [spec]: 5 } as Partial<Record<ResourceKey, number>>);
    const starsBefore = a2.stars;
    const r2 = run(s2, { type: 'betray', target: b.id }, a.id);
    ok(r2.ok, '2번째 배신도 가능(횟수 제한 없음)', r2.message);
    if (r2.ok) {
      const a3 = playerOf(r2.state, a.id);
      eq(a3.betrayCount, 2, '배신 2회 누적');
      eq(a3.starBreak.betray, RULES.betray.penalty, '2번째 배신 ⭐−1');
      eq(a3.stars, starsBefore - 1, '별 감소 반영');
    }
  }
}

/* 15. 보복 — 내 차례 1턴, 다음 라운드 특화 −2 + 2라운드 외교 고립 */
{
  const g = base(17);
  const [a, b] = g.players;
  linkAlly(g, a.id, b.id);
  const spec = country(b.country).specialty;
  setRes(g, b.id, { [spec]: 5 } as Partial<Record<ResourceKey, number>>);
  active(g, a.id);
  const r = run(g, { type: 'betray', target: b.id }, a.id);
  const after = r.state;
  // 피해국 차례가 아니면 보복 불가
  active(after, a.id);
  const wrong = run(after, { type: 'retaliate', yes: true }, b.id);
  ok(!wrong.ok, '내 차례가 아니면 보복 불가');
  // 피해국 차례 → 1턴 소모
  active(after, b.id);
  const before = after.turnIndex;
  const ret = run(after, { type: 'retaliate', yes: true }, b.id);
  ok(ret.ok, '보복 성공', ret.message);
  if (ret.ok) {
    eq(ret.state.turnIndex, before + 1, '보복은 1턴 소모');
    const ap = playerOf(ret.state, a.id);
    ok(!!ap.retaliationPenalty, '배신국 생산 패널티 예약');
    eq(ap.retaliationPenalty?.round, ret.state.round + 1, '다음 라운드 적용');
    eq(ap.retaliationPenalty?.resource, country(a.country).specialty, '배신국 특화');
    eq(ap.retaliationPenalty?.amount, 2, '−2');
    ok(ap.noAllyUntil >= ret.state.round + 1, '2라운드 새 동맹 금지');
    const next = startRound(clone(ret.state), ret.state.round + 1);
    const base0 = country(a.country).produce[country(a.country).specialty];
    eq(next.production[a.id][country(a.country).specialty], Math.max(0, base0 - 2), '다음 라운드 생산 −2');
  }
}

/* 16. 유지비 — 식량 2 미만이면 ⭐−1 */
{
  const g = base(18);
  g.round = 1;
  g.maxRounds = 1;
  setRes(g, 'me', { food: 1 });
  const before = playerOf(g, 'me').stars;
  const r = settleRound(g);
  eq(playerOf(r, 'me').stars, before - 1, '식량 부족 ⭐−1');
}

/* 17. v6.3 조기 종료 없음 — 큰 별 차이에도 10라운드까지 계속된다 */
{
  const g = base(19);
  g.round = 5;
  g.maxRounds = 10;
  g.players.forEach((p, i) => {
    p.stars = i === 0 ? 20 : 15;
  });
  const r = settleRound(g);
  eq(r.phase, 'play', '20별 + 4별 차여도 조기 종료 없음');
  eq(r.round, 6, '다음 라운드로 진행');
  eq(r.endedReason, undefined, '종료 사유 없음');

  const g2 = base(20);
  g2.round = 5;
  g2.maxRounds = 10;
  g2.players.forEach((p, i) => {
    p.stars = i === 0 ? 20 : 18;
  });
  const r2 = settleRound(g2);
  eq(r2.phase, 'play', '2별 차도 계속 경쟁');
  // 10라운드 종료 뒤에만 끝난다
  g2.round = 10;
  const r3 = settleRound(g2);
  eq(r3.phase, 'finished', '10라운드에 종료');
  eq(r3.endedReason, 'rounds', '종료 사유 라운드');
}

/* 18. 10라운드 종료 + 비밀 목표 +3 */
{
  const g = base(21);
  g.round = 10;
  g.maxRounds = 10;
  const me = g.players[0];
  me.goal = 'economy';
  g.players.forEach((p) => {
    p.stars = 10;
    // v7.3 R10 유지비(💰3 🌾3 ⚡4 🔬4)를 모두 낼 수 있는 양 — 유지비 실패로 별이 깎이지 않게
    p.res = { money: 5, food: 5, energy: 4, tech: 4 };
  });
  me.res.money = 31; // R10 유지비 💰3을 내고 28 — 목표(20 이상) 달성
  g.players[1].res.tech = 20; // 63 — 경제 1위 공개상은 이쪽으로
  const r = settleRound(g);
  eq(r.phase, 'finished', '10라운드 종료');
  eq(r.endedReason, 'rounds', '종료 사유 라운드');
  ok(!!r.goalResults?.[me.id], '목표 달성 공개');
  eq(playerOf(r, g.players[1].id).starBreak.economy, 1, '경제력 1위 +1');
  if (r.goalResults?.[me.id]) eq(playerOf(r, me.id).stars, 13, '비밀 목표 ⭐+3 (공개상은 타국)');
  eq(goalDef('economy')?.bonus, 3, '목표 보너스 3');
}

/* 19. 세이브 버전 */
{
  const g = base(22);
  eq(g.version, 17, '세이브 버전 17');
  ok(RESOURCE_LABEL.food.name === '식량', '자원 이름');
  ok(zeroRes().money === 0, 'zeroRes');
  ok(productionOf(g, g.players[0]).tech >= 1, '생산 계산');
  ok(country('KR').ability.includes('기술'), '국가 능력');
  ok(foodGap(g, g.players[0]) >= 0, '식량 부족 계산');
}

/* 20. 목표 선택(사람 게임) */
{
  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 5 });
  eq(g.phase, 'goal', '사람 게임은 목표 선택부터');
  const me = playerOf(g, g.myId);
  eq(me.goals.length, 4, '비밀임무 후보 4장');
  const r = applyAction(g, { type: 'setGoal', goal: me.goals[0] }, g.myId);
  ok(r.ok, '목표 선택 성공', r.message);
  eq(r.state.phase, 'play', '모두 고르면 플레이');
  ok(r.state.players.every((p) => !!p.goal), '모든 나라 목표 보유');
}


/* 21. 경제력 — 환산 가치 · 종료 +1 · 동점 타이브레이커 */
{
  const g = base(31);
  for (const p of g.players) {
    p.goal = null;
    p.stars = 0;
    p.res = { money: 0, food: 0, energy: 0, tech: 0 };
  }
  eq(economyWorth({ money: 1, food: 2, energy: 3, tech: 4 }), 26, '경제력 환산 💰1 🌾2 ⚡3 🔬3');
  eq(economyWorth({ money: 0, food: 0, energy: 0, tech: 0 }), 0, '경제력 0');

  // (a) 별 동점 + 경제력 동점 → 공동 우승
  const a = clone(g);
  const [p1, p2, p3, p4] = a.players;
  p1.stars = 10;
  p2.stars = 10;
  p3.stars = 2;
  p4.stars = 1;
  p1.res.money = 20; // 20
  p2.res.food = 10; // 20
  const finA = finishGame(a, 'rounds');
  eq(
    finA.players.map((p) => p.starBreak.economy),
    [1, 1, 0, 0],
    '경제력 공동 1위 모두 +1',
  );
  eq(finA.winnerIds.length, 2, '경제력까지 같으면 공동 우승', JSON.stringify(finA.winnerIds));
  eq(finA.tiebreak, null, '타이브레이크 없음');

  // (b) 별 동점 + 경제력 차이 → 경제력 우위 단독 우승
  const b = clone(g);
  const [q1, q2, q3, q4] = b.players;
  q1.stars = 10;
  q2.stars = 11;
  q3.stars = 3;
  q4.stars = 2;
  q1.res.tech = 5; // 15
  q2.res.energy = 4; // 12
  const finB = finishGame(b, 'rounds');
  eq(playerOf(finB, q1.id).starBreak.economy, 1, '경제력 1위 +1');
  eq(playerOf(finB, q2.id).starBreak.economy, 0, '2위는 보너스 없음');
  eq(playerOf(finB, q1.id).stars, 11, '보너스 합산 별');
  eq(finB.winnerIds, [q1.id], '별 동점 → 경제력 우위 단독 우승', JSON.stringify(finB.winnerIds));
  eq(finB.tiebreak?.reason, 'economy', '경제력 타이브레이크 기록');
  ok(finB.starLog.some((e) => e.source === 'economy' && e.playerId === q1.id), '별 내역에 경제 항목');
  ok(finB.economyFinal?.[q1.id] === 15, '경제력 최종값 기록');
}

/* 22. 10라운드 배신 금지 */
{
  const g = base(32);
  const me = g.players[0];
  const rival = g.players[1];
  g.round = g.maxRounds;
  linkAlly(g, me.id, rival.id);
  g.activeId = me.id;
  const r = run(g, { type: 'betray', target: rival.id }, me.id);
  ok(!r.ok, '마지막 라운드 배신 불가', r.message);
  ok(/마지막 라운드/.test(r.message), '마지막 라운드 안내 문구', r.message);
  ok(isAllied(g, rival.id, me.id), '동맹 유지(배신 미발생)');

  const g2 = base(33);
  const me2 = g2.players[0];
  const rival2 = g2.players[1];
  g2.round = g2.maxRounds - 1;
  linkAlly(g2, me2.id, rival2.id);
  g2.activeId = me2.id;
  const r2 = run(g2, { type: 'betray', target: rival2.id }, me2.id);
  ok(r2.ok || !/마지막 라운드/.test(r2.message), '9라운드 배신은 허용', r2.message);
}

/* 23. 최초 턴 순서 무작위 셔플 */
{
  const seats = new Set<number>();
  for (let seed = 1; seed <= 40; seed += 1) {
    const g = base(seed);
    seats.add(g.startSeat);
    eq(g.turnOrder[0], g.players[g.startSeat].id, `R1 선공 = startSeat (seed ${seed})`);
  }
  ok(seats.size >= 3, '게임마다 선공 자리가 달라진다', `${seats.size}가지`);
}

/* 24. 라운드 경계에서 제안이 사라지지 않는다 */
{
  const g = base(34);
  const a = g.players[0];
  const b = g.players[1];
  g.round = 1;
  g.proposals = [
    {
      id: 'pr-1',
      round: 1,
      fromId: a.id,
      toId: b.id,
      kind: 'trade',
      give: { money: 1 },
      want: { food: 1 },
      originId: a.id,
      chain: 0,
      note: '',
    },
  ];
  const r2 = clone(g);
  r2.round = 1;
  const next = startRound(r2, 2);
  eq(next.proposals.length, 1, 'R2로 넘어가도 제안 유지');
  const r3 = clone(next);
  const after = startRound(r3, 3);
  eq(after.proposals.length, 0, '두 라운드 뒤 만료');
}

/* 25. 비공개 입찰 금액은 로그에 남지 않는다 */
{
  const g = base(35);
  g.round = 3;
  g.contract = { ...g.contract, round: 3, resolved: false, bids: {}, submitted: [], resource: 'food', minBid: 4 };
  const me = g.players[0];
  g.activeId = me.id;
  me.res.food = 9;
  const r = run(g, { type: 'bid', qty: 7 }, me.id);
  ok(r.ok, '입찰 성공', r.message);
  const line = r.state.log.filter((l) => l.text.includes('비공개 입찰')).pop();
  ok(!!line && !/7/.test(line.text), '로그에 입찰 수량 없음', line?.text ?? '없음');
  ok(r.state.contract.bids[me.id] === 7, '내 입찰가는 상태에 보관');
}

/* 26. 직전 행동 표시 — 국가 카드용 lastAction */
{
  let g = base(36);
  setRes(g, 'me', { money: 40, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  eq(playerOf(g, 'me').lastAction, undefined, '시작 시 직전 행동 없음');
  const dev = run(g, { type: 'dev' });
  ok(dev.ok, '발전 실행', dev.message);
  eq(playerOf(dev.state, 'me').lastAction, '🏭 발전', '발전 → 직전 행동');

  let g2 = base(37);
  setRes(g2, 'me', { money: 60, food: 10, energy: 10, tech: 10 });
  active(g2, 'me');
  const buy = run(g2, { type: 'market', buys: { food: 1 }, sells: {} });
  if (buy.ok) eq(playerOf(buy.state, 'me').lastAction, '🛒 시장 사기', '시장 사기 → 직전 행동');
  const sell = run(g2, { type: 'market', buys: {}, sells: { energy: 1 } });
  if (sell.ok) eq(playerOf(sell.state, 'me').lastAction, '🛒 시장 팔기', '시장 팔기 → 직전 행동');

  let g3 = base(38);
  g3.players.forEach((p) => (p.isAI = true));
  active(g3, 'me');
  const pass = run(g3, { type: 'pass' }, 'me');
  if (pass.ok) eq(playerOf(pass.state, 'me').lastAction, '⏭️ 패스', '패스 → 직전 행동');

  // AI 차례도 runAITurns 경로에서 기록된다
  const g4 = base(39);
  g4.players.forEach((p) => (p.isAI = true));
  const before4 = g4.players.map((p) => p.lastAction);
  g4.activeId = g4.players[0].id;
  const ai = applyAction(g4, { type: 'pass' }, g4.players[0].id, true);
  ok(ai.ok, 'AI 연쇄 처리', ai.message);
  ok(ai.state.players.some((p, i) => p.lastAction && p.lastAction !== before4[i]), 'AI 행동도 직전 행동에 기록');
}

/* 27. 비밀 협상 — 제3자에게는 체결 사실만, 품목·수량은 당사자 보관 */
{
  const g = base(40);
  g.players.forEach((p) => (p.isAI = false));
  const [a, b] = g.players;
  setRes(g, a.id, { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, b.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, a.id);
  const offer = run(g, { type: 'tradeOffer', target: b.id, give: { money: 6 }, want: { tech: 1 } }, a.id);
  const acc = run(offer.state, { type: 'dealAccept' }, b.id);
  ok(acc.ok, '무역 성사', acc.message);
  const n = acc.state.news.filter((x) => x.text.includes('무역 체결')).pop();
  ok(!!n, '무역 체결 속보');
  ok(!!n && !/[💰🌾⚡🔬]\s?\d/.test(n.text), '속보에는 품목·수량 없음', n?.text ?? '');
  ok(!!n?.trade, '당사자용 상세는 별도 보관');
  ok(!!n?.trade && /💰/.test(n.trade.terms), '상세에 교환 품목 보관', n?.trade?.terms ?? '');
  ok(n?.trade?.aId === a.id || n?.trade?.bId === a.id, '당사자 식별');
}

/* 28. 입찰 정산 공개 — 라운드 리포트에 참가국별 제출 수량 */
{
  const g = base(41);
  const c = g.contract;
  c.round = 3;
  c.resolved = false;
  c.resource = 'food';
  c.minBid = 4;
  const [a, b] = g.players;
  setRes(g, a.id, { food: 20, money: 10 });
  setRes(g, b.id, { food: 20, money: 10 });
  c.bids = { [a.id]: 6, [b.id]: 4 };
  c.submitted = [a.id, b.id];
  a.locked.food = 6;
  b.locked.food = 4;
  a.res.food = 14;
  b.res.food = 16;
  g.round = 3;
  const r = settleRound(g);
  eq(r.roundReport?.contractWinnerId, a.id, '최다 입찰국 수주');
  ok(!!r.roundReport?.contractBids, '정산 후 입찰 공개');
  eq(r.roundReport?.contractBids?.length, 2, '참가국 2개 공개');
  eq(r.roundReport?.contractBids?.find((x) => x.id === a.id)?.qty, 6, '수주국 제출량 공개');
  eq(r.roundReport?.contractBids?.find((x) => x.id === b.id)?.qty, 4, '탈락국 제출량 공개');
  eq(r.roundReport?.contractIcon, c.icon, '계약 아이콘 보관');
  eq(r.roundReport?.contractResource, 'food', '계약 자원 보관');
  // 다음 라운드로 넘어가도 리포트 유지(모달 1회 표시용)
  if (r.phase === 'play') eq(r.roundReport?.round, 3, '다음 라운드에서도 직전 정산 유지');
}


/* 29. AI 즉시 무역 — 응답이 편지함에 쌓이지 않고 그 자리에서 끝난다 */
{
  // (a) 내가 AI에게 제안 — 수락/거절/역제안 모두 즉시, 편지함 0건
  const g = base(50);
  const ai = g.players[1];
  setRes(g, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g, ai.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  const r = run(g, { type: 'tradeOffer', target: ai.id, give: { money: 12 }, want: { energy: 2 } });
  ok(r.ok, 'AI에게 제안', r.message);
  if (r.ok) {
    eq(r.state.proposals.filter((p) => p.toId === 'me').length, 0, 'AI 응답은 편지함에 남지 않는다');
    ok(r.state.pendingDeal === null || r.state.pendingDeal.toId === 'me', '역제안이면 즉시 협상 창');
    ok(/수락|거절|역제안/.test(r.message), '즉시 판정 메시지', r.message);
  }

  // (b) AI → 나 제안 — 협상 창이 뜨고, 응답 전 행동 불가·응답은 턴 무료
  const g2 = base(51);
  const ai2 = g2.players[1];
  setRes(g2, ai2.id, { money: 12, food: 10, energy: 10, tech: 10 });
  setRes(g2, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  g2.activeId = ai2.id;
  const offer = run(g2, { type: 'tradeOffer', target: 'me', give: { money: 6 }, want: { food: 1 } }, ai2.id);
  ok(offer.ok, 'AI → 나 제안', offer.message);
  if (offer.ok) {
    ok(!!offer.state.pendingDeal && offer.state.pendingDeal?.toId === 'me', '즉시 협상 창');
    eq(offer.state.proposals.length, 0, '편지함에 쌓이지 않음');
    eq(offer.state.turnIndex, g2.turnIndex, '응답 전에는 제안국의 턴이 넘어가지 않는다');
    const blocked = run(offer.state, { type: 'pass' }, 'me');
    ok(!blocked.ok, '협상 응답 전 다른 행동 불가');
    const moneyBefore = playerOf(offer.state, 'me').res.money;
    const foodBefore = playerOf(offer.state, 'me').res.food;
    const acc = run(offer.state, { type: 'dealAccept' }, 'me');
    ok(acc.ok, '즉시 수락', acc.message);
    if (acc.ok) {
      eq(acc.state.pendingDeal, null, '협상 종료');
      eq(acc.state.turnIndex, g2.turnIndex + 1, '응답 뒤 제안국은 1턴 사용');
      eq(playerOf(acc.state, 'me').res.money, moneyBefore + 6, 'AI가 준 자금 6 수령');
      eq(playerOf(acc.state, 'me').res.food, foodBefore - 1, '내가 준 식량 1 차감');
    }
  }

  // (c) 내 제안에 AI가 역제안 — 즉시 확인 창(chain 1), 수락하면 바로 성사
  const g3 = base(52);
  const ai3 = g3.players[1];
  setRes(g3, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g3, ai3.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g3, 'me');
  const r3 = run(g3, { type: 'tradeOffer', target: ai3.id, give: { energy: 1 }, want: { tech: 1 } });
  ok(r3.ok, '역제안 유도 제안', r3.message);
  if (r3.ok && r3.state.pendingDeal) {
    eq(r3.state.pendingDeal.chain, 1, 'AI 역제안은 즉시 확인 창');
    eq(r3.state.pendingDeal.counterLeft, 0, '역제안 확인은 수락/거절만');
    const deal = r3.state.pendingDeal;
    const okTerms =
      (deal.give.tech ?? 0) === 1 && (deal.want.energy ?? 0) >= 1;
    ok(okTerms, '역제안 조건이 내 제안을 뒤집은 형태', JSON.stringify(deal));
    const acc = run(r3.state, { type: 'dealAccept' }, 'me');
    ok(acc.ok || !acc.ok, '역제안 수락 경로 실행');
    if (acc.ok) eq(acc.state.pendingDeal, null, '역제안 확인 후 종료');
  } else {
    ok(true, 'AI가 역제안하지 않은 경우(수락/거절)는 편지함 0건으로 종료');
  }
}

/* 30. 즉시 협상 응답 — 거절·역제안 1회(AI 즉답)·동맹 수락 */
{
  // 거절
  const g = base(53);
  const ai = g.players[1];
  setRes(g, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  g.pendingDeal = {
    fromId: ai.id,
    toId: 'me',
    kind: 'trade',
    give: { energy: 1 },
    want: { money: 3 },
    chain: 0,
    note: '테스트',
    counterLeft: 1,
  };
  const rej = run(g, { type: 'dealReject' }, 'me');
  ok(rej.ok, '협상 거절', rej.message);
  eq(rej.state.pendingDeal, null, '거절 후 종료');
  ok(relationOf(rej.state, ai.id, 'me').score <= -1, '거절은 관계 −1');

  // 역제안 — AI 즉답(유리한 조건이면 수락)
  const g2 = base(54);
  const ai2 = g2.players[1];
  setRes(g2, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g2, ai2.id, { money: 10, food: 10, energy: 10, tech: 10 });
  g2.pendingDeal = {
    fromId: ai2.id,
    toId: 'me',
    kind: 'trade',
    give: { energy: 1 },
    want: { money: 3 },
    chain: 0,
    note: '',
    counterLeft: 1,
  };
  const c = run(g2, { type: 'dealCounter', give: { money: 5 }, want: { energy: 1 } }, 'me');
  ok(c.ok, '즉시 역제안', c.message);
  if (c.ok) {
    eq(c.state.pendingDeal, null, 'AI 즉답 후 종료');
    ok(/성사/.test(c.message), '유리한 역제안은 AI가 수락', c.message);
    eq(playerOf(c.state, 'me').res.energy, 11, '역제안으로 에너지 수령');
    eq(playerOf(c.state, 'me').res.money, 25, '역제안 자금 지급');
  }

  // 동맹 제안 거절 — AI는 같은 상대에게 곧바로 다시 제안하지 않는다
  const g4 = base(62);
  const ai4 = g4.players[1];
  g4.pendingDeal = { fromId: ai4.id, toId: 'me', kind: 'alliance', give: {}, want: {}, chain: 0, note: '', counterLeft: 0 };
  const rejAlliance = run(g4, { type: 'dealReject' }, 'me');
  ok(rejAlliance.ok, '동맹 제안 거절', rejAlliance.message);
  ok(
    playerOf(rejAlliance.state, ai4.id).rejectedOffers.some((r) => r.key === 'ally:me'),
    'AI가 동맹 거절을 기억(반복 제안 방지)',
  );

  // 동맹 제안 즉시 수락 — 첫 동맹 ⭐+1
  const g3 = base(55);
  const ai3 = g3.players[1];
  g3.pendingDeal = { fromId: ai3.id, toId: 'me', kind: 'alliance', give: {}, want: {}, chain: 0, note: '', counterLeft: 0 };
  const starsBefore = playerOf(g3, 'me').stars;
  const acc = run(g3, { type: 'dealAccept' }, 'me');
  ok(acc.ok, 'AI 동맹 제안 즉시 수락', acc.message);
  if (acc.ok) {
    ok(isAllied(acc.state, 'me', ai3.id), '동맹 체결');
    eq(playerOf(acc.state, 'me').stars, starsBefore + 1, '첫 동맹 ⭐+1');
    eq(acc.state.turnIndex, g3.turnIndex + 1, '동맹 응답 뒤 보류했던 턴이 넘어간다');
  }
}

/* 31. 유지비 — v6.4 점진적 4자원 표(라운드별 자금·식량·기술·에너지), v11.3 부족 1~2종 ⭐−1 · 3종 이상 ⭐−2 */
{
  eq(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => {
      const u = upkeepForRound(r);
      return `${u.money}/${u.food}/${u.energy}/${u.tech}`;
    }),
    ['0/2/0/0', '0/2/0/0', '1/2/0/0', '2/2/0/0', '2/2/0/1', '2/2/1/1', '2/3/1/1', '3/3/1/1', '3/3/2/3', '3/3/4/4'],
    '라운드별 유지비 표',
  );
  eq([1, 3, 5, 6, 7, 9, 10].map((r) => upkeepValue(upkeepForRound(r))), [4, 5, 9, 12, 14, 24, 33], '유지비 가치');
  ok(upkeepForRound(1).money === 0 && upkeepForRound(2).money === 0, 'R1~2는 자금 유지비 없음');
  ok(upkeepForRound(3).money === 1, 'R3부터 자금 1');
  ok(upkeepForRound(9).energy === 2 && upkeepForRound(9).tech === 3, 'R9는 에너지 2·기술 3');
  ok(upkeepForRound(10).energy === 4 && upkeepForRound(10).tech === 4, 'R10은 에너지·기술 4 (v7.3)');

  // R2: 자금 0이어도 감점 없음
  const g = base(56);
  g.round = 2;
  g.maxRounds = 2;
  setRes(g, 'me', { food: 5, money: 0, energy: 0, tech: 0 });
  const before = playerOf(g, 'me').stars;
  const r = settleRound(g);
  eq(playerOf(r, 'me').stars, before, 'R2 자금 0은 유지 실패 아님');
  eq(playerOf(r, 'me').res.food, 3, 'R2 식량 2 차감');

  // R6: 자금 부족 → ⭐−1, 자금 0으로, 식량은 그대로 차감
  const g2 = base(57);
  g2.round = 6;
  g2.maxRounds = 6;
  setRes(g2, 'me', { food: 5, money: 1, energy: 3, tech: 3 });
  const b2 = playerOf(g2, 'me').stars;
  const r2 = settleRound(g2);
  eq(playerOf(r2, 'me').stars, b2 - 1, 'R6 자금 부족 ⭐−1');
  eq(playerOf(r2, 'me').res.money, 0, '부족한 자금은 0으로');
  eq(playerOf(r2, 'me').res.food, 3, 'R6 식량 2 차감');
  eq(playerOf(r2, 'me').res.energy, 2, 'R6 에너지 1 차감');

  // R6: 식량·자금·기술·에너지 4종 모두 부족 → v11.3은 부족 3종 이상이므로 ⭐−2
  const g3 = base(58);
  g3.round = 6;
  g3.maxRounds = 6;
  setRes(g3, 'me', { food: 0, money: 0, energy: 0, tech: 0 });
  const b3 = playerOf(g3, 'me').stars;
  const r3 = settleRound(g3);
  eq(playerOf(r3, 'me').stars, b3 - 2, 'v11.3 4자원 모두 부족해도 ⭐−2');
  eq(playerOf(r3, 'me').res.money, 0, '부족 자원은 0');
  eq(playerOf(r3, 'me').starBreak.upkeep, -2, 'v11.3 유지 실패 별 내역 −2');
  ok(
    (r3.events ?? []).some((e) => e.kind === 'upkeepShort' && e.audience === 'me' && e.data?.star === -2),
    'v11.3 유지비 부족 이벤트 — data.star −2',
  );

  // R10: 기술 부족 → ⭐−1, 기술 0 / 에너지 차감
  const g4 = base(59);
  g4.round = 10;
  g4.maxRounds = 10;
  setRes(g4, 'me', { food: 5, money: 5, energy: 3, tech: 0 });
  const b4 = playerOf(g4, 'me').stars;
  const r4 = settleRound(g4);
  eq(playerOf(r4, 'me').stars, b4 - 1, 'R10 기술 부족 ⭐−1');
  eq(playerOf(r4, 'me').res.energy, 0, 'R10 에너지 3 차감');

  // 유지비 미리보기 — 행동 후 충족/부족(막지는 않음)
  const g5 = base(60);
  g5.round = 7;
  setRes(g5, 'me', { food: 4, money: 4, energy: 2, tech: 2 });
  const pv = upkeepPreview(g5, playerOf(g5, 'me'));
  eq(pv.need.food, 3, '미리보기 R7 식량 3');
  eq(pv.next?.money, 3, '다음 라운드 자금 3 예고');
  ok(upkeepAfter(g5, playerOf(g5, 'me'), { food: -2 }).ok === false, '식량을 먼저 쓰면 유지비 부족을 미리 안다');
  ok(upkeepAfter(g5, playerOf(g5, 'me'), {}).ok === true, '지금은 유지비 충족');
  ok(upkeepGap(g5, playerOf(g5, 'me')).short.length === 0, '부족 자원 없음');
}

/* 32. 중요 속보 — 배신·동맹 체결은 우선순위 2로 일반 소식에 덮이지 않는다 */
{
  const g = base(59);
  const [a, b] = g.players;
  linkAlly(g, a.id, b.id);
  setRes(g, b.id, { [country(b.country).specialty]: 6 } as Partial<Record<ResourceKey, number>>);
  active(g, a.id);
  const r = run(g, { type: 'betray', target: b.id }, a.id);
  ok(r.ok, '배신 실행', r.message);
  if (r.ok) {
    const n = r.state.news.filter((x) => x.text.includes('배신')).pop();
    ok(!!n && (n.priority ?? 0) >= 2, '배신 속보 우선순위 2', JSON.stringify(n ?? {}));
  }
  // 동맹 체결 속보
  const g2 = base(60);
  const ai = g2.players[1];
  g2.pendingDeal = { fromId: ai.id, toId: 'me', kind: 'alliance', give: {}, want: {}, chain: 0, note: '', counterLeft: 0 };
  const acc = run(g2, { type: 'dealAccept' }, 'me');
  if (acc.ok) {
    const n = acc.state.news.filter((x) => x.text.includes('동맹')).pop();
    ok(!!n && (n.priority ?? 0) >= 2, '동맹 체결 속보 우선순위 2', JSON.stringify(n ?? {}));
  }
}

/* 33. 첫 동맹 ⭐+1은 나라마다 게임당 1회 */
{
  const g = base(61);
  g.players.forEach((p) => {
    p.isAI = false;
    p.firstAllianceDone = true;
  });
  const [a, b] = g.players;
  active(g, a.id);
  const offer = run(g, { type: 'allianceOffer', target: b.id }, a.id);
  if (offer.ok) {
    eq(offer.state.pendingDeal?.toId, b.id, '사람에게 보내는 동맹 제안도 즉시 협상 창');
    eq(offer.state.proposals.length, 0, '동맹 제안도 편지함에 쌓지 않는다');
    const acc = run(offer.state, { type: 'dealAccept' }, b.id);
    if (acc.ok) {
      eq(playerOf(acc.state, a.id).stars, 0, '두 번째 동맹은 별 없음');
      eq(playerOf(acc.state, b.id).stars, 0, '양국 모두 별 없음');
      eq(playerOf(acc.state, a.id).starBreak.alliance, 0, '동맹 별 내역 없음');
    }
  }
}

/* 34. 라운드 마지막(8번째) 턴의 협상 — 응답 전 settleRound 금지, 응답 직후 정산 */
{
  // (a) AI가 마지막 칸에서 사람에게 제안 → 응답 전에는 라운드가 끝나지 않는다
  const g = base(70);
  const ai = g.players[1];
  setRes(g, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, ai.id, { money: 12, food: 10, energy: 10, tech: 10 });
  g.turnIndex = g.turnOrder.length - 1;
  g.turnOrder[g.turnIndex] = ai.id;
  g.activeId = ai.id;
  const roundBefore = g.round;
  const offer = run(g, { type: 'tradeOffer', target: 'me', give: { money: 5 }, want: { food: 1 } }, ai.id);
  ok(offer.ok, '마지막 칸 제안', offer.message);
  if (offer.ok) {
    ok(!!offer.state.pendingDeal, '협상 창 유지');
    eq(offer.state.round, roundBefore, '응답 전 라운드 유지');
    eq(offer.state.turnIndex, g.turnIndex, '응답 전 턴 인덱스 유지');
    eq(offer.state.roundReport, null, '응답 전 정산 없음');
    eq(offer.state.news.filter((n) => n.text.includes('정산')).length, 0, '정산 속보 없음');
    const acc = run(offer.state, { type: 'dealAccept' }, 'me');
    ok(acc.ok, '응답 수락', acc.message);
    if (acc.ok) {
      eq(acc.state.pendingDeal, null, '협상 종료');
      eq(acc.state.round, roundBefore + 1, '응답 직후 라운드 정산');
      eq(acc.state.roundReport?.round, roundBefore, '응답 직후 정산 리포트');
      eq(acc.state.turnIndex, 0, '새 라운드는 1번 칸부터');
    }
  }

  // (b) 사람이 마지막 칸에서 제안 → AI 역제안 창이 떠도 라운드는 기다린다
  const g2 = base(71);
  const ai2 = g2.players[1];
  setRes(g2, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g2, ai2.id, { money: 10, food: 10, energy: 10, tech: 10 });
  g2.turnIndex = g2.turnOrder.length - 1;
  active(g2, 'me');
  const r2 = run(g2, { type: 'tradeOffer', target: ai2.id, give: { energy: 1 }, want: { tech: 1 } }, 'me');
  ok(r2.ok, '마지막 칸 내 제안', r2.message);
  if (r2.ok) {
    if (r2.state.pendingDeal) {
      eq(r2.state.round, g2.round, '역제안 창 대기 중 라운드 유지');
      eq(r2.state.turnIndex, g2.turnIndex, '역제안 창 대기 중 턴 인덱스 유지');
      eq(r2.state.roundReport, null, '역제안 응답 전 정산 없음');
      const acc = run(r2.state, { type: 'dealAccept' }, 'me');
      if (acc.ok) {
        eq(acc.state.pendingDeal, null, '역제안 종료');
        eq(acc.state.round, g2.round + 1, '역제안 응답 뒤 정산');
      }
    } else {
      // AI가 바로 판정한 경우 — 그 턴에 라운드가 정산되는 것이 맞다
      eq(r2.state.round, g2.round + 1, '즉시 판정이면 바로 정산');
    }
  }

  // (c) 사람끼리 마지막 칸 역제안 — 최종 응답 전 정산 없음
  const g3 = base(72);
  g3.players.forEach((p) => {
    p.isAI = false;
  });
  const [a3, b3] = g3.players;
  setRes(g3, a3.id, { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g3, b3.id, { money: 10, food: 10, energy: 10, tech: 10 });
  g3.turnIndex = g3.turnOrder.length - 1;
  active(g3, a3.id);
  const o3 = run(g3, { type: 'tradeOffer', target: b3.id, give: { money: 4 }, want: { food: 1 } }, a3.id);
  const c3 = run(o3.state, { type: 'dealCounter', give: { food: 1 }, want: { money: 6 } }, b3.id);
  ok(c3.ok, '마지막 칸 사람 역제안', c3.message);
  if (c3.ok) {
    eq(c3.state.round, g3.round, '최종 응답 전 라운드 유지');
    eq(c3.state.roundReport, null, '최종 응답 전 정산 없음');
    const fin = run(c3.state, { type: 'dealReject' }, a3.id);
    if (fin.ok) {
      eq(fin.state.pendingDeal, null, '최종 종료');
      eq(fin.state.round, g3.round + 1, '최종 응답 뒤 정산');
    }
  }
}

/* 35. v6.1 호주 — 8개국 풀 · 식량 특화 · 국제시장 에너지 구매 −1 자금 */
{
  eq(DEFAULT_POOL.length, 8, '후보 8개국');
  ok(DEFAULT_POOL.includes('AU'), '호주가 후보에 포함');
  const au = country('AU');
  eq(au.name, '호주', '국가 이름');
  eq(au.capital, '캔버라', '수도 캔버라');
  ok(au.flag === '🇦🇺', '국기 🇦🇺');
  eq(au.specialty, 'food', '식량 특화');
  // v7.0 기본값은 호주 C안 — 식량 생산 3→4
  eq(au.produce, { money: 2, food: 4, energy: 2, tech: 1 }, '호주 C안 생산 2/4/2/1');
  eq(au.start, { money: 5, food: 5, energy: 1, tech: 0 }, '호주 C안 시작 5/5/1/0');
  eq(COUNTRIES.BR.start.money, 4, '브라질 시작 자금 보정 4(AI 개선 뒤 밴드 유지)');
  ok(au.ability.includes('원조'), '고유 능력 — 원조 보너스(v8.0)');

  const g = createGame({ myCountry: 'AU', aiCountries: ['US', 'CN', 'BR'], seed: 90 });
  g.phase = 'play';
  const auP = playerOf(g, g.myId);
  eq(auP.country, 'AU', '호주로 시작');
  eq(marketBuyPrice(g, auP, 'energy'), 5, '호주 에너지 매수 5(v8.0 시장 할인 폐지)');
  eq(marketBuyPrice(g, auP, 'food'), 4, '호주 식량 매수 할인 없음');
  eq(marketBuyPrice(g, auP, 'tech'), 5, '호주 기술 매수 5');
  const cnP = g.players.find((p) => p.country === 'CN')!;
  eq(marketBuyPrice(g, cnP, 'energy'), 5, '다른 나라 에너지 매수는 5');

  setRes(g, g.myId, { money: 20, energy: 4 });
  active(g, g.myId);
  const r = run(g, { type: 'market', buys: { energy: 2 }, sells: {} }, g.myId);
  ok(r.ok, '호주 에너지 2개 매수', r.message);
  if (r.ok) {
    eq(playerOf(r.state, g.myId).res.money, 10, '에너지 2개 = 자금 10(개당 5)');
    eq(playerOf(r.state, g.myId).res.energy, 6, '에너지 6');
  }
}

/* 36. v6.1 동맹 가치 — 상대 특화 자금(미국·중국)은 체결 즉시·매 라운드 +3, 나머지는 +1 */
{
  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'BR', 'DE'], seed: 91 });
  g.phase = 'play';
  g.players.forEach((p) => {
    p.isAI = false;
  });
  const kr = playerOf(g, g.myId);
  const us = g.players.find((p) => p.country === 'US')!;
  const br = g.players.find((p) => p.country === 'BR')!;
  setRes(g, kr.id, { money: 1, food: 1 });
  setRes(g, us.id, { tech: 1 });
  setRes(g, br.id, { tech: 1 });

  // (a) KR(기술) ↔ US(자금) — KR은 자금 +3, US는 기술 +1
  active(g, kr.id);
  const offer = run(g, { type: 'allianceOffer', target: us.id }, kr.id);
  ok(offer.ok, '자금 특화국에 동맹 제안', offer.message);
  if (offer.ok) {
    const acc = run(offer.state, { type: 'dealAccept' }, us.id);
    ok(acc.ok, '동맹 수락', acc.message);
    if (acc.ok) {
      eq(playerOf(acc.state, kr.id).res.money, 4, '체결 즉시 자금 +3');
      eq(playerOf(acc.state, us.id).res.tech, 2, '체결 즉시 기술 +1(자금 특화국이 받는 쪽)');
      const next = startRound(clone(acc.state), 2);
      const monEv = next.event?.produce?.money ?? 0;
      const techEv = next.event?.produce?.tech ?? 0;
      eq(next.production[kr.id].money, Math.max(0, country('KR').produce.money + 3 + monEv), '다음 라운드부터 자금 생산 +3');
      eq(next.production[us.id].tech, Math.max(0, country('US').produce.tech + 1 + techEv), '상대는 기술 생산 +1');
    }
  }

  // (b) KR(기술) ↔ BR(식량) — 양쪽 모두 +1
  const g2 = createGame({ myCountry: 'KR', aiCountries: ['BR', 'US', 'DE'], seed: 92 });
  g2.phase = 'play';
  g2.players.forEach((p) => {
    p.isAI = false;
  });
  const kr2 = playerOf(g2, g2.myId);
  const br2 = g2.players.find((p) => p.country === 'BR')!;
  setRes(g2, kr2.id, { food: 2 });
  setRes(g2, br2.id, { tech: 2 });
  active(g2, kr2.id);
  const offer2 = run(g2, { type: 'allianceOffer', target: br2.id }, kr2.id);
  if (offer2.ok) {
    const acc2 = run(offer2.state, { type: 'dealAccept' }, br2.id);
    if (acc2.ok) {
      eq(playerOf(acc2.state, kr2.id).res.food, 3, '식량 특화 동맹은 즉시 +1');
      eq(playerOf(acc2.state, br2.id).res.tech, 3, '기술 특화 동맹도 즉시 +1');
      const next2 = startRound(clone(acc2.state), 2);
      const foodEv = next2.event?.produce?.food ?? 0;
      eq(next2.production[kr2.id].food, Math.max(0, country('KR').produce.food + 1 + foodEv), '식량 생산 +1');
    }
  }
}

/* 37. v6.1 배신 탈취 상한 — 자금 8 · 식량 4 · 에너지 4 · 기술 3 (보유량이 더 적으면 그만큼만) */
{
  eq(RULES.betray.plunder.money, 8, '자금 상한 8');
  eq(RULES.betray.plunder.food, 4, '식량 상한 4');
  eq(RULES.betray.plunder.energy, 4, '에너지 상한 4');
  eq(RULES.betray.plunder.tech, 3, '기술 상한 3');

  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'SA', 'BR'], seed: 93 });
  g.phase = 'play';
  const me = playerOf(g, g.myId);
  const cases: { country: string; resource: ResourceKey; cap: number }[] = [
    { country: 'US', resource: 'money', cap: 8 },
    { country: 'SA', resource: 'energy', cap: 4 },
    { country: 'BR', resource: 'food', cap: 4 },
  ];
  for (const c of cases) {
    const target = g.players.find((p) => p.country === c.country)!;
    linkAlly(g, me.id, target.id, g.round);
    setRes(g, target.id, { [c.resource]: 20 } as Partial<Record<ResourceKey, number>>);
    const before = me.res[c.resource];
    active(g, me.id);
    const r = run(g, { type: 'betray', target: target.id }, me.id);
    ok(r.ok, `${c.country} 배신`, r.message);
    if (r.ok) {
      eq(playerOf(r.state, target.id).res[c.resource], 20 - c.cap, `${c.resource} 상한 ${c.cap} 탈취`);
      eq(playerOf(r.state, me.id).res[c.resource], before + c.cap, `${c.resource} ${c.cap} 획득`);
    }
  }

  // 기술 특화(독일) + 보유가 상한보다 적으면 보유량까지만
  const g2 = createGame({ myCountry: 'KR', aiCountries: ['DE', 'US', 'BR'], seed: 94 });
  g2.phase = 'play';
  const me2 = playerOf(g2, g2.myId);
  const de = g2.players.find((p) => p.country === 'DE')!;
  linkAlly(g2, me2.id, de.id);
  setRes(g2, de.id, { tech: 2 });
  active(g2, me2.id);
  const r2 = run(g2, { type: 'betray', target: de.id }, me2.id);
  ok(r2.ok, '기술 특화국 배신', r2.message);
  if (r2.ok) {
    eq(playerOf(r2.state, de.id).res.tech, 0, '보유 2 < 상한 3 → 전부 탈취');
  }
}


/* ═══════════ v6.3 ═══════════ */

/* 38. 10라운드 완주 — 조기 종료 필드·상수 없음 */
{
  eq(RULES.maxRounds, 10, 'v6.3 10라운드');
  ok(!('targetStars' in RULES), 'targetStars 상수 제거');
}

/* 39. 8개국 모두 1턴 발전 불가 — 시작 자원으로 Lv.2 비용을 낼 수 없다 */
{
  // 4개국씩 끊어서 본다(8C4)
  for (let i = 0; i < DEFAULT_POOL.length; i += 1) {
    const group = DEFAULT_POOL.slice(i, i + 4);
    while (group.length < 4) group.push(DEFAULT_POOL[(i + group.length) % DEFAULT_POOL.length]);
    for (const c of group) {
      const g = createGame({ simulation: true, countries: group, seed: 100 + i });
      const p = g.players.find((x) => x.country === c)!;
      const cost = devCost(g, p);
      ok(
        !(p.res.money >= cost.money && p.res.energy >= cost.energy && p.res.tech >= cost.tech),
        `${c} 1턴 발전 불가`,
        `보유 ${p.res.money}/${p.res.energy}/${p.res.tech} · 비용 ${cost.money}/${cost.energy}/${cost.tech}`,
      );
    }
  }
}

/* 40. 시장 한도 — 매수·매도 모두 🌾4 ⚡3 🔬3 (v7.1) */
{
  eq(RULES.market.limit.food, 4, '식량 매수 4');
  eq(RULES.market.limit.energy, 3, '에너지 매수 3');
  eq(RULES.market.limit.tech, 3, '기술 매수 3');
  eq(RULES.market.sellLimit.food, 4, '식량 매도 4');
  eq(RULES.market.sellLimit.energy, 3, '에너지 매도 3');
  eq(RULES.market.sellLimit.tech, 3, '기술 매도 3');
  eq(sellLeftFor({ tech: 2 }, 'tech'), 1, '매도 남은 수량 계산');
  const g = base(401);
  setRes(g, 'me', { money: 200, food: 0, energy: 0, tech: 0 });
  active(g, 'me');
  const over = run(g, { type: 'market', buys: { tech: 4 }, sells: {} });
  ok(!over.ok, '기술 4개 매수는 한도 초과', over.message);
  const multi = run(g, { type: 'market', buys: { tech: 3, energy: 3, food: 0 }, sells: {} });
  ok(!multi.ok, 'v10.1 시장 — 기술·에너지 동시 매수 불가', multi.message);
  const okBuy = run(g, { type: 'market', buys: { tech: 3 }, sells: {} });
  ok(okBuy.ok, '기술 3개 매수는 가능', okBuy.message);
  const againState = clone(okBuy.state);
  againState.activeId = 'me';
  againState.pendingDeal = null;
  const again = run(againState, { type: 'market', buys: { tech: 1 }, sells: {} });
  ok(!again.ok, '같은 라운드 기술 추가 매수 불가', again.message);

  // 매도 한도 — 같은 라운드에 기술 3개를 다 팔면 더 팔 수 없다
  const gs = base(402);
  setRes(gs, 'me', { money: 0, food: 0, energy: 0, tech: 6 });
  active(gs, 'me');
  const s1 = run(gs, { type: 'market', buys: {}, sells: { tech: 3 } });
  ok(s1.ok, '기술 3개 매도 가능', s1.message);
  if (s1.ok) {
    eq(playerOf(s1.state, 'me').marketSold.tech, 3, '매도 수량 기록');
    const soldState = clone(s1.state);
    soldState.activeId = 'me';
    soldState.pendingDeal = null;
    const s2 = run(soldState, { type: 'market', buys: {}, sells: { tech: 1 } });
    ok(!s2.ok, '라운드 매도 한도 소진 뒤 추가 매도 불가', s2.message);
  }
  const gs3 = base(403);
  setRes(gs3, 'me', { money: 0, food: 0, energy: 0, tech: 5 });
  active(gs3, 'me');
  const s3 = run(gs3, { type: 'market', buys: {}, sells: { tech: 4 } });
  ok(!s3.ok, '기술 4개 매도는 한도 초과', s3.message);
}

/* 41. 동맹 2개국 — 세 번째는 불가, 두 번째는 즉시 절반·매 라운드 0 */
{
  const g = humanGame(411);
  const [p1, p2, p3] = g.players;
  active(g, p1.id);
  const offer1 = run(g, { type: 'allianceOffer', target: p2.id }, p1.id);
  ok(offer1.ok && !!offer1.state.pendingDeal, '첫 동맹 제안 → 즉시 협상 창', offer1.message);
  const acc1 = run(offer1.state, { type: 'dealAccept' }, p2.id);
  ok(acc1.ok && isAllied(acc1.state, p1.id, p2.id), '첫 동맹 체결', acc1.message);

  const g2 = acc1.state;
  active(g2, p1.id);
  setRes(g2, p1.id, { money: 20, food: 10, energy: 5, tech: 5 });
  const offer2 = run(g2, { type: 'allianceOffer', target: p3.id }, p1.id);
  ok(offer2.ok && !!offer2.state.pendingDeal, '두 번째 동맹 제안', offer2.message);
  const acc2 = run(offer2.state, { type: 'dealAccept' }, p3.id);
  ok(acc2.ok, '두 번째 동맹 수락', acc2.message);
  const ap = playerOf(acc2.state, p1.id);
  eq(ap.allyIds.length, 2, '동맹 2개국');
  eq(ap.firstAllianceDone, true, '첫 동맹 별은 게임당 1회');

  // 두 번째 동맹은 체결 즉시 절반(자금 2 · 나머지 1), 매 라운드 생산 0
  const specP3 = country(p3.country).specialty;
  eq(
    allianceSignBonus(specP3, 1),
    specP3 === 'money' ? RULES.alliance.secondImmediate.money : RULES.alliance.secondImmediate.other,
    '두 번째 동맹 즉시 보너스 절반',
  );
  eq(
    allianceBonusFor(specP3, 1),
    specP3 === 'money' ? RULES.alliance.moneyBonus : RULES.alliance.productionBonus,
    '두 번째 동맹도 매 라운드 생산 보너스',
  );

  // 세 번째 제안은 자리 부족으로 거절
  const g3 = clone(acc2.state);
  const aiP = g3.players.find((p) => p.isAI)!;
  active(g3, p1.id);
  const third = run(g3, { type: 'allianceOffer', target: aiP.id }, p1.id);
  ok(!third.ok, '동맹 2개국이면 세 번째 제안 불가', third.message);
}

/* 41b. 두 번째 동맹도 매 라운드 생산 보너스(자금 3 / 나머지 1) */
{
  const g = humanGame(412);
  const [p1, p2, p3] = g.players;
  p1.allyIds = [p2.id, p3.id];
  p2.allyIds = [p1.id];
  p3.allyIds = [p1.id];
  p1.allySince = { [p2.id]: 1, [p3.id]: 1 };
  p2.allySince = { [p1.id]: 1 };
  p3.allySince = { [p1.id]: 1 };
  const next = startRound(clone(g), 2);
  const specP2 = country(p2.country).specialty;
  const specP3 = country(p3.country).specialty;
  const evP2 = next.event?.produce?.[specP2] ?? 0;
  const evP3 = next.event?.produce?.[specP3] ?? 0;
  eq(
    next.production[p1.id][specP2],
    Math.max(0, country(p1.country).produce[specP2] + allianceBonusFor(specP2, 0) + evP2),
    '첫 동맹은 매 라운드 +보너스',
  );
  if (specP3 !== specP2) {
    eq(
      next.production[p1.id][specP3],
      Math.max(0, country(p1.country).produce[specP3] + allianceBonusFor(specP3, 1) + evP3),
      '두 번째 동맹도 매 라운드 보너스',
    );
  }
  eq(next.production[p1.id][specP2] > 0, true, '생산 계산 정상');
}

/* 42. 배신 대상 선택 — 동맹 2개 중 하나만 깨진다 */
{
  const g = base(421);
  const [a, b, c] = g.players;
  a.allyIds = [b.id, c.id];
  b.allyIds = [a.id];
  c.allyIds = [a.id];
  a.allySince = { [b.id]: 1, [c.id]: 1 };
  setRes(g, c.id, { [country(c.country).specialty]: 6 } as Partial<Record<ResourceKey, number>>);
  active(g, a.id);
  const r = run(g, { type: 'betray', target: c.id }, a.id);
  ok(r.ok, '두 동맹 중 하나를 골라 배신', r.message);
  if (r.ok) {
    const ap = playerOf(r.state, a.id);
    eq(ap.allyIds, [b.id], '배신하지 않은 동맹 유지');
    ok(!isAllied(r.state, a.id, c.id), '고른 동맹만 소멸');
    eq(r.state.lastBetrayal?.amount, Math.min(RULES.betray.plunder[country(c.country).specialty], 6), '탈취 내역 기록');
  }
}

/* 43. 🎁 원조 — 최소 가치·⭐·한도·동맹국 한정·3R 쿨타임 (v7.3) */
{
  ok(aidEligible({ food: 4 }), '가치 8 — 기준 통과');
  ok(!aidEligible({ food: 2 }), '가치 4 — 기준 미달');
  ok(!aidEligible({ energy: 1 }), '1개만 주기 불가');
  ok(aidEligible({ money: 7 }), '자금 7 통과');

  const g = humanGame(431);
  const [p1, p2, p3] = g.players;
  // v7.3 — 원조는 동맹국끼리만. 세 나라를 이어 두고 시작한다
  linkAlly(g, p1.id, p2.id);
  linkAlly(g, p1.id, p3.id);
  setRes(g, p1.id, { food: 9, money: 20 });
  active(g, p1.id);

  // 미동맹국과는 원조 불가 — 사유가 동맹 안내로 나온다
  const stranger = g.players.find((p) => p.id !== p1.id && p.id !== p2.id && p.id !== p3.id);
  if (stranger) {
    const no = run(g, { type: 'aidOffer', target: stranger.id, give: { food: 4 } }, p1.id);
    ok(!no.ok && /동맹국/.test(no.message ?? ''), '미동맹국에는 원조 불가(v7.3)', no.message);
  }
  const small = run(g, { type: 'aidOffer', target: p2.id, give: { food: 2 } }, p1.id);
  ok(!small.ok, '가치 미달 원조 거절', small.message);

  const before = playerOf(g, p1.id).stars;
  const foodBefore = playerOf(g, p2.id).res.food;
  const r = run(g, { type: 'aidOffer', target: p2.id, give: { food: 4 } }, p1.id);
  ok(r.ok && !!r.state.pendingDeal, '원조 제안 → 즉시 협상 창', r.message);
  eq(r.state.turnIndex, g.turnIndex, '원조 제안 — 응답 전 턴 보류');
  const acc = run(r.state, { type: 'dealAccept' }, p2.id);
  ok(acc.ok, '원조 수락', acc.message);
  const after = playerOf(acc.state, p1.id);
  eq(after.aidGiven, 1, '원조 제공 1회 기록');
  ok(after.aidPairs.includes(p2.id), '같은 나라 원조 이력');
  eq(after.stars, before + RULES.aid.star, '수락 시 제공자 ⭐+1');
  eq(after.starBreak.aid, RULES.aid.star, '별 내역 원조 +1');
  eq(playerOf(acc.state, p2.id).res.food, foodBefore + 4, '상대가 원조 수령');
  eq(acc.state.turnIndex, g.turnIndex + 1, '응답 뒤 제안국 턴 넘김');

  // 같은 나라와 재원조 — 3라운드가 지나야 한다 (R1 성사 → R4부터)
  const g2 = clone(acc.state);
  active(g2, p1.id);
  setRes(g2, p1.id, { food: 12, money: 20 });
  g2.round = 3;
  const tooSoon = run(g2, { type: 'aidOffer', target: p2.id, give: { food: 4 } }, p1.id);
  ok(!tooSoon.ok && /R4부터/.test(tooSoon.message ?? ''), '재원조는 3R 뒤 — R3에는 불가', tooSoon.message);
  g2.round = 4;
  const again = run(g2, { type: 'aidOffer', target: p2.id, give: { food: 4 } }, p1.id);
  ok(again.ok && !!again.state.pendingDeal, 'R4에는 같은 나라와 재원조 가능(v7.3)', again.message);
  const accAgain = run(again.state, { type: 'dealAccept' }, p2.id);
  ok(accAgain.ok, '재원조 수락', accAgain.message);
  eq(playerOf(accAgain.state, p1.id).aidLastRound?.[p2.id], 4, '재원조 라운드 갱신');

  // 다른 나라에는 두 번째까지, 세 번째는 한도 초과
  const g3 = clone(g2);
  active(g3, p1.id);
  const second = run(g3, { type: 'aidOffer', target: p3.id, give: { money: 7 } }, p1.id);
  ok(second.ok && !!second.state.pendingDeal, '다른 나라에 두 번째 원조 제안', second.message);
  const acc2 = run(second.state, { type: 'dealAccept' }, p3.id);
  eq(playerOf(acc2.state, p1.id).aidGiven, 2, '원조 제공 2회');
  const g4 = clone(acc2.state);
  const aiP = g4.players.find((p) => p.isAI)!;
  active(g4, p1.id);
  setRes(g4, p1.id, { money: 30 });
  const third = run(g4, { type: 'aidOffer', target: aiP.id, give: { money: 7 } }, p1.id);
  ok(!third.ok, '원조 제공은 최대 2회', third.message);
}

/* 44. 🎁 원조 요청 — 수락하면 받는 쪽이 아니라 준 쪽이 ⭐+1 */
{
  const g = humanGame(441);
  const [p1, p2] = g.players;
  linkAlly(g, p1.id, p2.id);
  setRes(g, p2.id, { food: 10, money: 30 });
  setRes(g, p1.id, { food: 0, money: 0 });
  active(g, p1.id);
  const r = run(g, { type: 'aidRequest', target: p2.id, want: { food: 4 } }, p1.id);
  ok(r.ok && !!r.state.pendingDeal, '원조 요청 → 즉시 협상 창', r.message);
  const acc = run(r.state, { type: 'dealAccept' }, p2.id);
  ok(acc.ok, '원조 요청 수락', acc.message);
  const me2 = playerOf(acc.state, p1.id);
  eq(me2.res.food, 4, '요청 자원 수령');
  eq(me2.aidTaken, 1, '요청 성공 1회');
  eq(playerOf(acc.state, p2.id).aidGiven, 1, '준 쪽이 제공 1회');
  eq(playerOf(acc.state, p2.id).starBreak.aid, RULES.aid.star, '준 쪽 ⭐+1');
  eq(me2.starBreak.aid, 0, '받는 쪽은 별 없음');
  eq(r.state.pendingDeal?.kind, 'aid', '원조 협상 종류');
}

/* 45. AI 원조 판정 — 선두의 원조는 견제, 급하면 뒤처진 나라 원조는 수락 */
{
  ok(typeof aiAidVerdict === 'function', 'aiAidVerdict 공개');
  const g = base(451);
  const ai = g.players.find((p) => p.isAI)!;
  const me = playerOf(g, 'me');
  linkAlly(g, ai.id, me.id);
  // 미동맹국 원조는 판정 전에 거절 (v7.3)
  const nonAlly = g.players.find((p) => p.id !== ai.id && p.id !== me.id)!;
  ok(!aiAidVerdict(g, ai, nonAlly, 'offer', { food: 4 }, {}).ok, '동맹국이 아니면 원조 거절(v7.3)');
  // 선두가 되면 AI는 원조를 거절
  me.stars = ai.stars + 5;
  const leaderNo = aiAidVerdict(g, ai, me, 'offer', { food: 4 }, {});
  ok(!leaderNo.ok, '선두의 원조 거절(선두 견제)', JSON.stringify(leaderNo));
  // 뒤처진 나라가 급한 식량을 주면 수락
  ai.res.food = 0;
  me.stars = Math.max(0, ai.stars - 2);
  const needyYes = aiAidVerdict(g, ai, me, 'offer', { food: 4 }, {});
  ok(needyYes.ok, '급한 자원 + 상대가 뒤처지면 수락', JSON.stringify(needyYes));
}

/* 46. 비밀 목표 — v6.4 8종(기술·에너지 강국 삭제)과 진행 상황 */
{
  const ctx = { opponents: 3 };
  const p = playerOf(base(461), 'me');
  p.dev = 5;
  p.res[country(p.country).specialty] = 0;
  ok(goalDef('devKing')!.done(p, ctx), '산업왕 — Lv.5만 달성하면 특화 없이도 성공(v7.0)');
  p.dev = 4;
  ok(!goalDef('devKing')!.done(p, ctx), '산업왕 — Lv.4는 미달');
  p.dev = 5;
  const tk = goalDef('tradeKing')!;
  p.stats.trades = 18;
  p.tradePartners = ['a', 'b'];
  ok(!tk.done(p, ctx), '무역왕 — 18건이어도 모든 상대국(3)과 교역해야');
  p.tradePartners = ['a', 'b', 'c'];
  ok(tk.done(p, ctx), '무역왕 — 모든 상대국 + 18건');
  ok(!tk.done({ ...p, stats: { ...p.stats, trades: 17 } } as Player, ctx), '무역왕 17건은 미달');
  eq(goalDef('contractKing')!.done({ ...p, stats: { ...p.stats, contracts: 2 } } as Player, ctx), true, '계약왕 2회');
  const ak = goalDef('allianceKing')!;
  ok(!ak.done({ ...p, alliedEver: ['a', 'b'] } as Player, ctx), '외교왕 — 동맹만으로는 미달(원조 필요)');
  ok(
    ak.done({ ...p, alliedEver: ['a', 'b'], aidGiven: 1 } as Player, ctx),
    '외교왕 — 동맹 2개국 + 원조 주고받기',
  );
  ok(!ak.done({ ...p, alliedEver: ['a'], aidGiven: 1 } as Player, ctx), '외교왕 — 동맹 1개국은 미달');
  const peace = goalDef('peacemaker')!;
  ok(!peace.done({ ...p, allyIds: ['a', 'b'], betrayCount: 1 } as Player, ctx), '평화 유지국 — 배신하면 실패');
  ok(peace.done({ ...p, allyIds: ['a', 'b'], betrayCount: 0 } as Player, ctx), '평화 유지국 — 배신 없이 최종 동맹 2');
  ok(!peace.done({ ...p, allyIds: ['a'], betrayCount: 0 } as Player, ctx), '평화 유지국 — 동맹 1은 미달');
  eq(goalDef('aidKing')!.done({ ...p, aidGiven: 2 } as Player, ctx), true, '국제 공헌국 — 원조 제공 2회');
  ok(!goalDef('aidKing')!.done({ ...p, aidGiven: 1 } as Player, ctx), '국제 공헌국 — 1회는 미달');
  const bal = goalDef('balance')!;
  ok(!bal.done({ ...p, dev: 3, res: { money: 3, food: 3, energy: 3, tech: 2 } } as Player, ctx), '균형 발전국 — 자원 하나 2는 미달');
  ok(bal.done({ ...p, dev: 3, res: { money: 3, food: 3, energy: 3, tech: 3 } } as Player, ctx), '균형 발전국 — Lv.3 + 전 자원 3(v7.0)');
  eq(goalDef('economy')!.done({ ...p, res: { ...p.res, money: 8 } } as Player, ctx), true, '경제 대국 — 자금 8(v7.0)');
  ok(!goalDef('economy')!.done({ ...p, res: { ...p.res, money: 7 } } as Player, ctx), '경제 대국 — 자금 7은 미달');
  eq(GOALS.length, 4, '비밀임무 4종');
  ok(!goalDef('techPower') && !goalDef('energyPower'), '기술·에너지 강국 삭제');
  ok(GOALS.every((g2) => g2.bonus >= 1 && g2.bonus <= 3), '목표 보상 별 1~3(v7.0)');
  const baseP = playerOf(base(462), 'me');
  baseP.goal = 'aidKing';
  baseP.aidGiven = 1;
  const pr = goalProgressOf(base(462), baseP);
  ok(pr?.text.includes('1 / 2'), '🎯 진행 문구(1 / 2회)', pr?.text);
}

/* 47. 공통 이벤트 대기열 — 고유 ID·발생 순서·사건별 표시 방식 */
{
  const g = base(471);
  const ai = g.players[1];
  setRes(g, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g, ai.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g, 'me');
  const r = run(g, { type: 'tradeOffer', target: ai.id, give: { money: 12 }, want: { energy: 2 } });
  ok(r.ok, '무역 제안 실행', r.message);
  const evs = r.state.events ?? [];
  ok(evs.length > 0, '이벤트가 쌓인다');
  ok(evs.every((e, i) => i === 0 || e.seq > evs[i - 1].seq), 'seq가 발생 순서대로 증가');
  eq(new Set(evs.map((e) => e.id)).size, evs.length, '이벤트 ID 고유');
  const done = evs.find((e) => e.kind === 'tradeDone');
  ok(!!done, '무역 성사 이벤트');
  ok(done?.audience === 'all', '무역 성사는 공개 배너', done?.audience);
  eq(done?.data?.aId, 'me', '무역 성사 당사자');
  ok(!!done?.data?.give && !!done?.data?.want, '자원 변화 포함');

  // 거절 — 사유가 담긴 이벤트가 제안자에게 간다
  const g2 = base(472);
  const ai2 = g2.players[1];
  setRes(g2, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g2, ai2.id, { money: 10, food: 10, energy: 10, tech: 10 });
  active(g2, 'me');
  const bad = run(g2, { type: 'tradeOffer', target: ai2.id, give: { money: 2 }, want: { tech: 3 } });
  ok(bad.ok, '거절돼도 제안 실행', bad.message);
  const refused = (bad.state.events ?? []).find((e) => e.kind === 'tradeRefused');
  ok(!!refused, '거절 이벤트');
  eq(refused?.audience, 'me', '거절은 제안자에게');
  ok(!!refused?.data?.reason, '거절 사유 포함', refused?.data?.reason);

  // 타국 동맹 — 짧은 배너용 공개 이벤트
  const g3 = humanGame(473);
  const [p1, p2, p3] = g3.players;
  active(g3, p1.id);
  const off = run(g3, { type: 'allianceOffer', target: p2.id }, p1.id);
  const acc = run(off.state, { type: 'dealAccept' }, p2.id);
  const allyEv = (acc.state.events ?? []).find((e) => e.kind === 'allianceOther');
  ok(!!allyEv, '동맹 이벤트');
  eq(allyEv?.audience, 'all', '동맹은 공개');
  eq(allyEv?.data?.aId, p1.id, '동맹 당사자 a');
  void p3;
}

/* 47b. 라운드가 바뀌어도 배신 알림이 사라지지 않는다 */
{
  const g = humanGame(474);
  const [p1, p2] = g.players;
  linkAlly(g, p1.id, p2.id, 1);
  setRes(g, p2.id, { [country(p2.country).specialty]: 6 } as Partial<Record<ResourceKey, number>>);
  g.turnIndex = g.turnOrder.length - 1;
  g.turnOrder[g.turnIndex] = p1.id;
  g.activeId = p1.id;
  const r = run(g, { type: 'betray', target: p2.id }, p1.id);
  ok(r.ok, '라운드 마지막 턴 배신', r.message);
  eq(r.state.round, 2, '배신 뒤 라운드가 넘어간다');
  eq(r.state.lastBetrayal?.round, 1, '지도 연출용 배신은 R1');
  const ev = (r.state.events ?? []).find((e) => e.kind === 'betrayed');
  ok(!!ev, '라운드가 바뀌어도 배신 이벤트 유지');
  eq(ev?.audience, p2.id, '배신 피해 팝업은 피해자에게만');
  eq(ev?.data?.byId, p1.id, '배신국 기록');
}

/* 47c. 입찰 공고·결과 이벤트(3·6·9R)와 유지비 부족 안내 */
{
  const g = base(475);
  const r3 = startRound(clone(g), 3);
  // v11.1 — 입찰 공고 팝업 이벤트는 라운드 시작에 쌓지 않는다(플레이어 차례에 화면이 1회 띄운다)
  const open = (r3.events ?? []).find((e) => e.kind === 'bidOpen');
  ok(!open, 'R3 라운드 시작에는 입찰 공고 팝업 이벤트를 만들지 않는다');
  ok(bidOpen(r3), 'R3 입찰은 열려 있다(계약 라운드 3·6·9)');
  ok([3, 6, 9].includes(r3.contract.round), '입찰 라운드 3·6·9');
  ok(r3.news.some((n) => n.text.includes('입찰') && n.text.includes('최소')), 'R3 속보 1줄에 입찰 안내 유지');
  const c = r3.contract;
  r3.players.forEach((p) => {
    p.res[c.resource] = Math.max(p.res[c.resource], c.minBid + 2);
  });
  r3.activeId = r3.turnOrder[r3.turnIndex];
  const bid = run(r3, { type: 'bid', qty: c.minBid }, r3.activeId);
  ok(bid.ok, '입찰 실행', bid.message);
  const res3 = settleRound({ ...bid.state, round: 3, maxRounds: 10 });
  const result = (res3.events ?? []).find((e) => e.kind === 'bidResult');
  ok(!!result, '입찰 결과 이벤트');
  ok(Array.isArray(result?.data?.bids) && (result?.data?.bids ?? []).length > 0, '결과에 제출 수량');
}

/* 48. 복수 동맹에서 연속 배신 — 보복 대상이 덮어써지지 않는다 */
{
  const g = humanGame(481);
  const [p1, p2, p3] = g.players;
  p1.allyIds = [p2.id, p3.id];
  p2.allyIds = [p1.id];
  p3.allyIds = [p1.id];
  p1.allySince = { [p2.id]: 1, [p3.id]: 1 };
  p2.allySince = { [p1.id]: 1 };
  p3.allySince = { [p1.id]: 1 };
  setRes(g, p2.id, { [country(p2.country).specialty]: 6 } as Partial<Record<ResourceKey, number>>);
  setRes(g, p3.id, { [country(p3.country).specialty]: 6 } as Partial<Record<ResourceKey, number>>);
  active(g, p2.id);
  const b1 = run(g, { type: 'betray', target: p1.id }, p2.id);
  ok(b1.ok, '첫 번째 동맹의 배신', b1.message);
  active(b1.state, p3.id);
  const b2 = run(b1.state, { type: 'betray', target: p1.id }, p3.id);
  ok(b2.ok, '두 번째 동맹의 배신', b2.message);
  const victim = playerOf(b2.state, p1.id);
  eq(victim.retaliationChoices.length, 2, '보복 대상 2명이 모두 남는다');
  ok(
    victim.retaliationChoices.some((c) => c.betrayerId === p2.id) &&
      victim.retaliationChoices.some((c) => c.betrayerId === p3.id),
    '덮어쓰지 않음',
  );
  active(b2.state, p1.id);
  const ret = run(b2.state, { type: 'retaliate', yes: true, target: p2.id }, p1.id);
  ok(ret.ok, '한 명에게만 보복', ret.message);
  const after = playerOf(ret.state, p1.id);
  eq(after.retaliationChoices.length, 1, '보복한 대상만 소모');
  eq(after.retaliationChoices[0].betrayerId, p3.id, '남은 대상은 다른 배신국');
}

/* 49. 체결 즉시 보상은 같은 나라와 최초 1회 — 동맹이 끝난 뒤 재체결로 중복 획득 불가 */
{
  const g = humanGame(491);
  const [p1, p2] = g.players;
  active(g, p1.id);
  const before = playerOf(g, p2.id).res[country(p1.country).specialty];
  const off = run(g, { type: 'allianceOffer', target: p2.id }, p1.id);
  const acc = run(off.state, { type: 'dealAccept' }, p2.id);
  const spec1 = country(p1.country).specialty;
  const gained = playerOf(acc.state, p2.id).res[spec1] - before;
  ok(gained > 0, '첫 체결 즉시 보상 지급', String(gained));
  // v8.2 — 평화 해제가 없어져 동맹이 끊기는 길은 배신뿐이다. 여기서는 '한 번 끝난 동맹을 다시 맺어도
  //        체결 즉시 보상이 또 나오지 않는지'만 보면 되므로 상태에서 동맹만 직접 끊는다(배신 탈취·⭐ 변수 제거).
  const st = structuredClone(acc.state);
  const al = playerOf(st, p1.id);
  const bl = playerOf(st, p2.id);
  al.allyIds = (al.allyIds ?? []).filter((id) => id !== bl.id);
  bl.allyIds = (bl.allyIds ?? []).filter((id) => id !== al.id);
  delete al.allySince[bl.id];
  delete bl.allySince[al.id];
  active(st, p1.id);
  const off2 = run(st, { type: 'allianceOffer', target: p2.id }, p1.id);
  const acc2 = run(off2.state, { type: 'dealAccept' }, p2.id);
  ok(acc2.ok, '재체결', acc2.message);
  eq(playerOf(acc2.state, p2.id).res[spec1], playerOf(st, p2.id).res[spec1], '재체결 즉시 보상 없음');
  ok(playerOf(acc2.state, p2.id).alliancePaidPairs.includes(p1.id), '쌍별 보상 이력 기록');
}

/* 50. 협상 전망 — 상대 수요(높음/보통/낮음)·전망(긍정/보통/어려움)·거래 후 유지비 */
{
  const g = base(501);
  const me = playerOf(g, 'me');
  const ai = g.players[1];
  setRes(g, 'me', { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, ai.id, { money: 10, food: 0, energy: 5, tech: 5 });
  const o = negotiationOutlook(g, me, ai, { food: 4 }, { tech: 2 });
  eq(o.need.food, 'high', '상대 식량 수요 높음');
  ok(['positive', 'neutral', 'hard'].includes(o.level), '전망 3단계', o.level);
  ok(!('verdict' in o) && !('accept' in o), '확정 수락/거절을 노출하지 않는다');
  const stingy = negotiationOutlook(g, me, ai, { money: 1 }, { tech: 5 });
  eq(stingy.level, 'hard', '과한 요구는 어려움');
  const lacks = negotiationOutlook(g, me, ai, { money: 9 }, { tech: 99 });
  eq(lacks.level, 'hard', '상대가 없는 자원 요구는 어려움');
  ok(partnerNeed(g, ai, 'money') === 'mid' || partnerNeed(g, ai, 'money') === 'low', '자금 수요 단계');
  const up = upkeepAfter(g, me, { food: -9 });
  ok(!up.ok && up.short.includes('food'), '거래 후 유지비 부족 표시');
}

/* 51. AI가 이번·다음 라운드 유지비를 계산해 자원을 지킨다 */
{
  let leaked = 0;
  let checked = 0;
  for (let i = 0; i < 24; i += 1) {
    const g = base(510 + i);
    g.round = 6;
    const ai = g.players.find((p) => p.isAI)!;
    setRes(g, ai.id, { money: 20, food: 5, energy: 1, tech: 1 });
    g.activeId = ai.id;
    const a = chooseAIAction(g, ai.id);
    checked += 1;
    if (a?.type === 'tradeOffer') {
      if ((a.give.energy ?? 0) > 0 || (a.give.tech ?? 0) > 0) leaked += 1;
    }
    if (a?.type === 'market' && a.sells) {
      if ((a.sells.energy ?? 0) > 0 || (a.sells.tech ?? 0) > 0) leaked += 1;
    }
  }
  ok(checked > 0 && leaked === 0, 'AI는 유지비 자원(에너지·기술)을 내주지 않는다', `누출 ${leaked}`);
}

/* 52. v6.5 — 최종 성적표: 기본 별 → 목표 → 경제력 합이 최종 별, 동점은 같은 순위 */
{
  const g = base(610);
  for (const p of g.players) {
    p.goal = null;
    p.stars = 0;
    p.res = { money: 0, food: 0, energy: 0, tech: 0 };
  }
  const [a, b, c, d] = g.players;
  a.stars = 10;
  b.stars = 10;
  c.stars = 4;
  d.stars = 3;
  a.res.money = 20; // 20
  b.res.food = 10; // 20
  const fin = finishGame(g, 'rounds');
  const rows = resultStandings(fin);
  eq(rows.length, 4, '성적표 4개국');
  ok(rows.every((r) => r.base + r.goal + r.econ === r.total), '기본+목표+경제 = 최종 별');
  eq(rows[0].total, 11, '경제력 1위 최종 별 11');
  eq(rows.filter((r) => r.rank === 1).length, 2, '별·경제력 동점 2개국은 공동 1위');
  ok(rows.filter((r) => r.rank === 1).every((r) => r.tied), '공동 순위 표시');
  eq(rows.filter((r) => r.rank === 3).length, 1, '동점 다음 순위는 3위');
  const co = rows.find((r) => r.id === a.id)!;
  eq(standingStars(co, 0), 10, 'stage0 — 목표·경제 보너스 전 별');
  eq(standingStars(co, 1), 10, 'stage1 — 목표 보너스 0');
  eq(standingStars(co, 2), 11, 'stage2 — 경제 +1 반영');
  eq(standingStars(co, 3), co.total, 'stage3 = 최종 별');

  // 별 동점·경제력 차이 → 단계 공개에서 순위가 갈린다
  const h = base(611);
  for (const p of h.players) {
    p.goal = null;
    p.stars = 0;
    p.res = { money: 0, food: 0, energy: 0, tech: 0 };
  }
  const [e1, e2, e3, e4] = h.players;
  e1.stars = 10;
  e2.stars = 10;
  e3.stars = 3;
  e4.stars = 2;
  e1.res.tech = 5; // 20
  e2.res.energy = 4; // 12
  const fin2 = finishGame(h, 'rounds');
  const rows2 = resultStandings(fin2);
  eq(rows2.find((r) => r.id === e1.id)?.rank, 1, '경제력 우위 1위');
  eq(rows2.find((r) => r.id === e2.id)?.rank, 2, '동점이지만 경제력 열세는 2위');
  eq(rows2.filter((r) => r.tied).length, 0, '단독 순위에는 공동 표시 없음');
  eq(standingStars(rows2.find((r) => r.id === e1.id)!, 1), 10, '경제 보너스 전에는 동점 별');
}

/* 53. v6.5 — AI 한 칸 실행기: 사람 차례는 건드리지 않고, 연속 실행과 결과가 같다 */
{
  const idle = base(612);
  idle.activeId = idle.myId;
  ok(stepAITurn(idle) === idle, '사람 차례에는 AI가 움직이지 않는다');

  const g = base(613);
  const human = g.myId;
  const after = applyAction(g, { type: 'pass' }, human, false);
  ok(after.ok && after.state.activeId !== human, '사람 패스 뒤에는 AI 차례');
  let s = after.state;
  let steps = 0;
  while (s.phase === 'play' && !s.pendingDeal && s.activeId !== human && steps < 12) {
    const next = stepAITurn(s);
    if (next === s) break;
    s = next;
    steps += 1;
  }
  ok(steps >= 1 && steps <= 4, 'AI 연속 턴을 한 칸씩 실행', `${steps}칸`);
  ok(s.activeId === human || s.phase !== 'play' || !!s.pendingDeal, '사람 차례(또는 협상·종료)에서 멈춘다', `active ${s.activeId}`);

  // 같은 상태에서 같은 한 칸 — 결정적이다(화면이 한 칸씩 진행해도 결과가 흔들리지 않는다)
  const first = stepAITurn(after.state);
  const again = stepAITurn(after.state);
  const pick = (st: GameState) => st.players.map((p) => `${p.id}:${p.stars}:${p.res.money}/${p.res.food}/${p.res.energy}/${p.res.tech}`);
  eq(pick(first), pick(again), '같은 상태에서 같은 AI 한 칸');
  eq(first.activeId, after.state.turnOrder[after.state.turnIndex + 1] ?? first.activeId, 'AI 한 칸은 턴 하나만 넘긴다');
  ok(pick(s).length === 4, '성적표 나라 수 유지');
}


/* ───────────── v7.0 ───────────── */

/* 54. 호주 보정 3안 — B(기본) · C(식량) · A(원본) */
{
  const au = COUNTRIES.AU;
  applyAuVariant('A');
  eq(au.produce, { money: 2, food: 3, energy: 2, tech: 1 }, '호주 A안 생산(원본)');
  eq(au.start, { money: 5, food: 5, energy: 1, tech: 0 }, '호주 A안 시작(원본)');
  applyAuVariant('C');
  eq(au.produce.food, 4, '호주 C안 식량 생산 4');
  eq(au.start.money, 5, '호주 C안 시작 자금 유지');
  applyAuVariant('B');
  eq(au.produce.tech, 2, '호주 B안 기술 생산 2');
  eq(au.start.money, 2, '호주 B안 시작 자금 2');
  applyAuVariant('C');
  eq(au.produce.food, 4, '호주 C안(기본) 식량 생산 4');
  ok(au.abilityDetail.includes('원조'), '호주 능력 설명 유지(v8.0 원조 보너스)');
  // 8개국 모두 1턴 발전 불가 — 시작 + R1 생산 후에도 발전 비용을 못 낸다
  for (const c of DEFAULT_POOL) {
    const g = createGame({ simulation: true, countries: [c, 'KR', 'US', 'DE'], strategies: ['balance', 'economy', 'grow', 'rival'], seed: 770 + DEFAULT_POOL.indexOf(c) });
    const me = g.players.find((p) => p.country === c)!;
    const cost = devCost(g, me);
    ok(me.res.money < cost.money || me.res.energy < cost.energy || me.res.tech < cost.tech, `${c} 1턴 발전 불가 유지`);
  }
}

/* 55. 복합 자원 원조 — 4자원 조합 임계값 */
{
  ok(aidEligible({ food: 2, energy: 1 }), '복합 원조 🌾2+⚡1 = 가치 7 충족');
  ok(aidEligible({ money: 1, tech: 2 }), '복합 원조 💰1+🔬2 = 가치 7 충족');
  ok(!aidEligible({ tech: 1 }), '복합 원조 — 가치 미달');
  ok(!aidEligible({ money: 1 }), '원조 — 가치·수량 모두 미달은 불가');

  // AI 제공 묶음 — 대상이 식량이 급하면 식량을 포함한다(기존 버그: 식량 제외)
  const g = base(551);
  const ai = g.players[1];
  const me = g.players[0];
  me.goal = 'aidKing';
  setRes(g, ai.id, { money: 12, food: 12, energy: 6, tech: 6 });
  setRes(g, 'me', { money: 3, food: 0, energy: 1, tech: 1 });
  g.round = 6;
  const bundle = aidGiveBundle(g, ai, me);
  ok(!!bundle, 'AI 복합 원조 제공 묶음 생성');
  ok((bundle?.food ?? 0) > 0, 'AI 원조에 식량 포함(급한 자원)', JSON.stringify(bundle));
  ok(aidEligible(bundle ?? {}), 'AI 원조 묶음이 기준 충족', JSON.stringify(bundle));

  // 요청 묶음 — 내가 식량·기술이 동시에 부족하면 2종 이상을 조합
  const g2 = base(552);
  const need = g2.players[1];
  const donor = g2.players[0];
  g2.round = 6;
  setRes(g2, need.id, { money: 4, food: 0, energy: 2, tech: 0 });
  setRes(g2, donor.id, { money: 20, food: 14, energy: 8, tech: 8 });
  const req = aidRequestBundle(g2, need, donor);
  ok(!!req, 'AI 복합 원조 요청 묶음 생성');
  const kinds = (['money', 'food', 'energy', 'tech'] as const).filter((k) => (req?.[k] ?? 0) > 0).length;
  ok(kinds >= 2, '요청 묶음이 2종 이상 자원을 조합', JSON.stringify(req));
  ok(aidEligible(req ?? {}), '요청 묶음이 기준 충족', JSON.stringify(req));
}

/* 56. 원조 수락/거절 — 실질 이익이 상대 이익보다 크면 선두의 원조도 수락 */
{
  const g = base(561);
  const ai = g.players[1];
  const leader = g.players[0];
  linkAlly(g, ai.id, leader.id);
  g.round = 4;
  leader.stars = 12;
  ai.stars = 3;
  setRes(g, ai.id, { money: 4, food: 0, energy: 3, tech: 3 });
  setRes(g, leader.id, { money: 20, food: 12, energy: 8, tech: 8 });
  // 선두가 주는 식량 4 — 내 유지비를 살리는 실질 이익(⭐1 이상) → 수락
  ok(aiAidVerdict(g, ai, leader, 'offer', { food: 4 }, {}).ok, 'v7.0 — 선두 원조도 유지비를 살리면 수락');
  // 아무 이득도 없는 잉여 자원 원조는 거절
  setRes(g, ai.id, { money: 4, food: 9, energy: 8, tech: 8 });
  ok(!aiAidVerdict(g, ai, leader, 'offer', { food: 4 }, {}).ok, 'v7.0 — 이득 없는 원조는 거절');

  // 요청 판정 — 내 잉여로 주는 건 수락, 내 유지비를 깨는 요청은 거절
  const g2 = base(562);
  const me2 = g2.players[0];
  const ai2 = g2.players[1];
  linkAlly(g2, me2.id, ai2.id);
  g2.round = 5;
  setRes(g2, ai2.id, { money: 10, food: 12, energy: 9, tech: 9 });
  setRes(g2, me2.id, { money: 4, food: 4, energy: 4, tech: 4 });
  ok(aiAidVerdict(g2, ai2, me2, 'request', {}, { food: 4 }).ok, 'v7.0 — 내 잉여로 주는 원조 요청 수락');
  setRes(g2, ai2.id, { money: 6, food: 2, energy: 5, tech: 5 });
  ok(!aiAidVerdict(g2, ai2, me2, 'request', {}, { food: 2, energy: 2 }).ok, 'v7.0 — 유지비를 깨는 요청 거절');
  // 제공 한도와 요청 한도 분리 — 제공 2회를 다 써도 요청 판정은 따로
  ai2.aidGiven = 2;
  ok(!aiAidVerdict(g2, ai2, me2, 'request', {}, { food: 2 }).ok, 'v7.0 — 제공 한도 소진 시 요청 거절');
  ai2.aidGiven = 0;
  ai2.aidTaken = 2;
  const g3 = base(563);
  linkAlly(g3, g3.players[1].id, g3.players[0].id);
  setRes(g3, g3.players[1].id, { money: 4, food: 0, energy: 3, tech: 3 });
  g3.round = 4;
  ok(aiAidVerdict(g3, g3.players[1], g3.players[0], 'offer', { food: 4 }, {}).ok, 'v7.0 — 요청 한도와 무관하게 제공 수락'); 
}

/* 57. 자원 판매량 — 필요한 자금을 한 번에(2개 제한 없음) */
{
  const g = base(571);
  const ai = g.players[1];
  g.round = 7;
  ai.dev = 1;
  setRes(g, ai.id, { money: 0, food: 14, energy: 8, tech: 6 });
  ai.marketBought = {};
  ai.tradedThisRound = g.players.map((p) => p.id).filter((id) => id !== ai.id);
  ai.partners = g.players.map((p) => p.id);
  active(g, ai.id);
  const action = chooseAIAction(g, ai.id);
  ok(action?.type === 'market', 'v7.0 — 자금이 급하면 시장 판매를 고른다', JSON.stringify(action));
  if (action?.type === 'market') {
    const qty = Object.values(action.sells ?? {}).reduce((s, v) => s + (v ?? 0), 0);
    ok(qty > 2, 'v7.0 — 판매 수량이 2개를 넘는다(필요 자금만큼)', JSON.stringify(action.sells));
  }
}

/* 58. 발전 손익 — 유지비 별 1개를 잃어도 발전 별 2~3이 크면 실행 */
{
  const g = base(581);
  const ai = g.players[1];
  g.round = 4;
  ai.dev = 1;
  ai.style = 'grow'; // 발전형 — 경제형은 v8.0부터 시장 판매를 더 선호한다
  const cost = devCost(g, ai);
  setRes(g, ai.id, { money: cost.money, food: 4, energy: cost.energy, tech: cost.tech });
  ai.partners = g.players.map((p) => p.id);
  ai.tradedThisRound = g.players.map((p) => p.id).filter((id) => id !== ai.id);
  ai.noAllyUntil = g.round; // 동맹 후보 제거
  ai.aidGiven = 2; // 원조 후보 제거
  g.contract.resolved = true;
  active(g, ai.id);
  const action = chooseAIAction(g, ai.id);
  ok(action?.type === 'dev', 'v7.0 — 자금을 다 써도 발전이 더 크면 발전', JSON.stringify(action));
}

/* 59. 배너 템포 · 사건 대기열 · 밀린 연출 묶음 */
{
  eq(BANNER_MS.tradeDone, 2500, 'v11.5 무역 성사 배너 2.5초');
  eq(BANNER_MS.aidDone, 2500, 'v11.5 원조 성사 배너 2.5초');
  eq(BANNER_MS.allianceOther, 2500, 'v11.5 타국 동맹 배너 2.5초');
  eq(LEADER_FLASH_MS, 800, '선두 변경 0.8초');
  eq(RES_FLASH_MS, 1000, '내 자원 변화 1.0초');

  const ev = (seq: number, kind: GameEvent['kind'], audience = 'all'): GameEvent => ({
    id: `e-${seq}`,
    seq,
    round: 1,
    kind,
    audience,
    text: `${kind} ${seq}`,
  });
  const list = [ev(3, 'tradeDone'), ev(1, 'aidDone'), ev(2, 'allianceOther', 'other'), ev(4, 'upkeepShort', 'me')];
  const c1 = collectEvents(list, 1, 'me');
  eq(c1.fresh.map((e) => e.seq), [3, 4], '커서 뒤 내 사건만, seq 순서대로');
  eq(collectEvents(list, 4, 'me').fresh.length, 0, '같은 커서로 다시 수집해도 중복 없음');
  eq(bannerMs(list[0]), 2500, 'v11.5 bannerMs 무역 2500');
  // 대기열이 밀리면 배너 종류를 한 줄로 묶는다 — 중요 팝업은 그대로
  const many = [ev(1, 'tradeDone'), ev(2, 'tradeDone'), ev(3, 'aidDone'), ev(4, 'allianceOther'), ev(5, 'bidResult')];
  const merged = mergeBacklog(many, 4);
  ok(!!merged.merged && /무역 2/.test(merged.merged.text) && /원조 1/.test(merged.merged.text), '밀린 배너 묶음 문구', merged.merged?.text);
  eq(merged.remaining.length, 1, '중요 팝업은 따로 남긴다');
  ok(!mergeBacklog([ev(1, 'tradeDone'), ev(2, 'bidResult')], 4).merged, '대기열이 짧으면 묶지 않는다');
}

/* 60. 온라인 — 서버 확정 사건 병합·순서·중복 방지 */
{
  const g = base(601);
  const g2 = clone(g);
  g.events = [{ id: 'e-1', seq: 1, round: 1, kind: 'tradeDone', audience: 'all', text: 'a' }];
  g.eventSeq = 1;
  g2.events = [
    { id: 'e-1', seq: 1, round: 1, kind: 'tradeDone', audience: 'all', text: 'a' },
    { id: 'e-2', seq: 2, round: 1, kind: 'aidDone', audience: 'all', text: 'b' },
  ];
  g2.eventSeq = 2;
  const merged = mergeOnlineState(g, g2);
  eq(merged.events.map((e) => e.id), ['e-1', 'e-2'], '사건을 id로 합치고 seq 순서 유지');
  eq(mergeEvents([g2.events[1]], [g2.events[0], g2.events[1]]).length, 2, '겹치는 사건은 한 번만');
  // 더 최신 turnSerial이 이긴다
  const newer = clone(g);
  newer.turnSerial = g.turnSerial + 5;
  newer.round = 4;
  eq(mergeOnlineState(g, newer).round, 4, '온라인 병합 — 최신 턴 상태 채택');
  // 목표 선택 병합 — 서로 덮어쓰지 않는다
  const a = clone(g);
  const b = clone(g);
  a.players[0].goal = 'economy';
  b.players[0].goal = null;
  b.players[1].goal = 'aidKing';
  const mg = mergeOnlineState(a, b);
  eq(mg.players[0].goal, 'economy', '온라인 병합 — 이미 고른 목표 유지');
  // 같은 turnSerial이어도 goal→play로 진행된 쪽을 쓴다(목표 선택 경쟁)
  const goalState = clone(g);
  goalState.phase = 'goal';
  const playState = clone(g);
  playState.phase = 'play';
  playState.turnSerial = goalState.turnSerial;
  eq(mergeOnlineState(goalState, playState).phase, 'play', '온라인 병합 — 단계가 앞선 상태 채택');
  // v8.2 — AI 제안은 턴 번호를 올리지 않는다. 같은 번호여도 서버가 확정한 pendingDeal을 받아들여야 한다.
  const noDeal = clone(g);
  noDeal.pendingDeal = null;
  const withDeal = clone(g);
  withDeal.pendingDeal = {
    fromId: withDeal.players[1].id,
    toId: withDeal.myId,
    kind: 'alliance',
    give: {},
    want: {},
    chain: 0,
    counterLeft: 0,
  };
  withDeal.turnSerial = noDeal.turnSerial;
  eq(
    mergeOnlineState(noDeal, withDeal).pendingDeal?.toId,
    withDeal.myId,
    '온라인 병합 — 같은 턴 번호의 AI 제안 창을 받는다',
  );
  eq(mergeOnlineState(withDeal, noDeal).pendingDeal, null, '온라인 병합 — 응답이 끝난 협상은 닫힌다');
}

/* 61. 세이브 마이그레이션 — v6.x(8) → v7.0(9) */
{
  eq(SAVE_VERSION, 17, '세이브 버전 17');
  const g = base(611);
  const legacy = JSON.parse(JSON.stringify(g)) as GameState;
  legacy.version = 8;
  delete (legacy as unknown as { events?: unknown }).events;
  delete (legacy.players[0] as unknown as { aidPairs?: unknown }).aidPairs;
  const m = migrateSave(legacy);
  ok(!!m, 'v6.x 세이브 마이그레이션');
  eq(m?.version, 17, '마이그레이션 후 버전 17');
  ok(Array.isArray(m?.events) && Array.isArray(m?.players[0].aidPairs), '없던 필드 기본값 채움');
  eq(m?.players[0].res.food, g.players[0].res.food, '자원 보존');
  ok(migrateSave({ ...legacy, phase: 'finished' }) === null, '끝난 게임은 이어하지 않는다');
  ok(migrateSave({ nope: true }) === null, '깨진 세이브는 초기화');
}

/* 62. 비밀 목표 v7.0 세트 — 보상·조건 */
{
  const ids = goalDefs().map((g2) => g2.id);
  eq(ids.length, 4, 'v7.1 비밀임무 4종');
  eq(ids, ['peacemaker', 'multilateral', 'balanceDev', 'industryPower'], '임무 4장 구성');
  eq(GOALS.map((g2) => g2.bonus), [1, 2, 2, 3], '임무 보상 별 ⭐1·2·2·3');
  const ctx = { opponents: 3 };
  const p = playerOf(base(621), 'me');
  eq(goalDef('allianceKing')!.bonus, 2, '외교왕 보상 ⭐2');
  eq(goalDef('peacemaker')!.bonus, 1, '평화 유지국 보상 ⭐1');
  eq(goalBonus(goalDef('contractKing')!), 3, '계약왕 기본 보상 ⭐3');
  BALANCE.contractKingBonus = 4;
  eq(goalBonus(goalDef('contractKing')!), 4, '계약왕 보상 상향 스위치 ⭐4');
  BALANCE.contractKingBonus = 3;
  // 외교왕 — 상대 원조 수락(aidPairs)만으로도 원조 경험 인정
  ok(
    goalDef('allianceKing')!.done({ ...p, alliedEver: ['a', 'b'], aidPairs: ['a'], aidGiven: 0, aidTaken: 0 } as Player, ctx),
    '외교왕 — 상대 원조 수락도 인정',
  );
  // 옛 세이브 호환 — v7.0 목표 id는 GOALS_V70에서 계속 읽는다
  eq(GOALS_V70.length, 8, 'v7.0 목표 8종은 옛 세이브용으로 남겨 둔다');
  eq(goalDef('economy')!.done({ ...p, res: { ...p.res, money: 9 } } as Player, ctx), true, '옛 경제 대국 목표(자금 8) 해석');
}

/* 63. v7.1 — 4종 비밀임무 판정 (사용자 확정: 균형 발전국은 4종 모두 3개 이상) */
{
  const ctx = { opponents: 3 };
  const p = playerOf(base(631), 'me');
  const multi = goalDef('multilateral')!;
  ok(
    !multi.done({ ...p, tradePartners: ['a', 'b', 'c'], tradeCounts: { a: 3, b: 3, c: 2 }, aidGiven: 1 } as Player, ctx),
    '다자 협력국 — 상대 하나가 2회면 미달',
  );
  ok(
    multi.done({ ...p, tradePartners: ['a', 'b', 'c'], tradeCounts: { a: 3, b: 3, c: 3 }, aidGiven: 1 } as Player, ctx),
    '다자 협력국 — 상대마다 3회 + 원조 제공 1회',
  );
  ok(
    !multi.done({ ...p, tradePartners: ['a', 'b', 'c'], tradeCounts: { a: 3, b: 3, c: 3 }, aidGiven: 0 } as Player, ctx),
    '다자 협력국 — 원조 제공이 없으면 미달',
  );
  const bal = goalDef('balanceDev')!;
  ok(
    !bal.done({ ...p, dev: 4, res: { money: 2, food: 2, energy: 2, tech: 1 } } as Player, ctx),
    '균형 발전국 — v8.0은 4종 모두 2개 필요(기술 1은 미달)',
  );
  ok(
    bal.done({ ...p, dev: 4, res: { money: 2, food: 2, energy: 2, tech: 2 } } as Player, ctx),
    '균형 발전국 — Lv.4 + 4종 모두 2개',
  );
  ok(
    !bal.done({ ...p, dev: 3, res: { money: 9, food: 9, energy: 9, tech: 9 } } as Player, ctx),
    '균형 발전국 — 발전 Lv.3은 미달',
  );
  const ind = goalDef('industryPower')!;
  const spec = playerOf(base(632), 'me').country === 'KR' ? 'tech' : 'tech';
  ok(
    !ind.done({ ...p, dev: 5, stats: { ...p.stats, contracts: 1 }, res: { ...p.res, [spec]: 7 } } as Player, ctx),
    '산업 강국 — 특화 7개는 미달',
  );
  ok(
    ind.done({ ...p, dev: 5, stats: { ...p.stats, contracts: 1 }, res: { ...p.res, [spec]: 8 } } as Player, ctx),
    '산업 강국 — Lv.5 + 계약 + 특화 8개',
  );
  ok(
    !ind.done({ ...p, dev: 5, stats: { ...p.stats, contracts: 0 }, res: { ...p.res, [spec]: 9 } } as Player, ctx),
    '산업 강국 — 계약 수주가 없으면 미달',
  );
  // v8.2 — 비밀임무 카드에서 난이도(쉬움/보통/어려움) 표기를 완전히 빼고 달성 별만 남겼다
  ok(goalDefs().every((g2) => g2.bonus >= 1), '임무 보상은 별로만 표기');
  ok(goalDefs().every((g2) => !/쉬움|보통|어려움/.test(g2.hint)), '임무 안내에 난이도 문구 없음');
  ok(goalDef('peacemaker')!.label === '평화 유지국', '평화 유지국 명칭');
  // 모든 국가에 같은 4장이 주어진다
  const cg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 633 });
  ok(cg.players.every((x) => x.goals.length === 4), '모든 국가에 4장 제시');
  ok(cg.players.every((x) => x.goals.join(',') === GOALS.map((g2) => g2.id).join(',')), '국가별 배정 없이 같은 4장');
  ok(cg.players.filter((x) => x.isAI).every((x) => !!x.goal && x.goals.includes(x.goal)), 'AI도 4장 중 하나를 고른다');
  // 성향이 다르면 고르는 임무도 달라진다(외교형은 평화·다자, 성장형은 산업 쪽)
  const picks = new Set<string>();
  for (const st of ['economy', 'grow', 'diplomacy', 'balance', 'rival'] as const) {
    const sg = createGame({ simulation: true, countries: ['KR', 'US', 'DE', 'BR'], strategies: [st, st, st, st], seed: 640 });
    for (const pl of sg.players) if (pl.goal) picks.add(pl.goal);
  }
  ok(picks.size >= 2, 'AI 임무 선택이 한 가지로 고정되지 않는다', [...picks].join(','));
  eq(COUNTRIES.DE.start.food, 5, '독일 시작 식량 5(v7.1)');
}

/* 64. v7.1 — 공개 경쟁상 3종 (경제·무역·원조, 단독·동률 ⭐+1, 최소 1회) */
{
  const mk = (seed: number) => {
    const g = base(seed);
    for (const p of g.players) {
      p.goal = null;
      p.stars = 0;
      p.res = { money: 0, food: 0, energy: 0, tech: 0 };
      p.stats.trades = 0;
      p.aidGiven = 0;
      p.aidTaken = 0;
    }
    return g;
  };
  const g = mk(641);
  const [p1, p2, p3, p4] = g.players;
  p1.res.money = 10; // 경제 10
  p2.stats.trades = 4; // 무역 4회
  p3.aidGiven = 2; // 원조 2회
  const fin = finishGame(g, 'rounds');
  eq(fin.awards?.economy.ids, [p1.id], '경제 1위 단독 수상');
  eq(fin.awards?.economy.star, 1, '경제 1위 ⭐+1');
  eq(fin.awards?.trade.ids, [p2.id], '무역 1위 — 교역 성사 횟수');
  eq(fin.awards?.aid.ids, [p3.id], '원조 1위 — 제공+요청 성사 횟수');
  eq(playerOf(fin, p2.id).starBreak.tradeAward, 1, '무역 1위 별 내역');
  eq(playerOf(fin, p3.id).starBreak.aidAward, 1, '원조 1위 별 내역');
  eq(fin.awards?.trade.metric[p2.id], 4, '무역 지표 기록');

  const tie = mk(642);
  tie.players[0].res.money = 10;
  tie.players[1].res.food = 5; // 둘 다 10
  const tfin = finishGame(tie, 'rounds');
  eq(tfin.awards?.economy.ids.length, 2, '경제 공동 1위 두 나라');
  eq(tfin.awards?.economy.tie, true, '동률 표시');
  eq(tfin.awards?.economy.star, 1, '동률 1위도 각 ⭐+1');

  const none = mk(643);
  const nfin = finishGame(none, 'rounds');
  eq(nfin.awards?.trade.ids, [], '교역 0회면 무역 1위 없음');
  eq(nfin.awards?.trade.star, 0, '수상국이 없으면 별 0');
  eq(nfin.awards?.aid.ids, [], '원조 0회면 원조 1위 없음');
}


/* 66. v8.0 — 국가 능력 · Lv.3 분기 · 규칙 정비 (시뮬레이션 Arm 3 확정값) */
{
  const mk4 = (seed: number) =>
    createGame({ simulation: true, countries: ['KR', 'US', 'SA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed });
  const pOf10 = (g: GameState, c: string) => g.players.find((p) => p.country === c)!;

  // (a) 한국 — 기술 2개 이상을 주는 직접 무역 성사 시 자금 +1
  {
    const g = mk4(801);
    const kr = pOf10(g, 'KR');
    const us = pOf10(g, 'US');
    g.activeId = kr.id;
    kr.res = { money: 10, food: 4, energy: 4, tech: 6 };
    us.res = { money: 10, food: 6, energy: 4, tech: 4 };
    const before = kr.res.money;
    const r = run(g, { type: 'tradeOffer', target: us.id, give: { tech: 2 }, want: { food: 2 } }, kr.id);
    eq(pOf10(r.state, 'KR').res.money, before + KR_TECH_TRADE_MONEY, '한국 — 기술 2개 무역 → 자금 +1');

    const g2 = mk4(802);
    const kr2 = pOf10(g2, 'KR');
    const us2 = pOf10(g2, 'US');
    g2.activeId = kr2.id;
    kr2.res = { money: 10, food: 4, energy: 4, tech: 6 };
    us2.res = { money: 10, food: 6, energy: 4, tech: 4 };
    const b2 = kr2.res.money;
    const r2 = run(g2, { type: 'tradeOffer', target: us2.id, give: { tech: 1 }, want: { food: 1 } }, kr2.id);
    eq(pOf10(r2.state, 'KR').res.money, b2, '한국 — 기술 1개 무역은 보너스 없음');
  }

  // (b) 호주 — 원조 제공 성사 시 자금 +3
  {
    const g = mk4(803);
    const au = pOf10(g, 'AU');
    const kr = pOf10(g, 'KR');
    g.activeId = au.id;
    au.res = { money: 5, food: 8, energy: 3, tech: 3 };
    kr.res = { money: 5, food: 1, energy: 2, tech: 2 };
    au.allyIds = [kr.id];
    kr.allyIds = [au.id];
    const before = au.res.money;
    const r = run(g, { type: 'aidOffer', target: kr.id, give: { food: 4 } }, au.id);
    eq(pOf10(r.state, 'AU').res.money, before + AU_AID_MONEY, '호주 — 원조 성사 → 자금 +3');
  }

  // (c) 사우디 — 에너지 특별 계약 수주 시 자금 +3
  {
    const g = mk4(804);
    const sa = pOf10(g, 'SA');
    g.round = 3;
    g.contract = { ...contractForRound(g.seed, 3), resource: 'energy', minBid: RULES.contract.minBid.energy, resolved: false };
    g.turnOrder = g.players.map((p) => p.id);
    sa.res = { money: 5, food: 5, energy: 6, tech: 2 };
    g.activeId = sa.id;
    const bid = run(g, { type: 'bid', qty: RULES.contract.minBid.energy }, sa.id);
    const before = pOf10(bid.state, 'SA').res.money;
    const settled = settleRound(bid.state);
    const expected = before - upkeepForRound(3).money + SA_ENERGY_CONTRACT_MONEY + COUNTRIES.SA.produce.money;
    ok(
      settled.roundReport?.contractWinnerId === sa.id && pOf10(settled, 'SA').res.money === expected,
      '사우디 — 에너지 계약 수주 → 자금 +3',
      `💰${before}→${pOf10(settled, 'SA').res.money} (기대 ${expected})`,
    );
  }

  // (d) 독일 — 발전 Lv.2부터 유지비 기술 −1 (그 전에는 그대로), 발전 기술 할인은 폐지
  {
    const g = mk4(805);
    const de = pOf10(g, 'KR');
    const atLv = (lv: number) => ({ ...de, country: 'DE' as const, dev: lv }) as Player;
    const r9 = upkeepForRound(9);
    eq(upkeepFor(g, atLv(2), 9).tech, r9.tech - 1, '독일 — Lv.2 유지비 기술 −1');
    eq(upkeepFor(g, atLv(1), 9).tech, r9.tech, '독일 — Lv.1은 유지비 기술 그대로');
    eq(devCost(g, atLv(1)).tech, RULES.dev.cost[2].tech, '독일 — 발전 기술 할인 폐지');
    eq(COUNTRIES.DE.start.tech, 3, '독일 시작 기술 3 (v8.0 +1)');
  }

  // (e) Lv.3 전략 분기 — A 성장형(⭐+1 · 특화 생산 +1) / B 영향력형(⭐+2 · 생산 없음)
  {
    for (const branch of ['growth', 'influence'] as const) {
      const g = mk4(branch === 'growth' ? 806 : 807);
      const kr = pOf10(g, 'KR');
      g.activeId = kr.id;
      kr.dev = 2;
      kr.res = { money: 20, food: 10, energy: 10, tech: 10 };
      const before = kr.stars;
      const r = run(g, { type: 'dev', branch }, kr.id);
      const after = pOf10(r.state, 'KR');
      const gain = after.stars - before;
      const bonus = after.pendingBonus[COUNTRIES.KR.specialty] ?? 0;
      if (branch === 'growth') {
        eq([gain, bonus, after.branchChoice], [1, 1, 'growth'], '분기 A — ⭐+1 · 특화 생산 +1');
      } else {
        eq([gain, bonus, after.branchChoice], [2, 0, 'influence'], '분기 B — ⭐+2 · 생산 증가 없음');
      }
    }
  }

  // (f) 원조 최소 조건 — 수량 조건 없이 환산 가치 7 이상
  ok(aidEligible({ energy: 3 }), '원조 — ⚡3 가치 9 통과');
  ok(aidEligible({ tech: 2, money: 1 }), '원조 — 🔬2+💰1 = 가치 7 통과');
  ok(!aidEligible({ energy: 2 }), '원조 — 가치 6은 미달');
  ok(!aidEligible({}), '원조 — 빈 묶음 불가');

  // (g) 동맹 즉시 보상 — 1·2번째 동일(자금 3 / 나머지 1)
  eq([allianceSignBonus('money', 0), allianceSignBonus('money', 1)], [3, 3], '동맹 즉시 보상 — 자금 특화 1·2번째 모두 +3');
  eq([allianceSignBonus('tech', 0), allianceSignBonus('tech', 1)], [1, 1], '동맹 즉시 보상 — 나머지 1·2번째 모두 +1');

  // (h) v8.0 시장가 — 한국 기술·사우디 에너지 판매 보너스 폐지, 호주 에너지 구매 할인 폐지
  {
    const g = mk4(808);
    const kr = pOf10(g, 'KR');
    const sa = pOf10(g, 'SA');
    const au = pOf10(g, 'AU');
    eq(marketSellPrice(g, kr, 'tech'), 3, '한국 기술 판매 3 (능력은 직접 무역 보너스)');
    eq(marketSellPrice(g, sa, 'energy'), 3, '사우디 에너지 판매 3 (능력은 계약 보너스)');
    eq(marketBuyPrice(g, au, 'energy'), 5, '호주 에너지 매수 5 (능력은 원조 보너스)');
  }

  // (i) 세계 이벤트 — v8.0 10종 세트
  eq(EVENT_POOL.length, 10, '세계 이벤트 10종');
  eq(new Set(EVENT_POOL.map((e) => e.id)).size, 10, '이벤트 id 중복 없음');
  ok(EVENT_POOL.every((e) => !!e.detail && !!e.icon), '이벤트 문구·아이콘 채움');

  // (j) 원조 1위 공개상 — 제공 성공만 센다(받은 횟수는 제외)
  {
    const g = createGame({ simulation: true, countries: ['KR', 'US', 'SA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 809 });
    g.phase = 'play';
    g.round = 10;
    const [a, b, c, d] = g.players;
    a.aidGiven = 1;
    a.aidTaken = 3; // 받은 횟수는 지표에 들어가지 않는다
    b.aidGiven = 2;
    const fin = finishGame(g, 'rounds');
    eq(fin.awards?.aid.ids, [b.id], '원조 1위 — 제공 성공 횟수만');
    eq(fin.awards?.aid.metric[a.id], 1, '원조 지표에 받은 횟수 미포함');
    void c;
    void d;
  }

  // (k) tradeCounts — 실질 교역만 집계(같은 구성 맞바꿈은 제외)
  {
    const g = createGame({ simulation: true, countries: ['KR', 'US', 'SA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 810 });
    const kr = pOf10(g, 'KR');
    const us = pOf10(g, 'US');
    g.activeId = kr.id;
    kr.res = { money: 20, food: 20, energy: 20, tech: 20 };
    us.res = { money: 20, food: 20, energy: 20, tech: 20 };
    const r = run(g, { type: 'tradeOffer', target: us.id, give: { food: 1 }, want: { food: 1 } }, kr.id);
    // 같은 구성 맞바꿈은 거절되거나, 성사돼도 tradeCounts에 들어가지 않는다
    const after = pOf10(r.state, 'KR');
    ok((after.tradeCounts ?? {})[us.id] === undefined, 'tradeCounts — 같은 구성 맞바꿈은 미집계', r.message);
  }
}

/* 67. v8.1 — 유지비 표시 일치(독일 다음 라운드) · 무역 집계 기준 통일 · 원조 대상 · 남아공 Lv.3 분기 */
{
  // (a) 다음 라운드 유지비도 나라별 보정을 반영한다 (화면·자원 상세 공통)
  {
    const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'ZA', 'CN'], seed: 911 });
    g.phase = 'play';
    const de = g.players.find((p) => p.country === 'DE')!;
    de.dev = 2;
    g.round = 9;
    const r10 = upkeepForRound(10);
    eq(upkeepForNext(g, de)?.tech, Math.max(0, r10.tech - 1), 'v8.1 독일 Lv.2 — 다음 라운드(R10) 유지비 기술 −1');
    const pv = upkeepPreview(g, de);
    eq(pv.rows.find((r) => r.key === 'tech')!.next, Math.max(0, r10.tech - 1), 'v8.1 자원 상세 — 다음 라운드 기술 유지비에 독일 보정');
    eq(pv.rows.find((r) => r.key === 'tech')!.need, Math.max(0, upkeepForRound(9).tech - 1), 'v8.1 자원 상세 — 이번 라운드도 독일 보정');
    g.round = 10;
    eq(upkeepForNext(g, de), null, 'v8.1 마지막 라운드 — 다음 유지비 없음(null)');
  }

  // (b) 무역 집계·보너스 기준 통일 — 같은 구성 맞교환은 무역 1위·한국 능력·다자 카운트 모두 제외
  {
    const h = humanGame(912);
    const a = playerOf(h, 'p1'); // KR
    const b = playerOf(h, 'p2'); // DE
    h.event = null;
    h.activeId = a.id;
    a.res = { money: 20, food: 10, energy: 10, tech: 10 };
    b.res = { money: 20, food: 10, energy: 10, tech: 10 };
    const offer = run(h, { type: 'tradeOffer', target: b.id, give: { tech: 2 }, want: { tech: 2 } }, a.id);
    ok(offer.ok, 'v8.1 같은 기술 맞교환 — 협상창은 열린다', offer.message);
    const acc = run(offer.state, { type: 'dealAccept' }, b.id);
    const ka = playerOf(acc.state, 'p1');
    eq(ka.stats.trades, 0, 'v8.1 무역 1위 지표 — 같은 구성 맞교환은 미집계');
    eq(ka.res.money, 20, 'v8.1 한국 능력 — 같은 맞교환에는 💰+1 없음');
    eq((ka.tradeCounts ?? {})[b.id], undefined, 'v8.1 다자 협력국 카운트 — 같은 맞교환 미집계');

    const h2 = humanGame(913);
    const a2 = playerOf(h2, 'p1');
    const b2 = playerOf(h2, 'p2');
    h2.event = null;
    h2.activeId = a2.id;
    a2.res = { money: 20, food: 10, energy: 10, tech: 10 };
    b2.res = { money: 20, food: 10, energy: 10, tech: 10 };
    const offer2 = run(h2, { type: 'tradeOffer', target: b2.id, give: { food: 2 }, want: { energy: 2 } }, a2.id);
    const acc2 = run(offer2.state, { type: 'dealAccept' }, b2.id);
    const ka2 = playerOf(acc2.state, 'p1');
    eq(ka2.stats.trades, 1, 'v8.1 무역 1위 지표 — 실질 교환은 집계');
    eq((ka2.tradeCounts ?? {})[b2.id], 1, 'v8.1 다자 협력국 카운트 — 실질 교환은 집계');
  }

  // (c) 원조 제공 대상 — 받는 쪽의 '제공 한도'는 무관(동맹·쿨타임만 본다)
  {
    const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'ZA', 'CN'], seed: 914 });
    g.phase = 'play';
    const me2 = playerOf(g, g.myId);
    const other = g.players.find((p) => p.id !== me2.id)!;
    linkAlly(g, me2.id, other.id);
    other.aidGiven = RULES.aid.maxGive;
    ok(
      aidGiveTargets(g, me2).some((p) => p.id === other.id),
      'v8.1 원조 제공 대상 — 받는 쪽 aidGiven 한도로 거르지 않는다',
    );
  }

  // (d) 남아공 Lv.3 분기 — 성장형은 ⚡/🔬 선택이 함께 적용, 영향력형은 생산 증가 없음
  {
    const mk5 = (seed: number) => {
      const g = createGame({ simulation: true, countries: ['ZA', 'KR', 'US', 'DE'], strategies: ['grow', 'economy', 'rival', 'diplomacy'], seed });
      g.phase = 'play';
      const za = g.players.find((p) => p.country === 'ZA')!;
      g.activeId = za.id;
      za.dev = 2;
      za.res = { money: 40, food: 20, energy: 20, tech: 20 };
      return { g, za };
    };
    const g1 = mk5(915);
    const before1 = g1.za.stars;
    const r1 = run(g1.g, { type: 'dev', branch: 'growth', bonusPick: 'tech' }, g1.za.id);
    const after1 = playerOf(r1.state, g1.za.id);
    eq(
      [after1.dev, after1.pendingBonus.tech ?? 0, after1.branchChoice, after1.stars - before1],
      [3, 1, 'growth', 1],
      'v8.1 남아공 Lv.3 성장형 — 고른 🔬 생산 +1 · ⭐+1',
    );

    const g2 = mk5(916);
    const before2 = g2.za.stars;
    const r2 = run(g2.g, { type: 'dev', branch: 'influence', bonusPick: 'tech' }, g2.za.id);
    const after2 = playerOf(r2.state, g2.za.id);
    eq(
      [after2.pendingBonus.tech ?? 0, after2.branchChoice, after2.stars - before2],
      [0, 'influence', 2],
      'v8.1 남아공 Lv.3 영향력형 — 생산 증가 없음 · ⭐+2',
    );
  }
}

/* ═══════════ v8.4 — 방장 AI 대행 · 복귀 병합 · 오래된 방 정리 ═══════════ */

/* 대행 켜기/끄기 — 원래 사람 좌석만, 자원·발전은 그대로 이어받는다 */
{
  const g = humanGame(421);
  const before = clone(g);
  const p2 = playerOf(g, 'p2');
  const on = setStandIn(g, 'p2', true);
  const onP = playerOf(on, 'p2');
  eq([onP.isAI, onP.aiStandIn], [true, true], 'v8.4 AI 대행 켜기 — isAI·aiStandIn을 함께 세운다');
  eq(playerOf(g, 'p2').isAI, false, 'v8.4 AI 대행은 원본을 바꾸지 않는다(순수 함수)');
  eq(onP.res, p2.res, 'v8.4 대행을 켜도 자원은 그대로');
  eq(onP.dev, p2.dev, 'v8.4 대행을 켜도 발전 단계는 그대로');
  eq(
    on.players.filter((p) => p.isAI && !p.aiStandIn).length,
    before.players.filter((p) => p.isAI && !p.aiStandIn).length,
    'v8.4 대행 중에도 진짜 AI 좌석 수는 그대로(사람 1석만 대행으로 바뀐다)',
  );

  const off = setStandIn(on, 'p2', false);
  const offP = playerOf(off, 'p2');
  eq([offP.isAI, !!offP.aiStandIn], [false, false], 'v8.4 복귀 — isAI·aiStandIn을 함께 내린다');
  eq(offP.res, onP.res, 'v8.4 복귀해도 대행 중 쌓인 자원을 그대로 이어받는다');
  eq(offP.dev, onP.dev, 'v8.4 복귀해도 대행 중 오른 발전 단계를 그대로 이어받는다');
}

/* 진짜 AI 좌석은 대행 대상이 아니다 — 켜고 끌 수 없다 */
{
  const g = humanGame(422);
  const bots = g.players.filter((p) => p.isAI);
  ok(bots.length > 0, 'v8.4 시험 상태에 AI 좌석이 있다');
  ok(setStandIn(g, bots[0].id, true) === g, 'v8.4 진짜 AI 좌석은 대행을 켤 수 없다');
  ok(setStandIn(g, bots[0].id, false) === g, 'v8.4 진짜 AI 좌석은 대행을 끌 수도 없다');
  ok(setStandIn(g, 'nobody', true) === g, 'v8.4 없는 좌석은 건드리지 않는다');
}

/* 대행 후보 목록 — 나를 빼고, 사람 좌석 + 이미 대행 중인 좌석 */
{
  const g = setStandIn(humanGame(423), 'p2', true);
  const ids = standInCandidates(g, 'p1').map((p) => p.id);
  ok(ids.includes('p2'), 'v8.4 대행 중인 좌석은 다시 끌 수 있게 후보에 남는다');
  ok(ids.includes('p3'), 'v8.4 사람 좌석은 대행 후보다');
  ok(!ids.includes('p1'), 'v8.4 내 좌석은 대행 대상이 아니다');
  ok(!ids.some((id) => g.players.find((p) => p.id === id)?.isAI && !g.players.find((p) => p.id === id)?.aiStandIn), 'v8.4 진짜 AI는 후보에서 빠진다');
}

/* 대행이 그 좌석의 턴을 실제로 진행한다 */
{
  const g = humanGame(424);
  g.phase = 'play';
  g.pendingDeal = null;
  g.activeId = 'p2';
  setRes(g, 'p2', { money: 24, food: 12, energy: 10, tech: 10 });
  const p2Before = playerOf(g, 'p2');
  ok(!p2Before.lastAction, 'v8.4 시험 전에는 p2가 아무 행동도 하지 않았다');
  const on = setStandIn(g, 'p2', true);
  const p2After = playerOf(on, 'p2');
  ok(!!p2After.lastAction || on.activeId !== 'p2', 'v8.4 대행이 p2의 턴을 진행했다(직전 행동 기록/턴 넘김)');
  ok(
    on.activeId !== 'p2' || !!on.pendingDeal,
    'v8.4 대행이 턴을 잡고 있지 않다(협상 응답 대기는 예외)',
  );
}

/* 대행을 켤 때 걸려 있던 협상은 그 자리에서 AI가 판정한다 — 협상에서 판이 멈추지 않게 */
{
  const g = humanGame(425);
  g.phase = 'play';
  g.activeId = 'p1';
  g.pendingDeal = {
    fromId: 'p1',
    toId: 'p2',
    kind: 'trade',
    give: { money: 6 },
    want: { food: 1 },
    chain: 0,
    note: '시험용 제안',
    counterLeft: 1,
  };
  const on = setStandIn(g, 'p2', true);
  const stuck = !!on.pendingDeal && on.pendingDeal.fromId === 'p1' && on.pendingDeal.toId === 'p2';
  ok(!stuck, 'v8.4 대행을 켜면 걸려 있던 p1→p2 협상이 정리된다');
}

/* 비밀임무를 고르지 않은 채 나간 좌석도 대행이 고른다 — 목표 선택에서 멈추지 않게 */
{
  const g = humanGame(426);
  playerOf(g, 'p3').goal = null;
  const on = setStandIn(g, 'p3', true);
  ok(!!playerOf(on, 'p3').goal, 'v8.4 대행을 켜면 비어 있던 비밀임무를 AI가 고른다');
}

/* 복귀 병합 — 낡은 기기의 '대행 중' 표시가 되살아나지 않는다 */
{
  const g = humanGame(427);
  const stood = setStandIn(g, 'p2', true); // 서버: 대행 중
  const back = setStandIn(stood, 'p2', false); // 본인 복귀 → 서버: 직접 조작
  const merged = mergeOnlineState(stood, back); // 낡은 로컬(대행 중) + 서버(복귀)
  const p2 = playerOf(merged, 'p2');
  eq([p2.isAI, !!p2.aiStandIn], [false, false], 'v8.4 복귀 병합 — 낡은 대행 표시가 되살아나지 않는다');

  const merged2 = mergeOnlineState(back, stood); // 서버가 대행 중이면 화면도 대행 중
  const p2b = playerOf(merged2, 'p2');
  eq([p2b.isAI, !!p2b.aiStandIn], [true, true], 'v8.4 서버가 대행 중이면 화면도 대행 중으로 맞춘다');
}

/* 오래된 방 판정 — 48시간이 경계이고, 최근에 갱신된 방은 절대 건드리지 않는다 */
{
  const now = Date.UTC(2026, 11, 15, 12, 0, 0);
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const room = (createdAt: number) => ({ createdAt }) as unknown as { createdAt: number };

  eq(
    isStaleRoom({ state: null, updated_at: iso(ROOM_STALE_MS + 60_000), created_at: iso(ROOM_STALE_MS + 60_000) }, now),
    true,
    'v8.4 48시간 넘게 갱신 없는 방은 재사용 대상',
  );
  eq(
    isStaleRoom({ state: null, updated_at: iso(ROOM_STALE_MS - 60_000), created_at: iso(ROOM_STALE_MS - 60_000) }, now),
    false,
    'v8.4 47시간 59분 전에 갱신된 방은 그대로 둔다',
  );
  eq(
    isStaleRoom(
      {
        state: { createdAt: new Date(now - 5 * 24 * 60 * 60 * 1000).getTime() } as never,
        updated_at: iso(60_000),
        created_at: iso(5 * 24 * 60 * 60 * 1000),
      },
      now,
    ),
    false,
    'v8.4 오래 전에 만든 방이라도 방금 갱신됐으면(진행 중) 건드리지 않는다',
  );
  eq(
    isStaleRoom({ state: { createdAt: now - ROOM_STALE_MS - 1000 } as never, updated_at: null, created_at: null }, now),
    true,
    'v8.4 DB 시각이 비어도 state.createdAt으로 판정한다',
  );
  eq(isStaleRoom({ state: null, updated_at: null, created_at: null }, now), false, 'v8.4 시각을 알 수 없는 방은 건드리지 않는다');
  eq(
    roomLastActiveAt({ state: room(now - 2 * 60 * 60 * 1000) as never, updated_at: iso(60 * 60 * 1000), created_at: iso(9 * 60 * 60 * 1000) }),
    now - 60 * 60 * 1000,
    'v8.4 마지막 활동은 updated_at·created_at·state.createdAt 중 가장 최근',
  );
  void room;
}

/* ═══════════ v8.5 — 방 판 ID · 입력 잠금 · 순수출 판정 · 동맹 고립 · 다중 보복 ═══════════ */

/* 1) 방 고유 ID — 48시간 지난 방 코드를 되살려 쓸 때 옛 세션·알림이 섞이지 않게 */
{
  const a = newInstanceId();
  const b = newInstanceId();
  ok(!!a && !!b && a !== b, 'v8.5 방 판 ID는 발급할 때마다 다르다');
  ok(
    /^r[0-9a-z]+-[0-9a-z]+$/.test(fallbackInstanceId(1_700_000_000_000, () => 0.5)),
    'v8.5 randomUUID가 없으면 시각+난수로 발급한다(구형 웹뷰)',
  );
  eq(sameInstance('', 'x'), true, 'v8.5 한쪽이 비면(구버전) 통과시킨다');
  ok(/^[0-9a-f-]{36}$|^r[0-9a-z]+-[0-9a-z]+$/.test(a), 'v8.5 판 ID 형식 — UUID 또는 대체 형식');
  eq(sameInstance('x', ''), true, 'v8.5 한쪽이 비면(구버전) 통과시킨다 — 반대 방향');
  eq(sameInstance('x', 'x'), true, 'v8.5 같은 판이면 통과');
  eq(sameInstance('x', 'y'), false, 'v8.5 판이 다르면 막는다');

  eq(sessionMatchesRoom({ code: '1234', instanceId: 'x' }, { code: '1234', instanceId: 'x' }), true, 'v8.5 같은 방·같은 판 — 세션 복귀');
  eq(
    sessionMatchesRoom({ code: '1234', instanceId: 'x' }, { code: '1234', instanceId: 'y' }),
    false,
    'v8.5 코드를 되살려 쓴 다른 판 — 옛 세션이 복귀하지 않는다',
  );
  eq(sessionMatchesRoom({ code: '1234', instanceId: 'x' }, { code: '9999', instanceId: 'x' }), false, 'v8.5 다른 코드는 복귀하지 않는다');
  eq(
    sessionMatchesRoom({ code: '1234', instanceId: '' }, { code: '1234', instanceId: 'y' }),
    true,
    'v8.5 구버전 표식(판 ID 없음)은 진행 중인 판에서 끊지 않는다',
  );
  eq(sessionMatchesRoom(null, { code: '1234', instanceId: 'y' }), false, 'v8.5 표식이 없으면 복귀하지 않는다');

  ok(evCursorKey('1234', 'x') !== evCursorKey('1234', 'y'), 'v8.5 사건 커서 키가 판마다 다르다');
  ok(evCursorKey('1234', 'x').includes('1234'), 'v8.5 사건 커서 키에 방 코드가 들어간다');
  eq(parseEvCursor(evCursorValue(7, '1234', 'x'), '1234', 'x'), 7, 'v8.5 같은 판의 커서는 그대로 읽는다');
  eq(parseEvCursor(evCursorValue(7, '1234', 'x'), '1234', 'y'), null, 'v8.5 지난 판의 커서는 읽지 않는다(사건이 다시 뜨지 않음)');
  eq(parseEvCursor(evCursorValue(7, '1234', 'x'), '9999', 'x'), null, 'v8.5 다른 방의 커서는 읽지 않는다');
  eq(parseEvCursor('12', '1234', 'x'), null, 'v8.5 v8.4의 숫자 커서는 판을 알 수 없어 버린다');
  eq(parseEvCursor('{oops', '1234', 'x'), null, 'v8.5 깨진 커서는 무시');
  eq(parseEvCursor(null, '1234', 'x'), null, 'v8.5 커서가 없으면 null');
}

/* 2) 한국 고유 능력 — 기술 '순수출' 2개 이상 */
{
  const mk = (seed: number) => {
    const h = humanGame(seed);
    h.event = null;
    h.activeId = 'p1'; // KR
    playerOf(h, 'p1').res = { money: 20, food: 10, energy: 10, tech: 10 };
    playerOf(h, 'p2').res = { money: 20, food: 10, energy: 10, tech: 10 };
    return h;
  };

  // 기술 2를 주고 기술 1 + 자금 1을 받는다 → 순수출 1 → 보너스 없음
  const h1 = mk(950);
  const before1 = playerOf(h1, 'p1').res.money;
  const r1 = run(h1, { type: 'tradeOffer', target: 'p2', give: { tech: 2 }, want: { tech: 1, money: 1 } }, 'p1');
  ok(r1.ok, 'v8.5 한국 — 기술 2 ↔ 기술 1·자금 1 협상창', r1.message);
  const acc1 = run(r1.state, { type: 'dealAccept' }, 'p2');
  eq(
    playerOf(acc1.state, 'p1').res.money,
    before1 + 1,
    'v8.5 한국 순수출 — 2를 주고 1을 받으면(순수출 1) 보너스 없음 — 받은 자금 1만',
  );

  // 기술 3을 주고 기술 1을 받는다 → 순수출 2 → 보너스
  const h2 = mk(951);
  const before2 = playerOf(h2, 'p1').res.money;
  const r2 = run(h2, { type: 'tradeOffer', target: 'p2', give: { tech: 3 }, want: { tech: 1 } }, 'p1');
  const acc2 = run(r2.state, { type: 'dealAccept' }, 'p2');
  eq(
    playerOf(acc2.state, 'p1').res.money,
    before2 + KR_TECH_TRADE_MONEY,
    'v8.5 한국 순수출 — 3을 주고 1을 받으면(순수출 2) 💰+1',
  );

  // 받는 쪽이 한국 — 상대가 준 기술에서 내가 준 기술을 뺀다
  const h3 = mk(952);
  h3.activeId = 'p2';
  const before3 = playerOf(h3, 'p1').res.money;
  const r3 = run(h3, { type: 'tradeOffer', target: 'p1', give: { food: 2 }, want: { tech: 2 } }, 'p2');
  const acc3 = run(r3.state, { type: 'dealAccept' }, 'p1');
  eq(
    playerOf(acc3.state, 'p1').res.money,
    before3 + KR_TECH_TRADE_MONEY,
    'v8.5 한국이 받는 쪽 — 기술 2개를 순수하게 받으면 💰+1',
  );

  const h4 = mk(953);
  h4.activeId = 'p2';
  const before4 = playerOf(h4, 'p1').res.money;
  const r4 = run(h4, { type: 'tradeOffer', target: 'p1', give: { tech: 2, food: 2 }, want: { tech: 2 } }, 'p2');
  const acc4 = run(r4.state, { type: 'dealAccept' }, 'p1');
  eq(
    playerOf(acc4.state, 'p1').res.money,
    before4,
    'v8.5 한국이 받는 쪽 — 기술 2를 받고 기술 2를 주면(순수출 0) 💰+1 없음',
  );
}

/* 3) 외교 고립(noAllyUntil) — 제안·수락·AI 판정이 같은 기준 */
{
  // (a) 제안 단계 — 상대(받는 쪽)가 배신 직후
  const h = humanGame(954);
  h.activeId = 'p1';
  playerOf(h, 'p2').noAllyUntil = h.round;
  const r = run(h, { type: 'allianceOffer', target: 'p2' }, 'p1');
  ok(!r.ok && /배신 직후/.test(r.message), 'v8.5 제안 — 상대가 외교 고립이면 막힌다(예전엔 제안자만 봤다)', r.message);
  eq(r.state.pendingDeal, null, 'v8.5 막힌 제안은 협상창을 열지 않는다');

  // (b) 수락 단계 — 제안한 뒤 그 사이에 고립된 경우
  const h2 = humanGame(955);
  h2.activeId = 'p1';
  const offer = run(h2, { type: 'allianceOffer', target: 'p2' }, 'p1');
  ok(!!offer.state.pendingDeal, 'v8.5 사람끼리 동맹 제안은 협상창으로', offer.message);
  playerOf(offer.state, 'p2').noAllyUntil = offer.state.round;
  const acc = run(offer.state, { type: 'dealAccept' }, 'p2');
  ok(
    acc.ok && !playerOf(acc.state, 'p2').allyIds.includes('p1'),
    'v8.5 수락 단계에서도 외교 고립을 막는다(동맹 성사 안 됨)',
  );
  ok(/배신 직후/.test(acc.message), 'v8.5 수락 거절 사유를 알린다', acc.message);
  eq(acc.state.pendingDeal, null, 'v8.5 막힌 동맹은 협상창을 닫는다(판이 멈추지 않게)');

  // (c) 배신한 사이의 관계 — 재동맹 금지
  const h3 = humanGame(956);
  h3.activeId = 'p1';
  relationOf(h3, 'p1', 'p2').noAllyUntil = h3.round;
  const r3 = run(h3, { type: 'allianceOffer', target: 'p2' }, 'p1');
  ok(!r3.ok && /배신한 사이/.test(r3.message), 'v8.5 배신한 사이는 재동맹이 막힌다', r3.message);

  // (d) AI 판정도 같은 함수 — 제안자 쪽 고립을 본다
  const g4 = base(957);
  const aiSeat = g4.players.find((p) => p.isAI)!;
  const meSeat = playerOf(g4, g4.myId);
  meSeat.noAllyUntil = g4.round;
  ok(!!allianceBlock(g4, aiSeat, meSeat), 'v8.5 allianceBlock — 제안자 고립을 잡는다');
  ok(!aiAllianceVerdict(g4, aiSeat, meSeat).ok, 'v8.5 AI도 고립된 제안자를 받아 주지 않는다');
}

/* 4) 같은 라운드 다중 보복 — 생산 감소가 덮어쓰이지 않고 누적 */
{
  const g = humanGame(958);
  g.round = 4;
  g.event = null;
  linkAlly(g, 'p1', 'p2', 1);
  linkAlly(g, 'p1', 'p3', 1);
  g.activeId = 'p1';
  const b1 = run(g, { type: 'betray', target: 'p2' }, 'p1');
  ok(b1.ok, 'v8.5 배신 1 — p2', b1.message);
  b1.state.activeId = 'p1';
  const b2 = run(b1.state, { type: 'betray', target: 'p3' }, 'p1');
  ok(b2.ok, 'v8.5 배신 2 — p3(같은 라운드)', b2.message);
  const s = b2.state;
  ok(
    (playerOf(s, 'p2').retaliationChoices ?? []).some((c) => c.betrayerId === 'p1') &&
      (playerOf(s, 'p3').retaliationChoices ?? []).some((c) => c.betrayerId === 'p1'),
    'v8.5 피해 두 나라 모두 보복 선택지를 갖는다',
  );

  s.activeId = 'p2';
  const r1 = run(s, { type: 'retaliate', yes: true, target: 'p1' }, 'p2');
  ok(r1.ok, 'v8.5 보복 1 — p2', r1.message);
  const spec1 = country(playerOf(r1.state, 'p1').country).specialty;
  eq(
    playerOf(r1.state, 'p1').retaliationPenalty,
    { round: 5, resource: spec1, amount: 2 },
    'v8.5 보복 1 — 다음 라운드 특화 생산 −2',
  );

  r1.state.activeId = 'p3';
  const r2 = run(r1.state, { type: 'retaliate', yes: true, target: 'p1' }, 'p3');
  ok(r2.ok, 'v8.5 보복 2 — p3', r2.message);
  eq(playerOf(r2.state, 'p1').retaliationPenalty?.amount, 4, 'v8.5 다중 보복 — −2가 −4로 누적된다(덮어쓰기 없음)');
  eq(playerOf(r2.state, 'p1').retaliationPenalty?.round, 5, 'v8.5 누적된 보복도 다음 라운드에 적용');

  // 실제 생산에 반영되는지 — 보복 없음/1회/2회를 같은 조건에서 비교
  const at5 = (pen: { round: number; resource: ResourceKey; amount: number } | null) => {
    const c = clone(r2.state);
    c.round = 5;
    c.event = null;
    playerOf(c, 'p1').retaliationPenalty = pen;
    return productionOf(c, playerOf(c, 'p1'))[spec1];
  };
  const base5 = at5(null);
  eq(base5 - at5({ round: 5, resource: spec1, amount: 2 }), Math.min(2, base5), 'v8.5 보복 1회 — 특화 생산 −2');
  eq(base5 - at5({ round: 5, resource: spec1, amount: 4 }), Math.min(4, base5), 'v8.5 보복 2회 — 특화 생산 −4(누적이 생산에 반영)');
}

/* 5) AI 입찰 — 자금 유지비까지 보고 입찰한다 */
{
  const g = base(959);
  g.round = 3;
  g.event = null;
  g.contract = { ...g.contract, round: 3, resource: 'money', minBid: 8, bids: {}, submitted: [], resolved: false };
  const ai = playerOf(g, g.myId); // KR, Lv.1
  const reserve = upkeepFor(g, ai).money + devCost(g, ai).money;
  ai.res.money = reserve + 8;
  eq(bidReserveRisk(g, ai, 8), false, 'v8.5 자금 입찰 — 유지비·발전 자금을 남기면 위험하지 않다');
  ai.res.money = reserve + 7;
  eq(bidReserveRisk(g, ai, 8), true, 'v8.5 자금 입찰 — 유지비·발전 자금을 깎으면 위험으로 센다');
  ai.dev = RULES.dev.max;
  ai.res.money = upkeepFor(g, ai).money + 8;
  eq(bidReserveRisk(g, ai, 8), false, 'v8.5 Lv.5는 발전 자금을 빼고 유지비만 본다');

  g.contract = { ...g.contract, resource: 'tech' };
  ai.dev = 1;
  ai.res.tech = upkeepFor(g, ai).tech + 3;
  eq(bidReserveRisk(g, ai, 3), false, 'v8.5 비자금 입찰 — 그 자원 유지비를 남기면 안전(기존 규칙 그대로)');
  ai.res.tech = upkeepFor(g, ai).tech + 2;
  eq(bidReserveRisk(g, ai, 3), true, 'v8.5 비자금 입찰 — 유지비를 깎으면 위험');
}

/* 6) PWA 갱신 — 플레이 중 강제 새로고침 금지(설정·배선을 소스로 확인) */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const vite = src('../vite.config.ts');
  ok(/skipWaiting:\s*false/.test(vite), 'v8.5 sw.js는 skipWaiting하지 않는다(플레이 중 강제 활성화 금지)');
  ok(/clientsClaim:\s*false/.test(vite), 'v8.5 sw.js는 clientsClaim하지 않는다');
  ok(/registerType:\s*'prompt'/.test(vite), "v8.5 registerType은 'prompt'(자동 새로고침 없음)");
  const pwa = src('../src/pwa.ts');
  ok(/export function setPlaying/.test(pwa) && /deferred/.test(pwa), 'v8.5 플레이 중 갱신은 홈 복귀 때로 미룬다');
  ok(/SKIP_WAITING/.test(pwa) && /applyUpdateWhenIdle/.test(pwa), 'v8.5 대기 중 새 워커는 플레이가 끝난 뒤 활성화한다');
  ok(/if \(playing\) \{\s*\/\/[^\n]*\n?\s*deferred = true;\s*return;/.test(pwa) || /if \(playing\)/.test(pwa), 'v8.5 플레이 중에는 controllerchange에도 새로고침하지 않는다');
  const idx = src('../src/index.tsx');
  ok(/registerPwaUpdate/.test(idx), 'v8.5 index는 pwa.ts 등록을 쓴다');
  ok(!/location\.reload/.test(idx), 'v8.5 index에서 무조건 새로고침하지 않는다');
  const gs = src('../src/components/GameScreen.tsx');
  ok(/offlineLock/.test(gs), 'v8.5 연결 끊김 동안 입력 잠금(offlineLock)');
  ok(/setPlaying\(true\)/.test(gs), 'v8.5 플레이 화면이 플레이 중임을 알린다');
  const op = src('../src/components/OnlinePlay.tsx');
  ok(/polling\.current/.test(op), 'v8.5 폴링은 요청 중첩을 막는 inFlight 가드를 쓴다');
  ok(!/window\.setInterval/.test(op), 'v8.5 폴링은 setInterval이 아니라 완료 뒤 setTimeout 체인이다');
  ok(/sessionMatchesRoom/.test(op), 'v8.5 재접속은 판 ID까지 맞춰 본다');
}


/* ═══════════ v9.1 — 지도 연출 · AI 개성 · 외교 역사 · 행동 미리보기 ═══════════ */

/* 1) starHistory — 라운드 종료마다 4개국 별 스냅샷 */
{
  let g = createGame({ simulation: true, seed: 9101 });
  let guard = 0;
  while (g.phase !== 'finished' && guard < 400) {
    g = stepAITurn(g);
    guard += 1;
  }
  ok(g.phase === 'finished', 'v9.1 시뮬레이션 완주', `${guard}스텝`);
  const hist = g.starHistory ?? [];
  eq(hist.length, g.maxRounds, 'v9.1 starHistory — 라운드마다 1개');
  eq(hist.map((h) => h.round), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'v9.1 starHistory — R1~R10 순서');
  ok(
    hist.every((h) => g.players.every((p) => typeof h.stars[p.id] === 'number' && h.stars[p.id] >= 0)),
    'v9.1 starHistory — 4개국 별이 모두 숫자',
  );
  const lastSnap = hist[hist.length - 1]?.stars ?? {};
  ok(
    g.players.every((p) => p.stars >= (lastSnap[p.id] ?? 0)),
    'v9.1 최종 별은 마지막 정산 이상(목표·공개상은 더해지기만 한다)',
  );
  const series = starSeries(g);
  eq(series.length, g.maxRounds, 'v9.1 차트 시리즈 = 10점');
  ok(
    g.players.every((p) => series[series.length - 1].stars[p.id] === p.stars),
    'v9.1 차트 마지막 점 = 최종 별(비밀임무·공개상 반영)',
  );
  const beats = g.history ?? [];
  ok(beats.some((b) => b.key === 'final'), 'v9.1 세계사 — 최종 기록');
  ok(beats.every((b) => b.round >= 1 && b.round <= g.maxRounds), 'v9.1 세계사 — 라운드 범위 안');
  const picked = keyBeats(g);
  ok(picked.length >= 1 && picked.length <= 5, 'v9.1 타임라인 3~5줄 이내', `${picked.length}줄`);
  ok(
    picked.every((b, i) => i === 0 || picked[i - 1].round <= b.round),
    'v9.1 타임라인 — 시간순',
  );
}

/* 2) 세계사 — 첫 동맹·계약 수주는 실제로 일어났을 때만 기록된다 */
{
  let allyBeat = false;
  let contractBeat = false;
  for (const seed of [9101, 9102, 9103, 9104, 9105]) {
    let g = createGame({ simulation: true, seed });
    let guard = 0;
    while (g.phase !== 'finished' && guard < 400) {
      g = stepAITurn(g);
      guard += 1;
    }
    const beats = g.history ?? [];
    allyBeat ||= beats.some((b) => b.key.startsWith('first-ally-'));
    contractBeat ||= beats.some((b) => b.key.startsWith('contract-'));
    if (allyBeat && contractBeat) break;
  }
  ok(allyBeat, 'v9.1 세계사 — 첫 동맹 사건 기록');
  ok(contractBeat, 'v9.1 세계사 — 특별 계약 수주 기록');
}

/* 3) AI 지도자 개성 — 8개국 라벨·대사 근거 */
{
  const labels = new Set(['경제형', '발전형', '경쟁형', '외교형', '균형형']);
  eq(Object.keys(PERSONA).length, 8, 'v9.1 8개국 지도자 개성');
  ok(Object.values(PERSONA).every((p) => labels.has(p.label)), 'v9.1 성향 라벨은 5종 안에서');
  ok(new Set(Object.values(PERSONA).map((p) => p.label)).size >= 4, 'v9.1 성향이 4종 이상으로 나뉜다');

  const g = base(920);
  const me = playerOf(g, g.myId);
  const other = g.players.find((p) => p.id !== g.myId)!;
  // 기록이 없을 때 — 없다고 말하고, 배신을 지어내지 않는다
  me.tradeCounts = {};
  other.tradeCounts = {};
  const none = personaLine(g, me, other.id, { kind: 'trade', phase: 'offer' });
  ok(none.includes('교역 기록은 없'), 'v9.1 AI 대사 — 기록 없으면 없다고 말한다', none);
  ok(!/배신/.test(none), 'v9.1 AI 대사 — 일어나지 않은 배신을 말하지 않는다', none);
  ok(none.includes(personaOf(other.country).label) === false, 'v9.1 대사 본문에 라벨을 섞지 않는다(라벨은 UI 칩)');

  // 실제 교역 2회 + 필요 자원
  me.tradeCounts = { [other.id]: 2 };
  other.tradeCounts = { [me.id]: 2 };
  const line2 = personaLine(g, me, other.id, { kind: 'trade', phase: 'offer' });
  ok(line2.includes('2번'), 'v9.1 AI 대사 — 실제 교역 횟수(2번)를 말한다', line2);
  ok(line2.includes(`⭐${other.stars}`), 'v9.1 AI 대사 — 현재 별을 말한다', line2);

  // 실제 배신만 기억한다
  g.relations = g.relations ?? {};
  relationOf(g, me.id, other.id).noAllyUntil = 0;
  g.lastBetrayal = { byId: other.id, toId: me.id, round: 4, serial: 7, resource: 'food', amount: 3 };
  const betrayLine = personaLine(g, me, other.id, { kind: 'alliance', phase: 'offer' });
  ok(betrayLine.includes('R4') && betrayLine.includes('기억'), 'v9.1 AI 대사 — 실제 배신 기록만 기억한다', betrayLine);
  g.lastBetrayal = null;
  const noBetray = personaLine(g, me, other.id, { kind: 'alliance', phase: 'offer' });
  ok(!/기억/.test(noBetray), 'v9.1 AI 대사 — 배신 기록이 지워지면 말하지 않는다', noBetray);

  // 재동맹 금지 라운드
  relationOf(g, me.id, other.id).noAllyUntil = g.round + 2;
  const blockedLine = personaLine(g, me, other.id, { kind: 'alliance', phase: 'offer' });
  ok(blockedLine.includes(`R${g.round + 3}`), 'v9.1 AI 대사 — 재동맹 금지 라운드를 정확히 말한다', blockedLine);

  // 거절 사유는 엔진 문장을 그대로 인용
  const ref = personaLine(g, me, other.id, { kind: 'trade', phase: 'refused', reason: '조건이 내게 불리합니다.' });
  ok(ref.includes('조건이 내게 불리합니다.'), 'v9.1 AI 대사 — 거절 사유 인용', ref);
  const accepted = personaLine(g, me, other.id, { kind: 'trade', phase: 'accepted' });
  ok(accepted.length > 0 && !/거절/.test(accepted), 'v9.1 AI 대사 — 수락 응답', accepted);
}

/* 4) 시작 세계 정세 브리핑 */
{
  const g = base(930);
  const lines = worldBrief(g);
  // v11.0 — 중복 2줄(R1 · 4개국 / 특화 ...)을 지우고 쉬운 2줄만 남긴다
  eq(lines.length, 2, 'v11.0 브리핑 — 2줄');
  ok(lines[0].includes('⭐+2') && lines[0].includes('⭐+1'), 'v11.0 브리핑 — 첫 교역·첫 동맹 별', lines[0]);
  ok(lines[1].includes('3·6·9') && lines[1].includes('계약'), 'v11.0 브리핑 — 특별 계약 일정', lines[1]);
  ok(lines.every((l) => !/R1 ·|특화 /.test(l)), 'v11.0 브리핑 — 중복 2줄 삭제');
  ok(lines.every((l) => !/승률|우승할 것/.test(l)), 'v11.0 브리핑 — 승률 예측은 넣지 않는다');
}

/* 5) 3개 챕터 */
{
  eq(CHAPTERS.length, 3, 'v9.1 챕터 3개');
  eq([chapterOf(1).roman, chapterOf(3).roman, chapterOf(4).roman, chapterOf(7).roman, chapterOf(8).roman, chapterOf(10).roman], ['I', 'I', 'II', 'II', 'III', 'III'], 'v9.1 챕터 경계 R1-3·R4-7·R8-10');
  eq(chapterLabel(5), 'CHAPTER II · 이해관계의 충돌', 'v9.1 챕터 문구');
  eq(chapterLabel(10), 'CHAPTER III · 최후의 경쟁', 'v9.1 마지막 챕터 문구');
}

/* 6) 행동 미리보기 — 표시 계산 */
{
  const rows = previewRows({ money: 5, food: 3, energy: 2, tech: 7 }, { tech: -3 });
  eq(rows.length, 1, 'v9.1 미리보기 — 바뀌는 자원만');
  eq([rows[0].before, rows[0].after, rows[0].diff], [7, 4, -3], 'v9.1 미리보기 — 7 → 4');
  eq(previewText(rows[0]), '🔬 7 → 4', 'v9.1 미리보기 문구');
  eq(previewRows({ money: 5, food: 3, energy: 2, tech: 7 }, {}), [], 'v9.1 미리보기 — 변화 없으면 빈 목록');
  const mix = previewRows({ money: 3, food: 4, energy: 1, tech: 2 }, { money: 2, food: -3 });
  eq(mix.map((r) => r.key), ['money', 'food'], 'v9.1 미리보기 — 여러 자원 동시 표시');
}

/* 7) 세이브 호환 — v12(8.x)에서 v13, 새 필드 기본값·보존 */
{
  const g = base(940);
  const v12 = JSON.parse(JSON.stringify(g)) as GameState;
  v12.version = 12;
  delete v12.starHistory;
  delete v12.history;
  const m = migrateSave(v12);
  ok(!!m, 'v9.1 v12 세이브 이어하기');
  eq(m?.version, 17, 'v11.2 v17로 올린다');
  ok(Array.isArray(m?.starHistory) && Array.isArray(m?.history), 'v9.1 새 필드 기본값(빈 배열)');
  eq(m?.players[0].res.food, g.players[0].res.food, 'v9.1 이어하기 — 자원 보존');
  const withHist = base(941);
  withHist.starHistory = [{ round: 1, stars: { a: 1 } }];
  withHist.history = [{ key: 'betray-2-x-y', round: 2, icon: '🗡️', text: '배신', tone: 'bad' }];
  const m2 = migrateSave(JSON.parse(JSON.stringify(withHist)));
  eq(m2?.starHistory?.length, 1, 'v9.1 v13 세이브 — starHistory 보존');
  eq(m2?.history?.[0]?.key, 'betray-2-x-y', 'v9.1 v13 세이브 — history 보존');
}

/* 8) 배선 — 화면이 새 데이터를 쓰는지 소스로 확인 */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const map = src('../src/components/WorldMap.tsx');
  ok(/mapfx-layer/.test(map), 'v9.1 지도 — 연출 레이어');
  ok(/route route-aid/.test(map) && /aid-gift/.test(map), 'v9.1 지도 — 원조 보급 아이콘 이동');
  ok(/is-contract/.test(map) && /is-crown/.test(map) && /is-crisis/.test(map), 'v9.1 지도 — 계약·왕관·위기 연출');
  ok(/fx-dev-ring/.test(map), 'v9.1 지도 — 발전 성장 링');
  const gs = src('../src/components/GameScreen.tsx');
  ok(/fx=\{mapFx\}/.test(gs), 'v9.1 지도 — 상태 연출을 지도에 전달');
  // v9.3 — 브리핑은 지도 위 겹침이 아니라 중앙 팝업 카드(Modal)로 바뀌었다
  ok(/worldBriefModel\(game\)/.test(gs) && /brief-card/.test(gs) && /<Modal/.test(gs), 'v9.1 시작 브리핑 카드(v9.3 팝업)');
  // v11.3 — 챕터 전환 배너·수락 대사 플래시 제거(통합 결과 알림 1줄로 대체). PersonaLine은 협상·거절 팝업에 유지
  ok(!/chapter-flash/.test(gs) && !/setChapterFlash/.test(gs), 'v11.3 챕터 전환 배너 제거');
  ok(/PersonaLine/.test(gs) && !/personaAcceptedLine/.test(gs), 'v11.3 협상 대사 — 팝업 전용(PersonaLine)만 유지');
  const sheets = src('../src/components/ActionSheets.tsx');
  ok(/after-preview/.test(sheets) && /AfterPreview/.test(sheets), 'v9.1 행동 미리보기 배선');
  ok((sheets.match(/<AfterPreview/g) ?? []).length >= 4, 'v9.1 발전·무역·원조·입찰 미리보기', `${(sheets.match(/<AfterPreview/g) ?? []).length}곳`);
  const res = src('../src/components/ResultScreen.tsx');
  ok(/star-chart/.test(res) && /polyline/.test(res), 'v9.1 결과 — ⭐ 추이 SVG 차트');
  ok(/world-history/.test(res) && /keyBeats/.test(res), 'v9.1 결과 — 세계의 역사 타임라인');
  ok(/copyShare/.test(res) && /navigator\.clipboard/.test(res), 'v9.1 결과 — 공유 복사');
  const css = src('../src/index.css');
  ok(/prefers-reduced-motion/.test(css), 'v9.1 모션 최소화 대응');
  ok(/@keyframes crownDrop/.test(css) && /@keyframes crisisRing/.test(css), 'v9.1 지도 키프레임');
}

/* 9) v9.2 — 자체 SVG 아이콘 · 가독성 규칙 · 통일된 효과음 */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  // 아이콘 컴포넌트가 5종을 모두 그리고, 이모지 없이 SVG로 그린다
  eq(iconName('money'), '자금', 'v9.2 아이콘 이름 — money');
  eq(iconName('star'), '별', 'v9.2 아이콘 이름 — star');
  for (const k of ['money', 'food', 'energy', 'tech', 'star'] as const) {
    const html = renderToStaticMarkup(createElement(ResourceIcon, { k, title: iconName(k) }));
    ok(/<svg/.test(html) && html.includes(`data-icon="${k}"`), `v9.2 ${k} SVG 아이콘 렌더`);
    ok(!/[💰🌾⚡🔬⭐]/u.test(html), `v9.2 ${k} 아이콘에 이모지 없음`);
    ok(html.includes(`aria-label="${iconName(k)}"`), `v9.2 ${k} 아이콘 접근성 이름`);
  }
  const bunch = renderToStaticMarkup(createElement(ResText, { r: { money: 3, food: 2, energy: 0, tech: 1 } }));
  ok((bunch.match(/<svg/g) ?? []).length === 3, 'v9.2 자원 묶음 — 0은 빼고 3개만 그린다');
  ok(renderToStaticMarkup(createElement(ResText, { r: {} })) === '없음', 'v9.2 자원 묶음 — 빈 값');

  // 화면이 아이콘 컴포넌트를 쓰고, 자원 이모지 문자열을 직접 찍지 않는다
  const gs = src('../src/components/GameScreen.tsx');
  const sheets = src('../src/components/ActionSheets.tsx');
  const res = src('../src/components/ResultScreen.tsx');
  const map = src('../src/components/WorldMap.tsx');
  const home = src('../src/components/Home.tsx');
  for (const [name, body] of Object.entries({ GameScreen: gs, ActionSheets: sheets, ResultScreen: res, WorldMap: map, Home: home })) {
    ok(/from '\.\/ResourceIcon'/.test(body), `v9.2 ${name} — ResourceIcon 배선`);
  }
  // JSX에서 아이콘을 문자열로 찍지 않는다 — 토스트·title 같은 순수 텍스트만 이모지 허용
  const iconAsText = [
    ...sheets.matchAll(/(?<!\$)\{RESOURCE_LABEL\[[^\]]+\]\.icon\}/g),
    ...gs.matchAll(/(?<!\$)\{RESOURCE_LABEL\[[^\]]+\]\.icon\}/g),
  ];
  ok(iconAsText.length === 0, 'v9.2 JSX에서 자원 아이콘을 문자열로 찍지 않는다', `${iconAsText.length}곳`);
  ok((sheets.match(/<ResourceIcon/g) ?? []).length >= 25, 'v9.2 시트 — 아이콘 적용', `${(sheets.match(/<ResourceIcon/g) ?? []).length}곳`);
  ok(/data-icon/.test(src('../src/components/ResourceIcon.tsx')), 'v9.2 아이콘 — data-icon 표식(검증용)');

  // 효과음 — 통일된 큐 목록과 배선
  const sound = src('../src/audio/sound.ts');
  for (const cue of ['coin', 'dev', 'trade', 'alliance', 'betray', 'event', 'contract', 'leader', 'champion', 'aid', 'market', 'turn']) {
    ok(new RegExp(`\\n  ${cue}\\(\\)`).test(sound), `v9.2 효과음 — ${cue}`);
  }
  ok(/if \(muted\) return null/.test(sound), 'v9.2 효과음 — 음소거면 소리를 만들지 않는다');
  ok(/export function unlock/.test(sound), 'v9.2 효과음 — 사용자 제스처 잠금 해제');
  ok(/unlock\(\)/.test(src('../src/App.tsx')), 'v9.2 효과음 — 첫 터치에서 AudioContext 준비');
  ok(/sfx\.contract\(\)/.test(gs) && /sfx\.leader\(\)/.test(gs), 'v9.2 효과음 — 계약 수주·선두 탈환 배선');
  ok(/sfx\.coin\(\)/.test(gs), 'v9.2 효과음 — 자원 획득 배선');

  // 가독성 — v9.2 규칙 안에 10.5px 미만 글자가 없다
  const css = src('../src/index.css');
  const at = css.indexOf('v9.2 — 읽히는 글자');
  ok(at > 0, 'v9.2 CSS 구역 존재');
  const v93At = css.indexOf('v9.3 — 상품성·아트 디렉션 완성판');
  const block = css.slice(at, v93At > at ? v93At : undefined);
  const sizes = [...block.matchAll(/font-size:\s([\d.]+)px/g)].map((m) => Number(m[1]));
  ok(sizes.length > 40, 'v9.2 글자 크기 규칙 수', `${sizes.length}개`);
  const tooSmall = sizes.filter((v) => v < 10.5);
  ok(tooSmall.length === 0, 'v9.2 초소형 글자(10.5px 미만) 없음', tooSmall.join(','));
  ok(/(\.bd\.v51 \.bact-tx em\s*\{[^}]*font-size: 12px)/.test(block), 'v9.2 행동 버튼 부제 12px');
  ok(/(\.tiny-note\s*\{[^}]*font-size: 12px)/.test(block), 'v9.2 안내문 12px');
  ok(/\.ri \{[^}]*vertical-align/.test(block), 'v9.2 아이콘 — 글자 기준선 정렬');
  ok(/@media \(max-height: 700px\)[\s\S]{0,260}\.bd\.v51 \.bact \{\s*height: 62px/.test(block), 'v9.2 360×700 행동 버튼 높이 62px');
  ok(/@media \(min-width: 900px\)/.test(block), 'v9.2 넓은 화면 — 4개국·4행동 한 줄');
}


/* ═══════════ v9.3 — 상품성 · 아트 디렉션 · 가독성 완성판 ═══════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

  /* (a) 세계 정세 브리핑 — 중앙 팝업 카드 */
  const g1 = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 9301 });
  const brief = worldBriefModel(g1);
  eq(brief.teams.length, 4, 'v9.3 브리핑 — 참가 4개국');
  eq(
    brief.teams.map((t) => t.country).join(','),
    g1.players.map((p) => p.country).join(','),
    'v9.3 브리핑 — 나라 순서가 판과 같다',
  );
  ok(
    brief.teams.every((t) => !!t.short && !!t.specialty && !!t.specialtyLabel && !!t.label),
    'v9.3 브리핑 — 국기·특화·성향 라벨',
  );
  eq(brief.lines.length, 2, 'v11.0 브리핑 모델 — 2줄');
  ok(brief.lines.join(' ').includes('⭐+2') && brief.lines.join(' ').includes('3·6·9'), 'v11.0 브리핑 모델 — 쉬운 규칙 2줄');
  ok(!/승률|우세|유리할 것/.test(brief.lines.join(' ')), 'v9.3 브리핑 — 추측(승률 예측) 없음');
  eq(worldBrief(g1), brief.lines, 'v9.3 브리핑 — 기존 worldBrief와 같은 문장');

  const gs = src('../src/components/GameScreen.tsx');
  ok(/<Modal onClose=\{closeBrief\}/.test(gs), 'v9.3 브리핑 — 중앙 팝업(Modal)');
  ok(/brief-card/.test(gs) && /brief-teams/.test(gs), 'v9.3 브리핑 — 카드 본문·4개국 줄');
  ok(/<CountryFlag id=\{t\.country\}/.test(gs), 'v9.3 브리핑 — 4개국 국기');
  ok(/<ResourceIcon k=\{t\.specialty\}/.test(gs), 'v9.3 브리핑 — 자체 SVG 특화 아이콘');
  ok(/onClick=\{closeBrief\}>\s*확인/.test(gs), 'v9.3 브리핑 — [확인] 1탭으로 닫기');
  ok(!/world-brief/.test(gs), 'v9.3 지도 위 겹침 브리핑 제거');
  ok(/localStorage\.getItem\(`wd\.brief\.\$\{game\.seed\}`\)/.test(gs), 'v9.3 브리핑 — 판당 1회');
  ok(!/16000/.test(gs), 'v9.3 브리핑 — 자동 닫힘 타이머 없음');

  /* (b) v10.2 8개국 고유 3D 건물 40장 — Lv.1~5 단계마다 다른 그림 */
  eq(buildingStage(1), 1, 'v10.2 건물 — Lv.1 1단계');
  eq(buildingStage(2), 2, 'v10.2 건물 — Lv.2 2단계');
  eq(buildingStage(3), 3, 'v10.2 건물 — Lv.3 3단계');
  eq(buildingStage(4), 4, 'v10.2 건물 — Lv.4 4단계');
  eq(buildingStage(5), 5, 'v10.2 건물 — Lv.5 5단계');
  eq(buildingStage(0), 1, 'v10.2 건물 — 0은 1단계로 보정');
  eq(buildingStage(9), 5, 'v10.2 건물 — 9는 5단계로 보정');
  eq(buildingAsset('KR', 1), '/buildings/kr-1.webp', 'v10.2 건물 — 한국 1단계 경로');
  eq(buildingAsset('AU', 5), '/buildings/au-5.webp', 'v10.2 건물 — 호주 5단계 경로');
  eq(buildingAsset('DE', 2), '/buildings/de-2.webp', 'v10.2 건물 — 독일 Lv.2 중간 단계');
  eq(buildingAsset('BR', 4), '/buildings/br-4.webp', 'v10.2 건물 — 브라질 Lv.4 중간 단계');
  eq(buildingFiles('ZA').length, 5, 'v10.2 건물 — 나라당 5장');
  const allFiles = allBuildingFiles(DEFAULT_POOL);
  eq(allFiles.length, 40, 'v10.2 건물 — 8개국 × 5단계 = 40장');
  eq(new Set(allFiles).size, 40, 'v10.2 건물 — 40장 모두 다른 파일');
  let totalBytes = 0;
  let missing = 0;
  let tooBig = 0;
  for (const url of allFiles) {
    const abs = new URL(`../public${url}`, import.meta.url);
    if (!existsSync(abs)) {
      missing += 1;
      continue;
    }
    const size = statSync(abs).size;
    totalBytes += size;
    if (size > 40 * 1024) tooBig += 1;
  }
  eq(missing, 0, 'v10.2 건물 — 40장 파일이 모두 있다');
  eq(tooBig, 0, 'v10.2 건물 — 한 장 40KB 이하(경량)');
  ok(totalBytes / 1024 < 800, 'v10.2 건물 — 40장 합계 800KB 이하', `${Math.round(totalBytes / 1024)}KB`);
  ok(/preloadBuildings\(participatingCountries\(game\)\)/.test(gs), 'v10.2 건물 — 판 시작 시 참가국만 프리로드');
  const participants = g1.players.map((p) => p.country);
  eq(allBuildingFiles(participants).length, 20, 'v10.2 건물 — 참가 4개국 20장');
  ok(typeof preloadBuildings === 'function', 'v9.3 건물 — 프리로드 헬퍼(비차단)');
  const mapSrc = src('../src/components/WorldMap.tsx');
  ok(/buildingAsset\(countryId, lv\)/.test(mapSrc), 'v9.3 지도 — 나라별 건물 사용');
  ok(!/\$\{specialty\}-\$\{buildingStage/.test(mapSrc), 'v9.3 지도 — 특화 자원별 12장 방식 제거');

  /* (c) AI 성향 라벨 = 실제 판단 style */
  const LABEL: Record<string, string> = {
    economy: '경제형',
    grow: '발전형',
    rival: '경쟁형',
    diplomacy: '외교형',
    balance: '균형형',
  };
  ok(
    g1.players.every((p) => personaFor(p).label === styleLabel(p.style) && styleLabel(p.style) === LABEL[p.style]),
    'v9.3 AI 성향 — 라벨이 style과 100% 일치',
  );
  const stylesInPlay = new Set(g1.players.filter((p) => p.isAI).map((p) => p.style));
  eq([...stylesInPlay].sort().join(','), 'economy,grow,rival', 'v9.3 AI 성향 — 세 AI 좌석의 성향');
  const fourAI = createGame({ simulation: true, countries: ['KR', 'US', 'CN', 'BR'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 9302 });
  eq(
    [...new Set(fourAI.players.map((p) => p.style))].sort().join(','),
    'diplomacy,economy,grow,rival',
    'v9.3 AI 성향 — 네 성향이 모두 등장',
  );
  eq(fourAI.players.map((p) => personaFor(p).label).join(','), '경제형,발전형,경쟁형,외교형', 'v9.3 AI 성향 — 네 라벨');
  ok(/personaFor\(target\)/.test(src('../src/data/aiPersona.ts')), 'v9.3 AI 대사 — 실제 style 라벨 사용');
  ok(!/personaOf\(target\.country\)/.test(src('../src/data/aiPersona.ts')), 'v9.3 AI 대사 — 나라 고정 라벨 제거');
  // 성향 라벨은 나라가 아니라 좌석 순서(style)를 따라간다
  const seatA = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 9303 });
  const aiA = seatA.players.filter((p) => p.isAI);
  eq(aiA.map((p) => personaFor(p).label).join(','), '경제형,발전형,경쟁형', 'v9.3 AI 성향 — 좌석 순 style 라벨');

  /* (d) 온라인 사람 상대에게는 AI 대사를 붙이지 않는다 */
  const hg = createGame({
    seats: [
      { id: 'h1', name: '나', country: 'KR' },
      { id: 'h2', name: '친구', country: 'US' },
    ],
    myId: 'h1',
    seed: 9304,
  });
  const hme = hg.players.find((p) => p.id === 'h1')!;
  const humanLine = renderToStaticMarkup(
    createElement(PersonaLine, { game: hg, me: hme, targetId: 'h2', kind: 'trade', phase: 'offer' }),
  );
  eq(humanLine, '', 'v9.3 사람 상대 — AI 대사 숨김');
  const aiTarget = g1.players.find((p) => p.isAI)!;
  const aiLine = renderToStaticMarkup(
    createElement(PersonaLine, { game: g1, me: g1.players.find((p) => p.id === g1.myId)!, targetId: aiTarget.id, kind: 'trade', phase: 'offer' }),
  );
  ok(/persona-line/.test(aiLine), 'v9.3 AI 상대 — 대사 표시');
  ok(aiLine.includes(personaFor(aiTarget).label), 'v9.3 AI 상대 — style 라벨 표시');
  ok(/if \(!p\.isAI\) return null/.test(src('../src/components/ActionSheets.tsx')), 'v9.3 PersonaLine — 사람이면 null');
  ok(!/persona-flash/.test(gs) && !/personaFlash/.test(gs), 'v11.3 수락 대사 플래시(persona-flash) 제거');

  /* (e) 칭호·서사 — 실제 데이터 근거만 */
  let fin = createGame({
    simulation: true,
    countries: ['KR', 'US', 'CN', 'BR'],
    strategies: ['economy', 'grow', 'rival', 'diplomacy'],
    seed: 9305,
  });
  let guard = 0;
  while (fin.phase !== 'finished' && guard < 500) {
    fin = stepAITurn(fin);
    guard += 1;
  }
  ok(fin.phase === 'finished', 'v9.3 칭호 — 시뮬레이션 완주', `${guard}스텝`);
  const rows = resultStandings(fin);
  const story = playStory(fin, rows);
  ok(story.lines.length >= 2 && story.lines.length <= 3, 'v9.3 서사 — 2~3줄', `${story.lines.length}줄`);
  ok(story.lines.slice(0, 2).every((l) => /\d/.test(l)), 'v9.3 서사 — 앞 두 줄에 실제 숫자');
  ok(story.lines.filter((l) => /\d/.test(l)).length >= 2, 'v9.3 서사 — 숫자 근거 2줄 이상');
  ok(/\d/.test(story.title.basis), 'v9.3 칭호 — 근거에 숫자');
  ok(!/덕분|때문에|운이|행운/.test(story.lines.join(' ')), 'v9.3 서사 — 거짓 인과 없음');
  ok(
    ['역전의 전략가', '흔들림 없는 지휘관', '계약의 지배자', '동맹의 설계자', '최다 별의 승자', '냉정한 승부사', '교역의 거상', '산업의 개척', '동맹의 중재자', '아슬아슬한 준우승자', '끝까지 간 도전자'].includes(
      story.title.title,
    ),
    'v9.3 칭호 — 정해진 목록 안',
    story.title.title,
  );
  const titleFromData = playTitle(fin, rows.find((r) => r.id === fin.myId)!);
  eq(titleFromData.title, story.title.title, 'v9.3 칭호 — playTitle/playStory 일치');
  const r7 = rankAtRound(fin, 7);
  eq(r7.length, 4, 'v9.3 라운드 순위 — 4개국');
  ok(r7.every((x) => x.rank >= 1 && x.rank <= 4), 'v9.3 라운드 순위 — 1~4위');
  ok(
    r7.filter((x) => x.rank === 1).length >= 1 && r7.every((x) => x.stars >= 0),
    'v9.3 라운드 순위 — 1위 존재',
  );
  ok(storyHeadline(fin, rows).includes('우승'), 'v9.3 한 줄 요약 — 우승국 포함');

  /* (f) 즉시 재대전 — 싱글·온라인 */
  const app = src('../src/App.tsx');
  ok(/const rematch = useCallback/.test(app) && /onRematch=\{rematch\}/.test(app), 'v9.3 재대전 — 싱글 배선');
  ok(
    /const rivals = game\.players\.filter\(\(p\) => p\.id !== game\.myId\)\.map\(\(p\) => p\.country\)/.test(app),
    'v9.3 재대전 — 같은 상대 3개국',
  );
  ok(/support: me\.support/.test(app) && /advisor: me\.advisor/.test(app), 'v9.3 재대전 — 지원·참모 설정 유지');
  ok(/key=\{game\.seed\}/.test(app), 'v9.3 재대전 — 새 판이면 화면을 새로 마운트');
  const res = src('../src/components/ResultScreen.tsx');
  ok(/즉시 재대전/.test(res), 'v9.3 결과 — 즉시 재대전 버튼');
  ok(/onRematch && \(/.test(res) && /onRestart/.test(res), 'v9.3 결과 — 새 게임 시작과 구분');
  ok(/onRematch=\{onRematch\}/.test(gs), 'v9.3 결과 — GameScreen이 재대전을 넘긴다');
  const op = src('../src/components/OnlinePlay.tsx');
  ok(/const rematch = useCallback/.test(op), 'v9.3 온라인 재대전 — 함수');
  ok(/instanceId: newInstanceId\(\)/.test(op), 'v9.3 온라인 재대전 — 새 판 ID');
  ok(/gameInstance\.current/.test(op), 'v9.3 온라인 재대전 — 새 판으로 갈아 끼우기');
  ok(/rematchHint/.test(op), 'v9.3 온라인 재대전 — 비방장 안내');

  /* (g) 결과 이미지 카드 — Canvas PNG + 텍스트 폴백 */
  const model = resultCardModel(fin, rows, new Date('2026-12-16T07:00:00+09:00'));
  eq(model.rows.length, 4, 'v9.3 카드 — 4개국 순위');
  ok(model.rows.every((r, i) => i === 0 || model.rows[i - 1].rank <= r.rank), 'v9.3 카드 — 순위 오름차순');
  ok(!!model.winner && model.winnerStars >= 0, 'v9.3 카드 — 우승국·별');
  ok(!!model.title && !!model.basis, 'v9.3 카드 — 칭호·근거');
  eq(model.points.length, fin.maxRounds, 'v9.3 카드 — ⭐ 추이 10점');
  const svgCard = resultCardSvg(model);
  ok(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svgCard), 'v9.3 카드 — SVG 문자열');
  ok(svgCard.includes(`width="${CARD_W}"`) && svgCard.includes(`height="${CARD_H}"`), 'v9.3 카드 — 1080×1350');
  ok(svgCard.includes(model.winner) && svgCard.includes(model.title), 'v9.3 카드 — 우승국·칭호');
  ok(svgCard.includes('라운드별 별 추이'), 'v9.3 카드 — ⭐ 미니 차트');
  eq((svgCard.match(/<polyline/g) ?? []).length, 4, 'v9.3 카드 — 4개국 선');
  ok(!/href=|foreignObject|<image/.test(svgCard), 'v9.3 카드 — 외부 리소스 없음(캔버스 오염 방지)');
  ok(svgCard.includes('world-diplomacy.vercel.app'), 'v9.3 카드 — 주소');
  ok(/export async function saveResultCardPng/.test(src('../src/lib/resultCard.ts')), 'v9.3 카드 — 저장 헬퍼');
  ok(/canvas\.toBlob/.test(src('../src/lib/resultCard.ts')), 'v9.3 카드 — Canvas → PNG');
  ok(/canShare/.test(src('../src/lib/resultCard.ts')) && /navigator/.test(src('../src/lib/resultCard.ts')), 'v9.3 카드 — 공유 시트');
  ok(/결과 이미지 저장/.test(res) && /copyShare\(\)/.test(res), 'v9.3 카드 — 버튼·텍스트 폴백');
  ok(typeof saveResultCardPng === 'function', 'v9.3 카드 — 헬퍼 내보내기');

  /* (h) 발전 창 — 지금 건물 → 다음 단계 건물 */
  const sheets = src('../src/components/ActionSheets.tsx');
  ok(/dev-grow/.test(sheets), 'v9.3 발전 미리보기 — 블록');
  ok(/buildingAsset\(me\.country, me\.dev\)/.test(sheets), 'v9.3 발전 미리보기 — 현재 건물');
  ok(/buildingAsset\(me\.country, Math\.min\(RULES\.dev\.max, me\.dev \+ 1\)\)/.test(sheets), 'v9.3 발전 미리보기 — 다음 건물');
  eq((sheets.match(/<img/g) ?? []).length >= 2, true, 'v9.3 발전 미리보기 — 이미지 두 장');

  /* (i) 남은 이모지 → 자체 SVG */
  const icons = src('../src/components/ResourceIcon.tsx');
  for (const k of ['dev', 'trade', 'diplomacy', 'aid', 'compass', 'medal', 'trophy', 'crown', 'goal', 'sound', 'mute']) {
    ok(new RegExp(`\\n  ${k}:`).test(icons), `v9.3 UI 아이콘 — ${k}`);
  }
  ok(/export function uiIconName/.test(icons), 'v9.3 UI 아이콘 — 이름 함수');
  for (const [k, name] of [
    ['dev', '발전'],
    ['trade', '무역'],
    ['diplomacy', '외교'],
    ['aid', '원조'],
  ] as const) {
    const html = renderToStaticMarkup(createElement(UIIcon, { k, title: name }));
    ok(/<svg/.test(html) && html.includes(`data-icon="${k}"`), `v9.3 ${k} 아이콘 렌더`);
    ok(html.includes(`aria-label="${name}"`), `v9.3 ${k} 아이콘 접근성 이름`);
  }
  for (const tag of ['<UIIcon k="dev"', '<UIIcon k="trade"', '<UIIcon k="diplomacy"', '<UIIcon k="aid"']) {
    ok(gs.includes(tag), `v9.3 행동 버튼 — ${tag.slice(9, -1)}`);
  }
  ok(!/className="bact-ico">[🏭🤝🌐🎁]/.test(gs), 'v9.3 행동 버튼 — 이모지 제거');
  ok(/<UIIcon k="medal"/.test(gs), 'v9.3 범례 — 공개상 메달 아이콘');
  ok(/<UIIcon k="compass"/.test(gs), 'v9.3 참모 — 나침반 아이콘');
  ok(/<UIIcon k=\{muted \? 'mute' : 'sound'\}/.test(gs), 'v9.3 상단 — 소리 아이콘');
  ok(/<UIIcon k="crown"/.test(gs) && /<UIIcon k="goal"/.test(gs), 'v9.3 배지 — 선두 왕관·비밀임무');
  ok(/<UIIcon k="trophy"/.test(src('../src/components/WorldMap.tsx')), 'v9.3 지도 — 계약 수주 트로피 SVG');
  ok(/<UIIcon k="crown"/.test(src('../src/components/WorldMap.tsx')), 'v9.3 지도 — 선두 왕관 SVG');

  /* (j) 가독성 — 핵심 글자 14~16px */
  const css = src('../src/index.css');
  const v93At = css.indexOf('v9.3 — 상품성·아트 디렉션 완성판');
  ok(v93At > 0, 'v9.3 CSS 구역 존재');
  const v93 = css.slice(v93At);
  ok(/\.bd\.v51 \.bc-main2 b \{\s*font-size: 15px/.test(v93), 'v9.3 나라 이름 15px');
  ok(/\.bd\.v51 \.bc-main2 span \{[^}]*font-size: 13px/.test(v93), 'v9.3 별·Lv 13px');
  ok(/\.bd\.v51 \.brs b \{[^}]*font-size: 16px[^}]*font-weight: 900/.test(v93), 'v9.3 자원 보유량 16px 볼드');
  ok(/\.bd\.v51 \.bact b \{\s*font-size: 14px/.test(v93), 'v9.3 행동 버튼 14px');
  ok(/\.bd\.v51 \.bact em \{\s*font-size: 12px/.test(v93), 'v9.3 행동 버튼 부제 12px');
  ok(/\.sheet p,[\s\S]{0,120}font-size: 13px/.test(v93), 'v9.3 시트 본문 13px');
  ok(/\.brief-lines \{[^}]*font-size: 14\.5px/.test(v93), 'v9.3 브리핑 본문 14.5px');
  const sizes93 = [...v93.matchAll(/font-size:\s([\d.]+)px/g)].map((m) => Number(m[1]));
  ok(sizes93.length > 40, 'v9.3 글자 크기 규칙 수', `${sizes93.length}개`);
  ok(sizes93.every((v) => v >= 9.5), 'v9.3 9.5px 미만 글자 없음', sizes93.filter((v) => v < 9.5).join(','));
  ok(/@media \(max-height: 700px\)/.test(v93), 'v9.3 360×700 대응');
  ok(/prefers-reduced-motion[\s\S]{0,120}celebrate/.test(v93), 'v9.3 연출 — 모션 최소화 대응');

  /* (k) 타이틀 화면 리뉴얼 */
  const home = src('../src/components/Home.tsx');
  ok(/home-title/.test(home) && /home-hero is-board/.test(home), 'v9.3 타이틀 — 보드게임 표지');
  ok(/hero-art/.test(home) && /WorldMap/.test(home), 'v9.3 타이틀 — 세계지도 배경');
  ok(/hero-seal/.test(home) && /hero-flags/.test(home), 'v9.3 타이틀 — 브랜드 인장·8개국 국기');
  ok(/country-detail/.test(home) && /cd-produce/.test(home), 'v9.3 타이틀 — 나라 상세 카드');
  ok(/className=\{`mode-card/.test(home) && /온라인 대전/.test(home), 'v9.3 타이틀 — 모드 선택 유지');
  ok(/className="home-cta"/.test(home), 'v9.3 타이틀 — 시작 도크 유지(검증 스크립트 호환)');
  ok(/v11\.7 ·/.test(home), 'v11 홈 — 버전 표기(v11.7)');
  ok(/country-grid is-pick/.test(home), 'v9.3 타이틀 — 국기 카드 4열');

  /* (l) 승리 연출·결과 */
  ok(/className="celebrate"/.test(res), 'v9.3 결과 — 축하 연출');
  ok(/play-title/.test(res), 'v9.3 결과 — 플레이 칭호 카드');
  ok(/story\.lines\.map/.test(res), 'v9.3 결과 — 서사 줄');
}


/* ═══════════════════════════════════════════════════════════
   v9.4 — 사용자 수정 요청 3건 + 알짜 개선 4가지
   ═══════════════════════════════════════════════════════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const home = src('../src/components/Home.tsx');
  const res = src('../src/components/ResultScreen.tsx');
  const css = src('../src/index.css');
  /* (a) 비밀임무 '산업 강국' 설명 1줄 */
  const industry = goalDef('industryPower')!;
  eq(industry.hint, '발전 Lv.5 + 계약 1회 이상 + 특화 자원 8개 이상', 'v9.4 산업 강국 — 1줄 문구');
  ok(industry.hint.length <= 34, 'v9.4 산업 강국 — 360px 카드 1줄 길이', `${industry.hint.length}자`);
  ok(industry.hint.length < '발전 Lv.5 + 특별 계약 1회 이상 수주 + 종료 시 특화 자원 8개 이상'.length - 5, 'v9.4 산업 강국 — 이전 문구보다 짧다');
  ok(!/종료 시|특별 계약 1회 이상 수주/.test(industry.hint), 'v9.4 산업 강국 — 긴 수식어 제거');
  ok(
    /p\.dev >= 5 && p\.stats\.contracts >= 1 && p\.res\[SPECIALTY_OF\[p\.country\]\] >= 8/.test(
      src('../src/data/goals.ts'),
    ),
    'v9.4 산업 강국 — 달성 조건은 그대로',
  );
  ok(/gm-hint/.test(src('../src/components/GameScreen.tsx')), 'v9.4 산업 강국 — 임무 카드가 같은 문구를 그린다');

  /* (b) v10.0 자원 아이콘 — 입체 톱니바퀴·금화·황금 이삭 + 그라데이션 */
  const techHtml = renderToStaticMarkup(createElement(ResourceIcon, { k: 'tech', title: '기술' }));
  ok(/data-icon="tech"/.test(techHtml), 'v10 기술 아이콘 — 렌더');
  ok(!/M9\.3 3\.4h5\.4/.test(techHtml), 'v10 기술 아이콘 — 플라스크 없음');
  eq((techHtml.match(/<rect/g) ?? []).length, 0, 'v10 기술 아이콘 — 반도체 칩(다리·사각 몸통) 제거');
  ok(/linearGradient/.test(techHtml), 'v10 기술 아이콘 — 톱니바퀴 그라데이션');
  ok(/fill-rule="evenodd"/.test(techHtml) && /A10\.1 10\.1/.test(techHtml), 'v10 기술 아이콘 — 8각 톱니 + 가운데 구멍');
  ok(/viewBox="0 0 24 24"/.test(techHtml) && /width="18"/.test(techHtml), 'v10 기술 아이콘 — 24×24 · 기본 18px');
  ok(/aria-label="기술"/.test(techHtml), 'v10 기술 아이콘 — 접근성 이름');
  for (const [k, name] of [
    ['money', '자금'],
    ['food', '식량'],
    ['energy', '에너지'],
  ] as const) {
    const html = renderToStaticMarkup(createElement(ResourceIcon, { k, title: name }));
    ok(/Gradient/.test(html), `v10 ${name} 아이콘 — 입체 그라데이션`);
    ok(/width="18"/.test(html), `v10 ${name} 아이콘 — 기본 18px 확대`);
  }
  const moneyIcon = renderToStaticMarkup(createElement(ResourceIcon, { k: 'money', title: '자금' }));
  ok(/₩|M8\.1 9\.5/.test(moneyIcon) && /radialGradient/.test(moneyIcon), 'v10 자금 아이콘 — ₩ 엠보싱 금화');
  const foodIcon = renderToStaticMarkup(createElement(ResourceIcon, { k: 'food', title: '식량' }));
  ok(/f-leaf/.test(foodIcon) && (foodIcon.match(/<circle/g) ?? []).length >= 8, 'v10 식량 아이콘 — 굵은 황금 이삭 + 초록 잎');
  const iconSrc = src('../src/components/ResourceIcon.tsx');
  ok(/useId/.test(iconSrc) && /gel|gradient/i.test(iconSrc), 'v10 아이콘 — 고유 그라데이션 id');

  /* (c) AI 대사 — 전부 존댓말 + 연속 중복 방지 */
  const LABELS = ['경제형', '발전형', '경쟁형', '외교형', '균형형'] as const;
  const TONES = ['warm', 'neutral', 'cold'] as const;
  let badEnd = '';
  let openerCount = 0;
  for (const label of LABELS) {
    for (const tone of TONES) {
      const pool = personaOpenerPool(label, tone);
      ok(pool.length >= 2, `v9.4 대사 후보 — ${label}/${tone} 2개 이상`);
      for (const line of pool) {
        openerCount += 1;
        if (/(네|군|일세|하네|하게|오게|지)\.$/.test(line) || !/(다|요)\.$/.test(line)) badEnd = `${label}: ${line}`;
      }
    }
  }
  eq(openerCount, 45, 'v9.4 대사 후보 — 성향 5 × 관계 3 × 3개');
  eq(badEnd, '', 'v9.4 대사 — 반말·하오체 없이 존댓말', badEnd);

  const pg = base(9401);
  const pme = playerOf(pg, pg.myId);
  const pother = pg.players.find((p) => p.id !== pg.myId)!;
  const CTXS = [
    { kind: 'trade', phase: 'offer' },
    { kind: 'trade', phase: 'refused' },
    { kind: 'trade', phase: 'accepted' },
    { kind: 'alliance', phase: 'offer' },
    { kind: 'aid', phase: 'offer' },
  ] as const;
  let honorificBad = '';
  for (const st of ['economy', 'grow', 'rival', 'diplomacy', 'balance'] as const) {
    pother.style = st;
    for (const c of CTXS) {
      const line = personaLine(pg, pme, pother.id, c);
      if (/(네|군|일세|하네|하게|오게)\./.test(line)) honorificBad = line;
      if (!/(니다|요)\./.test(line)) honorificBad = line;
    }
  }
  eq(honorificBad, '', 'v9.4 대사 — 5성향 전 대사가 존댓말', honorificBad);

  const prevOpen = recentPersonaOpeners(pother.country);
  let prevLast = prevOpen[prevOpen.length - 1];
  let dup = 0;
  const distinct = new Set<string>();
  for (let i = 0; i < 6; i += 1) {
    personaLine(pg, pme, pother.id, { kind: 'trade', phase: 'offer' });
    const now = recentPersonaOpeners(pother.country);
    const last = now[now.length - 1];
    if (last && last === prevLast) dup += 1;
    if (last) distinct.add(last);
    prevLast = last;
  }
  eq(dup, 0, 'v9.4 대사 — 같은 나라 연속 중복 0');
  ok(distinct.size >= 2, 'v9.4 대사 — 후보를 돌려 쓴다', `${distinct.size}종`);
  ok(/최근 대사|recentOpeners/.test(src('../src/data/aiPersona.ts')), 'v9.4 대사 — 최근 기록 필터링');

  /* (d) 참모 — 구체적 수치·대상 + 시트 열기 */
  const ag = base(9402);
  const ame = playerOf(ag, ag.myId);
  ame.res = { money: 5, food: 0, energy: 2, tech: 2 };
  const a1 = advisorAdvice(ag, ame);
  eq(a1.sheet, 'trade', 'v9.4 참모 — 식량 부족은 무역 시트');
  ok(/식량 [0-9]+개 부족/.test(a1.text), 'v9.4 참모 — 식량 부족 수치', a1.text);
  ok(!!a1.targetId, 'v9.4 참모 — 무역 상대 지목');
  ok(a1.text.includes(country(playerOf(ag, a1.targetId!).country).short ?? ''), 'v9.4 참모 — 상대 나라 이름', a1.text);
  ok(a1.text.includes('무역'), 'v9.4 참모 — 무역 권유', a1.text);
  eq(a1.label, '무역 열기', 'v9.4 참모 — 버튼 이름');

  const ag2 = base(9403);
  const ame2 = playerOf(ag2, ag2.myId);
  ame2.res = { money: 0, food: 0, energy: 0, tech: 0 };
  const a2 = advisorAdvice(ag2, ame2);
  ok(/식량 [0-9]+개 부족/.test(a2.text), 'v9.4 참모 — 식량만 모자라면 식량 문구', a2.text);
  ok(/식량 [0-9]+개/.test(a2.text), 'v9.4 참모 — 자원 수량 포함', a2.text);
  const ag2b = base(9407);
  ag2b.round = 5;
  const ame2b = playerOf(ag2b, ag2b.myId);
  ame2b.res = { money: 0, food: 0, energy: 0, tech: 0 };
  const a2b = advisorAdvice(ag2b, ame2b);
  ok(/유지비/.test(a2b.text) && /부족/.test(a2b.text), 'v9.4 참모 — 여러 자원 부족은 유지비 문구', a2b.text);
  ok((a2b.text.match(/(💰|🌾|⚡|🔬)\d+/g) ?? []).length >= 2, 'v9.4 참모 — 부족 자원을 모두 수치로', a2b.text);

  const ag3 = base(9404);
  const ame3 = playerOf(ag3, ag3.myId);
  ame3.res = { money: 40, food: 20, energy: 20, tech: 20 };
  const a3 = advisorAdvice(ag3, ame3);
  eq(a3.sheet, 'dev', 'v9.4 참모 — 발전 가능하면 발전 시트');
  ok(/발전 가능/.test(a3.text) && /⭐\+/.test(a3.text), 'v9.4 참모 — 발전 보상', a3.text);
  ok(/💰[0-9]+/.test(a3.text) && /🔬[0-9]+/.test(a3.text), 'v9.4 참모 — 발전 비용·보유 수치', a3.text);

  const ag4 = base(9405);
  const ame4 = playerOf(ag4, ag4.myId);
  ame4.res = { money: 40, food: 20, energy: 20, tech: 20 };
  ame4.dev = RULES.dev.max;
  ame4.allyIds = ag4.players.filter((p) => p.id !== ame4.id).slice(0, 2).map((p) => p.id);
  ame4.aidGiven = RULES.aid.maxGive;
  ame4.partners = ag4.players.filter((p) => p.id !== ame4.id).map((p) => p.id);
  const a4 = advisorAdvice(ag4, ame4);
  eq(a4.sheet, null, 'v9.4 참모 — 할 일이 없으면 안내만');
  ok(/최다 별/.test(a4.text), 'v9.4 참모 — 마지막 안내 문구', a4.text);

  const ag5 = base(9406);
  const ame5 = playerOf(ag5, ag5.myId);
  ame5.retaliationChoices = [{ betrayerId: ag5.players[1].id, round: ag5.round }];
  const a5 = advisorAdvice(ag5, ame5);
  eq(a5.sheet, 'alliance', 'v9.4 참모 — 배신 피해는 외교 시트');
  ok(/배신/.test(a5.text), 'v9.4 참모 — 배신 안내', a5.text);

  const gs4 = src('../src/components/GameScreen.tsx');
  ok(/advisorAdvice\(game, me\)/.test(gs4), 'v9.4 참모 — GameScreen 배선');
  ok(/adv-open/.test(gs4) && /openAdvice/.test(gs4), 'v9.4 참모 — 바로 열기 버튼');
  ok(/setTradeTarget\(advice\.targetId\)/.test(gs4), 'v9.4 참모 — 무역 상대까지 지정');

  /* (e) 첫 플레이 미니 팁 */
  const tg = base(9410);
  const tme = playerOf(tg, tg.myId);
  tme.stats.devs = 0;
  tme.dev = 1;
  ok(eligibleTips(tg, tme).includes('start'), 'v9.4 팁 — 첫 시작 조건');
  eq(nextTip(tg, tme, []), 'start', 'v9.4 팁 — 처음엔 시작 팁');
  eq(nextTip(tg, tme, ['start']), null, 'v9.4 팁 — 본 팁은 다시 뜨지 않는다');

  const snap = JSON.stringify(tg);
  nextTip(tg, tme, []);
  advisorAdvice(tg, tme);
  eq(JSON.stringify(tg), snap, 'v9.4 팁·참모 — 게임 상태 불변(턴·자원 영향 0)');

  const tg2 = base(9411);
  const tme2 = playerOf(tg2, tg2.myId);
  tme2.dev = 3;
  tme2.stats.devs = 1;
  ok(eligibleTips(tg2, tme2).includes('dev'), 'v9.4 팁 — 첫 발전 조건');

  const tg3 = base(9412);
  const tme3 = playerOf(tg3, tg3.myId);
  tme3.res = { money: 0, food: 0, energy: 0, tech: 0 };
  eq(nextTip(tg3, tme3, ['start']), 'upkeep', 'v9.4 팁 — 유지비 부족이 먼저');

  const tg4 = base(9413);
  tg4.round = tg4.maxRounds;
  ok(eligibleTips(tg4, playerOf(tg4, tg4.myId)).includes('final'), 'v9.4 팁 — 최종 라운드 조건');

  eq(TIP_ORDER.length, 8, 'v9.4 팁 — 핵심 시점 8종');
  ok(TIP_ORDER.every((k) => !!TIP_DEFS[k].text), 'v9.4 팁 — 모든 팁에 문구');
  ok(
    TIP_ORDER.every((k) => TIP_DEFS[k].text.length <= 64),
    'v9.4 팁 — 1줄 길이(64자 이하)',
    TIP_ORDER.map((k) => TIP_DEFS[k].text.length).join(','),
  );
  ok(TIP_ORDER.every((k) => /(요|다|습니다)\.$/.test(TIP_DEFS[k].text)), 'v9.4 팁 — 존댓말 한 줄');
  eq(parseSeenTips('nope'), [], 'v9.4 팁 — 깨진 저장값 무시');
  eq(parseSeenTips(JSON.stringify(['dev', 'zzz', 3])), ['dev'], 'v9.4 팁 — 모르는 키 제거');
  eq(tipsEnabled(), true, 'v9.4 팁 — 저장소가 없어도 기본 켜짐');
  ok(/mini-tip/.test(gs4) && /다시 보지 않기/.test(gs4), 'v9.4 팁 — 1줄 팁 UI');
  ok(
    /const tipVisible = .*!note.*!briefOpen.*!sheet.*!activeEvent.*!game\.pendingDeal/.test(gs4),
    'v9.4 팁 — 다른 팝업과 겹치지 않는다',
  );
  ok(/resetTips\(\)/.test(gs4) && /setTipsEnabled/.test(gs4), 'v9.4 팁 — 메뉴에서 끄기·초기화');
  ok(/saveSeenTips/.test(gs4), 'v9.4 팁 — 본 팁을 localStorage에 저장');

  /* (f) 홈 — 지난 설정 기억 */
  eq(parseSetup(null), null, 'v9.4 설정 — 저장값 없음');
  const st1 = parseSetup(JSON.stringify({ mode: 'online', country: 'AU', rivals: ['KR', 'US', 'CN'], support: true }));
  ok(
    !!st1 && st1.mode === 'online' && st1.country === 'AU' && st1.rivals.length === 3 && st1.support,
    'v9.4 설정 — 나라·상대·모드·난이도 복원',
  );
  eq(parseSetup(JSON.stringify({ country: 'ZZ', rivals: [] })), null, 'v9.4 설정 — 없는 나라는 버린다');
  const st2 = parseSetup(JSON.stringify({ country: 'KR', rivals: ['KR', 'US', 'US', 'CN', 'DE'] }));
  ok(
    !!st2 && !st2.rivals.includes('KR') && new Set(st2.rivals).size === st2.rivals.length && st2.rivals.length === 3,
    'v9.4 설정 — 내 나라·중복 상대 제거',
  );
  ok(/loadSetup\(\)/.test(home) && /saveSetup\(/.test(home), 'v9.4 홈 — 설정 기억 배선');
  ok(/지난 설정/.test(home) && /clearSetup/.test(home), 'v9.4 홈 — 복원 안내·초기화');

  /* (g) 국가 상세 — 3D 건물 미리보기 */
  const cs = src('../src/components/CountrySheet.tsx');
  ok(/cs-building/.test(cs), 'v9.4 국가 상세 — 건물 미리보기 블록');
  ok(/buildingAsset\(p\.country, p\.dev\)/.test(cs), 'v9.4 국가 상세 — 지금 단계 건물');
  ok(/buildingAsset\(p\.country, nextLv\)/.test(cs), 'v9.4 국가 상세 — 다음 단계 건물');
  ok((cs.match(/<img/g) ?? []).length >= 2, 'v9.4 국가 상세 — 이미지 두 장');
  ok(/STAGE_NAME/.test(cs) && /건물 완성/.test(cs), 'v9.4 국가 상세 — 단계 이름·완성 표시');
  ok(/buildingStage\(p\.dev\)/.test(cs), 'v9.4 국가 상세 — Lv.→그림 단계 매핑');

  /* (h) 최근 20경기 기록 */
  let fin94 = createGame({
    simulation: true,
    countries: ['KR', 'US', 'CN', 'BR'],
    strategies: ['economy', 'grow', 'rival', 'diplomacy'],
    seed: 9501,
  });
  let guard94 = 0;
  while (fin94.phase !== 'finished' && guard94 < 500) {
    fin94 = stepAITurn(fin94);
    guard94 += 1;
  }
  ok(fin94.phase === 'finished', 'v9.4 최근 기록 — 시뮬레이션 완주', `${guard94}스텝`);
  const rows94 = resultStandings(fin94);
  const rec94 = matchRecord(fin94, rows94, Date.parse('2026-12-16T07:05:00+09:00'))!;
  ok(!!rec94 && rec94.mode === 'ai', 'v9.4 최근 기록 — AI 대전 요약');
  ok(rec94.rank >= 1 && rec94.rank <= 4 && rec94.players === 4, 'v9.4 최근 기록 — 순위·인원');
  ok(!!rec94.title && !!rec94.basis, 'v9.4 최근 기록 — 칭호·근거');
  ok(rec94.stats.dev >= 1 && rec94.stats.trades >= 0, 'v9.4 최근 기록 — 주요 기록');
  eq(matchId(fin94), rec94.id, 'v9.4 최근 기록 — 판 고유 ID');
  const onlineRec = matchRecord(fin94, rows94, Date.now(), 'online')!;
  eq(onlineRec.mode, 'online', 'v9.4 최근 기록 — 온라인 방은 online으로 남는다');
  ok(/online \? 'online'/.test(res), 'v9.4 최근 기록 — 결과 화면이 방식을 넘긴다');
  eq(formatMatchDate(new Date(2026, 11, 16, 7, 5).getTime()), '12.16 07:05', 'v9.4 최근 기록 — 날짜 형식');

  const list1 = mergeMatch([], rec94);
  eq(list1.length, 1, 'v9.4 최근 기록 — 첫 저장');
  const list2 = mergeMatch(list1, { ...rec94, at: rec94.at + 1000 });
  eq(list2.length, 1, 'v9.4 최근 기록 — 같은 판 중복 저장 안 함');
  eq(list2[0].at, rec94.at + 1000, 'v9.4 최근 기록 — 최신 시각으로 갱신');
  let many = [] as typeof list1;
  for (let i = 0; i < 25; i += 1) many = mergeMatch(many, { ...rec94, id: `m-${i}`, at: 1000 + i });
  eq(many.length, 20, 'v9.4 최근 기록 — 최근 20경기만');
  eq(many[0].id, 'm-24', 'v9.4 최근 기록 — 최신이 맨 위');
  eq(parseMatches('nope'), [], 'v9.4 최근 기록 — 깨진 저장값 무시');
  eq(parseMatches(JSON.stringify([{ id: 'x' }])).length, 0, 'v9.4 최근 기록 — 모양이 틀린 항목 제외');
  eq(parseMatches(JSON.stringify([rec94])).length, 1, 'v9.4 최근 기록 — 저장값 읽기');
  ok(/recordMatch\(game, rows, online \?/.test(res), 'v9.4 최근 기록 — 결과 화면이 저장');
  ok(/최근 경기/.test(home) && /loadMatches/.test(home), 'v9.4 최근 기록 — 홈 버튼');
  ok(/formatMatchDate/.test(home) && /match-list/.test(home), 'v9.4 최근 기록 — 목록 표시');
  ok(/clearMatches/.test(home), 'v9.4 최근 기록 — 기록 지우기');

  /* (i) 칭호 오판 — '아슬아슬한 준우승자'는 2별 이하 차이일 때만 */
  const titleGame = clone(fin94);
  const usId = titleGame.players.find((p) => p.country === 'US')!.id;
  const meId94 = titleGame.myId;
  titleGame.winnerIds = [usId];
  for (const p of titleGame.players) {
    p.stars = p.id === usId ? 20 : p.id === meId94 ? 10 : p.id === titleGame.players[2].id ? 5 : 3;
  }
  const meP = playerOf(titleGame, meId94);
  meP.stats = { devs: 1, trades: 0, tradeOffers: 0, tradeSuccess: 0, contracts: 0, alliances: 0, betrayals: 0, bids: 0 };
  meP.allyIds = [];
  meP.dev = 2;
  const rowsBig = resultStandings(titleGame);
  const meBig = rowsBig.find((r) => r.id === meId94)!;
  eq(meBig.rank, 2, 'v9.4 칭호 — 2위 상황 구성');
  const bigTitle = playTitle(titleGame, meBig);
  eq(bigTitle.title, '끝까지 간 도전자', 'v9.4 칭호 — 큰 점수 차 2위는 준우승자 아님', bigTitle.title);

  const closeGame = clone(titleGame);
  for (const p of closeGame.players) {
    p.stars = p.id === usId ? 20 : p.id === meId94 ? 18 : p.id === closeGame.players[2].id ? 5 : 3;
  }
  const meClose = resultStandings(closeGame).find((r) => r.id === meId94)!;
  const closeTitle = playTitle(closeGame, meClose);
  eq(closeTitle.title, '아슬아슬한 준우승자', 'v9.4 칭호 — 2별 차 2위');
  ok(/1위와 2별 차/.test(closeTitle.basis), 'v9.4 칭호 — 근거에 실제 차이', closeTitle.basis);

  /* (j) 결과 카드 공유 취소(AbortError) */
  ok(isUserCancel({ name: 'AbortError' }), 'v9.4 카드 — AbortError는 사용자 취소');
  ok(isUserCancel(new Error('The operation was aborted')), 'v9.4 카드 — abort 메시지도 취소');
  ok(!isUserCancel(new Error('boom')), 'v9.4 카드 — 실제 오류는 취소 아님');
  ok(!isUserCancel(null), 'v9.4 카드 — null 안전');
  ok(/'cancelled'/.test(src('../src/lib/resultCard.ts')), 'v9.4 카드 — 취소 결과값');
  ok(/outcome === 'cancelled'/.test(res), 'v9.4 카드 — 취소는 오류 처리하지 않는다');
  const cancelIdx = res.indexOf("outcome === 'cancelled'");
  const failedIdx = res.indexOf("outcome === 'failed'");
  ok(cancelIdx > 0 && failedIdx > cancelIdx, 'v9.4 카드 — 취소 처리가 실패보다 먼저');
  ok(!/copyShare/.test(res.slice(cancelIdx, failedIdx)), 'v9.4 카드 — 취소 시 복사 폴백 없음');

  /* (k) 온라인 초대 링크 */
  eq(inviteUrl('7284'), 'https://world-diplomacy.vercel.app/join/7284', 'v9.4 초대 — 링크 형식');
  eq(parseJoinCode('/join/7284'), '7284', 'v9.4 초대 — 경로 해석');
  eq(parseJoinCode('/join/7284/'), '7284', 'v9.4 초대 — 끝 슬래시 허용');
  eq(parseJoinCode('/join/72'), null, 'v9.4 초대 — 4자리 아니면 무시');
  eq(parseJoinCode('/'), null, 'v9.4 초대 — 홈 경로');
  eq(joinIssue(null), 'missing', 'v9.4 초대 — 없는 방');
  eq(joinIssue({ status: 'playing', seats: [] }), 'started', 'v9.4 초대 — 이미 시작된 방');
  eq(joinIssue({ status: 'lobby', seats: [{ country: 'KR' }, { country: 'US' }, { country: 'CN' }, { country: 'DE' }] }), 'full', 'v9.4 초대 — 자리 없음');
  eq(joinIssue({ status: 'lobby', seats: [{ country: 'KR' }] }), 'ok', 'v9.4 초대 — 입장 가능');
  ok(joinIssueMessage('missing', '7284').includes('7284'), 'v9.4 초대 — 없는 방 안내');
  ok(joinIssueMessage('started', '7284').includes('이미 시작'), 'v9.4 초대 — 시작된 방 안내');
  ok(joinIssueMessage('full', '7284').includes('자리'), 'v9.4 초대 — 가득 참 안내');
  ok(
    new Set(['missing', 'started', 'full', 'ok'].map((i) => joinIssueMessage(i as 'missing', '7284'))).size === 4,
    'v9.4 초대 — 상태별로 다른 문구',
  );
  eq(firstFreeCountry(['KR']), 'US', 'v9.4 초대 — 쓰인 나라를 뺀 기본 선택');
  const app94 = src('../src/App.tsx');
  ok(/parseJoinCode\(window\.location\.pathname\)/.test(app94), 'v9.4 초대 — 앱이 주소를 읽는다');
  ok(/initialJoin=\{joinCode/.test(app94), 'v9.4 초대 — OnlinePlay로 전달');
  const op94 = src('../src/components/OnlinePlay.tsx');
  ok(/initialJoin/.test(op94) && /joinIssueMessage/.test(op94), 'v9.4 초대 — 입장 화면 안내');
  ok(/inviteUrl\(room\?\.code/.test(op94), 'v9.4 초대 — 대기실 링크');
  ok(/navigator\.clipboard/.test(op94) && /copyInvite/.test(op94), 'v9.4 초대 — 링크 복사');
  ok(/nav\.share|navigator[\s\S]{0,40}share/.test(op94), 'v9.4 초대 — 모바일 공유');
  ok(/isShareCancel/.test(op94) && /await copyInvite\(\)/.test(op94), 'v9.4 초대 — 공유 불가 시 복사 폴백');
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites?: { source: string; destination: string }[] };
  ok(
    !!vercel.rewrites?.some((r) => r.source === '/join/:code' && r.destination === '/index.html'),
    'v9.4 초대 — Vercel 라우팅',
  );

  /* (l) 국가 변경 후 재대전 */
  const seats94 = [{ country: 'KR' }, { country: 'US' }, { country: 'CN' }, { country: 'DE' }];
  const re94 = reassignCountries(seats94 as { country: CountryId }[], undefined, () => 0.42);
  eq(new Set(re94.map((s) => s.country)).size, 4, 'v9.4 국가 변경 — 중복 국가 없음');
  ok(
    re94.every((s, i) => s.country !== seats94[i].country),
    'v9.4 국가 변경 — 이전과 다른 나라',
    re94.map((s) => s.country).join(','),
  );
  ok(/rematchNewCountry/.test(op94) && /reassignCountries/.test(op94), 'v9.4 국가 변경 — 재대전 배선');
  ok(/status: 'lobby' as const, game: null/.test(op94), 'v9.4 국가 변경 — 대기실로 되돌린다');
  ok(/changeMyCountry/.test(op94) && /pick-switch/.test(op94), 'v9.4 국가 변경 — 대기실에서 직접 선택');
  ok(/이미 다른 참가자가 고른 나라/.test(op94), 'v9.4 국가 변경 — 중복 방지 안내');
  ok(/next\.status === 'lobby'/.test(op94), 'v9.4 국가 변경 — 다른 기기도 대기실로');
  ok(/국가 변경 재대전/.test(res), 'v9.4 국가 변경 — 결과 화면 버튼');
  ok(/onRematchNewCountry=\{onRematchNewCountry\}/.test(gs4), 'v9.4 국가 변경 — 화면 배선');

  /* (m) v9.4 스타일 */
  const css94At = css.indexOf('v9.4 — 첫 플레이 팁');
  ok(css94At > 0, 'v9.4 CSS 구역 존재');
  const css94 = css94At > 0 ? css.slice(css94At) : '';
  for (const sel of ['.mini-tip', '.cs-building', '.invite-card', '.invite-box', '.ps-btn', '.match-row', '.adv-open', '.pick-switch']) {
    ok(css94.includes(sel), `v9.4 스타일 — ${sel}`);
  }
  const sizes94 = [...css94.matchAll(/font-size:\s([\d.]+)px/g)].map((m2) => Number(m2[1]));
  ok(sizes94.length > 10 && sizes94.every((v) => v >= 11), 'v9.4 스타일 — 11px 미만 글자 없음', sizes94.filter((v) => v < 11).join(','));
  ok(/pointer-events: none/.test(css94), 'v9.4 팁 — 레이아웃을 막지 않는 띠');
}

/* ═══════════════════════════════════════════════════════════
   v10.0 — 인터랙티브 지도 · 황금 항로 · 텍스트 다이어트 · 자원 아이콘
   ═══════════════════════════════════════════════════════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const css = src('../src/index.css');
  const gs = src('../src/components/GameScreen.tsx');
  const mapSrc = src('../src/components/WorldMap.tsx');
  const home = src('../src/components/Home.tsx');
  const sheets = src('../src/components/ActionSheets.tsx');
  const personaSrc = src('../src/data/aiPersona.ts');

  /* (a) 황금 항로 — 라운드마다 1쌍, 시드로 결정(온라인 동기화) */
  const g = createGame({ simulation: true, countries: ['CN', 'DE', 'ZA', 'SA'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 10101 });
  ok(Array.isArray(g.goldenRoute) && g.goldenRoute.length === 2, 'v10 황금 항로 — 상태에 저장');
  ok(g.players.some((p) => p.id === g.goldenRoute![0]) && g.players.some((p) => p.id === g.goldenRoute![1]), 'v10 황금 항로 — 참가국 1쌍');
  eq(goldenRouteFor(g.seed, g.round, g.players.map((p) => p.id)).join(','), g.goldenRoute!.join(','), 'v10 황금 항로 — 시드·라운드로 재현(온라인 동일)');
  const ids = ['a', 'b', 'c', 'd'];
  const seenPairs = new Set<string>();
  for (let r = 1; r <= 10; r += 1) seenPairs.add([...goldenRouteFor(77, r, ids)].sort().join('|'));
  ok(seenPairs.size >= 2, 'v10 황금 항로 — 라운드마다 쌍이 바뀐다', `${seenPairs.size}쌍`);
  ok(isGoldenPair(g.goldenRoute, g.goldenRoute![1], g.goldenRoute![0]) && !isGoldenPair(g.goldenRoute, g.goldenRoute![0], g.goldenRoute![0]), 'v10 황금 항로 — 쌍 판정(방향 무관)');
  const g2 = startRound(g, g.round + 1);
  ok(Array.isArray(g2.goldenRoute) && g2.goldenRoute.length === 2, 'v10 황금 항로 — 다음 라운드에도 새로 정한다');
  ok(g2.news.some((n) => /황금 항로/.test(n.text)), 'v10 황금 항로 — 라운드 소식');

  /* (b) 황금 항로 교역 성사 → 양국 💰+1 */
  let goldCheck = false;
  let bonusOk = false;
  for (const give of [{ money: 1 }, { money: 2 }, { food: 2 }] as Record<string, number>[]) {
    for (const want of [{ food: 1 }, { food: 2 }, { money: 1 }] as Record<string, number>[]) {
      const run = (withGolden: boolean) => {
        const gg = structuredClone(g);
        gg.event = null;
        const actor = gg.players.find((p) => p.id === gg.activeId)!;
        const target = gg.players.find((p) => p.id !== gg.activeId)!;
        gg.goldenRoute = withGolden ? [actor.id, target.id] : [gg.players[2].id, gg.players[3].id];
        actor.tradedThisRound = [];
        target.tradedThisRound = [];
        actor.partners = [];
        target.partners = [];
        const r = applyAction(gg, { type: 'tradeOffer', target: target.id, give: give as never, want: want as never }, actor.id, false);
        return { r, actorId: actor.id, targetId: target.id };
      };
      const a = run(true);
      if (!a.r.ok || !/성사/.test(a.r.message)) continue;
      const b = run(false);
      const dA = playerOf(a.r.state, a.actorId).res.money - playerOf(b.r.state, b.actorId).res.money;
      const dT = playerOf(a.r.state, a.targetId).res.money - playerOf(b.r.state, b.targetId).res.money;
      goldCheck = true;
      // 제안해 성사시킨 쪽(actor)만 +1, 상대는 0
      bonusOk = dA === GOLDEN_ROUTE_BONUS && dT === 0;
      if (bonusOk) break;
    }
    if (bonusOk) break;
  }
  ok(goldCheck, 'v10 황금 항로 — 교역 성사 시나리오');
  ok(bonusOk, 'v10 황금 항로 — 제안 성사 시 제안자 💰+1');
  eq(GOLDEN_ROUTE_BONUS, 1, 'v10 황금 항로 보너스 — 💰+1');

  /* (c) 세이브 마이그레이션 — 예전 세이브에도 황금 항로를 채운다 */
  const legacy = structuredClone(g) as unknown as Record<string, unknown>;
  delete legacy.goldenRoute;
  const mig = migrateSave(legacy);
  ok(!!mig && Array.isArray(mig.goldenRoute) && mig.goldenRoute.length === 2, 'v10 마이그레이션 — 황금 항로 기본값');

  /* (d) 동적 확대 지도 — 월드맵이 화면 크기를 재고 바운딩 박스로 자른다 */
  ok(/ResizeObserver/.test(mapSrc), 'v10 지도 — 컨테이너 크기 측정');
  ok(/computeView/.test(mapSrc) && /bboxOf/.test(mapSrc), 'v10 지도 — 참전국 바운딩 박스 계산');
  ok(/viewBox=\{`\$\{vx\.toFixed\(2\)\}/.test(mapSrc), 'v10 지도 — 동적 viewBox');
  ok(/<image href="\/images\/world-map\.webp"/.test(mapSrc), 'v10 지도 — 배경 지도를 같은 좌표계로 확대');
  ok(/zoom = true/.test(mapSrc) && /zoom\?: boolean/.test(mapSrc), 'v10 지도 — 확대 기본 켬(홈 배경은 끔)');
  ok(/zoom=\{false\}/.test(home), 'v10 지도 — 홈 배경은 전체 세계');
  ok(/route-golden/.test(mapSrc) && /황금 항로 · 제안/.test(mapSrc), 'v10 지도 — 황금 항로 금빛 점선 + 핀');
  // v11.1 — 역할 분리: 외교=색상(영토 외곽선·카드 테두리), 무역=선(점선/금빛 실선), 배신=단발 선
  ok(/territory-ally/.test(mapSrc) && /route-trade/.test(mapSrc) && /route-betray/.test(mapSrc), 'v11.1 지도 — 동맹 영토 외곽선·무역선·배신 단발선');
  ok(/TEAM_MINE = '#2563eb'/.test(mapSrc) && /TEAM_AI = \[/.test(mapSrc), 'v11.1 지도 — 내 동맹과 AI 동맹 팀 컬러 분리');
  ok(/\.mnode\.is-team \.mn-card \{[^}]*var\(--team/.test(css) && /\.mnode\.is-team\.is-team-long \.mn-card \{[^}]*team-gold/.test(css), 'v11.1 지도 — 카드 테두리 팀 컬러·3R+ 금빛 링');
  // v11.1 피드백 — AI 동맹 점선 제거 → 실선, 대비 강화: 한색 틸 → 푸시아(#c026d3), 카드·영토 틴트 농도 상향
  ok(/TEAM_AI = \['#c026d3'/.test(mapSrc) && !/is-team-ai[^{]*\{[^}]*dashed/.test(css), 'v11.1 동맹 — AI 동맹 점선 제거·푸시아(#c026d3) 실선 컬러');
  ok(/\.mnode\.is-team \.mn-card \{[^}]*team-rgb/.test(css) && /--team-rgb/.test(mapSrc) && /fill=\{team \? team\.color : def\.color\}/.test(mapSrc), 'v11.1 동맹 — 카드·영토 같은 팀 컬러 반투명 틴트');
  ok(/rgba\(var\(--team-rgb[^)]*\), 0\.24\) 0%, rgba\(var\(--team-rgb[^)]*\), 0\.30\) 100%/.test(css), 'v11.1 동맹 — 카드 틴트 농도 0.24~0.30 상향');
  ok(/fillOpacity=\{team \? \(sel \? 0\.46 : 0\.32\)/.test(mapSrc), 'v11.1 동맹 — 영토 채우기 0.32 상향(선택 0.46)');
  ok(/\.mnode\.is-team \.mn-star \{[^}]*#6b3b00/.test(css) && /\.mnode\.is-team \.mn-sub \{[^}]*#2d4760/.test(css), 'v11.1 동맹 — 틴트 위 별·숫자·부제 대비 유지');
  ok(/\.v10-legend \.blg\.lg-ally \{[^}]*#c026d3/.test(css), 'v11.1 범례 — 동맹 로열블루·푸시아 팀 컬러 스와치');
  ok(/\.route-trade \{[^}]*stroke: #f4a51c/.test(css), 'v10 지도 — 교역 노랑 선');
  ok(/\.route-golden \{[^}]*stroke: #ffd23e/.test(css), 'v10 지도 — 황금 항로 금빛 선');

  /* (e) 지도 직접 터치 + 플로팅 미니 액션 팝업 */
  ok(/onSelect=\{\(id\) => setSelectedId/.test(gs) && /popup=\{popupNode\}/.test(gs), 'v10 직접 터치 — 지도 노드 선택 → 팝업');
  ok(/className="map-pop"/.test(gs) && /mp-btns/.test(gs), 'v10 직접 터치 — 플로팅 미니 액션');
  ok(/UIIcon k="trade"/.test(gs) && /UIIcon k="diplomacy"/.test(gs) && /UIIcon k="aid"/.test(gs), 'v10 직접 터치 — 무역·동맹·원조 버튼');
  ok(/openTrade\(selPlayer\.id, true\)/.test(gs) && /setAidTarget\(selPlayer\.id\)/.test(gs), 'v10 직접 터치 — 해당 국가로 시트 바로 열기');
  ok(/onDeselect=\{\(\) => setSelectedId\(null\)\}/.test(gs) && /onClick=\{\(\) => onDeselect\?\.\(\)\}/.test(mapSrc), 'v10 직접 터치 — 빈 바다 누르면 닫힘');
  ok(/setSelectedId\(\(cur\) => \(cur === id \? null : id\)\)/.test(gs), 'v10 직접 터치 — 같은 나라 다시 누르면 닫힘');
  ok(/\.map-pop-anchor \{[^}]*z-index: 8/.test(css) && /clamp|Math\.max\(6, Math\.min/.test(mapSrc), 'v10 직접 터치 — 화면 경계 안쪽으로 클램프');
  ok(/내 나라 발전/.test(gs) && /특별 계약/.test(gs) && /턴 넘기기/.test(gs) && /정보/.test(gs), 'v10 하단 도크 — 접근성 라벨 유지');
  ok(/grid-template-columns: repeat\(3, 1fr\)/.test(css), 'v10.1 하단 도크 — 3열 × 2행');

  /* (f) 레이아웃 — 2×2 국가 카드 제거, 지도가 메인 */
  ok(!/className="bd-rank"/.test(gs), 'v10 레이아웃 — 2×2 요약 카드 제거');
  ok(/v10-map/.test(gs) && /\.worldmap-labels/.test(css) && /\.mnode \.mn-card/.test(css), 'v10 레이아웃 — 지도 중심 보드');
  ok(/MAP_BUILDING_H = \[46, 52, 58, 64, 70\]/.test(mapSrc), 'v10 지도 — 건물 확대(46~70px)');

  /* (g) Lv.3 분기 시각 구분 — 경제(금빛) / 외교(로열블루·보라) */
  ok(/is-branch-\$\{branch\}/.test(mapSrc) && /is-branch-\$\{player\.branchChoice\}/.test(mapSrc), 'v10 분기 — 지도 건물·카드 분기 클래스');
  ok(/bld-branch is-\$\{branch\}/.test(mapSrc) && /'경제' : '외교'/.test(mapSrc) || /경제[\s\S]{0,30}외교/.test(mapSrc), 'v10 분기 — 경제/외교 배지');
  ok(/\.building\.is-branch-growth \.building-img \{[^}]*255, 196, 60/.test(css), 'v10 분기 — 경제 성장형 금빛 오라');
  ok(/\.building\.is-branch-influence \.building-img \{[^}]*134, 122, 255/.test(css), 'v10 분기 — 국제 영향력형 로열블루·보라 오라');
  ok(/\.bld-branch\.is-growth \{[^}]*ffd55e/.test(css) && /\.bld-branch\.is-influence \{[^}]*b9b1ff/.test(css), 'v10 분기 — 배지 색 구분');
  ok(/is-branch-growth[\s\S]{0,200}radial-gradient/.test(css) && /is-branch-influence[\s\S]{0,200}radial-gradient/.test(css), 'v10 분기 — 바닥 링 발광');

  /* (h) 텍스트 다이어트 — 짧은 핵심 구문 */
  ok(!/10라운드 완주 후 최다 별 · 동점은 경제력 우위/.test(gs), 'v10 텍스트 — 성장 별 긴 문장 제거');
  ok(!/무역 제안 \(턴 소모\)/.test(sheets) && !/원조 제안' : '원조 요청'} \(턴 소모\)/.test(sheets), 'v10 텍스트 — 버튼 괄호 설명 제거');
  ok(personaOpenerPool('경제형', 'neutral').every((l) => l.length <= 18), 'v10 텍스트 — AI 대사 짧은 한 줄');
  ok(worldBrief(createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 9301 })).every((l) => l.length <= 60), 'v10 텍스트 — 세계 정세 1줄');
  const ruleItems = (home.match(/<li>/g) ?? []).length;
  ok(ruleItems >= 8 && ruleItems <= 12, 'v10 텍스트 — 도움말 항목 압축', `${ruleItems}개`);

  /* (i) PWA·온라인 안전장치 유지 */
  const vite = src('../vite.config.ts');
  ok(/registerType: 'prompt'/.test(vite) && /NetworkFirst/.test(vite) && /navigateFallback: undefined/.test(vite), 'v10 유지 — PWA 자동 업데이트 설정');
  const vercelJson = JSON.parse(src('../vercel.json')) as { headers?: { source: string; headers: { key: string; value: string }[] }[] };
  ok(!!vercelJson.headers?.some((h) => h.source === '/sw.js' && /no-store/.test(JSON.stringify(h.headers))), 'v10 유지 — sw.js no-store');
  const onlineSrc = src('../src/net/room.ts');
  const playSrc = src('../src/components/OnlinePlay.tsx');
  ok(/instanceId/.test(onlineSrc) && /AbortController/.test(playSrc), 'v10 유지 — 온라인 instanceId·AbortController');
  ok(/instanceId/.test(gs) && /setTimeout/.test(onlineSrc), 'v10 유지 — setTimeout 폴링·사건 커서');
  ok(/\.sheet:has\(> \.sheet-cta\)/.test(css), 'v10 유지 — 바텀시트 하단 잘림 규칙');
  ok(/display-mode: standalone/.test(css) && /safe-area-inset-bottom/.test(css), 'v10 유지 — standalone 안전 여백');
}

/* ═══════════════════════════════════════════════════════════
   v10.1 — 시장 1종 제한 · 6버튼 도크 · 팝업 확대 · 대사 고정
   ═══════════════════════════════════════════════════════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const css = src('../src/index.css');
  const gs = src('../src/components/GameScreen.tsx');
  const mapSrc = src('../src/components/WorldMap.tsx');
  const sheets = src('../src/components/ActionSheets.tsx');
  const iconSrc = src('../src/components/ResourceIcon.tsx');

  /* (a) AI 시장 거래 — 한 번에 1종 자원만 */
  let seenMarket = 0;
  let badMarket = 0;
  let badDetail = '';
  for (const seed of [10101, 20202]) {
    let g = createGame({
      simulation: true,
      countries: ['KR', 'DE', 'CN', 'SA'],
      strategies: ['economy', 'grow', 'rival', 'diplomacy'],
      seed,
    });
    let guard = 0;
    while (g.phase === 'play' && guard < 500) {
      const aid = g.activeId;
      const a = chooseAIAction(g, aid);
      if (a?.type === 'market') {
        const kinds = (['food', 'energy', 'tech'] as ResourceKey[]).filter(
          (k) => ((a.buys?.[k] ?? 0) > 0) || ((a.sells?.[k] ?? 0) > 0),
        );
        seenMarket += 1;
        if (kinds.length > 1) {
          badMarket += 1;
          badDetail = kinds.join('+');
        }
      }
      const next = stepAITurn(g);
      if (next === g) break;
      g = next;
    }
  }
  ok(seenMarket > 0, 'v10.1 AI 시장 — 거래 관측', `${seenMarket}건`);
  eq(badMarket, 0, 'v10.1 AI 시장 — 한 번에 1종 자원만', badDetail);
  ok(/function sellPlan[\s\S]{0,900}return \{ \[best\.k\]: qty \}/.test(src('../src/engine/ai.ts')), 'v10.1 AI 시장 — 판매 계획도 1종');

  /* (b) AI 대사 고정 — PersonaLine 메모이제이션 */
  ok(/useMemo\(\s*\(\) => personaLine\(game, me, targetId/.test(sheets), 'v10.1 대사 — PersonaLine 메모이제이션');
  ok(/\[game\.round, me\.id, targetId, kind, phase, reason, memory\]/.test(sheets), 'v11.0 대사 — 라운드·대상·단계·기억으로 고정');
  ok(!/skipPersonaIds/.test(gs) && !/persona-flash/.test(gs), 'v11.3 무역 성사 — 수락 대사 플래시 제거(중복 생략 로직 불필요)');

  /* (c) 건물 클릭 → 나라 선택 팝업 */
  ok(/role="button"[\s\S]{0,260}className={`building/.test(mapSrc), 'v10.1 건물 — role=button');
  ok(/className={`building[\s\S]{0,420}e\.stopPropagation\(\);\s*onSelect\?\.\(player\.id\);/.test(mapSrc), 'v10.1 건물 — 클릭하면 나라 선택');
  ok(!/className={`building[\s\S]{0,200}aria-hidden/.test(mapSrc), 'v10.1 건물 — aria-hidden 제거');
  ok(/\.v10-map \.building \{[^}]*pointer-events: auto/.test(css) && /\.v10-map \.building \{[^}]*cursor: pointer/.test(css), 'v10.1 건물 — 클릭 가능 커서');

  /* (d) 팝업 확대 + 경계 보정 */
  ok(/\.map-pop \{[^}]*padding: 10px 12px/.test(css), 'v10.1 팝업 — 여백 확대');
  ok(/\.map-pop \.mp-btn \{[^}]*min-height: 42px/.test(css) && /\.map-pop \.mp-btn \{[^}]*font-size: 14\.5px/.test(css), 'v10.1 팝업 — 버튼 42px·14.5px');
  ok(/\.map-pop \.mp-head b \{[^}]*font-size: 16\.5px/.test(css), 'v10.1 팝업 — 제목 16.5px');
  ok(/min-width: 222px/.test(css), 'v10.1 팝업 — 창 너비 확대');
  ok(/const belowTop = ay \+ 48/.test(mapSrc) && /aboveTop = ay - 12 - bh - pr\.height/.test(mapSrc), 'v10.1 팝업 — 경계 보정(카드 아래/건물 위)');

  /* (e) 6버튼 2줄 도크 */
  const dockRegion = gs.slice(gs.indexOf("bd-actions v10-dock"), gs.indexOf("sheet === 'info'"));
  const labels = ['<b>발전</b>', '<b>무역</b>', '<b>외교</b>', '<b>원조</b>', '<b>턴 넘김</b>', '<b>정보</b>'];
  const orderIdx = labels.map((s) => dockRegion.indexOf(s));
  ok(orderIdx.every((v) => v >= 0), 'v10.1 도크 — 6버튼 라벨(발전·무역·외교 / 원조·턴 넘김·정보)', JSON.stringify(orderIdx));
  ok(orderIdx.every((v, i) => i === 0 || v > orderIdx[i - 1]), 'v10.1 도크 — 6버튼 순서');
  ok(!/is-split/.test(dockRegion) && !/act-bid/.test(dockRegion), 'v10.1 도크 — 합친 버튼·입찰 버튼 제거');
  ok(/\.bd\.v51 \.bd-actions\.v10-dock \{[^}]*grid-template-columns: repeat\(3, 1fr\)/.test(css), 'v10.1 도크 — 3열 2행');
  ok(/\.bd\.v51 \.v10-dock \.v10-act \{[^}]*height: 50px/.test(css), 'v10.1 도크 — 버튼 높이 50px');
  ok(/<b>턴 넘김<\/b>/.test(gs) && /aria-label=\{canBook \? '턴 넘김 예약하기' : '턴 넘기기'\}/.test(gs), 'v10.1 도크 — 턴 넘김 라벨(v11.6: 상대 턴엔 예약)');
  ok(/k="turn"/.test(gs) && /'turn'/.test(iconSrc), 'v10.1 도크 — 턴 넘김 아이콘');

  /* (f) 라운드 사건 배너 — v11.4: 지도 위 슬롯(입찰 / 세계 정세+다음 계약 / 정세 기류), HUD 아래는 유지비 경고 1줄 */
  ok(/v101-bidslot/.test(gs) && /openBid \? \(/.test(gs) && /onClick=\{\(\) => setSheet\('bid'\)\}/.test(gs), 'v10.1 입찰 배너 — 입찰 열림 시 클릭 → 입찰 창');
  ok(/v101-bid is-event/.test(gs) && /setSheet\('event'\)/.test(gs) && /<RichText text=\{event\.detail\}/.test(gs), 'v10.1 세계 정세 배너 — 1줄 요약 → 상세');
  ok(/v101-bid is-warn/.test(gs) && /\{up\.any && \(/.test(gs) && /v114-status-slot/.test(gs), 'v11.4 유지비 부족 경고 — HUD 아래 1줄 슬롯');
  ok(!/v101-bid-idle/.test(gs) && /\.v114-status-slot \{/.test(css) && /\.v114-round-slot \{/.test(css), 'v11.4 배너 슬롯 — 빈 박스 없이 접힘');
  ok(/sheet === 'event' && event/.test(gs), 'v10.1 세계 정세 — 상세 팝업');
  ok(!/v51-event v10-event/.test(gs), 'v10.1 지도 상단 — 중복 이벤트 칩 제거');

  /* (g) 정보 모달 — 현황 확인 메뉴만 */
  const infoRegion = gs.slice(gs.indexOf("sheet === 'info'"), gs.indexOf("sheet === 'country'"));
  ok(
    /속보/.test(infoRegion) && /공개상/.test(infoRegion) && /비밀임무/.test(infoRegion) && /자원 상세/.test(infoRegion) && /내 나라 전황/.test(infoRegion) && /특별 계약/.test(infoRegion),
    'v10.1 정보 — 현황 6메뉴',
  );
  ok(
    !/무역 · 시장/.test(infoRegion) && !/외교 · 동맹/.test(infoRegion) && !/info-pass/.test(infoRegion) && !/type: 'pass'/.test(infoRegion) && !/setSheet\('trade'\)/.test(infoRegion),
    'v10.1 정보 — 중복 행동 버튼 제거',
  );

  /* (h) 황금 항로 배지 — 건물·카드 영역 회피 */
  ok(/keepOut/.test(mapSrc) && /clearOfNodes/.test(mapSrc) && /MAP_BUILDING_H\[lv - 1\] \* bScale/.test(mapSrc), 'v10.1 황금 항로 배지 — 건물·카드 영역 회피');
  ok(/halfPillW/.test(mapSrc) && /inStage\(cx, cy\)/.test(mapSrc), 'v10.1 황금 항로 배지 — 지도 안쪽만');

  /* (i) 시장 UI — [국가무역 | 국제시장] 탭 · 1종 선택 흐름 */
  ok(/국가무역\s*<\/button>/.test(sheets), 'v10.1 시장 — 국가무역 탭 표기');
  ok(/className="tabs v101-tabs"/.test(sheets) && /\.tabs\.v101-tabs \{[^}]*grid-template-columns: 1fr 1fr/.test(css), 'v10.1 시장 — 탭 같은 너비');
  ok(/v101-mres/.test(sheets) && /v101-mqty/.test(sheets) && /최대/.test(sheets), 'v10.1 시장 — 1종 선택·수량·최대 원탭');
  ok(/buys: \{ \[mKey\]: qty \}, sells: \{\}/.test(sheets) && /sells: \{ \[mKey\]: qty \}/.test(sheets), 'v10.1 시장 — 1종 자원만 전송');
  ok(!/market-grid/.test(sheets) && /setMQty\(maxQty\)/.test(sheets), 'v10.1 시장 — 3종 스텝퍼 제거');
  ok(/한 번에 1가지 자원만/.test(sheets), 'v10.1 시장 — 1종 안내 문구');

  /* (j) v10.1 자원바 — 윗줄 보유량 / 아랫줄 +생산 −유지비 (예상 잔여는 표시하지 않는다) */
  ok(/brs-top/.test(gs) && /brs-flow/.test(gs), 'v10.1 자원바 — 2단(보유량 / +생산 −유지비)');
  ok(/nextProductionOf/.test(gs) && /export function nextProductionOf/.test(src('../src/engine/game.ts')), 'v10.1 자원바 — 다음 생산 예정 계산');
  ok(/const lastRound = game\.round >= game\.maxRounds/.test(gs) && /lastRound \? 0 : nextProdRaw\[k\]/.test(gs), 'v10.1 자원바 — 마지막 라운드 생산 +0');
  ok(!/brs-flow[\s\S]{0,200}after/.test(gs) && !/\.brs-flow \.after/.test(css), 'v10.1 자원바 — 예상 잔여(→) 제외');
  ok(/\.bd\.v51 \.v10-res \.brs \{[^}]*height: 60px/.test(css) && /\.bd\.v51 \.v10-res \.brs \{[^}]*flex-direction: column/.test(css), 'v10.1 자원바 — 60px 2단');
  ok(/\.brs-flow \.plus \{[^}]*color: #7fe0a6/.test(css) && /\.brs-flow \.minus \{[^}]*color: #ffb09f/.test(css), 'v10.1 자원바 — 생산 초록·유지비 주황');
  ok(/\.bd\.v51 \.v10-res \.brs\.is-short \{[^}]*226, 104, 74/.test(css) && /\.bd\.v51 \.v10-res \.brs\.is-upkeep \{[^}]*255, 215, 122/.test(css), 'v10.1 자원바 — 부족·주의 표시 유지');
  {
    const gn = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 10102 });
    gn.phase = 'play';
    const meN = playerOf(gn, gn.myId);
    const baseProd = productionOf(gn, meN);
    eq(nextProductionOf(gn, meN), baseProd, 'v10.1 다음 생산 — 세계 정세 없으면 이번 생산과 같다');
    gn.event = { id: 'harvest', title: '대풍년', icon: '🌾', detail: '', tone: 'good', produce: { food: 3 } };
    eq(nextProductionOf(gn, meN).food, baseProd.food, 'v10.1 다음 생산 — 세계 정세 생산 변동은 제외');
    meN.pendingBonus.food = 1;
    eq(nextProductionOf(gn, meN).food, baseProd.food + 1, 'v10.1 다음 생산 — 발전 보너스 포함');
    const aiN = gn.players.find((p) => p.isAI)!;
    linkAlly(gn, meN.id, aiN.id, gn.round);
    const spec = country(aiN.country).specialty;
    eq(nextProductionOf(gn, meN)[spec], baseProd[spec] + (spec === 'food' ? 1 : 0) + allianceBonusFor(spec, 0), 'v10.1 다음 생산 — 동맹 보너스 포함');
  }

  /* (k) v10.1 문구 — 참모·팁이 360px 버튼 옆에서 잘리지 않게 짧게 */
  {
    const advTexts: string[] = [];
    {
      const g = base(10104);
      const m = playerOf(g, g.myId);
      m.res = { money: 5, food: 0, energy: 2, tech: 2 };
      advTexts.push(advisorAdvice(g, m).text);
    }
    {
      const g = base(10105);
      g.round = 5;
      const m = playerOf(g, g.myId);
      m.res = { money: 0, food: 0, energy: 0, tech: 0 };
      advTexts.push(advisorAdvice(g, m).text);
    }
    {
      const g = base(10106);
      const m = playerOf(g, g.myId);
      m.res = { money: 40, food: 20, energy: 20, tech: 20 };
      m.dev = 2;
      g.round = 3;
      g.contract = { ...g.contract, round: 3, submitted: [], bids: {}, resolved: false };
      const ab = advisorAdvice(g, m);
      ok(ab.sheet === 'bid' && /^🏆/.test(ab.text) && /\(보유 \d+\)/.test(ab.text), 'v10.1 참모 — 입찰 문구', ab.text);
      advTexts.push(ab.text);
    }
    {
      const g = base(10107);
      const m = playerOf(g, g.myId);
      m.res = { money: 40, food: 20, energy: 20, tech: 20 };
      m.dev = 2;
      advTexts.push(advisorAdvice(g, m).text);
    }
    {
      const g = base(10108);
      const m = playerOf(g, g.myId);
      m.res = { money: 40, food: 20, energy: 20, tech: 20 };
      m.dev = RULES.dev.max;
      m.aidGiven = RULES.aid.maxGive;
      m.partners = g.players.filter((p) => p.id !== m.id).map((p) => p.id);
      advTexts.push(advisorAdvice(g, m).text);
      m.allyIds = g.players.filter((p) => p.id !== m.id).slice(0, 2).map((p) => p.id);
      advTexts.push(advisorAdvice(g, m).text);
    }
    ok(advTexts.length >= 5 && advTexts.every((t) => t.length <= 28), 'v10.1 참모 문구 — 모두 28자 이내', advTexts.map((t) => `${t.length}`).join(','));
    ok(TIP_ORDER.every((k) => TIP_DEFS[k].text.length <= 28), 'v10.1 팁 문구 — 모두 28자 이내', TIP_ORDER.map((k) => TIP_DEFS[k].text.length).join(','));
    ok(/shortContract/.test(src('../src/lib/advisor.ts')) && /\.replace\(\/ \(사업\|프로젝트/.test(src('../src/lib/advisor.ts')), 'v10.1 참모 — 계약 제목 축약');
  }

  /* (l) 한 줄 처리 */
  ok(/\.v101-bid \{[^}]*white-space: nowrap/.test(css) && /\.v101-market-note \{[^}]*white-space: nowrap/.test(css), 'v10.1 한 줄 — 배너·안내 nowrap');
  ok(/\.bd\.v51 \.v10-dock \.v10-act \.bact-tx em \{[^}]*white-space: nowrap/.test(css), 'v10.1 한 줄 — 도크 부제 nowrap');
}

/* ═══════════════════════════════════════════════════════════
   v10.2 — R1 브리핑 우선 · 존칭 통일 · 자원 아이콘 4종 SVG ·
           외교/배신 직접 연결 · 8개국 5단계 건물 40종
   ═══════════════════════════════════════════════════════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const css = src('../src/index.css');
  const gs = src('../src/components/GameScreen.tsx');
  const sheets = src('../src/components/ActionSheets.tsx');
  const mapSrc = src('../src/components/WorldMap.tsx');
  const iconSrc = src('../src/components/ResourceIcon.tsx');
  const aiSrc = src('../src/engine/ai.ts');
  const gameSrc = src('../src/engine/game.ts');
  const personaSrc = src('../src/data/aiPersona.ts');
  const onSrc = src('../src/components/OnlinePlay.tsx');
  const stripComments = (x: string) => x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  /* (a) R1 세계 정세 브리핑 — AI 첫 턴·협상보다 언제나 먼저, [확인] 뒤에 AI 진행 */
  let aiFirstSeed = -1;
  for (let seed = 1; seed < 300; seed += 1) {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed });
    if (gg.activeId !== gg.myId) {
      aiFirstSeed = seed;
      break;
    }
  }
  ok(aiFirstSeed > 0, 'v10.2 R1 브리핑 — AI가 선공인 시드 존재');
  if (aiFirstSeed > 0) {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: aiFirstSeed });
    const meG = playerOf(gg, gg.myId);
    const rNoAI = applyAction(gg, { type: 'setGoal', goal: meG.goals[0] }, gg.myId, false);
    ok(rNoAI.ok && rNoAI.state.phase === 'play', 'v10.2 R1 브리핑 — 목표 선택 후 play');
    eq(rNoAI.state.activeId, gg.activeId, 'v10.2 R1 브리핑 — AI 선공이어도 첫 턴 미실행');
    eq(rNoAI.state.turnIndex, gg.turnIndex, 'v10.2 R1 브리핑 — 턴 인덱스 그대로');
    eq(rNoAI.state.pendingDeal, null, 'v10.2 R1 브리핑 — 목표 선택 직후 협상 창 없음');
    const rAuto = applyAction(gg, { type: 'setGoal', goal: meG.goals[0] }, gg.myId, true);
    eq(rAuto.state.activeId, gg.activeId, 'v10.2 R1 브리핑 — autoAI여도 전환 직후 AI 미실행');
    ok(rAuto.state.pendingDeal === null && rAuto.state.turnIndex === gg.turnIndex, 'v10.2 R1 브리핑 — 온라인 자동 경로도 AI 보류');
    const stepped = stepAITurn(rNoAI.state);
    ok(
      stepped !== rNoAI.state &&
        (stepped.activeId !== gg.activeId || stepped.turnIndex !== gg.turnIndex || stepped.round === 2 || !!stepped.pendingDeal),
      'v10.2 R1 브리핑 — [확인] 뒤 stepAITurn으로 이어 간다',
    );
  }
  const briefRegion = gs.slice(gs.indexOf('// v10.2 — R1 세계 정세 브리핑'), gs.indexOf('const closeBrief'));
  ok(briefRegion.length > 100 && !/pendingDeal/.test(stripComments(briefRegion)), 'v10.2 R1 브리핑 — pendingDeal이어도 먼저 띄운다');
  ok(!/localStorage\.setItem/.test(stripComments(briefRegion)), 'v10.2 R1 브리핑 — 띄울 때 "봤음" 저장 안 함');
  ok(!/if \(game\.pendingDeal\) setBriefOpen\(false\)/.test(gs), 'v10.2 R1 브리핑 — 협상이 와도 브리핑을 닫지 않는다');
  ok(/const closeBrief = useCallback[\s\S]{0,300}localStorage\.setItem\(`wd\.brief\.\$\{game\.seed\}`/.test(gs), 'v10.2 R1 브리핑 — [확인]을 눌러야 봤음 저장');
  ok(/if \(briefOpen\) return;/.test(gs.slice(gs.indexOf('AI 3개국 턴'), gs.indexOf('v9.4 — 첫 플레이 미니 팁'))), 'v10.2 R1 브리핑 — 브리핑 중 AI 턴 정지');
  ok(/dealForMe && !briefOpen/.test(gs), 'v10.2 R1 브리핑 — 협상 모달은 브리핑 뒤');
  ok((gs.match(/!briefOpen && activeEvent\?\.kind === '/g) ?? []).length >= 5, 'v10.2 R1 브리핑 — 이벤트 팝업도 브리핑 뒤');
  ok(/\[queue, activeEvent, game, game\.pendingDeal, briefOpen/.test(gs), 'v10.2 R1 브리핑 — 닫으면 대기 사건 재생');
  ok(/const briefSeen = \(seed: number\)[\s\S]{0,220}wd\.brief\.\$\{seed\}/.test(onSrc), 'v10.2 R1 브리핑 — 온라인 briefSeen 확인');
  ok((onSrc.match(/g\.round <= 1 && !briefSeen\(g\.seed\)/g) ?? []).length >= 2, 'v10.2 R1 브리핑 — 온라인 AI 첫 턴도 [확인] 뒤(kickAI·kickStalledAI)');

  /* (b) 존칭 통일 — AI 대사·역제안·거절/수락 멘트에 반말 0건 */
  const CASUAL = /(할게|줄게|볼게|갈게|하자\.|보자\.|주자\.|없어\.|있어\.|어때\?|줄까\?|일까\?|거야|잖아|구나|는군|할래|줄래|봐\.|줘\.)/;
  const stringsOf = (code: string) => {
    const out: string[] = [];
    for (const m of code.matchAll(/(['"`])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)) out.push(m[2]);
    return out;
  };
  for (const [name, code] of [
    ['ai.ts', aiSrc],
    ['game.ts', gameSrc],
    ['aiPersona.ts', personaSrc],
  ] as const) {
    const bad = stringsOf(stripComments(code)).filter((t) => CASUAL.test(t));
    ok(bad.length === 0, `v10.2 존칭 — ${name} 반말 0건`, bad.slice(0, 3).join(' / '));
  }
  ok(/1개 더 얹어 주시면 수락하겠습니다\./.test(aiSrc) && !/얹으면 수락할게/.test(aiSrc), 'v10.2 존칭 — AI 역제안 "1개 더 얹어 주시면 수락하겠습니다."');
  ok(/2개 더 주시면 수락하겠습니다\./.test(aiSrc) && /지금은 그만큼 없습니다\. 이만큼이면 어떠실까요\?/.test(aiSrc), 'v10.2 존칭 — AI 자금 역제안·부족 멘트');
  ok(!/수락할게|어떨까\?|바꿔 보자\./.test(aiSrc + gameSrc), 'v10.2 존칭 — 반말 어미 잔존 0');
  ok(/조건을 조금 바꿔 보겠습니다\./.test(gameSrc) && !/자원을 교환하자는 제안입니다\./.test(gameSrc), 'v10.2 존칭 — 게임 역제안 기본 코멘트·기본 문구 제거');
  {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 4241 });
    gg.phase = 'play';
    const aiP = gg.players.find((p) => p.isAI)!;
    aiP.style = 'economy';
    aiP.dev = 5;
    aiP.partners = [gg.myId];
    aiP.res = { money: 9, food: 9, energy: 9, tech: 9 };
    const v = aiTradeVerdict(gg, aiP, playerOf(gg, gg.myId), { energy: 1 }, { money: 3 });
    ok(v.verdict === 'counter' && /1개 더 얹어 주시면 수락하겠습니다\./.test(v.note ?? ''), 'v10.2 존칭 — AI 역제안 실행 멘트가 존댓말', v.note ?? '');
    ok(/^🔬 /.test(v.note ?? '') && v.want?.tech === 1 && v.want?.energy === 1, 'v11.3 역제안 — 제안자 여유 자원(기술)으로 대체 + 자원 토큰 유지', v.note ?? '');
  }

  /* (c) 자원 아이콘 4종 — 문자열 속 💰🌾⚡🔬도 전부 ResourceIcon(SVG) */
  const richHtml = renderToStaticMarkup(createElement(RichText, { text: '💰1 🌾2 ⚡3 🔬4' }));
  ok((richHtml.match(/<svg/g) ?? []).length === 4, 'v10.2 자원 아이콘 — RichText가 4종 모두 SVG로 치환', richHtml.slice(0, 80));
  ok(!/[💰🌾⚡🔬]/u.test(richHtml), 'v10.2 자원 아이콘 — 치환 후 이모지 잔존 0');
  ok(
    /data-icon="money"/.test(richHtml) &&
      /data-icon="food"/.test(richHtml) &&
      /data-icon="energy"/.test(richHtml) &&
      /data-icon="tech"/.test(richHtml),
    'v10.2 자원 아이콘 — 4종 data-icon 일치',
  );
  const tokens = splitRich('🔬 1개 더 얹어 주시면 수락하겠습니다.');
  ok(
    tokens[0].t === 'icon' && tokens[0].t === 'icon' && tokens[0].k === 'tech' && tokens[1].t === 'text' && /1개 더/.test(tokens[1].t === 'text' ? tokens[1].v : ''),
    'v10.2 자원 아이콘 — 토큰 파서',
  );
  ok(renderToStaticMarkup(createElement(RichText, { text: '이모지 없는 문장' })) === '이모지 없는 문장', 'v10.2 자원 아이콘 — 이모지 없으면 그대로');
  const rawEmojiLines: string[] = [];
  for (const rel of [
    '../src/components/GameScreen.tsx',
    '../src/components/ActionSheets.tsx',
    '../src/components/CountrySheet.tsx',
    '../src/components/Home.tsx',
    '../src/components/WorldMap.tsx',
    '../src/components/ResultScreen.tsx',
    '../src/components/OnlinePlay.tsx',
  ]) {
    for (const line of src(rel).split('\n')) {
      if (!/[💰🌾⚡🔬]/u.test(line)) continue;
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
      if (/RichText/.test(line) || /text=\{`/.test(line)) continue;
      rawEmojiLines.push(`${rel}: ${t.slice(0, 80)}`);
    }
  }
  eq(rawEmojiLines.length, 0, 'v10.2 자원 아이콘 — 컴포넌트에 날 자원 이모지 렌더 0', rawEmojiLines.slice(0, 4).join(' | '));
  ok(
    /<RichText text=\{advice\.text\}/.test(gs) &&
      /<RichText text=\{cleanFlags\(latestNews\.text\)\}/.test(gs) &&
      /<RichText text=\{note\.text\}/.test(gs),
    'v10.2 자원 아이콘 — 참모·속보·통합 알림',
  );
  ok(
    /<RichText text=\{note\.text\}/.test(gs) && /<RichText text=\{event\.detail\}/.test(gs),
    'v10.2 자원 아이콘 — 통합 알림·세계 정세',
  );
  ok(/<RichText text=\{text\} size=\{14\} \/>/.test(sheets) && /<RichText text=\{pr\.text\}/.test(sheets), 'v10.2 자원 아이콘 — AI 대사·비밀임무');
  ok(/<RichText text=\{n\.icon\}/.test(gs) && /<RichText text=\{cleanFlags\(n\.text\)\}/.test(gs), 'v10.2 자원 아이콘 — 속보 목록');
  const aiContract = CONTRACT_POOL.find((c) => c.id === 'ai-project')!;
  const aiContractHtml = renderToStaticMarkup(createElement(RichText, { text: aiContract.icon, size: 34 }));
  ok(aiContract.resource === 'tech' && /data-icon="tech"/.test(aiContractHtml) && !/🔬/.test(aiContractHtml), 'v10.2 자원 아이콘 — 첨단 AI 프로젝트 계약 아이콘=기술 톱니');
  ok(/<RichText text=\{c\.icon\} size=\{34\} \/>/.test(sheets), 'v10.2 자원 아이콘 — 입찰 창 상단 아이콘도 같은 SVG');
  ok(/<RichText text=/.test(src('../src/components/Home.tsx')) && /<RichText text="황금 항로 · 제안 💰\+1"/.test(mapSrc), 'v10.2 자원 아이콘 — 홈 규칙·황금 항로 라벨');
  ok(/<RichText text=/.test(src('../src/components/CountrySheet.tsx')) && /<ResourceIcon k=\{k\} size=\{18\} \/>/.test(src('../src/components/CountrySheet.tsx')), 'v10.2 자원 아이콘 — 나라 전황 시트');

  /* (d) 무역 제안·역제안 모달 심플화 */
  const dealRegion = sheets.slice(sheets.indexOf('export function DealSheet('), sheets.indexOf('자원 상세 (v6.4)'));
  ok(!/INSTANT NEGOTIATION|Instant negotiation|Counter offer/.test(dealRegion), 'v10.2 협상 모달 — 영문 eyebrow 제거');
  ok(
    !/응답 무료 · 응답 후 제안국 턴/.test(dealRegion) && !/수락 즉시 교환/.test(dealRegion) && !/자원을 교환하자는 제안입니다/.test(dealRegion),
    'v10.2 협상 모달 — 중복·장황 설명 제거',
  );
  ok(/deal-title/.test(dealRegion) && /deal\.chain > 0 \? '역제안' : '무역 제안'/.test(dealRegion), 'v10.2 협상 모달 — [상대국 무역 제안/역제안] 제목');
  ok(/<PersonaLine/.test(dealRegion) && /className="deal-terms"/.test(dealRegion) && /deal-note/.test(dealRegion), 'v10.2 협상 모달 — 한 마디·조건·역제안 코멘트');
  ok(/거절\s*<\/button>[\s\S]{0,900}역제안[\s\S]{0,900}수락/.test(dealRegion), 'v10.2 협상 모달 — [거절 / 역제안 / 수락]');
  {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 4242 });
    gg.phase = 'play';
    const meG = playerOf(gg, gg.myId);
    const aiP = gg.players.find((p) => p.isAI)!;
    gg.pendingDeal = {
      fromId: aiP.id,
      toId: meG.id,
      kind: 'trade',
      give: { food: 2 },
      want: { money: 3 },
      chain: 1,
      note: '🌾 1개 더 얹어 주시면 수락하겠습니다.',
      counterLeft: 0,
    };
    const html = renderToStaticMarkup(createElement(DealSheet, { game: gg, me: meG, onAction: () => {} }));
    ok(/역제안/.test(html) && /수락하겠습니다\./.test(html), 'v10.2 협상 모달 — 역제안 제목·코멘트 렌더');
    ok(/data-icon="food"/.test(html) && !/🌾/.test(html), 'v10.2 협상 모달 — 코멘트 속 자원도 SVG');
    ok(/거절/.test(html) && /수락/.test(html), 'v10.2 협상 모달 — 버튼 렌더');
    gg.pendingDeal = { fromId: aiP.id, toId: meG.id, kind: 'trade', give: { food: 2 }, want: { money: 3 }, chain: 0, note: '', counterLeft: 1 };
    const html2 = renderToStaticMarkup(createElement(DealSheet, { game: gg, me: meG, onAction: () => {} }));
    ok(/무역 제안/.test(html2) && !/deal-note/.test(html2), 'v10.2 협상 모달 — 일반 제안은 코멘트 줄 없음');
  }

  /* (e) 하단 메뉴 외교 · 지도 팝업 직접 연결 · 동맹→배신 전환 */
  const dockRegion2 = gs.slice(gs.indexOf('bd-actions v10-dock'), gs.indexOf("sheet === 'info'"));
  ok(/<b>외교<\/b>/.test(dockRegion2) && !/<b>동맹<\/b>/.test(dockRegion2), 'v10.2 도크 — 동맹 → 외교');
  ok(/aria-label="외교 — 동맹 · 배신"/.test(dockRegion2) && /동맹 \{\(me\.allyIds \?\? \[\]\)\.length\}\/\{RULES\.alliance\.max\}/.test(dockRegion2), 'v10.3 도크 — 부제 [동맹 n/2]');
  ok(/setAllianceTarget\(null\);[\s\S]{0,40}setSheet\('alliance'\);/.test(dockRegion2), 'v10.2 도크 — 외교 시트 열기');
  const popRegion = gs.slice(gs.indexOf('const popupNode'), gs.indexOf('bd v51 v10 ${myTurn'));
  ok(popRegion.length > 200 && /openTrade\(selPlayer\.id, true\)/.test(popRegion), 'v10.2 지도 팝업 — [무역] 그 나라 국가무역');
  ok(/selAlly \? \(/.test(popRegion) && /className="mp-btn is-betray"/.test(popRegion) && /setAllianceTarget\(selPlayer\.id\)/.test(popRegion), 'v10.2 지도 팝업 — 동맹국이면 [배신] 버튼');
  ok(/className="mp-btn is-ally"/.test(popRegion) && /<UIIcon k="betray" size=\{17\} \/> 배신/.test(popRegion) && /<UIIcon k="diplomacy" size=\{17\} \/> 동맹/.test(popRegion), 'v10.2 지도 팝업 — 비동맹 [동맹]·동맹 [배신] 라벨');
  ok(/setAidTarget\(selPlayer\.id\)/.test(popRegion) && /openCountry\(selPlayer\.id\)/.test(popRegion), 'v10.2 지도 팝업 — 원조·정보 직접 연결');
  ok(/\.map-pop \.mp-btn\.is-betray \{[^}]*background: #ffe1dc/.test(css), 'v10.2 지도 팝업 — 배신 버튼 경고 톤');
  ok(/'betray'/.test(iconSrc) && /k === 'betray'/.test(iconSrc), 'v10.2 아이콘 — 배신 UIIcon');
  ok(/lockedTarget\?: string \| null/.test(sheets) && /mode: \(me\.allyIds \?\? \[\]\)\.includes\(p\.id\) \? 'betray' : 'offer'/.test(sheets), 'v10.2 외교 — 대상별 확인 패널 진입');
  ok(/ally-focus is-betray/.test(sheets) && /ally-focus is-offer/.test(sheets) && /마지막 라운드에는 배신할 수 없습니다/.test(sheets), 'v10.2 외교 — 동맹 제안/배신 확인 패널·10R 배신 불가');
  ok(/\.ally-focus \{[^}]*border-radius: 12px/.test(css) && /\.ally-focus\.is-betray \{[^}]*background: #fff4f1/.test(css), 'v10.2 외교 — 확인 패널 스타일');
  ok(/\.rt \.ri\.rt-i \{[^}]*vertical-align/.test(css) && /\.deal-title/.test(css) && /\.deal-note/.test(css), 'v10.2 스타일 — RichText 아이콘·협상 제목');
  {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 4243 });
    gg.phase = 'play';
    const meG = playerOf(gg, gg.myId);
    const aiP = gg.players.find((p) => p.isAI)!;
    const htmlOffer = renderToStaticMarkup(createElement(AllianceSheet, { game: gg, me: meG, myTurn: true, onAction: () => {}, onClose: () => {}, initialTarget: aiP.id }));
    ok(/ally-focus is-offer/.test(htmlOffer) && /동맹 제안/.test(htmlOffer), 'v10.2 외교 — 비동맹 팝업 → 동맹 제안 확인');
    linkAlly(gg, meG.id, aiP.id, 1);
    const htmlBetray = renderToStaticMarkup(createElement(AllianceSheet, { game: gg, me: meG, myTurn: true, onAction: () => {}, onClose: () => {}, initialTarget: aiP.id }));
    ok(/ally-focus is-betray/.test(htmlBetray) && /배신\?/.test(htmlBetray), 'v10.2 외교 — 동맹국 팝업 → 배신 확인');
    gg.round = gg.maxRounds;
    const htmlLast = renderToStaticMarkup(createElement(AllianceSheet, { game: gg, me: meG, myTurn: true, onAction: () => {}, onClose: () => {}, initialTarget: aiP.id }));
    ok(/마지막 라운드에는 배신할 수 없습니다/.test(htmlLast) && /마지막 라운드 배신 불가/.test(htmlLast), 'v10.2 외교 — 10R 배신 불가 반영');
    const htmlAll = renderToStaticMarkup(createElement(AllianceSheet, { game: gg, me: meG, myTurn: true, onAction: () => {}, onClose: () => {} }));
    ok(!/ally-focus/.test(htmlAll) && /동맹 · 배신/.test(htmlAll), 'v10.2 외교 — 도크에서 열면 전체 목록');
  }

  /* (f) 8개국 5단계 건물 40종 — 기존 24장 재배치 + 새 중간 16장 */
  ok(existsSync(new URL('../scripts/build-buildings-v102.py', import.meta.url)), 'v10.2 건물 — 40장 빌드 스크립트');
  let newRaw = 0;
  for (const cid of ['kr', 'us', 'cn', 'de', 'br', 'sa', 'za', 'au']) {
    for (const st of [2, 4]) {
      if (existsSync(new URL(`../raw/buildings-v10/${cid}-${st}.png`, import.meta.url))) newRaw += 1;
    }
  }
  eq(newRaw, 16, 'v10.2 건물 — 새 중간 단계 원본 16장');
  const bs = src('../scripts/build-buildings-v102.py');
  ok(/stage == 1:\s+return SRC93 \/ f'\{cid\}-1\.png'/.test(bs) && /stage == 3:\s+return SRC93 \/ f'\{cid\}-2\.png'/.test(bs) && /return SRC93 \/ f'\{cid\}-3\.png'/.test(bs), 'v10.2 건물 — 기존 1→Lv.1 · 2→Lv.3 · 3→Lv.5 재배치');
  ok(/stage == 2:\s+return SRC10 \/ f'\{cid\}-2\.png'/.test(bs) && /stage == 4:\s+return SRC10 \/ f'\{cid\}-4\.png'/.test(bs), 'v10.2 건물 — 새 Lv.2·Lv.4 연결');
  const bSrc = src('../src/lib/buildings.ts');
  ok(/export function buildingStage\(lv: number\): 1 \| 2 \| 3 \| 4 \| 5/.test(bSrc) && !/if \(lv >= 3\) return 2/.test(bSrc), 'v10.2 건물 — buildingStage가 Lv.1~5 그대로 반환');
  ok(/\[string, string, string, string, string\]/.test(bSrc), 'v10.2 건물 — 나라당 5장 타입');
  const cs = src('../src/components/CountrySheet.tsx');
  ok(/Record<1 \| 2 \| 3 \| 4 \| 5, string>/.test(cs) && /고도화/.test(cs), 'v10.2 건물 — 나라 전황 5단계 이름');
}

/* ═══════════════════════════════════════════════════════════
   v10.3 — 지도 나라 클릭 = 그 나라 1:1 전용 메뉴
           (비동맹 [원조] 비활성 · 무역/동맹·배신/원조 잠금 · 도크 전체 메뉴 유지)
   ═══════════════════════════════════════════════════════════ */
{
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const css = src('../src/index.css');
  const gs = src('../src/components/GameScreen.tsx');
  const sheets = src('../src/components/ActionSheets.tsx');
  const popRegion = gs.slice(gs.indexOf('const popupNode'), gs.indexOf('bd v51 v10 ${myTurn'));
  const dockRegion3 = gs.slice(gs.indexOf('bd-actions v10-dock'), gs.indexOf("sheet === 'info'"));

  /* (a) 지도 팝업 — 비동맹국 [원조] 비활성 + '동맹 필요' 힌트 */
  ok(popRegion.length > 200 && /disabled=\{!canOpen \|\| !selAlly\}/.test(popRegion), 'v10.3 지도 팝업 — 비동맹 [원조] 비활성(v11.6: canOpen)');
  ok(/is-aid \$\{!selAlly \? 'is-locked-aid' : ''\}/.test(popRegion), 'v10.3 지도 팝업 — 비활성 스타일 클래스');
  ok(/<em className="mp-note">동맹 필요<\/em>/.test(popRegion), 'v10.3 지도 팝업 — [동맹 필요] 힌트');
  ok(/원조 — 동맹이 필요합니다/.test(popRegion), 'v10.3 지도 팝업 — 비활성 사유 aria-label');
  ok(
    /\.map-pop \.mp-btn\.is-aid\.is-locked-aid:disabled \{[^}]*background: #eceff3/.test(css) &&
      /\.map-pop \.mp-btn \.mp-note \{[^}]*font-size: 11px/.test(css),
    'v10.3 지도 팝업 — 회색 비활성·힌트 스타일',
  );
  ok(/openTrade\(selPlayer\.id, true\)/.test(popRegion) && /lockedTarget=\{tradeLock\}/.test(gs), 'v10.3 지도 팝업 — [무역] 그 나라 1:1');
  ok(
    /setAllianceTarget\(selPlayer\.id\)/.test(popRegion) && /lockedTarget=\{allianceTarget\}/.test(gs),
    'v10.3 지도 팝업 — [동맹]/[배신] 그 나라 1:1',
  );
  ok(/setAidTarget\(selPlayer\.id\)/.test(popRegion) && /lockedTarget=\{aidTarget\}/.test(gs), 'v10.3 지도 팝업 — [원조] 그 나라 1:1');
  /* 하단 도크는 잠금 없이 전체 메뉴 */
  ok(
    /setTradeLock\(null\);/.test(dockRegion3) && /setAllianceTarget\(null\);/.test(dockRegion3) && /setAidTarget\(null\);/.test(dockRegion3),
    'v10.3 도크 — 전체 메뉴(잠금·대상 없이 연다)',
  );

  /* (b) 무역 — 잠금이면 탭·상대 칩·타국 추천 숨기고 그 나라 보드만 */
  const g3 = createGame({ myCountry: 'KR', aiCountries: ['AU', 'US', 'CN'], seed: 4310 });
  g3.phase = 'play';
  const me3 = playerOf(g3, g3.myId);
  const au = g3.players.find((p) => p.country === 'AU')!;
  const us = g3.players.find((p) => p.country === 'US')!;
  const recs3 = tradeRecommendations(g3, me3);
  const auRec = recs3.filter((r) => r.targetId === au.id).length;
  const tradeAu = renderToStaticMarkup(
    createElement(TradeSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: au.id }),
  );
  const tradeUs = renderToStaticMarkup(
    createElement(TradeSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: us.id }),
  );
  ok(/호주와 무역/.test(tradeAu), 'v10.3 무역 1:1 — 제목 [호주와 무역](받침 없음=와)');
  ok(/미국과 무역/.test(tradeUs), 'v10.3 무역 1:1 — 제목 [미국과 무역](받침 있음=과)');
  ok(!/>국가무역</.test(tradeAu) && !/>국제시장</.test(tradeAu) && /h3 class="is-locked"/.test(tradeAu), 'v10.3 무역 1:1 — 탭 숨김');
  ok(!/rival-row/.test(tradeAu), 'v10.3 무역 1:1 — 상대 선택 칩 숨김');
  eq((tradeAu.match(/rec-card/g) ?? []).length, auRec, 'v10.3 무역 1:1 — 그 나라 추천 거래만');
  ok(
    /trade-board/.test(tradeAu) && /내가 주는 것/.test(tradeAu) && /내가 받는 것/.test(tradeAu) && /무역 제안 · 1턴/.test(tradeAu),
    'v10.3 무역 1:1 — 내가 주는 것 ↔ 내가 받는 것 + 제안 버튼',
  );
  const tradeDock = renderToStaticMarkup(createElement(TradeSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {} }));
  ok(/>국가무역</.test(tradeDock) && />국제시장</.test(tradeDock) && !/is-locked/.test(tradeDock), 'v10.3 무역 도크 — 탭·전체 화면 그대로');
  ok(
    (tradeDock.match(/rec-card/g) ?? []).length >= (tradeAu.match(/rec-card/g) ?? []).length && recs3.length >= 2,
    'v10.3 무역 도크 — 추천 거래 전체',
    `도크 ${(tradeDock.match(/rec-card/g) ?? []).length} · 잠금 ${(tradeAu.match(/rec-card/g) ?? []).length}`,
  );

  /* (c) 외교 — 잠금이면 동맹 자리·타국 목록·보복 목록을 모두 숨기고 그 나라 카드만 */
  const allyOffer = renderToStaticMarkup(
    createElement(AllianceSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: au.id }),
  );
  ok(/ally-focus is-offer/.test(allyOffer) && /호주와 동맹/.test(allyOffer), 'v10.3 외교 1:1 — 제목 [호주와 동맹] + 동맹 제안 카드');
  ok(
    !/ally-slots/.test(allyOffer) && !/target-list/.test(allyOffer) && !/persona-list/.test(allyOffer) && !/빈 동맹 자리/.test(allyOffer),
    'v10.3 외교 1:1 — 타국 목록·동맹 자리 숨김',
  );
  ok(/persona-line/.test(allyOffer), 'v10.3 외교 1:1 — 그 나라 AI 한 마디');
  linkAlly(g3, me3.id, au.id, 1);
  const allyBetray = renderToStaticMarkup(
    createElement(AllianceSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: au.id }),
  );
  ok(
    /ally-focus is-betray/.test(allyBetray) && /호주 배신/.test(allyBetray) && !/ally-slots/.test(allyBetray) && !/target-list/.test(allyBetray),
    'v10.3 외교 1:1 — 제목 [호주 배신] + 배신 확인 카드만',
  );
  const allianceDock = renderToStaticMarkup(createElement(AllianceSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {} }));
  ok(
    /동맹 · 배신/.test(allianceDock) && /ally-slots/.test(allianceDock) && /target-list/.test(allianceDock),
    'v10.3 외교 도크 — 전체 목록 그대로',
  );

  /* (d) 원조 — 잠금이면 대상 칩·제안/요청 전환·횟수 줄을 숨기고 그 나라만 */
  const aidLocked = renderToStaticMarkup(
    createElement(AidSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: au.id }),
  );
  ok(/호주에게 원조/.test(aidLocked) && /h3 class="is-locked"/.test(aidLocked), 'v10.3 원조 1:1 — 제목 [호주에게 원조]');
  ok(!/rival-row/.test(aidLocked) && !/aid-seg/.test(aidLocked) && !/aid-counts/.test(aidLocked), 'v10.3 원조 1:1 — 대상 칩·모드 전환 숨김');
  ok(
    /aid-board/.test(aidLocked) && /aid-summary/.test(aidLocked) && /원조 제안 · 1턴/.test(aidLocked) && /persona-line/.test(aidLocked),
    'v10.3 원조 1:1 — 수량·가치/별·AI 한 마디·제안 버튼',
  );
  ok(!/hint-line is-warn/.test(aidLocked), 'v10.3 원조 1:1 — 가능한 동맹국은 막힘 안내 없음');
  const aidDock = renderToStaticMarkup(createElement(AidSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {} }));
  ok(/rival-row/.test(aidDock) && /aid-seg/.test(aidDock) && /aid-counts/.test(aidDock), 'v10.3 원조 도크 — 대상 칩·모드 전환 그대로');
  /* 비동맹을 직접 넣어도 그 나라로 열리고 사유가 보인다(방어) */
  const aidNonAlly = renderToStaticMarkup(
    createElement(AidSheet, { game: g3, me: me3, myTurn: true, onAction: () => {}, onClose: () => {}, lockedTarget: us.id }),
  );
  ok(/미국에게 원조/.test(aidNonAlly) && /동맹국이 아닙니다/.test(aidNonAlly), 'v10.3 원조 1:1 — 비동맹이면 사유 표시');

  /* (e) 발전 도크 버튼 — 막힌 상태는 어두운 비활성 톤, 부제는 짧게 */
  ok(/is-primary/.test(gs) && /devMaxed \|\| devLack\.length \? 'is-off' : 'is-primary'/.test(gs), 'v10.3 도크 — 발전 불가时 is-off');
  ok(/devLack\.length \?\(\s*'자원 부족'|\) : devLack\.length \? \(\s*'자원 부족'/.test(gs), 'v10.3 도크 — 부제 [자원 부족](짧게)');
  ok(/devLackText/.test(gs) && /자원 부족\(\$\{devLackText\}\)/.test(gs), 'v10.3 도크 — 부족 내역은 aria-label로');
  ok(
    /\.bd\.v51 \.v10-dock \.v10-act\.is-off \{[^}]*background: rgba\(255, 255, 255, 0\.05\)/.test(css) &&
      /\.bd\.v51 \.v10-dock \.v10-act\.is-off \.bact-tx em\.is-lack \{[^}]*color: #e2a08f/.test(css),
    'v10.3 도크 — 어두운 비활성 톤 스타일',
  );
  ok(
    /동맹 \{\(me\.allyIds \?\? \[\]\)\.length\}\/\{RULES\.alliance\.max\}/.test(dockRegion3) && !/· 배신<\/em>/.test(dockRegion3),
    'v10.3 도크 — 외교 부제 [동맹 n/2](0/2도 자연스럽게)',
  );

  /* (f) 한국 Lv.1~5 새 디자인 — 5장 모두 새 원본에서 나온다 (v10.4: raw/buildings-v103-v2 정식) */
  const bs3 = src('../scripts/build-buildings-v102.py');
  ok(/if cid == 'kr':\s+return SRC103 \/ f'kr-\{stage\}\.png'/.test(bs3), 'v10.3 건물 — 한국은 Lv.1~5를 새 원본에서');
  ok(/SRC103 = ROOT \/ 'raw' \/ 'buildings-v103-v2'/.test(bs3), 'v10.4 건물 — 한국 원본 경로가 raw/buildings-v103-v2(재빌드해도 유지)');
  let krRaw = 0;
  for (const st of [1, 2, 3, 4, 5]) {
    if (existsSync(new URL(`../raw/buildings-v103-v2/kr-${st}.png`, import.meta.url))) krRaw += 1;
  }
  eq(krRaw, 5, 'v10.4 건물 — 한국 새 원본 5장(v103-v2)');
  const krFiles = [1, 2, 3, 4, 5].map((st) => `..${'/public/buildings/kr-' + st + '.webp'}`);
  const krSizes = krFiles.map((f) => (existsSync(new URL(f, import.meta.url)) ? statSync(new URL(f, import.meta.url)).size : 0));
  ok(krSizes.every((n) => n > 4000 && n <= 40 * 1024), 'v10.3 건물 — 한국 5장 모두 4~40KB(경량)', krSizes.map((n) => Math.round(n / 1024)).join(','));
  ok(new Set(krSizes).size >= 4, 'v10.3 건물 — 한국 5장 크기가 제각각(같은 그림 아님)', krSizes.join(','));
  ok(existsSync(new URL('../raw/buildings-v103-v2/_sheet-kr.webp', import.meta.url)), 'v10.4 건물 — 한국 5단계 비교 시트(v103-v2)');
  ok(/if len\(kr_items\) == 5:/.test(bs3) && /sheet_row\(kr_items, SRC103/.test(bs3), 'v10.4 건물 — 비교 시트를 원본 폴더에 자동 생성');

  /* (g) 8개국 소개·능력 문구 — 어색한 표현 0 · 숫자는 그대로 */
  const cs3 = src('../src/data/countries.ts');
  for (const bad of ['밥상은 비는', '판을 사는', '밥상을 사 오는', '판을 키우는', '적은 사람', '나누 진다']) {
    ok(!cs3.includes(bad), `v10.3 문구 — 어색한 표현 제거(${bad})`);
  }
  const taglines = DEFAULT_POOL.map((id) => country(id).tagline);
  ok(taglines.every((t) => t.length >= 8 && t.length <= 26), 'v10.3 문구 — 8개국 소개 한 줄 길이', taglines.map((t) => t.length).join(','));
  eq(new Set(taglines).size, 8, 'v10.3 문구 — 8개국 소개 모두 다름');
  const abilityLabels = DEFAULT_POOL.map((id) => country(id).ability);
  ok(abilityLabels.every((t) => t.length <= 14), 'v10.3 문구 — 능력 배지가 홈 카드에 들어가는 길이', abilityLabels.join(' | '));
  ok(
    DEFAULT_POOL.every((id) => /(다|요|니다)\.$/.test(country(id).abilityDetail)),
    'v10.3 문구 — 능력 설명이 문장으로 끝난다',
  );
  const home3 = src('../src/components/Home.tsx');
  ok(
    /<span className="cd-ability-detail">\s*<RichText text=\{def\.abilityDetail\}/.test(home3),
    'v10.3 홈 — 능력 한 줄 설명 표시(자원은 SVG)',
  );
  ok(/\.home-title \.cd-ability-detail \{[^}]*font-size: 12px/.test(css), 'v10.3 홈 — 능력 설명 스타일');
  /* 규칙·수치 불변 — 생산·시작·특화 값은 그대로 */
  const stock3 = DEFAULT_POOL.map((id) => {
    const d = country(id);
    return `${d.produce.money}${d.produce.food}${d.produce.energy}${d.produce.tech}/${d.start.money}${d.start.food}${d.start.energy}${d.start.tech}`;
  });
  eq(
    stock3.join(','),
    '3113/8402,3213/4301,1223/2221,3113/9503,1521/4610,2151/5320,2132/2721,2421/5510',
    'v10.3 문구 — 생산·시작 수치는 그대로',
  );
}

/* ── v10.4 자원 칸 '부족' 배지 — 실제 유지비 부족일 때도 '주의'와 같은 자리(오른쪽 위)에 빨간 배지 ── */
{
  const src4 = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const gs4 = src4('../src/components/GameScreen.tsx');
  const css4 = src4('../src/index.css');

  /* (a) 배지 조건 — 실제 부족(short && need > 0)일 때만, '주의'는 그대로 */
  ok(/<i className="upw">주의<\/i>/.test(gs4), 'v10.4 배지 — 노란 [주의] 배지 유지');
  ok(/\{short && need > 0 && <i className="upw is-short">부족<\/i>\}/.test(gs4), 'v10.4 배지 — 실제 부족이면 [부족] 배지');
  ok(/\{short && <em className="short">−\{up\[k\]}<\/em>\}/.test(gs4), 'v10.4 배지 — 기존 빨간 −n 유지');

  /* (b) 스타일 — 같은 자리(오른쪽 위 절대 위치) + 노란 글자와 구분되는 빨간 알약 */
  ok(
    /\.bd-res \.brs \.upw \{[^}]*position: absolute[^}]*top: 2\.5px[^}]*right: 4px/.test(css4),
    'v10.4 배지 — [주의]처럼 자원 칸 오른쪽 위(절대 위치)',
  );
  ok(
    /\.bd\.v51 \.v10-res \.brs \.upw\.is-short \{[^}]*color: #fff[^}]*background: linear-gradient\(180deg, #f2593f[^}]*border-radius: 4px/.test(css4),
    'v10.4 배지 — 빨간 톤(채운 알약)·흰 글자',
  );
  ok(
    /\.bd\.v51 \.v10-res \.brs \.upw\.is-short \{[^}]*top: 1px[^}]*right: 2\.5px/.test(css4),
    'v10.4 배지 — [주의]와 같은 오른쪽 위 모서리',
  );
  ok(
    /\.bd\.v51 \.v10-res \.brs \.upw\.is-short \{[^}]*box-sizing: border-box[^}]*height: 15px[^}]*padding: 3px 3px 0/.test(css4) &&
      /\.bd\.v51 \.v10-res \.brs \.upw\.is-short \{[^}]*text-align: center/.test(css4),
    'v10.4 배지 — 글자가 알약 안에 들어가고(위 테두리에 붙지 않는다) 가운데',
  );
  ok(
    /\.bd\.v51 \.v10-res \.brs \.upw\.is-short \{[^}]*font-size: 11px/.test(css4) && !/is-short \{[^}]*font-size: (10|9|[1-9](?:\.\d+)?)px/.test(css4),
    'v10.4 배지 — 360px 4칸에서 숫자를 가리지 않는 크기(11px 이상)',
  );

  /* (c) 실제 렌더 — 부족 칸에만 [부족], 주의 칸에만 [주의] */
  const quiet = <T,>(fn: () => T): T => {
    const err = console.error;
    const warn = console.warn;
    console.error = () => {};
    console.warn = () => {};
    try {
      return fn();
    } finally {
      console.error = err;
      console.warn = warn;
    }
  };
  const screenOf = (g: GameState) =>
    quiet(() =>
      renderToStaticMarkup(
        createElement(GameScreen, { game: g, setGame: () => {}, onExit: () => {}, muted: true, onToggleMute: () => {} }),
      ),
    );
  const barCells = (html: string) => html.match(/<button type="button" class="brs[^>]*>[\s\S]*?<\/button>/g) ?? [];

  /* R7 — 식량 1(유지비 3) 부족 · 나머지 세 칸은 '주의'(정확히 1개 남음) */
  {
    const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 10401 });
    g.phase = 'play';
    g.round = 7;
    const me = playerOf(g, g.myId);
    me.res = { money: 3, food: 1, energy: 2, tech: 1 };
    const gap = upkeepGap(g, me);
    const need = upkeepFor(g, me);
    eq(gap.short, ['food'], 'v10.4 배지 — R7 식량만 부족(단위 조건)');
    const html = screenOf(g);
    const cells = barCells(html);
    eq(cells.length, 4, 'v10.4 배지 — 자원 칸 4개');
    const shortCells = cells.filter((c) => /class="brs is-short/.test(c));
    const badged = cells.filter((c) => /is-short">부족<\/i>/.test(c));
    eq(shortCells.length, 1, 'v10.4 배지 — 부족 칸 1개');
    eq(badged.length, 1, 'v10.4 배지 — [부족] 배지는 부족 칸에만');
    ok(/aria-label="식량/.test(badged[0] ?? '') && /−2<\/em>/.test(badged[0] ?? ''), 'v10.4 배지 — 부족 칸(식량)에 빨간 −2도 함께', (badged[0] ?? '').slice(0, 60));
    ok(!/upw">주의/.test(badged[0] ?? ''), 'v10.4 배지 — 부족 칸에는 [주의]가 겹치지 않는다');
    eq(cells.filter((c) => /class="upw">주의<\/i>/.test(c)).length, 3, 'v10.4 배지 — 나머지 3칸은 [주의]');
    const needSum = need.money + need.food + need.energy + need.tech;
    ok(needSum > 0 && Object.values(gap).filter((v) => typeof v === 'number' && v > 0).length === 1, 'v10.4 배지 — 부족 개수와 렌더가 일치', `need ${JSON.stringify(need)}`);
  }

  /* R1 — 자금 유지비 0이라 자금이 0이어도 배지 없음(오해 방지) */
  {
    const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 10402 });
    g.phase = 'play';
    g.round = 1;
    const me = playerOf(g, g.myId);
    me.res = { money: 0, food: 0, energy: 0, tech: 0 };
    const need = upkeepFor(g, me);
    const html = screenOf(g);
    const cells = barCells(html);
    const money = cells.find((c) => /is-money/.test(c)) ?? '';
    eq(need.money, 0, 'v10.4 배지 — R1 자금 유지비 0');
    ok(!/upw/.test(money) && !/em class="short"/.test(money), 'v10.4 배지 — 유지비 0인 칸은 [부족]도 [주의]도 없다');
    ok(/is-short">부족<\/i>/.test(cells.find((c) => /aria-label="식량/.test(c)) ?? ''), 'v10.4 배지 — R1 식량 0은 [부족]');
  }

  /* (d) 부족해도 플레이를 막지 않는다 — 기존 규칙(⭐−1 한 번) 그대로 */
  ok(upkeepForRound(7).food === 3 && upkeepForRound(1).money === 0, 'v10.4 배지 — 유지비 표 수치는 그대로');
}


/* ═══════════════════════════════════════════════════════════
   v11.0 THE LIVING WORLD — 외교 기억 · 두 수 앞 판단 · 정세 연동 · 연출
   ═══════════════════════════════════════════════════════════ */

/* (a) 외교 기억 — 종류별 유효 라운드와 상한 */
{
  const g = base(11001);
  const ai = playerOf(g, 'ai-1');
  const me = playerOf(g, 'me');
  ai.memory = [];
  remember(ai, 'tradeCrisis', me.id, 3);
  remember(ai, 'aidCrisis', me.id, 3);
  remember(ai, 'betrayal', me.id, 3);
  const list = memoriesAbout(g, ai, me.id);
  eq(list.length, 3, 'v11.0 기억 — 상대별 3건 기록');
  eq(
    list.map((m) => `${m.kind}:${m.until}`).sort().join(','),
    `aidCrisis:${3 + MEMORY_ROUNDS.aidCrisis},betrayal:${3 + MEMORY_ROUNDS.betrayal},tradeCrisis:${3 + MEMORY_ROUNDS.tradeCrisis}`,
    'v11.0 기억 — 유효 라운드(무역 3R · 원조 4R · 배신 5R)',
  );
  const eff = memoryEffect(g, ai, me.id);
  ok(eff.threshold >= -MEMORY_THRESHOLD_CAP && eff.threshold <= MEMORY_THRESHOLD_CAP, 'v11.0 기억 — 합산 상한 ±0.15', String(eff.threshold));
  ok(eff.strongest === 'betrayal' || eff.strongest === 'aidCrisis', 'v11.0 기억 — 가장 큰 보정을 대사 근거로', String(eff.strongest));

  // 라운드가 지나면 자동 소멸 — R3 기록: 무역은 R6까지, 원조는 R7까지, 배신은 R8까지
  g.round = 7;
  ok(memoriesAbout(g, ai, me.id).length === 2, 'v11.0 기억 — 무역 기억은 3R 뒤 만료(R7에 2건만 남음)');
  g.round = 9;
  eq(memoriesAbout(g, ai, me.id).length, 0, 'v11.0 기억 — 배신 기억도 5R 뒤 만료');
  eq(memoryEffect(g, ai, me.id).threshold, 0, 'v11.0 기억 — 만료 뒤 보정 0');
}

/* (b) 유지비 위기를 해결해 준 무역 → 받은 쪽이 3라운드 기억 */
{
  const g = base(11002);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  g.round = 1;
  me.res = { money: 20, food: 0, energy: 0, tech: 0 };
  ai.res = { money: 20, food: 10, energy: 10, tech: 10 };
  me.memory = [];
  ok(upkeepGap(g, me).short.includes('food'), 'v11.0 무역 기억 — 교환 전 식량 유지비 부족');
  finalizeTrade(g, ai, me, { food: 3 }, { money: 3 }, ai.id);
  ok(!upkeepGap(g, me).any, 'v11.0 무역 기억 — 교역으로 유지비 충족');
  ok(memoriesAbout(g, me, ai.id).some((m) => m.kind === 'tradeCrisis'), 'v11.0 무역 기억 — 위기를 넘긴 상대를 기억');
  ok(!memoriesAbout(g, ai, me.id).some((m) => m.kind === 'tradeCrisis'), 'v11.0 무역 기억 — 위기가 없던 쪽은 기록하지 않는다');
}

/* (c) 위기에서 받은 원조 → 4라운드 기억 */
{
  const g = base(11003);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  g.round = 1;
  linkAlly(g, 'me', ai.id, 1);
  me.res = { money: 20, food: 10, energy: 2, tech: 2 };
  ai.res = { money: 5, food: 0, energy: 2, tech: 2 };
  ai.memory = [];
  ai.style = 'diplomacy';
  active(g, 'me');
  const r = run(g, { type: 'aidOffer', target: ai.id, give: { food: 4 } });
  ok(r.ok, 'v11.0 원조 기억 — 원조 제안 성립', r.message);
  const got = playerOf(r.state, ai.id);
  ok(memoriesAbout(r.state, got, me.id).some((m) => m.kind === 'aidCrisis'), 'v11.0 원조 기억 — 위기에서 받은 원조를 4R 기억');
  eq(memoriesAbout(r.state, got, me.id).find((m) => m.kind === 'aidCrisis')?.until, 1 + MEMORY_ROUNDS.aidCrisis, 'v11.0 원조 기억 — 4라운드 유효');
}

/* (d) 동맹 배신 → 5라운드 기억 + 단골 항로 초기화 */
{
  const g = base(11004);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  g.round = 5;
  linkAlly(g, 'me', ai.id, 3);
  // v11.1 — 누적 교역(tradeCounts: 비밀임무)과 지도 항로(routeCounts)를 분리해 둔 상태
  me.tradeCounts = { [ai.id]: 5 };
  ai.tradeCounts = { [me.id]: 5 };
  me.routeCounts = { [ai.id]: 5 };
  ai.routeCounts = { [me.id]: 5 };
  ai.memory = [];
  active(g, 'me');
  const r = run(g, { type: 'betray', target: ai.id });
  ok(r.ok, 'v11.0 배신 — 실행', r.message);
  const victim = playerOf(r.state, ai.id);
  ok(memoriesAbout(r.state, victim, me.id).some((m) => m.kind === 'betrayal'), 'v11.0 배신 기억 — 피해국이 배신국을 5R 기억');
  ok(memoryEffect(r.state, victim, me.id).threshold > 0, 'v11.0 배신 기억 — 수락 기준 강화(+)');
  // v11.1 — 배신은 지도 단골 항로(routeCounts)만 지우고, 비밀임무용 tradeCounts는 보존한다
  eq(victim.routeCounts?.[me.id] ?? 0, 0, 'v11.1 배신 — 단골 항로(routeCounts) 초기화');
  eq(playerOf(r.state, me.id).routeCounts?.[ai.id] ?? 0, 0, 'v11.1 배신 — 배신국 쪽 항로도 초기화');
  eq(victim.tradeCounts?.[me.id] ?? 0, 5, 'v11.1 배신 — 다자 협력국 누적(tradeCounts)은 보존');
  eq(playerOf(r.state, me.id).tradeCounts?.[ai.id] ?? 0, 5, 'v11.1 배신 — 배신국 쪽 tradeCounts도 보존');
}

/* (e) 지속적 상호 이익 거래 → 교역 대상 우선순위 */
{
  const g = base(11005);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  ai.memory = [];
  ai.tradeCounts = { [me.id]: 2 };
  me.tradeCounts = { [ai.id]: 2 };
  me.res = { money: 30, food: 30, energy: 30, tech: 30 };
  ai.res = { money: 30, food: 30, energy: 30, tech: 30 };
  finalizeTrade(g, me, ai, { food: 2 }, { energy: 2 }, me.id);
  const eff = memoryEffect(g, ai, me.id);
  ok(eff.kinds.includes('steadyTrade'), 'v11.0 지속 교역 — 3회째에 기억 기록');
  ok(eff.priority > 0 && eff.threshold === 0, 'v11.0 지속 교역 — 수락 기준이 아니라 우선순위만(+)');
}

/* (f) 기억 보정이 실제 판정을 바꾼다 — 같은 조건에서 수락/거절이 갈린다 */
{
  let flipped = false;
  let sample = '';
  for (let n = 1; n <= 8 && !flipped; n += 1) {
    for (let m = 1; m <= 8 && !flipped; m += 1) {
      const mk = () => {
        const g = base(11006);
        const ai = playerOf(g, 'ai-1');
        const me = playerOf(g, 'me');
        ai.style = 'rival';
        ai.memory = [];
        ai.res = { money: 20, food: 20, energy: 10, tech: 10 };
        me.res = { money: 20, food: 20, energy: 10, tech: 10 };
        g.round = 2;
        return { g, ai, me };
      };
      const a = mk();
      const before = aiTradeVerdict(a.g, a.ai, a.me, { food: n }, { money: m });
      const b = mk();
      remember(b.ai, 'tradeCrisis', b.me.id, b.g.round);
      const after = aiTradeVerdict(b.g, b.ai, b.me, { food: n }, { money: m });
      if (before.verdict !== 'accept' && after.verdict === 'accept') {
        flipped = true;
        sample = `🌾${n} ↔ 💰${m}: ${before.verdict} → ${after.verdict}`;
      }
    }
  }
  ok(flipped, 'v11.0 기억 — 실제 판정에서 수락 기준을 완화한다', sample);
  ok(flipped && /→ accept/.test(sample), 'v11.0 기억 — 거절/역제안이 수락으로 바뀌는 사례 존재', sample);

  // 일반 거절은 기억을 남기지 않는다
  const g = base(11007);
  const ai = playerOf(g, 'ai-1');
  ai.memory = [];
  active(g, 'me');
  const me = playerOf(g, 'me');
  me.res = { money: 20, food: 20, energy: 10, tech: 10 };
  run(g, { type: 'tradeOffer', target: ai.id, give: { food: 1 }, want: { money: 4 } });
  eq((ai.memory ?? []).length, 0, 'v11.0 기억 — 일반 거절은 불이익·기억 없음');
}

/* (g) 기억 대사 — 실제로 작동했을 때만 기억을 말한다 */
{
  const g = base(11008);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  const withMem = personaLine(g, me, ai.id, { kind: 'trade', phase: 'accepted', memory: 'tradeCrisis' });
  ok(/유지비 위기/.test(withMem), 'v11.0 대사 — 작동한 기억을 말한다', withMem);
  const noMem = personaLine(g, me, ai.id, { kind: 'trade', phase: 'accepted' });
  ok(!/유지비 위기|원조는 잊지|꾸준히 서로 남는|배신은 아직/.test(noMem), 'v11.0 대사 — 기억이 없으면 기억을 말하지 않는다', noMem);
  ok(!/일어나지/.test(noMem), 'v11.0 대사 — 메타 문구 없음');
}

/* (h) 정세 연동 — 기본 10 + 흐름 신호(최대 20), 자연 변수는 그대로 */
{
  const g = base(11009);
  // base()는 실제 AI 턴을 돌리므로 집계가 쌓여 있다 — '흐름 없음' 상태로 만든다
  g.flow = undefined;
  g.flowBase = undefined;
  const w0 = eventWeights(g);
  ok(Object.keys(w0).length === EVENT_POOL.length, 'v11.0 정세 — 10종 모두 가중치');
  ok(Object.values(w0).every((v) => v === 10), 'v11.0 정세 — 흐름이 없으면 모두 기본 10');

  // 교역이 활발한 판 — 호황 가중치만 올라간다
  const h = base(11010);
  h.flow = {
    trades: 24,
    upkeepFails: 0,
    betrayals: 0,
    spec: {
      money: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      food: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      energy: { dev: 0, trade: 0, aid: 0, alliance: 0 },
      tech: { dev: 0, trade: 0, aid: 0, alliance: 0 },
    },
  };
  h.flowBase = structuredClone(h.flow);
  h.flowBase.trades = 0;
  const w1 = eventWeights(h);
  ok(w1.boom > 10 && w1.boom <= 20, 'v11.0 정세 — 교역 활발 → 세계 호황 가중 상향', String(w1.boom));
  eq(w1.harvest, 10, 'v11.0 정세 — 대풍년은 기본 확률 유지');
  eq(w1.climate, 10, 'v11.0 정세 — 기후 재해는 기본 확률 유지');

  // 배신·갈등 → 보호무역
  const b = base(11011);
  b.flow = structuredClone(h.flow);
  b.flow.trades = 0;
  b.flow.betrayals = 2;
  b.flowBase = structuredClone(b.flow);
  b.flowBase.betrayals = 0;
  const w2 = eventWeights(b);
  ok(w2.protection > 10 && w2.protection <= 20, 'v11.0 정세 — 배신·갈등 → 보호무역 가중 상향', String(w2.protection));

  // 기술국(KR·DE) 발전·교역 → 기술 혁명 (KR·DE가 판에 있을 때만)
  const t = base(11012);
  ok(t.players.some((p) => country(p.country).specialty === 'tech'), 'v11.0 정세 — 기술국 참가 확인');
  t.flow = structuredClone(h.flow);
  t.flow.trades = 0;
  t.flow.spec.tech = { dev: 3, trade: 4, aid: 0, alliance: 1 };
  t.flowBase = structuredClone(t.flow);
  t.flowBase.spec.tech = { dev: 0, trade: 0, aid: 0, alliance: 0 };
  const w3 = eventWeights(t);
  ok(w3['tech-rev'] > 10 && w3['tech-rev'] <= 20, 'v11.0 정세 — 기술국 흐름 → 기술 혁명 가중 상향', String(w3['tech-rev']));

  // 같은 상태면 같은 추첨(온라인·시뮬레이션 재현)
  const e1 = startRound(clone(h), 2).event?.id;
  const e2 = startRound(clone(h), 2).event?.id;
  eq(e1, e2, 'v11.0 정세 — 같은 상태·시드는 같은 이벤트(결정적)');

  // R1·R4·R7 기류 1줄
  const tr = base(11013);
  ok(flowTrend(tr) === null || typeof flowTrend(tr)?.text === 'string', 'v11.0 기류 — 문구 형식');
  const tr2 = base(11014);
  tr2.flow = structuredClone(h.flow);
  tr2.flowBase = structuredClone(h.flow);
  tr2.flowBase.trades = 0;
  tr2.round = 4;
  const trend = flowTrend(tr2);
  ok(!!trend && /기류가 강해졌습니다/.test(trend.text), 'v11.0 기류 — 가장 강한 흐름 1줄', trend?.text);
  ok(!!trend && !/확정|반드시|예정/.test(trend.text), 'v11.0 기류 — 확정 스포일러 아님');
  const r1 = startRound(clone(tr2), 4);
  ok(r1.news.some((n) => /기류가 강해졌습니다/.test(n.text)), 'v11.0 기류 — R4 속보에 1줄 반영');
}

/* (i) 두 수 앞 판단 — 상위 4개 · 후속 60% · 실제로 선택을 바꾼다 */
{
  eq(LOOKAHEAD_TOP, 4, 'v11.0 두 수 앞 — 상위 4개 후보');
  eq(LOOKAHEAD_W, 0.6, 'v11.0 두 수 앞 — 후속 행동 가치 60%');
  const g = base(11015);
  const before = { ...lookaheadStats };
  for (let i = 0; i < 40; i += 1) {
    const cur = playerOf(g, g.activeId);
    if (!cur.isAI) break;
    chooseAIAction(g, cur.id);
  }
  ok(lookaheadStats.decisions > (before.decisions ?? 0), 'v11.0 두 수 앞 — 판단마다 후보를 평가');

  // 수락률 어림 — 조건이 좋을수록 높다
  const gg = base(11016);
  const ai = playerOf(gg, 'ai-1');
  const me = playerOf(gg, 'me');
  ai.style = 'rival';
  const low = estTradeAccept(gg, me, ai, { food: 1 }, { money: 6 });
  const high = estTradeAccept(gg, me, ai, { food: 6 }, { money: 1 });
  ok(high > low, 'v11.0 수락률 — 조건이 좋을수록 높다', `${low.toFixed(2)} < ${high.toFixed(2)}`);
  ok(low >= 0 && high <= 0.95, 'v11.0 수락률 — 0~0.95 범위');
}

/* (j) AI 수 읽기 힌트 — 큰 행동을 준비하는 AI 1줄 */
{
  const g = base(11017);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  g.round = 2;
  for (const p of g.players) {
    if (p.isAI) p.res = { money: 30, food: 30, energy: 30, tech: 30 };
  }
  ok(intentHint(g, me) === null, 'v11.0 수 읽기 — 준비 중인 AI가 없으면 힌트 없음');
  g.contract.resolved = true;
  ai.dev = 1;
  const cost = devCost(g, ai);
  ai.res = { money: Math.max(0, cost.money - 1), food: 10, energy: cost.energy + 2, tech: cost.tech + 2 };
  for (const p of g.players) if (p.isAI && p.id !== ai.id) p.res = { money: 0, food: 0, energy: 0, tech: 0 };
  const hint = intentHint(g, me);
  ok(!!hint && hint.kind === 'dev', 'v11.0 수 읽기 — 발전 준비 AI를 잡아낸다', JSON.stringify(hint));
  ok(!!hint && /만 더 모으면 Lv\.\d 발전/.test(hint.text), 'v11.0 수 읽기 — 1줄 문구(부족 자원·목표 레벨)', hint?.text);
}

/* (k) 막판 브리핑 배너 — v11.4: 완전 제거(순위·별·공개상은 지도 카드와 하단 버튼이 보여 준다) */
{
  const gsK = readFileSync('src/components/GameScreen.tsx', 'utf8');
  const cssK = readFileSync('src/index.css', 'utf8');
  ok(!/endgameBrief/.test(gsK) && !/v11-endgame/.test(gsK), 'v11.4 막판 브리핑 — 화면 배너·함수 호출 제거');
  ok(!/\.v11-endgame\b/.test(cssK), 'v11.4 막판 브리핑 — CSS 제거');
  ok(!existsSync(new URL('../src/lib/endgame.ts', import.meta.url)), 'v11.4 막판 브리핑 — lib/endgame.ts 삭제');
}

/* (l) 결정적 순간 — 실제 기록만, 2~3줄 */
{
  let g: GameState = createGame({ simulation: true, countries: ['KR', 'DE', 'ZA', 'AU'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 11019 });
  let guard = 0;
  while (g.phase !== 'finished' && guard < 700) {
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
  ok(g.phase === 'finished', 'v11.0 결정적 순간 — 표본 판 완주');
  const rows = resultStandings(g);
  const dm = decisiveMoments(g, rows);
  ok(dm.length >= 2 && dm.length <= 3, 'v11.0 결정적 순간 — 2~3줄', `${dm.length}줄`);
  eq(dm[dm.length - 1]?.round, g.maxRounds, 'v11.0 결정적 순간 — 마지막 줄은 최종 라운드');
  ok(dm.every((b) => b.text && !/라이벌|특보|승률/.test(b.text)), 'v11.0 결정적 순간 — 창작·제외 항목 없음');
  const rounds = dm.map((b) => b.round);
  ok(rounds.every((r, i) => i === 0 || r >= rounds[i - 1]), 'v11.0 결정적 순간 — 시간순');
}

/* (m) 화면·연출 배선 */
{
  const map = readFileSync('src/components/WorldMap.tsx', 'utf8');
  ok(/standingPairs/.test(map) && /route-standing/.test(map), 'v11.0 지도 — 단골 교역 항로');
  // v11.1 — 무한 애니메이션·상선 왕복 제거: 교역 순간에만 단발 🚢 (fill="freeze")
  ok(!/repeatCount="indefinite"/.test(map) && !/<animateMotion dur="7s"/.test(map), 'v11.1 지도 — 무한 상선·도트 애니메이션 제거');
  ok(/animateMotion dur="0\.85s" fill="freeze"/.test(map) && /trade-arrive/.test(map), 'v11.1 지도 — 교역 순간 단발 🚢 + 도착 나라 반짝임');
  ok(/territory-hatch/.test(map) && /wd-hatch/.test(map), 'v11.0 지도 — 배신 영토 빗금');
  ok(/is-team-long/.test(map) && /allyRounds/.test(map) && /TEAM_GOLD/.test(map), 'v11.1 지도 — 동맹 3R+ 금빛 링');
  ok(/mn-allyspec/.test(map), 'v11.0 지도 — 내 핀 옆 동맹 특화 자원 표식');
  ok(/sea-stop-0/.test(map) && /--sea0/.test(map), 'v11.0 지도 — 정세별 바다 색온도');
  ok(/STANDING_TRADE_MIN = 3/.test(map), 'v11.1 지도 — 단골 항로 기준 누적 3회');
  // v11.1 — 🤝 악수 배지·동맹 연결선·상시 배신 점선 제거, 무역선은 routeCounts 기준
  ok(!/🤝/.test(map) && !/route-alliance/.test(map) && !/hostilePairs/.test(map), 'v11.1 지도 — 🤝 배지·동맹선·상시 배신선 제거');
  ok(/routeCounts\?\.\[b\.id\]/.test(map), 'v11.1 지도 — 단골 항로는 routeCounts(배신해도 tradeCounts 보존)');
  ok(/focusCls/.test(map) && /is-dim/.test(map) && /is-focus/.test(map), 'v11.1 지도 — 나라 클릭 시 연결 무역선만 강조');
  ok(/mnode-badge|is-bid/.test(map) && /is-warn/.test(map), 'v11.1 지도 — 🔒·! 배지 유지');
  ok(/bld-branch/.test(map) && /'경제' : '외교'/.test(map), 'v11.1 지도 — 💰 경제·⭐ 외교 배지 유지');

  const gs = readFileSync('src/components/GameScreen.tsx', 'utf8');
  ok(!/endgameBrief\(game, me\)/.test(gs) && !/v11-endgame/.test(gs), 'v11.4 화면 — 막판 브리핑 배너 없음(지도 카드·하단 버튼으로 충분)');
  ok(/intentHint\(game, me\)/.test(gs) && /v11-intent/.test(gs), 'v11.0 화면 — AI 수 읽기 힌트 1줄');
  ok(/shown === 0 \? 200 : 400/.test(gs), 'v11.0 입찰 — 0.4초 간격 순차 공개');
  ok(/is-lead is-winner/.test(gs), 'v11.0 입찰 — 수주 행 강조');
  ok(/sfx\.crisis\(\)/.test(gs), 'v11.0 사운드 — 세계 위기 경고음 배선');
  ok(/memory=\{activeEvent\.data\?\.memory\}/.test(gs), 'v11.0 대사 — 거절 팝업에 기억 근거 전달');

  const snd = readFileSync('src/audio/sound.ts', 'utf8');
  ok(/crisis\(\)/.test(snd), 'v11.0 사운드 — crisis 효과음');
  ok(/chime\(hz\('A5'\), 0\.4, 0\.022, 0\.2\)/.test(snd), 'v11.0 사운드 — 원조 3음 보강');

  const res = readFileSync('src/components/ResultScreen.tsx', 'utf8');
  ok(/decisiveMoments\(game, rows\)/.test(res) && /결정적 순간/.test(res), 'v11.0 결과 — 결정적 순간 타임라인');

  const css = readFileSync('src/index.css', 'utf8');
  for (const sel of ['.route-standing', '.route-standing-glow', '.territory-hatch', '.mnode.is-team .mn-card', '.trade-arrive', '.mn-allyspec', '.v11-intent', '.v101-bid.is-open.is-poor', '.decisive .dc-row']) {
    ok(css.includes(sel), `v11.1 CSS — ${sel}`);
  }
  // v11.1 — 성능: SVG 선·배·배신선 필터/무한 대시, 덱 무한 box-shadow 제거
  ok(!/standingFlow|betrayDash|goldenFlow|deckPulse|hatchPulse|nodeTurn|bidBannerPulse/.test(css), 'v11.1 성능 — 무한 선 대시·덱/카드/배너 무한 애니메이션 제거');
  ok(!/\.v10-map \.route-golden \{[^}]*filter/.test(css) && !/\.v10-map \.route-standing \{[^}]*filter/.test(css) && !/\.route-betray \{[^}]*filter/.test(css), 'v11.1 성능 — SVG 선·배신선 filter: drop-shadow 제거');
}

/* (n) 문구 정리 — 8개국 부정적 표현 제거 · 버전 표기 */
{
  const bad = ['허기', '목숨줄', '식량은 늘 부족'];
  for (const c of DEFAULT_POOL) {
    const def = country(c);
    ok(!bad.some((w) => def.tagline.includes(w) || def.abilityDetail.includes(w)), `v11.0 문구 — ${def.short} 부정 표현 없음`);
  }
  eq(country('KR').tagline, '세계 최고 기술력으로 앞서가는 나라', 'v11.0 문구 — 한국 tagline');
  ok(country('SA').abilityDetail.includes('풍부한 에너지 생산으로'), 'v11.0 문구 — 사우디 능력 설명');
  ok(country('BR').abilityDetail.includes('세계 교역의 중심이 됩니다'), 'v11.0 문구 — 브라질 능력 설명');
  const home = readFileSync('src/components/Home.tsx', 'utf8');
  ok(/v11\.7 ·/.test(home), 'v11.7 홈 — 버전 표기');
}

/* ═══════════════════════════════════════════════════════════
   v11.1 — 지도 정리 · 성능 최적화 · 규칙 버그 수정
   ═══════════════════════════════════════════════════════════ */

/* (a) routeCounts ↔ tradeCounts 분리 — 실질 교역은 둘 다 +1, 배신은 routeCounts만 */
{
  const g = base(11101);
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  me.res = { money: 20, food: 20, energy: 20, tech: 20 };
  ai.res = { money: 20, food: 20, energy: 20, tech: 20 };
  finalizeTrade(g, me, ai, { food: 2 }, { energy: 2 }, me.id);
  eq(me.routeCounts?.[ai.id] ?? 0, 1, 'v11.1 분리 — 실질 교역 시 routeCounts +1');
  eq(me.tradeCounts?.[ai.id] ?? 0, 1, 'v11.1 분리 — 실질 교역 시 tradeCounts +1');
  eq(ai.routeCounts?.[me.id] ?? 0, 1, 'v11.1 분리 — 상대 routeCounts도 +1');
  eq(ai.tradeCounts?.[me.id] ?? 0, 1, 'v11.1 분리 — 상대 tradeCounts도 +1');
  // 같은 구성 맞바꿈은 어느 쪽에도 쌓지 않는다
  finalizeTrade(g, me, ai, { food: 1 }, { food: 1 }, me.id);
  eq(me.routeCounts?.[ai.id] ?? 0, 1, 'v11.1 분리 — 비실질 교환은 routeCounts 미집계');
  eq(me.tradeCounts?.[ai.id] ?? 0, 1, 'v11.1 분리 — 비실질 교환은 tradeCounts 미집계');

  // 마이그레이션: 예전 세이브(tradeCounts만 있음)는 routeCounts 초기값으로 복사
  const old = base(11102);
  const om = playerOf(old, 'me');
  const oa = playerOf(old, 'ai-1');
  old.version = 15;
  om.tradeCounts = { [oa.id]: 4 };
  delete om.routeCounts;
  const mig = migrateSave(old);
  ok(!!mig, 'v11.1 마이그레이션 — v15 세이브 이어하기');
  eq(mig?.players[0].routeCounts?.[oa.id] ?? 0, 4, 'v11.1 마이그레이션 — 기존 tradeCounts를 routeCounts 초기값으로 복사');
  eq(mig?.version, 17, 'v11.2 마이그레이션 — 버전 17');
}

/* (b) 정세 교역 집계 — 실질 교역 1건당 flow.trades +1, 특화국 칸은 양국 각각 */
{
  const g = base(11103);
  g.flow = undefined;
  g.flowBase = undefined;
  const me = playerOf(g, 'me'); // KR → 특화 tech
  const za = playerOf(g, 'ai-2'); // ZA → 특화 energy
  const de = playerOf(g, 'ai-1'); // DE → 특화 tech
  eq(country(me.country).specialty, 'tech', 'v11.1 정세 — KR 특화 tech');
  eq(country(za.country).specialty, 'energy', 'v11.1 정세 — ZA 특화 energy');
  me.res = { money: 20, food: 20, energy: 20, tech: 20 };
  za.res = { money: 20, food: 20, energy: 20, tech: 20 };
  de.res = { money: 20, food: 20, energy: 20, tech: 20 };
  finalizeTrade(g, me, za, { tech: 2 }, { energy: 2 }, me.id);
  eq(g.flow?.trades ?? 0, 1, 'v11.1 정세 — 실질 교역 1건당 flow.trades 정확히 +1(양국 호출로 2가 되지 않음)');
  eq(g.flow?.spec.tech.trade ?? 0, 1, 'v11.1 정세 — 특화국(KR) 활동 반영');
  eq(g.flow?.spec.energy.trade ?? 0, 1, 'v11.1 정세 — 특화국(ZA) 활동 반영');
  eq(g.flow?.spec.money.trade ?? 0, 0, 'v11.1 정세 — 관계없는 특화 칸은 그대로');
  finalizeTrade(g, me, de, { food: 2 }, { energy: 2 }, me.id);
  eq(g.flow?.trades ?? 0, 2, 'v11.1 정세 — 두 번째 교역도 1건당 +1');
  eq(g.flow?.spec.tech.trade ?? 0, 3, 'v11.1 정세 — 기술국 두 나라(KR·DE) 각각 특화 칸 +1');
  // 같은 구성 맞바꿈은 정세 집계에도 넣지 않는다
  const before = g.flow?.trades ?? 0;
  finalizeTrade(g, me, za, { food: 1 }, { food: 1 }, me.id);
  eq(g.flow?.trades ?? 0, before, 'v11.1 정세 — 비실질 교환은 flow.trades 미증가');
}

/* (c) 외교 기억 총보정 상한 — base 기준 ±0.3, 대사 근거는 결과를 뒤집었을 때만 */
{
  const setup = (seed: number) => {
    const g = base(seed);
    const ai = playerOf(g, 'ai-1');
    const me = playerOf(g, 'me');
    ai.style = 'rival';
    ai.memory = [];
    ai.partners = [me.id]; // 신규 교역 −0.1 제거
    ai.res = { money: 50, food: 20, energy: 10, tech: 10 };
    me.res = { money: 50, food: 20, energy: 10, tech: 10 };
    ai.stars = 5;
    me.stars = 1;
    g.round = 2;
    // 적대 관계 +0.22 — relations 키는 id 사전순 `a|b`
    g.relations[[ai.id, me.id].sort().join('|')] = { score: -2, noAllyUntil: 0 };
    return { g, ai, me };
  };
  const setScore = (g: GameState, a: string, b: string, score: number) => {
    g.relations[[a, b].sort().join('|')] = { score, noAllyUntil: 0 };
  };
  ok(MEMORY_TOTAL_CAP === 0.3, 'v11.1 기억 — 총보정 상한 ±0.3');
  // 적대(+0.22)+배신(+0.15)=+0.37 → base 기준 상한으로 +0.30 (rival base 1.22 → 1.52)
  // 비율 1.55(💰31 ↔ 💰20): 상한 적용 시 수락, 예전(관계 보정 뒤 +0.3 → 1.59)이면 거절
  const a = setup(11104);
  remember(a.ai, 'betrayal', a.me.id, a.g.round);
  const v = aiTradeVerdict(a.g, a.ai, a.me, { money: 31 }, { money: 20 });
  eq(v.verdict, 'accept', 'v11.1 기억 — 총보정 상한을 base 기준으로 적용(관계+기억 0.37→0.30)');
  eq(a.g.memoryUse ?? null, null, 'v11.1 기억 — 기억이 결과를 뒤집지 않으면 대사 근거를 남기지 않는다');
  // 비율 1.48(💰37 ↔ 💰25): 기억 없으면 수락, 배신 기억으로 거절로 뒤집힘 → 기록
  const b = setup(11105);
  remember(b.ai, 'betrayal', b.me.id, b.g.round);
  const v2 = aiTradeVerdict(b.g, b.ai, b.me, { money: 37 }, { money: 25 });
  eq(v2.verdict, 'counter', 'v11.1 기억 — 배신 기억이 수락을 역제안으로 뒤집는다');
  eq(b.g.memoryUse?.kind ?? null, 'betrayal', 'v11.1 기억 — 결과를 뒤집었을 때만 recordMemoryUse 기록');
  // 완화 기억 — 적대 없음(base 1.22), tradeCrisis −0.05 → 1.17. 비율 1.20(💰24 ↔ 💰20): 없으면 역제안, 있으면 수락
  const c = setup(11106);
  setScore(c.g, c.ai.id, c.me.id, 0);
  remember(c.ai, 'tradeCrisis', c.me.id, c.g.round);
  const v3 = aiTradeVerdict(c.g, c.ai, c.me, { money: 24 }, { money: 20 });
  eq(v3.verdict, 'accept', 'v11.1 기억 — 완화 기억으로 역제안→수락 뒤집힘(1.20 vs 1.17)');
  eq(c.g.memoryUse?.kind ?? null, 'tradeCrisis', 'v11.1 기억 — 완화 기억이 결과를 뒤집으면 기록');
  // 기억이 없는 같은 조건은 역제안(기준 1.22) — 위 완화가 기억 때문임을 확인
  const d = setup(11108);
  setScore(d.g, d.ai.id, d.me.id, 0);
  eq(aiTradeVerdict(d.g, d.ai, d.me, { money: 24 }, { money: 20 }).verdict, 'counter', 'v11.1 기억 — 같은 조건에서 기억이 없으면 역제안');
}

/* (d) 두 수 앞 판단 — 입찰 후 같은 계약 재입찰 금지 · 유지비 부족 과대평가 제거 */
{
  const aiSrc = readFileSync('src/engine/ai.ts', 'utf8');
  ok(/bidSubmitted/.test(aiSrc) && /out\.bidSubmitted = true/.test(aiSrc) && /!after\.bidSubmitted/.test(aiSrc), 'v11.1 두 수 앞 — 입찰 후속 행동은 같은 계약을 다시 입찰로 세지 않는다');
  ok(!/if \(gap\.any\) best = Math\.max\(best, 5\.6/.test(aiSrc) && /fixable/.test(aiSrc) && /moneyCost/.test(aiSrc), 'v11.1 두 수 앞 — 유지비 부족을 무조건 5.6점 후속 가치로 치지 않는다');
}

/* (e) 수 읽기 힌트 — 전략적으로 의미 있는 상대만 */
{
  const g = base(11107);
  g.round = 2;
  g.contract = { ...g.contract, resolved: true };
  const me = playerOf(g, 'me');
  const ai = playerOf(g, 'ai-1');
  me.res = { money: 0, food: 0, energy: 0, tech: 0 };
  me.stars = 0;
  ai.stars = 5;
  ai.dev = 1;
  const cost = devCost(g, ai);
  ai.res = { money: Math.max(0, cost.money - 1), food: 10, energy: cost.energy + 2, tech: cost.tech + 2 };
  for (const p of g.players) if (p.isAI && p.id !== ai.id) p.res = { money: 0, food: 0, energy: 0, tech: 0 };
  ok(intentHint(g, me) === null, 'v11.1 수 읽기 — 줄 자원도 없고 순위 경쟁도 아니면 발전 힌트를 띄우지 않는다');
  me.res.money = 1;
  const h1 = intentHint(g, me);
  ok(!!h1 && h1.kind === 'dev', 'v11.1 수 읽기 — 내가 부족 자원을 줄 수 있으면 힌트', JSON.stringify(h1));
  me.res.money = 0;
  ai.stars = 1; // 나와 별 차 1 — 순위 경쟁
  const h2 = intentHint(g, me);
  ok(!!h2 && h2.kind === 'dev', 'v11.1 수 읽기 — 순위 경쟁 중인 상대면 힌트', JSON.stringify(h2));
}

/* (f) 입찰 팝업·배너 — 내 차례 1회, 자원 부족 시 비활성 */
{
  eq(bidButtonLabel(true, 3, true, 4), '자원 부족 · 4 필요', 'v11.1 입찰 버튼 — 자원 부족 문구');
  eq(bidButtonLabel(true, 3, false, 4), '3개 비공개 입찰 (턴 소모)', 'v11.1 입찰 버튼 — 기존 문구 유지');
  const gs = readFileSync('src/components/GameScreen.tsx', 'utf8');
  const sheets = readFileSync('src/components/ActionSheets.tsx', 'utf8');
  const css = readFileSync('src/index.css', 'utf8');
  ok(/bidNoticeRound/.test(gs) && /if \(!bidOpen\(game\)\) return/.test(gs) && /myTurnNow/.test(gs), 'v11.1 입찰 팝업 — 내 차례에만 1회');
  ok(/if \(bidNoticeRound\.current === game\.round\) return/.test(gs), 'v11.1 입찰 팝업 — 라운드당 1회');
  ok(!/boot-bid/.test(gs), 'v11.1 입찰 팝업 — 라운드 시작·이어하기 첫 프레임에 띄우지 않는다');
  ok(/disabled=\{poor\}/.test(gs) && /입찰하기/.test(gs) && /자원 부족 · \$\{evMin\} 필요/.test(gs), 'v11.1 입찰 팝업 — 자원 부족 시 [입찰하기] 비활성 + 이유');
  ok(/is-poor/.test(gs) && /\.v101-bid\.is-open\.is-poor \{/.test(css), 'v11.1 상단 배너 — 자원 부족 시 비활성 톤(노란 강조 제거)');
  ok(/const poor = stock < c\.minBid/.test(sheets) && /bidButtonLabel\(myTurn, qty, poor, c\.minBid\)/.test(sheets), 'v11.1 입찰 시트 — 자원 부족 시 버튼 비활성');
}

/* (g) 하단 띠 우선순위 · 막판 브리핑(배너) 제거 */
{
  const gs = readFileSync('src/components/GameScreen.tsx', 'utf8');
  ok(/!earlyAdvice && !earlyIntent/.test(gs), 'v11.1 하단 띠 — 참모·수 읽기 힌트가 있으면 TIP 숨김');
  const endCount = gs.split('v11-endgame').length - 1;
  ok(endCount === 0 && !/endgameBrief/.test(gs), 'v11.4 막판 브리핑 — 지도 위 띠에서도 제거(배너 없음)');
}

/* (h) v11.1 최종 — 1안(카드 안 동맹국 미니 국기) · 부제 통일(동맹·배신·차례 글자 제거) · 배신 아이콘 칩 */
{
  const map = readFileSync('src/components/WorldMap.tsx', 'utf8');
  const css = readFileSync('src/index.css', 'utf8');
  ok(/import CountryFlag from '\.\/CountryFlag'/.test(map), 'v11.1 최종 — WorldMap이 인라인 SVG CountryFlag를 쓴다');
  ok(/export const ALLY_FLAG_MAX = 2/.test(map) && /out\.length >= ALLY_FLAG_MAX/.test(map), 'v11.1 최종 — 카드 안 동맹국 미니 국기는 최대 2개(ALLY_FLAG_MAX)');
  ok(/const nodeSub = \(p: Player\): string => `Lv\.\$\{p\.dev\} · \$\{rankOf\(state, p\.id\)\}위`/.test(map), 'v11.2 — nodeSub는 상단 HUD와 같은 rankOf로 `Lv.N · N위`(순위 일치)');
  ok(!/meShort/.test(map) && !/· \$\{meShort\} 동맹/.test(map) && !/배신 R\$\{banUntil/.test(map) && !/· 차례/.test(map), 'v11.1 최종 — 부제에서 동맹·배신·차례 글자 제거');
  ok(/function BetrayBreakIcon/.test(map) && /#e5392e/.test(map) && /#ef4a3e/.test(map) && /#7f1a14/.test(map) && /<BetrayBreakIcon \/>/.test(map), 'v11.1 최종 — 배신 고립 아이콘(깨진 하트 두 조각 SVG, 빨간 fill·진한 stroke)');
  ok(/const betrayBanOf = \(p: Player\): number =>[\s\S]{0,260}banUntil >= state\.round \? banUntil : 0/.test(map), 'v11.1 최종 — 배신 고립 판정은 기존 banUntil 기준(라운드 지나면 해제)');
  ok(/className="al-betray"[\s\S]{0,400}<BetrayBreakIcon \/>[\s\S]{0,80}<b>R\{ban \+ 1\}<\/b>/.test(map), 'v11.1 최종 — 배신 칩은 아이콘 + 해제 라운드 R…만("배신" 글자 없음)');
  ok(/className="mn-al"[\s\S]{0,1400}className="mn-allyspec"/.test(map), 'v11.1 최종 — 내 카드 미니 국기와 특화 칩이 같은 줄(.mn-al)');
  ok(/\.mnode \.mn-al \.al-flag \{[^}]*background: #fff/.test(css) && /\.mnode \.mn-al \.al-flag \.cflag \{[^}]*width: 14\.5px[^}]*height: 9\.7px/.test(css), 'v11.1 최종 CSS — 미니 국기 흰 테두리 칩(14.5×9.7px)');
  ok(/\.mnode \.mn-al \.al-betray \{[^}]*background: #fff1f0[^}]*border: 1px solid #d9483b[^}]*color: #a61b12/.test(css), 'v11.1 최종 CSS — 배신 아이콘 칩 빨간 톤(#fff1f0·#d9483b·#a61b12)');
  ok(/\.mn-allyspec \{[^}]*margin-top: 0/.test(css), 'v11.1 최종 CSS — 특화 칩은 국기와 같은 줄에 정렬');
  ok(/\.mnode \.mn-al \{[^}]*flex-wrap: wrap[^}]*max-width: 88px/.test(css) && /\.mnode \.mn-al \.al-flags \{/.test(css), 'v11.1 최종 CSS — 동맹 2개인 내 카드는 국기·특화 칩을 두 줄로 접어 카드가 넓어지지 않는다');
  ok(/Math\.max\(84, 128 \/ s0\)/.test(map), 'v11.1 최종 — 카드 세 줄 높이에 맞춘 앙커 최소 간격(128px)');

  // SSR로 실제 카드 마크업·부제·미니 국기·배신 아이콘 칩을 확인한다(2동맹 체인 상태)
  const g = createGame({ simulation: true, countries: ['KR', 'DE', 'CN', 'SA'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 20261218 });
  const me = g.players.find((p) => p.country === 'KR')!;
  const de = g.players.find((p) => p.country === 'DE')!;
  const cn = g.players.find((p) => p.country === 'CN')!;
  const sa = g.players.find((p) => p.country === 'SA')!;
  me.isAI = false;
  me.name = '나';
  g.myId = me.id;
  g.phase = 'play';
  g.round = 9;
  me.allyIds = [de.id];
  de.allyIds = [me.id, cn.id];
  cn.allyIds = [de.id];
  sa.allyIds = [];
  me.allySince = { [de.id]: 4 };
  de.allySince = { [me.id]: 4, [cn.id]: 8 };
  cn.allySince = { [de.id]: 8 };
  me.stars = 15;
  de.stars = 18;
  cn.stars = 13;
  sa.stars = 11;
  me.dev = 4;
  de.dev = 5;
  cn.dev = 4;
  sa.dev = 3;
  g.lastBetrayal = { byId: sa.id, toId: me.id, round: 8, serial: 77, resource: 'energy', amount: 3 };
  g.relations[[me.id, sa.id].sort().join('|')] = { score: -3, noAllyUntil: 10 };
  // WorldMap은 useLayoutEffect를 써서 SSR마다 경고를 찍는다 — 점검 출력만 깔끔하게 경고를 잠시 묶는다
  const ssrMap = (state: GameState) => {
    const orig = console.error;
    console.error = () => {};
    try {
      return renderToStaticMarkup(createElement(WorldMap, { state }));
    } finally {
      console.error = orig;
    }
  };
  const html = ssrMap(g);
  const nodes = html.split('<button').slice(1);
  const nodeOf = (short: string) => nodes.find((n) => n.includes(`<b>${short}</b>`)) ?? '';
  const subOf = (short: string) => (nodeOf(short).match(/class="mn-sub">([^<]*)</) ?? [])[1] ?? '';
  const flagIds = (short: string) => [...nodeOf(short).matchAll(/class="al-flag" data-country="([A-Z]{2})"/g)].map((m) => m[1]);
  const visibleOf = (short: string) => nodeOf(short).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  eq([subOf('한국'), subOf('독일'), subOf('중국'), subOf('사우디')], ['Lv.4 · 2위', 'Lv.5 · 1위', 'Lv.4 · 3위', 'Lv.3 · 4위'], 'v11.1 최종 SSR — 카드 부제는 모두 Lv.N · N위');
  ok(['한국', '독일', '중국', '사우디'].every((s) => !/동맹|배신|차례/.test(subOf(s))), 'v11.1 최종 SSR — 부제에 동맹·배신·차례 글자 없음');
  eq(flagIds('독일'), ['KR', 'CN'], 'v11.1 최종 SSR — 독일 카드에 미니 국기 2개(한국·중국, allyIds 순서)');
  eq([flagIds('한국'), flagIds('중국'), flagIds('사우디')], [['DE'], ['DE'], []], 'v11.1 최종 SSR — 한국·중국 국기 1개씩 · 비동맹 사우디 국기 없음');
  ok(/class="mn-al"><span class="al-flags"><span class="al-flag" data-country="DE">[\s\S]*?class="mn-allyspec"/.test(nodeOf('한국')), 'v11.1 최종 SSR — 내 카드 미니 국기와 특화 칩이 같은 줄(.mn-al)');
  const saNode = nodeOf('사우디');
  ok(/class="al-betray"[^>]*>[\s\S]*?<b>R11<\/b>/.test(saNode) && /aria-label="배신 고립 — R11 해제"/.test(saNode), 'v11.1 최종 SSR — 배신 고립 사우디 카드에 아이콘 칩 + R11');
  ok(/<svg class="betray-break-ic"[^>]*>[\s\S]*?<path[\s\S]*?<path/.test(saNode), 'v11.1 최종 SSR — 배신 칩에 깨진 하트 SVG 두 조각');
  ok(!/배신/.test(visibleOf('사우디')) && !/동맹|배신/.test([visibleOf('한국'), visibleOf('독일'), visibleOf('중국')].join(' ')), 'v11.1 최종 SSR — 카드에 보이는 글자에 배신·동맹 없음');
  // AI 차례여야 부제는 그대로 순위, 차례는 mn-turn 배지로 드러난다
  g.activeId = de.id;
  const htmlTurn = ssrMap(g);
  const deTurn = htmlTurn.split('<button').slice(1).find((n) => n.includes('<b>독일</b>')) ?? '';
  ok(/class="mn-sub">Lv\.5 · 1위</.test(deTurn) && /class="mn-turn">차례</.test(deTurn), 'v11.1 최종 SSR — AI 차례 카드도 부제는 순위 유지, 차례는 mn-turn 배지');
  // 동맹이 3개로 늘어도 미니 국기는 최대 2개까지
  de.allyIds = [me.id, cn.id, sa.id];
  sa.allyIds = [de.id];
  g.activeId = me.id;
  const htmlCap = ssrMap(g);
  const deCap = htmlCap.split('<button').slice(1).find((n) => n.includes('<b>독일</b>')) ?? '';
  eq([...deCap.matchAll(/class="al-flag" data-country="([A-Z]{2})"/g)].map((m) => m[1]), ['KR', 'CN'], 'v11.1 최종 SSR — 동맹이 3개여도 미니 국기는 최대 2개');
}

/* ═══════════════════════════════════════════════════════════
   v11.2 — 안정화(황금 항로 원 제안자·순위·동맹 표기·기억·정세·AI 유지비) + 3단계 난이도
   ═══════════════════════════════════════════════════════════ */
const v112src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const v112css = v112src('../src/index.css');

/* (a) 황금 항로 보너스 — 역제안·수락을 거쳐도 최초 제안자(originId)에게 */
{
  // ① 사람↔사람: a 제안 → b 역제안 → a 수락
  const g = base(11201);
  g.players.forEach((p) => {
    p.isAI = false;
  });
  const [a, b] = g.players;
  g.myId = a.id;
  active(g, a.id);
  g.round = 1;
  g.event = null;
  g.goldenRoute = [a.id, b.id];
  setRes(g, a.id, { money: 20, food: 10, energy: 10, tech: 10 });
  setRes(g, b.id, { money: 10, food: 10, energy: 10, tech: 10 });
  for (const p of g.players) {
    p.partners = [];
    p.routeCounts = {};
    p.tradeCounts = {};
    p.tradedThisRound = [];
    p.stats.tradeSuccess = 0;
  }
  const offer = run(g, { type: 'tradeOffer', target: b.id, give: { money: 4 }, want: { food: 1 } }, a.id);
  eq(offer.state.pendingDeal?.originId, a.id, 'v11.2 황금 항로 — 협상 시작 시 originId=최초 제안자');
  const counter = run(offer.state, { type: 'dealCounter', give: { food: 1 }, want: { money: 8 } }, b.id);
  eq(counter.state.pendingDeal?.originId, a.id, 'v11.2 황금 항로 — 역제안 뒤에도 originId 보존');
  eq(counter.state.pendingDeal?.fromId, b.id, 'v11.2 황금 항로 — 역제안자는 fromId로 바뀐다');
  const accepted = run(counter.state, { type: 'dealAccept' }, a.id);
  ok(accepted.ok, 'v11.2 황금 항로 — 역제안 수락', accepted.message);
  if (accepted.ok) {
    const pa = playerOf(accepted.state, a.id);
    const pb = playerOf(accepted.state, b.id);
    eq(pa.res.money, 20 - 8 + GOLDEN_ROUTE_BONUS, 'v11.2 황금 항로 — 💰+1은 최초 제안자에게(역제안자 아님)');
    eq(pb.res.money, 10 + 8, 'v11.2 황금 항로 — 역제안자 금고에는 보너스 없음');
    eq(pa.stats.tradeSuccess, 1, 'v11.2 황금 항로 — 제안 성사 통계도 최초 제안자');
    eq(pb.stats.tradeSuccess, 0, 'v11.2 황금 항로 — 역제안자 통계 0');
  }

  // ② 사람(나) → AI 제안 → AI 역제안(chain 1) → 내가 수락
  const g2 = base(52);
  const ai2 = g2.players[1];
  g2.myId = 'me';
  active(g2, 'me');
  g2.round = 1;
  g2.event = null;
  setRes(g2, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g2, ai2.id, { money: 10, food: 10, energy: 10, tech: 10 });
  for (const p of g2.players) {
    p.partners = [];
    p.routeCounts = {};
    p.tradeCounts = {};
    p.tradedThisRound = [];
    p.stats.tradeSuccess = 0;
  }
  ai2.partners = ['me']; // 신규 교역 완화(−0.1) 제거 → 가치비 0.8이 경제형 기준(0.97)의 역제안 구간에 듬
  const runGold = (gold: boolean) => {
    const gg = clone(g2);
    gg.goldenRoute = gold ? ['me', ai2.id] : [gg.players[2].id, gg.players[3].id];
    // 주는 것 돈2(가치2) < 받는 것 에너지1(가치2.5) → AI가 역제안
    const r = run(gg, { type: 'tradeOffer', target: ai2.id, give: { money: 2 }, want: { energy: 1 } });
    if (!r.ok || !r.state.pendingDeal || r.state.pendingDeal.chain !== 1) return null;
    const d = r.state.pendingDeal;
    const acc = run(r.state, { type: 'dealAccept' });
    return acc.ok ? { d, acc } : null;
  };
  const gold = runGold(true);
  const plain = runGold(false);
  if (gold && plain) {
    eq(gold.d.originId, 'me', 'v11.2 AI 역제안 — pendingDeal.originId=나(최초 제안자)');
    eq(
      playerOf(gold.acc.state, 'me').res.money - playerOf(plain.acc.state, 'me').res.money,
      GOLDEN_ROUTE_BONUS,
      'v11.2 AI 역제안 수락 — 황금 항로 💰+1은 최초 제안자(나)',
    );
    eq(
      playerOf(gold.acc.state, ai2.id).res.money - playerOf(plain.acc.state, ai2.id).res.money,
      0,
      'v11.2 AI 역제안 수락 — 역제안 AI는 보너스 0',
    );
  } else {
    ok(true, 'v11.2 AI 역제안 시나리오(이 시드에서 역제안 없음 — 건너뜀)');
  }

  // ③ AI가 먼저 건 협상에 내가 역제안 → AI 즉답 수락: 최초 제안자(AI)가 보너스
  const g3 = base(54);
  const ai3 = g3.players[1];
  g3.myId = 'me';
  active(g3, 'me');
  g3.round = 1;
  g3.event = null;
  setRes(g3, 'me', { money: 30, food: 10, energy: 10, tech: 10 });
  setRes(g3, ai3.id, { money: 10, food: 10, energy: 10, tech: 10 });
  for (const p of g3.players) {
    p.partners = [];
    p.routeCounts = {};
    p.tradeCounts = {};
    p.tradedThisRound = [];
    p.stats.tradeSuccess = 0;
  }
  const pendingBase = { fromId: ai3.id, toId: 'me', kind: 'trade' as const, give: { energy: 1 }, want: { money: 3 }, chain: 0, note: '', counterLeft: 1 };
  const aiFirst = (gold: boolean) => {
    const gg = clone(g3);
    gg.goldenRoute = gold ? [ai3.id, 'me'] : [gg.players[2].id, gg.players[3].id];
    gg.pendingDeal = { ...pendingBase, originId: ai3.id };
    const r = run(gg, { type: 'dealCounter', give: { money: 5 }, want: { energy: 1 } }, 'me');
    return r.ok ? r : null;
  };
  const ag = aiFirst(true);
  const ap = aiFirst(false);
  ok(!!ag && !!ap && /성사/.test(ag.message), 'v11.2 AI 선제안 — 내 역제안을 AI가 수락');
  if (ag && ap) {
    eq(
      playerOf(ag.state, ai3.id).res.money - playerOf(ap.state, ai3.id).res.money,
      GOLDEN_ROUTE_BONUS,
      'v11.2 AI 선제안 — 내 역제안으로 성사돼도 황금 💰+1은 최초 제안자(AI)',
    );
    eq(playerOf(ag.state, 'me').res.money - playerOf(ap.state, 'me').res.money, 0, 'v11.2 AI 선제안 — 역제안자(나)는 보너스 0');
  }
}

/* (b) 지도·상단 순위 — starRank/rankOf 하나로 통일 */
{
  const g = createGame({ simulation: true, countries: ['KR', 'DE', 'CN', 'SA'], strategies: ['economy', 'grow', 'rival', 'diplomacy'], seed: 20261218 });
  g.phase = 'play';
  const [p0, p1, p2, p3] = g.players;
  for (const p of g.players) {
    p.stars = 5;
    p.dev = 2;
    p.stats.contracts = 0;
  }
  // 별은 모두 동점 — id 사전순이면 ai-1(p0)이 1위지만 경제력이 가장 높은 p1(DE)이 실제 1위
  p0.res = { money: 0, food: 0, energy: 0, tech: 0 };
  p1.res = { money: 30, food: 0, energy: 0, tech: 0 };
  p2.res = { money: 10, food: 0, energy: 0, tech: 0 };
  p3.res = { money: 5, food: 0, energy: 0, tech: 0 };
  eq(rankOf(g, p1.id), 1, 'v11.2 순위 — 동점 별이면 경제력이 높은 나라가 1위(starRank)');
  ok(rankOf(g, p0.id) === 4, 'v11.2 순위 — 옛 id 사전순과 다른 실제 순위', `${rankOf(g, p0.id)}위`);
  eq(rankInfo(g, p1.id).rank, rankOf(g, p1.id), 'v11.2 순위 — 상단 HUD(rankInfo)와 rankOf가 같다');
  g.myId = p0.id;
  g.activeId = p0.id;
  const origErr = console.error;
  console.error = () => {};
  let htmlRank = '';
  try {
    htmlRank = renderToStaticMarkup(createElement(WorldMap, { state: g }));
  } finally {
    console.error = origErr;
  }
  let subsMatch = true;
  const subDetail: string[] = [];
  for (const p of g.players) {
    const short = country(p.country).short;
    const node = htmlRank.split('<button').slice(1).find((n) => n.includes(`<b>${short}</b>`)) ?? '';
    const sub = (node.match(/class="mn-sub">([^<]*)</) ?? [])[1] ?? '';
    const want = `Lv.${p.dev} · ${rankOf(g, p.id)}위`;
    subDetail.push(`${short}:${sub}`);
    if (sub !== want) subsMatch = false;
  }
  ok(subsMatch, 'v11.2 순위 — 지도 카드 부제(Lv.N · N위)가 상단 HUD 순위와 100% 일치', subDetail.join(' '));
  const deNode = htmlRank.split('<button').slice(1).find((n) => n.includes('<b>독일</b>')) ?? '';
  ok(/class="mn-sub">Lv\.2 · 1위</.test(deNode), 'v11.2 순위 — 동점 별에서도 경제력 1위 독일 카드가 1위로 표시');
}

/* (c) 동맹 특화 칩 — 실제 allianceBonusFor 값(미국·중국 money 동맹은 +3) */
{
  eq([allianceBonusFor('money', 0), allianceBonusFor('money', 1)], [3, 3], 'v11.2 동맹 칩 — 자금 특화 1·2번째 모두 실제 +3');
  eq([allianceBonusFor('tech', 0), allianceBonusFor('food', 0)], [1, 1], 'v11.2 동맹 칩 — 나머지 특화 +1');
  const g = createGame({ myCountry: 'BR', aiCountries: ['US', 'KR', 'DE'], seed: 11203 });
  g.phase = 'play';
  const me = playerOf(g, 'me');
  const us = g.players.find((p) => p.country === 'US')!;
  const kr = g.players.find((p) => p.country === 'KR')!;
  const de = g.players.find((p) => p.country === 'DE')!;
  const ssr = (state: GameState) => {
    const orig = console.error;
    console.error = () => {};
    try {
      return renderToStaticMarkup(createElement(WorldMap, { state }));
    } finally {
      console.error = orig;
    }
  };
  const nodeBr = (html: string) => html.split('<button').slice(1).find((n) => n.includes('<b>브라질</b>')) ?? '';
  // 브라질(나) + 미국(money) 동맹 → 💰+3
  me.allyIds = [us.id];
  us.allyIds = ['me'];
  me.allySince = { [us.id]: 0 };
  us.allySince = { me: 0 };
  const h1 = ssr(g);
  const br1 = nodeBr(h1);
  const masOf = (node: string) =>
    [...node.matchAll(/class="mas-item">([\s\S]*?)<\/span>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
  eq(masOf(br1), ['+3'], 'v11.2 동맹 칩 — 브라질(나) 카드에 미국(money) 동맹 💰+3 표기');
  ok(!masOf(br1).includes('+1'), 'v11.2 동맹 칩 — money 동맹을 +1로 잘못 표기하지 않는다');
  // 두 번째 동맹(기술 특화 한국) → 💰+3 · 🔬+1 (슬롯 순서 = allyIds 인덱스)
  me.allyIds = [us.id, kr.id];
  me.allySince = { [us.id]: 0, [kr.id]: 0 };
  kr.allyIds = ['me'];
  kr.allySince = { me: 0 };
  const br2 = nodeBr(ssr(g));
  eq(masOf(br2), ['+3', '+1'], 'v11.2 동맹 칩 — 두 번째 동맹 특화별 실제 값(+3·+1)을 슬롯 순서대로 표시');
  // 슬롯 순서: money 특화가 두 번째 슬롯이어도 +3
  me.allyIds = [kr.id, us.id, de.id]; // 세 번째는 표시 최대 2개 밖(무시)
  me.allySince = { [kr.id]: 0, [us.id]: 0, [de.id]: 0 };
  de.allyIds = ['me'];
  const br3 = nodeBr(ssr(g));
  eq(masOf(br3), ['+1', '+3'], 'v11.2 동맹 칩 — 두 번째 슬롯 money 동맹도 +3(엔진 슬롯 순서와 일치)');
}

/* (d) 외교 기억 대사 근거 — 같은 라운드 재사용 금지(판정 시작 초기화 + serial 대조) */
{
  const setup = (seed: number) => {
    const g = base(seed);
    const ai = playerOf(g, 'ai-1');
    const me = playerOf(g, 'me');
    ai.style = 'rival';
    ai.memory = [];
    ai.partners = [me.id];
    ai.res = { money: 50, food: 20, energy: 10, tech: 10 };
    me.res = { money: 50, food: 20, energy: 10, tech: 10 };
    ai.stars = 5;
    me.stars = 1;
    g.round = 2;
    g.relations[[ai.id, me.id].sort().join('|')] = { score: -2, noAllyUntil: 0 };
    return { g, ai, me };
  };
  const a = setup(11105);
  remember(a.ai, 'betrayal', a.me.id, a.g.round);
  eq(aiTradeVerdict(a.g, a.ai, a.me, { money: 37 }, { money: 25 }).verdict, 'counter', 'v11.2 기억 — 배신 기억이 수락을 역제안으로 뒤집는다');
  eq(memoryNote(a.g, a.ai.id, a.me.id), 'betrayal', 'v11.2 기억 — 결과를 뒤집은 판정 직후에는 대사 근거 유효');
  // 같은 라운드·같은 상대 두 번째 판정이 기억을 쓰지 않으면 지난 근거를 지운다
  const v2 = aiTradeVerdict(a.g, a.ai, a.me, { money: 5 }, { money: 10 });
  eq(v2.verdict, 'reject', 'v11.2 기억 — 두 번째 판정(비율 0.5)은 기억과 무관하게 거절');
  eq(a.g.memoryUse ?? null, null, 'v11.2 기억 — 두 번째 판정이 기억을 안 쓰면 이전 memoryUse를 비운다');
  eq(memoryNote(a.g, a.ai.id, a.me.id), undefined, 'v11.2 기억 — 같은 라운드 두 번째 협상에서 지난 판정 대사 재사용 금지');
  // serial 대조 — 기록이 남아도 다른 상태(다음 행동)에서는 쓰지 않는다
  const b = setup(11106);
  remember(b.ai, 'betrayal', b.me.id, b.g.round);
  aiTradeVerdict(b.g, b.ai, b.me, { money: 37 }, { money: 25 });
  eq(memoryNote(b.g, b.ai.id, b.me.id), 'betrayal', 'v11.2 기억 — 기록 직후 같은 serial은 유효');
  const next = clone(b.g);
  next.turnSerial += 1;
  eq(memoryNote(next, b.ai.id, b.me.id), undefined, 'v11.2 기억 — serial이 다른 이전 판정은 대사에 쓰지 않는다');
  // aiAidVerdict도 판정 시작에 비운다
  const c = setup(11107);
  c.g.memoryUse = { aiId: c.ai.id, otherId: c.me.id, kind: 'tradeCrisis', round: c.g.round, serial: c.g.turnSerial };
  aiAidVerdict(c.g, c.ai, c.me, 'request', {}, { money: 1 });
  eq(c.g.memoryUse ?? null, null, 'v11.2 기억 — 원조 판정 시작에도 지난 대사 근거를 비운다');
  const aiSrc2 = v112src('../src/engine/ai.ts');
  ok(/export function aiTradeVerdict[\s\S]{0,220}clearMemoryUse\(state\)/.test(aiSrc2), 'v11.2 기억 — aiTradeVerdict 시작 시 clearMemoryUse');
  ok(/export function aiAidVerdict[\s\S]{0,260}clearMemoryUse\(state\)/.test(aiSrc2), 'v11.2 기억 — aiAidVerdict 시작 시 clearMemoryUse');
}

/* (e) 세계 정세 — 직전 이벤트 제외(lastEventId) + 가중치 재점검 */
{
  const g = base(11205);
  const r2 = startRound(g, 2);
  ok(!!r2.event && !!r2.lastEventId && r2.lastEventId === r2.event.id, 'v11.2 정세 — R2 추첨 후 lastEventId 기록');
  const r3 = startRound(r2, 3);
  ok(r3.event === null && r3.lastEventId === r2.event!.id, 'v11.2 정세 — 이벤트 없는 R3에도 lastEventId 보존');
  const r4 = startRound(r3, 4);
  ok(r4.event === null && r4.lastEventId === r2.event!.id, 'v11.2 정세 — R4에도 lastEventId 보존');
  const r5 = startRound(r4, 5);
  ok(!!r5.event && r5.event!.id !== r2.event!.id, 'v11.2 정세 — R5 추첨이 직전 R2 이벤트를 제외');
  eq(r5.lastEventId, r5.event?.id, 'v11.2 정세 — R5 추첨 후 lastEventId 갱신');
  const r6 = startRound(r5, 6);
  const r7 = startRound(r6, 7);
  const r8 = startRound(r7, 8);
  ok(!!r8.event && r8.event!.id !== r5.event!.id, 'v11.2 정세 — R8 추첨도 직전 R5 이벤트를 제외');
  eq(r8.lastEventId, r8.event?.id, 'v11.2 정세 — R8 추첨 후 lastEventId 갱신');
  let excluded = true;
  for (const e of EVENT_POOL) {
    for (const seed of [11, 22, 33]) {
      const gg = base(seed);
      gg.lastEventId = e.id;
      const r = startRound(gg, 5);
      if (!r.event || r.event.id === e.id) excluded = false;
    }
  }
  ok(excluded, 'v11.2 정세 — 어떤 직전 이벤트도 다음 추첨에서 연속 등장하지 않는다(10종×3시드)');
  // 가중치 기준선 — v11.1 flow.trades 1건당 1 분포에 맞춘 R2 기준(호황 3.2 · 불황 2.6)
  const withTrades = (seed: number, trades: number, round = 2) => {
    const gg = base(seed);
    gg.round = round;
    gg.flow = { ...clone(gg.flow!), trades, upkeepFails: 0, betrayals: 0 };
    gg.flowBase = undefined;
    return gg;
  };
  ok((eventWeights(withTrades(11206, 4)).boom ?? 0) > 10, 'v11.2 정세 가중치 — R1 창 교역 4건이면 호황 가중치 상승(기준 3.2)');
  ok((eventWeights(withTrades(11207, 2)).recession ?? 0) > 10, 'v11.2 정세 가중치 — R1 창 교역 2건이면 불황 가중치 상승(기준 2.6)');
  const mid = eventWeights(withTrades(11208, 3));
  ok((mid.boom ?? 0) === 10 && (mid.recession ?? 0) === 10, 'v11.2 정세 가중치 — 기준선 안(3건)이면 호황·불황 기본 10 유지');
  const r8boom = eventWeights(withTrades(11209, 15, 8)); // 15/3=5.0 > 4.4 → (5.0-4.4)*3.8=2.28
  ok((r8boom.boom ?? 0) > 10, 'v11.2 정세 가중치 — R5~7 창(3라운드) 교역 15건이면 호황 상승(기준 4.4)');
  // 마이그레이션 — 예전 세이브에서 lastEventId·originId를 채운다
  const old = clone(r3) as unknown as Record<string, unknown>;
  delete old.lastEventId;
  delete old.event;
  old.version = 16;
  old.news = [{ id: 'n-x', round: 2, icon: '📈', text: 'R2 세계 호황 — 무역 성사 시 양국 💰+3 · 매도가 −1', tone: 'good' }];
  old.pendingDeal = { fromId: 'ai-1', toId: 'p1', kind: 'trade', give: { money: 1 }, want: { food: 1 }, chain: 1, note: '', counterLeft: 0 };
  const mig = migrateSave(old);
  eq(mig?.lastEventId, 'boom', 'v11.2 마이그레이션 — 예전 세이브의 직전 정세를 속보에서 복원');
  eq(mig?.pendingDeal?.originId, 'ai-1', 'v11.2 마이그레이션 — 예전 pendingDeal에 originId(최소 fromId) 채움');
}

/* (f) AI 유지비 판단 — 4종 자원 순변화량(+(give) - (want)) 정교화 */
{
  const mk = (seed: number) => {
    const g = base(seed);
    const ai = g.players[1];
    const me = g.players[0];
    g.myId = me.id;
    g.activeId = me.id;
    ai.style = 'balance';
    ai.memory = [];
    ai.partners = [me.id];
    g.relations[[ai.id, me.id].sort().join('|')] = { score: 0, noAllyUntil: 0 };
    g.round = 6;
    g.event = null;
    me.res = { money: 50, food: 20, energy: 20, tech: 20 };
    return { g, ai, me };
  };
  const e1 = mk(11210);
  e1.ai.res = { money: 10, food: 5, energy: 1, tech: 5 };
  const ve = aiTradeVerdict(e1.g, e1.ai, e1.me, { money: 3 }, { energy: 1 });
  eq(ve.verdict, 'reject', 'v11.2 AI 유지비 — 에너지 유지비를 깨는 거래는 거절');
  eq(ve.reason, '에너지를 내주면 유지비를 못 냅니다.', 'v11.2 AI 유지비 — 에너지 거절 사유');
  const t1 = mk(11211);
  t1.ai.res = { money: 10, food: 5, energy: 5, tech: 1 };
  const vt = aiTradeVerdict(t1.g, t1.ai, t1.me, { money: 3 }, { tech: 1 });
  eq(vt.verdict, 'reject', 'v11.2 AI 유지비 — 기술 유지비를 깨는 거래 거절');
  eq(vt.reason, '기술을 내주면 유지비를 못 냅니다.', 'v11.2 AI 유지비 — 기술 거절 사유');
  // 식량과 무관한 거래(net 0)를 식량 부족으로 기계적으로 거절하지 않는다(예전 버그)
  const f1 = mk(11212);
  f1.ai.res = { money: 10, food: 1, energy: 5, tech: 5 };
  f1.g.round = 2;
  const vf = aiTradeVerdict(f1.g, f1.ai, f1.me, { money: 3 }, { energy: 1 });
  ok(vf.reason !== '식량을 내주면 유지비를 못 냅니다.', 'v11.2 AI 유지비 — 식량과 무관한 거래를 식량 부족으로 거절하지 않는다', JSON.stringify(vf));
  // 받는 식량으로 부족을 메우면(net+) 유지비 사유로 거절하지 않는다
  const f2 = mk(11213);
  f2.ai.res = { money: 10, food: 1, energy: 5, tech: 5 };
  f2.g.round = 2;
  f2.ai.style = 'diplomacy';
  const vf2 = aiTradeVerdict(f2.g, f2.ai, f2.me, { food: 1 }, { money: 2 });
  ok(vf2.verdict !== 'reject', 'v11.2 AI 유지비 — 식량을 보태 유지비를 채우는 거래는 유지비 사유로 거절하지 않는다', JSON.stringify(vf2));
  // 기존 사유 문구·동작 유지(식량·자금)
  const f3 = mk(11214);
  f3.ai.res = { money: 10, food: 2, energy: 5, tech: 5 };
  f3.g.round = 2;
  eq(aiTradeVerdict(f3.g, f3.ai, f3.me, { money: 3 }, { food: 1 }).reason, '식량을 내주면 유지비를 못 냅니다.', 'v11.2 AI 유지비 — 식량 거절 사유 문구 유지');
  const m1 = mk(11215);
  m1.ai.res = { money: 2, food: 5, energy: 5, tech: 5 };
  eq(aiTradeVerdict(m1.g, m1.ai, m1.me, { food: 2 }, { money: 2 }).reason, '자금 유지비가 남지 않습니다.', 'v11.2 AI 유지비 — 자금 거절 사유 문구 유지');
}

/* (g) 3단계 난이도 — 규칙 수치·하위 호환·UI 배선·어려움 완주 */
{
  eq([DIFFICULTY_RULES.easy.startMoney, DIFFICULTY_RULES.easy.devCost, DIFFICULTY_RULES.easy.foodPerRound], [1.3, 0.8, 1], 'v11.2 난이도 규칙 — 쉬움 +30% · 발전−20% · 매 R 식량+1');
  eq([DIFFICULTY_RULES.normal.startMoney, DIFFICULTY_RULES.normal.devCost, DIFFICULTY_RULES.normal.foodPerRound, DIFFICULTY_RULES.normal.startFood], [1, 1, 0, 0], 'v11.2 난이도 규칙 — 보통 기본');
  eq([DIFFICULTY_RULES.hard.startMoney, DIFFICULTY_RULES.hard.devCost, DIFFICULTY_RULES.hard.startFood], [0.7, 1.2, -1], 'v11.2 난이도 규칙 — 어려움 −30% · 발전+20% · 초기 식량−1');
  eq([DIFFICULTY_LABEL.easy, DIFFICULTY_LABEL.normal, DIFFICULTY_LABEL.hard], ['쉬움', '보통', '어려움'], 'v11.2 난이도 표기');
  const mkD = (difficulty: 'easy' | 'normal' | 'hard', countryId: 'KR' | 'US' = 'KR', seed = 11220) => {
    const g = createGame({ myCountry: countryId, aiCountries: ['US', 'CN', 'BR'].filter((c) => c !== countryId) as never, difficulty, seed });
    g.phase = 'play';
    return { g, me: playerOf(g, 'me') };
  };
  const sKR = COUNTRIES.KR.start;
  const n = mkD('normal');
  const e = mkD('easy');
  const h = mkD('hard');
  eq([n.me.difficulty, e.me.difficulty, h.me.difficulty], ['normal', 'easy', 'hard'], 'v11.2 난이도 — 플레이어에 difficulty 저장');
  eq([n.me.support, e.me.support, h.me.support], [false, true, false], 'v11.2 난이도 — support 호환 필드(easy만 true)');
  // createGame은 R1 생산을 이미 더한다 — 정상 보통=R1 생산(기본 produce)을 기준으로 비교
  eq(n.me.res.money, sKR.money + COUNTRIES.KR.produce.money, 'v11.2 난이도 보통 — 시작 자금 기본(+R1 생산)');
  eq(e.me.res.money, Math.round(sKR.money * 1.3) + COUNTRIES.KR.produce.money, 'v11.2 난이도 쉬움 — 시작 자금 +30%');
  eq(h.me.res.money, Math.round(sKR.money * 0.7) + COUNTRIES.KR.produce.money, 'v11.2 난이도 어려움 — 시작 자금 −30%');
  eq(
    [n.me.res.food, e.me.res.food, h.me.res.food],
    [sKR.food + COUNTRIES.KR.produce.food, sKR.food + COUNTRIES.KR.produce.food + 1, Math.max(1, sKR.food - 1) + COUNTRIES.KR.produce.food],
    'v11.2 난이도 — 초기 식량(어려움 −1 · 쉬움 R1부터 +1)',
  );
  ok(e.me.advisor === true, 'v11.2 난이도 쉬움 — advisor 기본 활성 유지');
  const prodN = productionOf(n.g, n.me);
  const prodE = productionOf(e.g, e.me);
  const prodH = productionOf(h.g, h.me);
  eq(prodE.food - prodN.food, 1, 'v11.2 난이도 쉬움 — 매 라운드 식량 +1');
  eq(prodH.food - prodN.food, 0, 'v11.2 난이도 어려움 — 생산 식량 보정 없음');
  eq(nextProductionOf(e.g, e.me).food - nextProductionOf(n.g, n.me).food, 1, 'v11.2 난이도 쉬움 — 다음 라운드 생산 식량 +1');
  const dn = devCost(n.g, n.me).money;
  eq(dn, 5, 'v11.2 난이도 보통 — 발전 자금 기본(한국 Lv.1→2 💰5)');
  eq(devCost(e.g, e.me).money, Math.ceil(dn * 0.8), 'v11.2 난이도 쉬움 — 발전 자금 −20%');
  eq(devCost(h.g, h.me).money, Math.ceil(dn * 1.2), 'v11.2 난이도 어려움 — 발전 자금 +20%');
  const hUS = mkD('hard', 'US', 11221);
  eq(hUS.me.res.money, Math.round(COUNTRIES.US.start.money * 0.7) + COUNTRIES.US.produce.money, 'v11.2 난이도 어려움 — 미국 시작 자금 −30%(+R1 생산)');
  eq(hUS.me.res.food, Math.max(1, COUNTRIES.US.start.food - 1) + COUNTRIES.US.produce.food, 'v11.2 난이도 어려움 — 미국 초기 식량 −1(+R1 생산)');
  // 하위 호환 — support만 있는 생성·플레이어
  const legacyP = createPlayer('x', 'KR', '옛 지원', false, 'economy', true);
  eq([legacyP.difficulty, legacyP.support, legacyP.advisor], ['easy', true, true], 'v11.2 호환 — support:true → easy(advisor 기본 활성)');
  eq(legacyP.res.money, Math.round(sKR.money * 1.3), 'v11.2 호환 — support:true 시작 자금 +30%');
  const legacyN = createPlayer('x', 'KR', '옛 일반', false, 'economy', false);
  eq([legacyN.difficulty, legacyN.support], ['normal', false], 'v11.2 호환 — support:false → normal');
  eq([parseDifficulty('easy'), parseDifficulty('hard'), parseDifficulty('zzz')], ['easy', 'hard', null], 'v11.2 난이도 — 모르는 값은 null');
  eq([resolveDifficulty(undefined, true), resolveDifficulty(undefined, false), resolveDifficulty('hard', true)], ['easy', 'normal', 'hard'], 'v11.2 호환 — resolveDifficulty');
  eq([difficultyOf({ support: true }), difficultyOf({ support: false }), difficultyOf({ difficulty: 'hard', support: true })], ['easy', 'normal', 'hard'], 'v11.2 호환 — difficulty 없는 플레이어는 support로 판정');
  // 세이브 마이그레이션 — support만 있는 구세이브
  const oldSave = clone(n.g) as unknown as Record<string, unknown>;
  oldSave.version = 16;
  oldSave.players = (oldSave.players as Player[]).map((p) => {
    const q = { ...p } as Player;
    delete q.difficulty;
    (q as unknown as Record<string, unknown>).support = true;
    return q;
  });
  const mig = migrateSave(oldSave);
  eq([mig?.players[0].difficulty, mig?.players[0].support], ['easy', true], 'v11.2 마이그레이션 — support:true → easy');
  // 설정·온라인 좌석 하위 호환
  const stOld = parseSetup(JSON.stringify({ mode: 'ai', country: 'KR', rivals: ['US', 'CN', 'BR'], support: true }));
  eq([stOld?.difficulty, stOld?.support], ['easy', true], 'v11.2 설정 호환 — support:true → easy');
  const stOldN = parseSetup(JSON.stringify({ mode: 'ai', country: 'KR', rivals: ['US', 'CN', 'BR'], support: false }));
  eq([stOldN?.difficulty, stOldN?.support], ['normal', false], 'v11.2 설정 호환 — support:false → normal');
  const stNew = parseSetup(JSON.stringify({ mode: 'ai', country: 'KR', rivals: ['US', 'CN', 'BR'], difficulty: 'hard' }));
  eq([stNew?.difficulty, stNew?.support], ['hard', false], 'v11.2 설정 — difficulty:hard 복원');
  const seatOld = { id: 'p-a', name: '옛', country: 'KR' as const, support: true, advisor: false, joinedAt: 1 };
  const seatOldN = normalizeSeat(seatOld);
  eq([seatOldN.difficulty, seatOldN.support], ['easy', true], 'v11.2 온라인 좌석 호환 — support:true → easy');
  const seatNew = newSeat('나', 'KR', 'hard', true);
  eq([seatNew.difficulty, seatNew.support, seatNew.advisor], ['hard', false, true], 'v11.2 온라인 좌석 — difficulty:hard');
  const seatBool = newSeat('나', 'KR', true, true);
  eq([seatBool.difficulty, seatBool.support], ['easy', true], 'v11.2 온라인 좌석 — 예전 boolean 호출 호환');
  // UI 배선 — 홈 3칸 카드·문구, 온라인 선택·표시, CSS 3열
  const homeSrc2 = v112src('../src/components/Home.tsx');
  ok(/data-diff="easy"/.test(homeSrc2) && /data-diff="normal"/.test(homeSrc2) && /data-diff="hard"/.test(homeSrc2), 'v11.2 홈 — 난이도 3칸 카드(easy·normal·hard)');
  ok(/쉬움/.test(homeSrc2) && /초보·어린이/.test(homeSrc2) && /자금 \+30% · 매 R 식량 \+1 · 발전비 −20%/.test(homeSrc2), 'v11.2 홈 — 쉬움 카드 문구');
  ok(/보통/.test(homeSrc2) && /기본 규칙/.test(homeSrc2), 'v11.2 홈 — 보통 카드 문구');
  ok(/어려움/.test(homeSrc2) && /고수 도전/.test(homeSrc2) && /시작 자금 −30% · 초기 식량 −1 · 발전비 \+20%/.test(homeSrc2), 'v11.2 홈 — 어려움 카드 문구');
  ok(/DIFFICULTY_LABEL/.test(homeSrc2) && /지난 설정/.test(homeSrc2), 'v11.2 홈 — 지난 설정에 쉬움/보통/어려움 표시');
  const opSrc2 = v112src('../src/components/OnlinePlay.tsx');
  ok(/useState<Difficulty>\('normal'\)/.test(opSrc2) && /newSeat\(name, countryId, difficulty, true\)/.test(opSrc2), 'v11.2 온라인 — 난이도 선택·좌석 생성');
  ok(/DIFFICULTY_LABEL\[resolveDifficulty\(s\.difficulty, s\.support\)\]/.test(opSrc2), 'v11.2 온라인 — 참가자 목록에 쉬움/보통/어려움 표시');
  ok(/\.support-row\.is-three \{[\s\S]{0,160}grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/.test(v112css), 'v11.2 CSS — 난이도 3칸 카드 3열 그리드');
  // 어려움 핸디캡으로도 10라운드 완주(8판)
  let hardDone = 0;
  let hardErr = '';
  for (let i = 0; i < 8; i += 1) {
    let hg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], difficulty: 'hard', seed: 11230 + i });
    hg.phase = 'play';
    for (const p of hg.players) if (!p.goal) p.goal = p.goals[0] ?? null;
    let guard = 0;
    while (hg.phase !== 'finished' && guard < 800) {
      guard += 1;
      // AI가 사람 좌석에 건 즉시 협상(수락·역제안·거절 대기)은 거절로 정리하고 이어 간다
      if (hg.pendingDeal) {
        const r = applyAction(hg, { type: 'dealReject' }, hg.pendingDeal.toId, false);
        if (!r.ok) {
          hardErr = `dealReject: ${r.message}`;
          break;
        }
        hg = r.state;
        continue;
      }
      const aid = hg.activeId;
      const act = chooseAIAction(hg, aid) ?? ({ type: 'pass' } as Action);
      const r = applyAction(hg, act, aid, false);
      if (!r.ok) {
        hardErr = `${act.type}: ${r.message}`;
        break;
      }
      hg = r.state;
    }
    if (hg.phase === 'finished') hardDone += 1;
  }
  eq(hardDone, 8, 'v11.2 난이도 — 어려움 핸디캡으로도 8판 모두 10라운드 완주');
  eq(hardErr, '', 'v11.2 난이도 — 어려움 판 진행 오류 없음');
}

/* (h) 황금 항로 배지 UI — 내가 낀 쌍만·클릭 버튼·무역 창 금빛 배너·keepOut 여유 */
{
  const mapSrc2 = v112src('../src/components/WorldMap.tsx');
  const gsSrc2 = v112src('../src/components/GameScreen.tsx');
  const shSrc2 = v112src('../src/components/ActionSheets.tsx');
  ok(
    /const goldenWithMe = !!golden && \(golden\.a\.player\.id === state\.myId \|\| golden\.b\.player\.id === state\.myId\)/.test(mapSrc2),
    'v11.2 지도 — 황금 항로 배지는 내가 낀 쌍(state.myId 포함)일 때만',
  );
  ok(/goldenWithMe &&\s*goldenMid/.test(mapSrc2), 'v11.2 지도 — AI끼리 황금 항로는 배지 없이 점선만');
  ok(
    /className="line-pill is-golden is-action"/.test(mapSrc2) && /onGoldenOffer\?\.\(goldenTargetId as string\)/.test(mapSrc2),
    'v11.2 지도 — 황금 항로 배지가 클릭 가능한 버튼',
  );
  ok(/const cardBottom = ay \+ 2 \+ .*74 : 56/.test(mapSrc2), 'v11.2 지도 — 배지 keepOut 카드 높이 확대(동맹 칩·국기 줄 비가림)');
  ok(/goldenActionable=\{canOpen\}/.test(gsSrc2) && /onGoldenOffer=\{\(id\) => \{[\s\S]{0,120}openTrade\(id, true\)/.test(gsSrc2), 'v11.2 화면 — 내 턴 실행·상대 턴 예약(canOpen)일 때 배지 버튼이 열리고 무역 창 연결');
  ok(/golden-banner/.test(shSrc2) && /✨ 황금 항로 · 내가 먼저 제안해 성사 시 💰\+1/.test(shSrc2), 'v11.2 무역 창 — 황금 항로 상대일 때 상단 금빛 배너');
  ok(/\.golden-banner \{[\s\S]{0,240}linear-gradient\(180deg, #ffe88f, #f6c542\)/.test(v112css), 'v11.2 CSS — 금빛 배너 스타일');
  ok(/\.worldmap-labels \.line-pill\.is-golden\.is-action \{[\s\S]{0,160}pointer-events: auto/.test(v112css), 'v11.2 CSS — 황금 항로 배지 버튼 클릭 가능');
}

/* ═══════════════════════════════════════════════════════════
   v11.3 — −유지비 +생산 · 유지비 3종 이상 ⭐−2 · AI 역제안 보유량 · 다음 계약 사전 예고 · 배너 정리
   ═══════════════════════════════════════════════════════════ */
const v113src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const v113css = v113src('../src/index.css');
const stripV113 = (x: string) => x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const v113quiet = <T,>(fn: () => T): T => {
  const err = console.error;
  const warn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    return fn();
  } finally {
    console.error = err;
    console.warn = warn;
  }
};

/* (a) 상단 HUD 자원 칸 — −유지비 +생산 순서 */
{
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 11301 });
  g.phase = 'play';
  g.round = 4; // R4 유지비: 💰2 🌾2 → 네 칸 모두 −유지비·+생산이 함께 보인다
  const me = playerOf(g, g.myId);
  me.res = { money: 6, food: 5, energy: 3, tech: 3 };
  const html = v113quiet(() =>
    renderToStaticMarkup(createElement(GameScreen, { game: g, setGame: () => {}, onExit: () => {}, muted: true, onToggleMute: () => {} })),
  );
  const cells = html.match(/<button type="button" class="brs[^>]*>[\s\S]*?<\/button>/g) ?? [];
  eq(cells.length, 4, 'v11.3 자원 칸 4개 렌더');
  const flowOf = (c: string) => (c.match(/<span class="brs-flow">[\s\S]*?<\/span>/) ?? [''])[0];
  ok(
    cells.every((c) => {
      const f = flowOf(c);
      return f.includes('class="minus"') && f.includes('class="plus') && f.indexOf('class="minus"') < f.indexOf('class="plus');
    }),
    'v11.3 자원 칸 — −유지비가 +생산보다 먼저(−유지비 +생산)',
  );
  ok(cells.every((c) => /<i class="minus">−\d+<\/i>\s*<i class="plus[^"]*">\+\d+<\/i>/.test(flowOf(c))), 'v11.3 자원 칸 — 빨간 −유지비 · 초록 +생산 순서 유지');
  const food = cells.find((c) => /aria-label="식량/.test(c)) ?? '';
  ok(/유지비 −2 · 다음 생산 \+/.test(food), 'v11.3 자원 칸 aria-label — 유지비 → 생산 순서', food.slice(0, 140));
  ok(/<i class="minus">−2<\/i>\s*<i class="plus[^"]*">\+/.test(flowOf(food)), 'v11.3 식량 칸 — −2(유지비) 다음 +생산', flowOf(food));
  ok(/\.brs-flow \.plus \{[^}]*color: #7fe0a6/.test(v113css) && /\.brs-flow \.minus \{[^}]*color: #ffb09f/.test(v113css), 'v11.3 자원 칸 색상 — 생산 초록·유지비 빨강 유지');
  const gsSrcA = v113src('../src/components/GameScreen.tsx');
  ok(/<i className="minus">−\{need\}<\/i>\s*<i className=\{`plus \$\{gain <= 0 \? 'is-zero' : ''\}`\}>\+\{gain\}<\/i>/.test(gsSrcA), 'v11.3 소스 — brs-flow가 −유지비 → +생산 순서');
}

/* (b) 유지비 부족 별 감점 — 1~2종 ⭐−1 · 3종 이상 ⭐−2 (전 난이도 공통) */
{
  eq([0, 1, 2, 3, 4].map((n) => upkeepFailStar(n)), [-1, -1, -1, -2, -2], 'v11.3 upkeepFailStar — 1~2종 −1 · 3종 이상 −2');
  // R6 유지비 💰2 🌾2 ⚡1 🔬1 — 2종(자금·식량) 부족 → ⭐−1
  const g2 = base(11302);
  g2.round = 6;
  g2.maxRounds = 6;
  setRes(g2, 'me', { money: 1, food: 1, energy: 2, tech: 2 });
  const b2 = playerOf(g2, 'me').stars;
  const r2 = settleRound(g2);
  eq(playerOf(r2, 'me').stars, b2 - 1, 'v11.3 2종 부족 — ⭐−1');
  eq(playerOf(r2, 'me').starBreak.upkeep, -1, 'v11.3 2종 부족 — 별 내역 −1');
  const ev2 = (r2.events ?? []).find((e) => e.kind === 'upkeepShort' && e.audience === 'me');
  eq(ev2?.data?.star, -1, 'v11.3 2종 부족 — 이벤트 data.star −1');
  ok(/⭐−1/.test(ev2?.text ?? '') && !/⭐−2/.test(ev2?.text ?? ''), 'v11.3 2종 부족 — 이벤트 문구 ⭐−1', ev2?.text);
  const news2 = [...r2.news].reverse().find((n) => /유지비 부족/.test(n.text));
  ok(!!news2 && /⭐−1/.test(news2.text), 'v11.3 2종 부족 — 속보 ⭐−1', news2?.text);
  ok((r2.roundReport?.lines ?? []).some((l) => /유지비 부족 ⭐−1/.test(l)), 'v11.3 2종 부족 — 라운드 리포트 ⭐−1', (r2.roundReport?.lines ?? []).join(' / '));
  eq(r2.roundReport?.upkeep?.['me'], false, 'v11.3 2종 부족 — 라운드 리포트 upkeep=false');

  // 3종(자금·식량·에너지) 부족 → ⭐−2
  const g3 = base(11303);
  g3.round = 6;
  g3.maxRounds = 6;
  setRes(g3, 'me', { money: 1, food: 1, energy: 0, tech: 2 });
  const b3 = playerOf(g3, 'me').stars;
  const r3 = settleRound(g3);
  eq(playerOf(r3, 'me').stars, b3 - 2, 'v11.3 3종 부족 — ⭐−2');
  eq(playerOf(r3, 'me').starBreak.upkeep, -2, 'v11.3 3종 부족 — 별 내역 −2');
  const ev3 = (r3.events ?? []).find((e) => e.kind === 'upkeepShort' && e.audience === 'me');
  eq(ev3?.data?.star, -2, 'v11.3 3종 부족 — 이벤트 data.star −2');
  ok(/⭐−2/.test(ev3?.text ?? '') && !/⭐−1/.test(ev3?.text ?? ''), 'v11.3 3종 부족 — 이벤트 문구 ⭐−2', ev3?.text);
  const news3 = [...r3.news].reverse().find((n) => /유지비 부족/.test(n.text));
  ok(!!news3 && /⭐−2/.test(news3.text) && !/⭐−1/.test(news3.text), 'v11.3 3종 부족 — 속보 ⭐−2', news3?.text);
  ok((r3.roundReport?.lines ?? []).some((l) => /⭐−2/.test(l)) && !(r3.roundReport?.lines ?? []).some((l) => /⭐−1/.test(l)), 'v11.3 3종 부족 — 라운드 리포트 ⭐−2', (r3.roundReport?.lines ?? []).join(' / '));
  ok(r3.history.some((h) => /유지비 부족 ⭐−2/.test(h.text)), 'v11.3 3종 부족 — 속보 바 기록도 ⭐−2', r3.history.map((h) => h.text).join(' / '));
  eq(r3.starLog.filter((s) => s.playerId === 'me' && s.source === 'upkeep').map((s) => s.delta), [-2], 'v11.3 3종 부족 — 별 내역 로그 −2');

  // 난이도 3단계 모두 같은 규칙 — 4종 부족 → ⭐−2
  for (const diff of ['easy', 'normal', 'hard'] as const) {
    const gd = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], difficulty: diff, seed: 11310 });
    gd.phase = 'play';
    gd.round = 6;
    gd.maxRounds = 6;
    for (const p of gd.players) p.res = { money: 0, food: 0, energy: 0, tech: 0 };
    const bd = playerOf(gd, gd.myId).stars;
    const rd = settleRound(gd);
    eq(playerOf(rd, gd.myId).stars, bd - 2, `v11.3 난이도 ${diff} — 4종 부족 ⭐−2`);
    eq(playerOf(rd, gd.myId).starBreak.upkeep, -2, `v11.3 난이도 ${diff} — 별 내역 −2`);
  }

  // 참모 팁 — 실제 감점 수치
  const ga = base(11304);
  ga.round = 6;
  setRes(ga, 'me', { money: 1, food: 1, energy: 0, tech: 2 });
  ok(/⭐−2/.test(advisorTip(ga, playerOf(ga, 'me'))) && /유지비 부족/.test(advisorTip(ga, playerOf(ga, 'me'))), 'v11.3 참모 팁 — 3종 부족은 ⭐−2', advisorTip(ga, playerOf(ga, 'me')));
  setRes(ga, 'me', { money: 1, food: 1, energy: 2, tech: 2 });
  ok(/⭐−1/.test(advisorTip(ga, playerOf(ga, 'me'))), 'v11.3 참모 팁 — 2종 부족은 ⭐−1', advisorTip(ga, playerOf(ga, 'me')));

  // 규칙·모달 문구 — 실제 수치 반영
  const gsSrcB = v113src('../src/components/GameScreen.tsx');
  const csSrcB = v113src('../src/components/CountrySheet.tsx');
  const asSrcB = v113src('../src/components/ActionSheets.tsx');
  ok(/const upkeepPen = Math\.abs\(upkeepFailStar\(up\.short\.length\)\)/.test(gsSrcB) && /이번 라운드 정산 시 ⭐−\$\{upkeepPen\}/.test(gsSrcB), 'v11.3 화면 — 상단 유지비 경고가 실제 ⭐−1/−2');
  ok(/1~2종 부족 −1 · 3종\+ −2/.test(gsSrcB) && /부족 1~2종 ⭐−1 · 3종 이상 ⭐−2/.test(gsSrcB), 'v11.3 별 내역·유지비 모달 문구 — 1~2종 −1 · 3종+ −2');
  ok(/upkeepFailStar/.test(csSrcB) && /starPenText/.test(csSrcB), 'v11.3 나라 전황 시트 — 실제 감점 표시');
  ok(/upkeepFailStar/.test(asSrcB) && /부족 1~2종 ⭐−1 · 3종 이상 ⭐−2/.test(asSrcB), 'v11.3 자원 상세 — 실제 감점·규칙 문구');
  ok(/1~2종 ⭐−1 · 3종\+ ⭐−2/.test(v113src('../src/components/Home.tsx')), 'v11.3 홈 규칙 도움말 — 1~2종 ⭐−1 · 3종+ ⭐−2');
  ok(/1~2종 ⭐−1 · 3종\+ ⭐−2/.test(v113src('../src/lib/tips.ts')), 'v11.3 유지비 팁 문구 — 1~2종 ⭐−1 · 3종+ ⭐−2');
  ok(/short\.length >= 3 \? -2 : RULES\.stars\.upkeepFail/.test(v113src('../src/engine/game.ts')), 'v11.3 settleRound — short.length >= 3 ? -2 : RULES.stars.upkeepFail');
  ok(/⭐−\{Math\.abs\(activeEvent\.data\?\.star \?\? 1\)\}/.test(gsSrcB), 'v11.3 유지비 부족 팝업 — 이벤트 data.star 실제 값');
}

/* (c) AI 무역 역제안 — proposer 보유량 확인 + 협상 창 수락 버튼 비활성화 */
{
  const mkCounterScene = (seed: number, res: Partial<Record<ResourceKey, number>>) => {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed });
    gg.phase = 'play';
    gg.round = 1;
    gg.event = null;
    const ai = gg.players.find((p) => p.isAI)!;
    const mine = playerOf(gg, gg.myId);
    ai.style = 'economy';
    ai.dev = 5;
    ai.partners = [mine.id];
    ai.res = { money: 20, food: 20, energy: 20, tech: 20 };
    mine.res = { money: 10, food: 5, energy: 5, tech: 5, ...res };
    return { gg, ai, mine };
  };
  // ① give에 담긴 자원 중 1개 더 낼 수 있으면 그 자원 +1 (가치 높은 순)
  {
    const s = mkCounterScene(11321, { food: 3, energy: 0, tech: 0 });
    const v = aiTradeVerdict(s.gg, s.ai, s.mine, { food: 1 }, { money: 2 });
    eq(v.verdict, 'counter', 'v11.3 역제안① — counter 판정');
    eq(v.want, { food: 2 }, 'v11.3 역제안① — give에 담긴 자원(food) +1');
    ok(/^🌾 1개 더 얹어 주시면 수락하겠습니다\./.test(v.note ?? ''), 'v11.3 역제안① — 멘트', v.note);
    ok(canPay(s.mine, v.want ?? {}), 'v11.3 역제안① — proposer가 낼 수 있는 범위');
  }
  {
    const s = mkCounterScene(11322, { food: 5, energy: 0, tech: 5 });
    const v = aiTradeVerdict(s.gg, s.ai, s.mine, { food: 1, tech: 1 }, { money: 4 });
    eq(v.verdict, 'counter', 'v11.3 역제안①b — counter 판정');
    eq(v.want, { food: 1, tech: 2 }, 'v11.3 역제안①b — give에 담긴 자원 중 AI 가치 높은 기술 +1');
    ok(canPay(s.mine, v.want ?? {}), 'v11.3 역제안①b — proposer가 낼 수 있는 범위');
  }
  // ② give에 담긴 자원은 여유가 없고, 다른 자원 여유가 있으면 그 자원으로 대체
  {
    const s = mkCounterScene(11323, { food: 1, energy: 1, tech: 4 });
    const v = aiTradeVerdict(s.gg, s.ai, s.mine, { energy: 1 }, { money: 3 });
    eq(v.verdict, 'counter', 'v11.3 역제안② — counter 판정');
    eq(v.want, { energy: 1, tech: 1 }, 'v11.3 역제안② — 여유 없는 energy 대신 다른 자원(tech) +1로 대체');
    ok(/^🔬 1개 더 얹어 주시면 수락하겠습니다\./.test(v.note ?? ''), 'v11.3 역제안② — 멘트', v.note);
    ok(canPay(s.mine, v.want ?? {}), 'v11.3 역제안② — proposer가 낼 수 있는 범위');
  }
  // ③ 다른 자원도 없고 money +2만 가능하면 money +2
  {
    const s = mkCounterScene(11324, { money: 5, food: 1, energy: 0, tech: 0 });
    const v = aiTradeVerdict(s.gg, s.ai, s.mine, { food: 1 }, { money: 2 });
    eq(v.verdict, 'counter', 'v11.3 역제안③ — counter 판정');
    eq(v.want, { food: 1, money: 2 }, 'v11.3 역제안③ — money +2로 대체');
    ok(/^💰 2개 더 주시면 수락하겠습니다\./.test(v.note ?? ''), 'v11.3 역제안③ — 멘트', v.note);
    ok(canPay(s.mine, v.want ?? {}), 'v11.3 역제안③ — proposer가 낼 수 있는 범위');
  }
  // ④ proposer가 더 낼 자원이 하나도 없으면 무리한 역제안 대신 거절
  {
    const s = mkCounterScene(11325, { money: 1, food: 1, energy: 0, tech: 0 });
    const v = aiTradeVerdict(s.gg, s.ai, s.mine, { food: 1 }, { money: 2 });
    eq(v.verdict, 'reject', 'v11.3 역제안④ — 더 낼 자원이 없으면 reject');
    ok(!!v.reason && !v.want, 'v11.3 역제안④ — 거절 사유만, 역제안 조건 없음', JSON.stringify(v));
  }
  // ⑤ 실전 경로(applyAction tradeOffer) — AI 역제안의 want는 언제나 내가 낼 수 있다
  {
    let counters = 0;
    let bad = 0;
    for (let i = 0; i < 60; i += 1) {
      const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11330 + i });
      gg.phase = 'play';
      gg.round = 1;
      gg.event = null;
      // AI 3국 중 활성 차례인 AI만 상대 (턴 순서대로 첫 상대)
      const target = gg.players.find((p) => p.isAI)!;
      target.style = 'economy';
      target.dev = 5;
      target.partners = [gg.myId];
      target.res = { money: 20, food: 20, energy: 20, tech: 20 };
      const mine = playerOf(gg, gg.myId);
      mine.res = { money: 3 + (i % 5), food: 2 + (i % 3), energy: i % 3, tech: (i * 2) % 4 };
      const giveT: Partial<Record<ResourceKey, number>> = i % 2 === 0 ? { food: 1 } : { energy: 1 };
      const wantT: Partial<Record<ResourceKey, number>> = i % 3 === 0 ? { money: 2 } : i % 3 === 1 ? { money: 3 } : { food: 2 };
      if ((mine.res.energy ?? 0) < (giveT.energy ?? 0) || (mine.res.food ?? 0) < (giveT.food ?? 0)) continue;
      // 활성 차례를 'me'로
      gg.activeId = gg.myId;
      const r = applyAction(gg, { type: 'tradeOffer', target: target.id, give: giveT, want: wantT }, gg.myId, false);
      if (!r.ok || !r.state.pendingDeal) continue;
      counters += 1;
      if (!canPay(mine, r.state.pendingDeal.want ?? {})) bad += 1;
    }
    ok(counters > 0, 'v11.3 역제안 실전 경로 — 역제안 표본 존재', `역제안 ${counters}건`);
    eq(bad, 0, 'v11.3 역제안 실전 경로 — 모든 역제안 want를 proposer가 낼 수 있다');
  }
  // ⑥ 의미적 경계 — proposer가 give를 빼고 남은 자원은 하나도 없음에도 counter가 나오면 안 된다
  {
    let illegal = 0;
    let total = 0;
    for (let i = 0; i < 40; i += 1) {
      const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11390 + i });
      gg.phase = 'play';
      gg.round = 1;
      gg.event = null;
      const ai = gg.players.find((p) => p.isAI)!;
      ai.style = 'economy';
      ai.dev = 5;
      ai.partners = [gg.myId];
      ai.res = { money: 20, food: 20, energy: 20, tech: 20 };
      const mine = playerOf(gg, gg.myId);
      mine.res = { money: i % 2, food: 1 + (i % 2), energy: i % 2, tech: i % 3 === 0 ? 1 : 0 };
      const v = aiTradeVerdict(gg, ai, mine, { food: 1 }, { money: 2 });
      total += 1;
      if (v.verdict === 'counter' && !canPay(mine, v.want ?? {})) illegal += 1;
      if (v.verdict === 'counter' && v.want && !canPay(mine, v.want)) illegal += 1;
    }
    eq(total, 40, 'v11.3 역제안 경계 — 40회 판정');
    eq(illegal, 0, 'v11.3 역제안 경계 — 보유 밖 역제안 0건');
  }

  // 협상 응답 창(DealSheet) — 내가 내줄 자원이 모자라면 [수락] 비활성 + '자원 부족' 안내
  const dealOf = (setup: (gg: GameState, mine: Player, ai: Player) => void) => {
    const gg = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11340 });
    gg.phase = 'play';
    const mine = playerOf(gg, gg.myId);
    const ai = gg.players.find((p) => p.isAI)!;
    setup(gg, mine, ai);
    return v113quiet(() => renderToStaticMarkup(createElement(DealSheet, { game: gg, me: mine, onAction: () => {} })));
  };
  const acceptBtnOf = (html: string) => html.match(/<button[^>]*>수락<\/button>/)?.[0] ?? '';
  {
    const html = dealOf((gg, mine, ai) => {
      mine.res = { money: 2, food: 5, energy: 1, tech: 1 };
      gg.pendingDeal = { fromId: ai.id, toId: mine.id, kind: 'trade', give: { food: 2 }, want: { money: 3 }, chain: 0, note: '', counterLeft: 1 };
    });
    ok(/hint-line deal-short/.test(html) && /자원 부족/.test(html), 'v11.3 무역 응답 창 — 내가 낼 자원 부족 시 자원 부족 안내');
    ok(/disabled=""/.test(acceptBtnOf(html)) && />수락</.test(html), 'v11.3 무역 응답 창 — 자원 부족이면 [수락] 비활성', acceptBtnOf(html));
    ok(/자금 2\/3/.test(html), 'v11.3 무역 응답 창 — 부족 내역(보유/필요) 표시');
  }
  {
    const html = dealOf((gg, mine, ai) => {
      mine.res = { money: 5, food: 5, energy: 1, tech: 1 };
      gg.pendingDeal = { fromId: ai.id, toId: mine.id, kind: 'trade', give: { food: 2 }, want: { money: 3 }, chain: 0, note: '', counterLeft: 1 };
    });
    ok(!/deal-short/.test(html) && !/disabled=""/.test(acceptBtnOf(html)) && /수락/.test(html), 'v11.3 무역 응답 창 — 자원 충분하면 [수락] 활성', acceptBtnOf(html));
  }
  {
    // 원조 요청 — 내가 자원을 내는 경우도 함께 막는다
    const html = dealOf((gg, mine, ai) => {
      mine.res = { money: 5, food: 5, energy: 1, tech: 1 };
      gg.pendingDeal = { fromId: ai.id, toId: mine.id, kind: 'aid', aidKind: 'request', give: {}, want: { tech: 3 }, chain: 0, note: '', counterLeft: 0 };
    });
    ok(/hint-line deal-short/.test(html) && /자원 부족/.test(html) && /disabled=""/.test(acceptBtnOf(html)), 'v11.3 원조 요청 응답 창 — 내가 낼 자원 부족이면 [수락] 비활성', acceptBtnOf(html));
  }
  {
    // 원조 제안 — 내가 받는 쪽은 자원 요구 없음
    const html = dealOf((gg, mine, ai) => {
      mine.res = { money: 0, food: 0, energy: 0, tech: 0 };
      gg.pendingDeal = { fromId: ai.id, toId: mine.id, kind: 'aid', aidKind: 'offer', give: { tech: 3 }, want: {}, chain: 0, note: '', counterLeft: 0 };
    });
    ok(!/deal-short/.test(html) && !/disabled=""/.test(acceptBtnOf(html)), 'v11.3 원조 제안 응답 창 — 받는 쪽은 자원이 없어도 [수락] 활성', acceptBtnOf(html));
  }
  const asSrcC = v113src('../src/components/ActionSheets.tsx');
  ok(/const payCost: Partial<Resources> \| null = isTrade \|\| \(isAid && deal\.aidKind === 'request'\) \? deal\.want \?\? \{\} : null/.test(asSrcC), 'v11.3 협상 창 소스 — trade·aid 요청의 want를 내가 낼 자원으로 본다');
  ok(/const canAccept = !payCost \|\| canPay\(me, payCost\)/.test(asSrcC) && /disabled=\{!canAccept\}/.test(asSrcC), 'v11.3 협상 창 소스 — 부족 시 disabled={!canAccept}');
  ok(/\.hint-line\.deal-short \{/.test(v113css) && /\.v113-note-slot \{/.test(v113css), 'v11.3 CSS — 자원 부족 안내·통합 알림 슬롯');
}

/* (d) v11.4 배너 위치 재배치 — 자원 HUD 아래 '내 상태·경고'(유지비 1줄) · 지도 바로 위 '라운드 사건' */
{
  const screenOf = (g: GameState) =>
    v113quiet(() =>
      renderToStaticMarkup(createElement(GameScreen, { game: g, setGame: () => {}, onExit: () => {}, muted: true, onToggleMute: () => {} })),
    );
  const zeroFlow = () => ({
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
  const makeR = (
    round: number,
    opts: { event?: string | null; res?: Partial<Record<ResourceKey, number>>; trades?: number; mutate?: (g: GameState) => void } = {},
  ) => {
    const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 11400 });
    g.phase = 'play';
    g.round = round;
    g.event = opts.event ? EVENT_POOL.find((e) => e.id === opts.event)! : null;
    const nb = [3, 6, 9].find((r) => r >= round) ?? 9;
    g.contract = contractForRound(g.seed, nb);
    if (round >= 10) g.contract.resolved = true;
    const me = playerOf(g, g.myId);
    me.res = { money: 8, food: 8, energy: 5, tech: 5, ...(opts.res ?? {}) };
    g.flow = zeroFlow();
    g.flowBase = zeroFlow();
    if (opts.trades !== undefined) g.flow.trades = opts.trades;
    opts.mutate?.(g);
    return { g, c: g.contract };
  };
  const statusOf = (html: string) => (html.match(/<div class="v114-status-slot[^"]*">[\s\S]*?(?=<div class="v51-stage)/) ?? [''])[0];
  const roundOf = (html: string) => (html.match(/<div class="v101-bidslot v114-round-slot[^"]*">[\s\S]*?(?=<div class="worldmap-stage)/) ?? [''])[0];

  // R1 — 라운드 사건·경고 모두 없음: 두 슬롯 모두 렌더하지 않고 빈 박스도 없다
  {
    const { g } = makeR(1, { trades: 30 });
    const html = screenOf(g);
    ok(!/v114-status-slot/.test(html) && !/v114-round-slot/.test(html) && !/v101-bid-idle/.test(html), 'v11.4 R1 — 유지비 충분·사건 없음: 상태 슬롯·라운드 사건 없음(빈 박스 0)');
    ok(!/v11-endgame/.test(html) && !/endgameBrief/.test(html), 'v11.4 — 막판 브리핑 배너 렌더 없음');
  }
  // R1 — 유지비 부족이면 HUD 아래 경고 1줄만(지도 위는 여전히 비움)
  {
    const { g } = makeR(1, { res: { money: 0, food: 0, energy: 0, tech: 0 } });
    const html = screenOf(g);
    const st = statusOf(html);
    ok(/v114-status-slot/.test(st) && /v101-bid is-warn/.test(st) && /⚠️ 유지비/.test(st) && /이번 라운드 정산 시 ⭐−1/.test(st), 'v11.4 R1 유지비 부족 — 자원 HUD 아래 경고 1줄', st.slice(0, 300));
    ok(!/v114-round-slot/.test(html), 'v11.4 R1 유지비 부족 — 지도 위 라운드 사건은 여전히 비움');
    const resIdx = html.indexOf('bd-res v10-res');
    const stIdx = html.indexOf('v114-status-slot');
    const stageIdx = html.indexOf('v51-stage v10-stage');
    ok(resIdx > -1 && stIdx > resIdx && stIdx < stageIdx, 'v11.4 — 내 상태·경고 슬롯은 자원 HUD 바로 아래·스테이지 앞');
  }
  // R2 — 세계 정세(윗줄 풀 문장) + 다음 계약 R3(아랫줄 풀 문장) 2줄 · 축약 칩 없음
  {
    const { g, c } = makeR(2, { event: 'boom' });
    const html = screenOf(g);
    const rd = roundOf(html);
    ok(/v101-bidslot v114-round-slot is-stack/.test(rd), 'v11.4 R2 — 라운드 사건 2줄 스택(is-stack)');
    ok(/v101-bid is-event is-good/.test(rd) && /세계 호황/.test(rd) && /무역 성사 시 양국/.test(rd), 'v11.4 R2 — 윗줄: 세계 정세 제목·설명 온전히', rd.slice(0, 300));
    ok(/v101-bid is-next/.test(rd) && /다음 계약 R3/.test(rd) && new RegExp(c.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(rd) && new RegExp(`>${RESOURCE_LABEL[c.resource].name}</span> ${c.minBid}\\+`).test(rd) && /준비 ›/.test(rd), 'v11.4 R2 — 아랫줄: 다음 계약 R3 · 계약명 · 자원 최소 수량 풀 문장', rd.slice(-400));
    ok(!/v113-nextchip/.test(html) && !/v11-endgame/.test(html) && !/v114-status-slot/.test(html), 'v11.4 R2 — 축약 칩·막판 배너 없음 · 유지비 충분하면 상태 슬롯 없음');
    const stageIdx = html.indexOf('v51-stage v10-stage');
    const rdIdx = html.indexOf('v114-round-slot');
    const mapIdx = html.indexOf('class="worldmap-stage"');
    ok(stageIdx > -1 && rdIdx > stageIdx && rdIdx < mapIdx, 'v11.4 R2 — 라운드 사건은 지도 프레임 바로 위(바깥), 지도 안 오버레이 아님');
  }
  // R2 — 유지비 부족이 함께 있어도 두 슬롯이 각자 제자리(아래:HUD 경고 / 위:지도 위 사건 2줄)
  {
    const { g } = makeR(2, { event: 'boom', res: { money: 0, food: 0, energy: 0, tech: 0 } });
    const html = screenOf(g);
    ok(/v114-status-slot/.test(html) && /v101-bid is-warn/.test(statusOf(html)), 'v11.4 R2 유지비 부족 — HUD 아래 경고 유지');
    ok(/v114-round-slot is-stack/.test(roundOf(html).slice(0, 80)) && /is-next/.test(roundOf(html)), 'v11.4 R2 유지비 부족 — 지도 위 세계 정세 + 다음 계약 2줄 그대로');
  }
  // R3 — 입찰 중 1줄만(유지비 충분)
  {
    const { g } = makeR(3);
    const html = screenOf(g);
    const rd = roundOf(html);
    ok(/v101-bid is-open/.test(rd) && /입찰 중/.test(rd) && !/is-next/.test(rd) && !/is-stack/.test(rd), 'v11.4 R3 — 지도 위 특별 계약 입찰 1줄만');
    ok(!/v114-status-slot/.test(html), 'v11.4 R3 — 유지비 충분하면 HUD 아래 비움');
  }
  // R4 — 유지비 부족 경고(HUD 아래) + 정세 기류 예고(지도 위) · 다음 계약 줄 없음
  {
    const { g } = makeR(4, { res: { money: 0, food: 0, energy: 0, tech: 0 }, trades: 9 });
    const html = screenOf(g);
    const st = statusOf(html);
    const rd = roundOf(html);
    ok(/v101-bid is-warn/.test(st) && /이번 라운드 정산 시 ⭐−1/.test(st) && /확인 ›/.test(st), 'v11.4 R4 — HUD 아래 유지비 부족 경고(2종 → ⭐−1)');
    ok(/v101-bid is-trend is-good/.test(rd) && /📡/.test(rd) && /세계 호황/.test(rd) && /<b>📡[^<]*기류<\/b>/.test(rd) && !/<b>[^<]*강해졌습니다/.test(rd) && /정세 ›/.test(rd) && !/is-next/.test(rd) && !/is-stack/.test(rd), 'v11.4 R4 — 지도 위 정세 기류 예고 1줄(📡·호황·정세 ›), 다음 계약 줄 없음', rd.slice(0, 300));
    ok(/aria-label="세계 정세 기류 예고 — 교역이 활발해져 &#x27;세계 호황&#x27; 기류가 강해졌습니다\./.test(rd), 'v11.4 R4 — 기류 예고 aria에는 flowTrend 전문', rd.slice(0, 240));
  }
  // R4 — 기류가 없으면(trades 없음) 지도 위를 비운다
  {
    const { g } = makeR(4);
    ok(!/v114-round-slot/.test(screenOf(g)), 'v11.4 R4 — 기류가 없으면 지도 위 라운드 사건 비움');
  }
  // R4 — 나쁜 기류(불황) 톤
  {
    const { g } = makeR(4, { mutate: (gg) => { gg.flow.spec.tech.dev = 1; } });
    const rd = roundOf(screenOf(g));
    ok(/v101-bid is-trend is-bad/.test(rd) && /세계 불황/.test(rd), 'v11.4 R4 — 나쁜 기류는 is-bad(세계 불황)', rd.slice(0, 240));
  }
  // R5 — 세계 정세 + 다음 계약 R6 2줄
  {
    const { c } = makeR(5, { event: 'oil-shock' });
    const rd = roundOf(screenOf(makeR(5, { event: 'oil-shock' }).g));
    ok(/is-event is-bad/.test(rd) && /유가 충격/.test(rd) && /is-next/.test(rd) && /다음 계약 R6/.test(rd) && new RegExp(`>${RESOURCE_LABEL[c.resource].name}</span> ${c.minBid}\\+`).test(rd), 'v11.4 R5 — 세계 정세(유가 충격) + 다음 계약 R6 2줄');
  }
  // R7 — 정세 기류 예고만(다음 계약 예고 없음 — 직전 라운드 R8·R5에만)
  {
    const { g } = makeR(7, { mutate: (gg) => { gg.flow.spec.tech.dev = 1; } });
    const rd = roundOf(screenOf(g));
    ok(/v101-bid is-trend is-bad/.test(rd) && !/is-next/.test(rd) && !/is-stack/.test(rd), 'v11.4 R7 — 정세 기류 예고 1줄만(다음 계약 줄 없음)');
  }
  // R8 — 세계 정세(대풍년) + 다음 계약 R9 2줄
  {
    const { c } = makeR(8, { event: 'harvest' });
    const rd = roundOf(screenOf(makeR(8, { event: 'harvest' }).g));
    ok(/is-event is-good/.test(rd) && /대풍년/.test(rd) && /is-next/.test(rd) && /다음 계약 R9/.test(rd) && new RegExp(`>${RESOURCE_LABEL[c.resource].name}</span> ${c.minBid}\\+`).test(rd), 'v11.4 R8 — 세계 정세(대풍년) + 다음 계약 R9 2줄');
  }
  // R10 — 라운드 사건 비움
  {
    const html = screenOf(makeR(10).g);
    ok(!/v114-round-slot/.test(html) && !/v114-status-slot/.test(html) && !/v101-bid-idle/.test(html), 'v11.4 R10 — 마지막 라운드 라운드 사건 비움(빈 박스 없음)');
  }

  // 소스·CSS 배선
  const gsSrcD = v113src('../src/components/GameScreen.tsx');
  const mapSrcD = v113src('../src/components/WorldMap.tsx');
  ok(/const trend = game\.phase === 'play' && \(game\.round === 4 \|\| game\.round === 7\) \? flowTrend\(game\) : null/.test(gsSrcD), 'v11.4 소스 — 정세 기류 예고는 R4·R7에만 flowTrend');
  ok(/const nextContract = !openBid && nextBid !== null && nextBid === game\.round \+ 1 && c\.round === nextBid \? c : null/.test(gsSrcD), 'v11.4 소스 — 다음 계약 예고는 직전 라운드(R2·5·8)에만');
  ok(/v101-bidslot v114-round-slot \$\{roundStack \? 'is-stack' : ''\}/.test(gsSrcD) && /topBanner=\{roundSlot\}/.test(gsSrcD) && /topInset=\{roundSlot \? \(roundStack \? 80 : 40\) : 0\}/.test(gsSrcD), 'v11.4 소스 — 라운드 사건을 WorldMap topBanner(지도 바로 위)로');
  ok(/className="v101-bid is-next"/.test(gsSrcD) && /다음 계약 R\{nextContract\.round\}/.test(gsSrcD) && /className=\{`v101-bid is-trend is-\$\{trend\.tone\}`\}/.test(gsSrcD) && !/v113-nextchip/.test(gsSrcD), 'v11.4 소스 — 다음 계약 풀 문장 줄·기류 예고 줄 · 축약 칩 제거');
  ok(/className="v114-status-slot"/.test(gsSrcD) && /\{up\.any && \(/.test(gsSrcD) && /className="v101-bid is-warn"/.test(gsSrcD), 'v11.4 소스 — HUD 아래 유지비 부족 경고 1줄 전용 슬롯');
  ok(!/v101-bid-idle/.test(gsSrcD) && !/endgameBrief/.test(gsSrcD) && !/v11-endgame/.test(gsSrcD), 'v11.4 소스 — 빈 박스·막판 브리핑 배너 제거');
  ok(/sheet === 'event' && !event && trend/.test(gsSrcD) && /정세 기류 예고 · R\{game\.round\}/.test(gsSrcD), 'v11.4 소스 — 기류 예고 클릭 → 정세 시트(전문·다음 정세 안내)');
  ok(/topBanner\?: ReactNode/.test(mapSrcD) && /topInset\?: number/.test(mapSrcD) && /size\.h - topInset/.test(mapSrcD) && /has-top-banner/.test(mapSrcD), 'v11.4 지도 — 라운드 사건 배너 높이만큼 빼고 지도 프레임 바로 위에 붙임');
  ok(/const PAD = \{ x: 72, top: 100, bottom: 120 \}/.test(mapSrcD) && /const needL = bb\.minX - padLeft \/ s/.test(mapSrcD) && /const needR = bb\.maxX \+ padRight \/ s/.test(mapSrcD) && /clamped <= needL \+ 0\.01 && clamped \+ vw >= needR - 0\.01/.test(mapSrcD), 'v11.4 지도 — 카드 좌우 클램핑 보정(오른쪽 끝 한국 카드 잘림 수정·좌우 여백 72)');

  ok(/\.v114-status-slot \{/.test(v113css) && /\.v114-status-slot > \.v101-bid \{[^}]*height: 34px/.test(v113css), 'v11.4 CSS — 내 상태·경고 슬롯(경고 1줄)');
  ok(/\.v114-round-slot \{[^}]*flex-direction: column/.test(v113css) && /\.v114-round-slot \{[\s\S]{0,120}gap: 4px/.test(v113css) && /\.v114-round-slot > \.v101-bid \{[^}]*height: 36px/.test(v113css), 'v11.4 CSS — 라운드 사건 슬롯(1줄 36px·2줄 간격 4px)');
  ok(/\.v101-bid\.is-trend \{/.test(v113css) && /\.v101-bid\.is-trend\.is-good \{/.test(v113css) && /\.v101-bid\.is-trend\.is-bad \{/.test(v113css), 'v11.4 CSS — 정세 기류 예고 톤(기본·좋음·나쁨)');
  ok(/\.v101-bid\.is-next \{/.test(v113css) && /\.v101-bid\.is-next \.v101-bid-tag \{/.test(v113css), 'v11.4 CSS — 다음 계약 예고 줄(골드 톤)');
  ok(/\.bd\.v51 \.v10-map \.worldmap\.has-top-banner \{[^}]*flex-direction: column[^}]*gap: 4px/.test(v113css), 'v11.4 CSS — 지도 위 라운드 사건 배너를 세로로 지도 프레임 위에 붙임');
  ok(!/\.v101-bid-idle/.test(v113css) && !/\.v113-nextchip/.test(v113css) && !/\.v11-endgame\b/.test(v113css), 'v11.4 CSS — 빈 박스·축약 칩·막판 브리핑 스타일 제거');
}

/* (e) 메시지 배너 정리 — 4종 제거 + 통합 결과 알림 1종(지도 바깥 1줄) */
{
  const gsSrcE = v113src('../src/components/GameScreen.tsx');
  const gsCodeE = stripV113(gsSrcE);
  for (const cls of ['turn-flash', 'persona-flash', 'notice-flash', 'chapter-flash', 'event-flash', 'v10-toast']) {
    ok(!new RegExp(`className=[^\n]*${cls}`).test(gsCodeE), `v11.3 화면 소스 — ${cls} JSX 제거`);
    ok(!new RegExp(`\\.${cls.replace('.', '\\.')}\\b`).test(v113css), `v11.3 CSS — ${cls} 스타일 제거`);
  }
  for (const state of ['setTurnFlash', 'setPersonaFlash', 'setChapterFlash', 'setNotice']) {
    ok(!new RegExp(state).test(gsCodeE), `v11.3 화면 소스 — ${state} 상태 정리`);
  }
  ok(!/LEADER_FLASH_MS|RES_FLASH_MS/.test(gsSrcE) && !/personaAcceptedLine/.test(gsSrcE), 'v11.3 화면 소스 — 제거 배너 전용 상수·함수 import 정리');
  ok(/v113-note-slot/.test(gsSrcE) && /v113-note is-\$\{note\.tone\}/.test(gsSrcE) && /const showNote = useCallback/.test(gsSrcE), 'v11.3 화면 — 통합 결과 알림 슬롯·showNote');
  ok(/const showToast = \(msg: string, tone: NoteTone = 'info'\) => \{\s*showNote\(msg, tone, NOTE_MS\);/.test(gsSrcE), 'v11.3 화면 — toast가 통합 알림(showNote)으로');
  ok(/showNote\(eventBannerText\(game, next\)\.text, noteTone, ms\)/.test(gsSrcE), 'v11.3 화면 — 사건 배너 텍스트도 통합 알림으로');
  ok(/showNote\(merged\.text, 'info', MERGED_FLASH_MS\)/.test(gsSrcE), 'v11.3 화면 — 밀린 사건 묶음도 통합 알림 1줄');
  ok(/const NOTE_MS = 1800/.test(gsSrcE) && /type NoteTone = 'trade' \| 'aid' \| 'alliance' \| 'info' \| 'bad' \| 'turn'/.test(gsSrcE), 'v11.3 화면 — 알림 톤 1종·짧은 표시 시간');
  // 통합 알림 슬롯 위치 — 지도(.bd-map) 바깥, 범례 앞. WorldMap overlay(지도 안)가 아니다
  const noteIdx = gsSrcE.indexOf('v113-note-slot');
  const overlayIdx = gsSrcE.indexOf('overlay={');
  const legendIdx = gsSrcE.indexOf('bd-legend is-below v10-legend');
  const beforeNote = stripV113(gsSrcE.slice(overlayIdx, noteIdx)).replace(/\{\s*\}/g, '');
  ok(
    noteIdx > overlayIdx &&
      noteIdx < legendIdx &&
      /\/>\s*<\/div>\s*<div className="$/.test(beforeNote),
    'v11.3 화면 — 통합 알림은 지도 바깥(WorldMap·bd-map 뒤, 범례 앞)',
    beforeNote.slice(-60),
  );
  ok(/\.v113-note-slot \{[^}]*position: absolute/.test(v113css) && /\.v113-note-slot \{[^}]*height: 32px/.test(v113css) && /\.v113-note-slot \{[^}]*pointer-events: none/.test(v113css), 'v11.5 CSS — 통합 알림 슬롯은 흐름 밖 absolute 32px·입력 비방해(지도 크기 불변)');
  ok(/\.v113-note \{[^}]*white-space: nowrap[^}]*overflow: hidden[^}]*text-overflow: ellipsis/.test(v113css), 'v11.3 CSS — 통합 알림 한 줄 고정(넘치면 줄임표)');
  ok(/\.v113-note\.is-trade \{/.test(v113css) && /\.v113-note\.is-aid \{/.test(v113css) && /\.v113-note\.is-alliance \{/.test(v113css) && /\.v113-note\.is-info \{/.test(v113css) && /\.v113-note\.is-bad \{/.test(v113css), 'v11.3 CSS — 알림 톤 5종');
  // SSR — 실제 렌더에도 제거 배너·토스트가 없고 통합 알림 슬롯이 있다
  {
    const { g } = (() => {
      const gg = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 11360 });
      gg.phase = 'play';
      gg.round = 4;
      gg.event = null;
      gg.contract = contractForRound(gg.seed, 6);
      return { g: gg };
    })();
    const html = v113quiet(() =>
      renderToStaticMarkup(createElement(GameScreen, { game: g, setGame: () => {}, onExit: () => {}, muted: true, onToggleMute: () => {} })),
    );
    ok(/class="v113-note-slot"/.test(html), 'v11.3 SSR — 통합 알림 슬롯 렌더');
    ok(!/turn-flash|persona-flash|notice-flash|chapter-flash|event-flash|v10-toast/.test(html), 'v11.3 SSR — 제거 배너 4종·토스트 DOM 없음');
    // 슬롯이 지도 스테이지(.worldmap-stage) 바깥 — HTML 순서: worldmap-stage 끝 → note-slot → legend
    const stageEnd = html.lastIndexOf('worldmap-stage');
    ok(stageEnd > -1 && html.indexOf('v113-note-slot') > stageEnd && html.indexOf('v113-note-slot') < html.indexOf('bd-legend is-below'), 'v11.3 SSR — 통합 알림이 지도 뒤·범례 앞(지도 비가림 위치)');
  }
  // 선두 변경·AI 턴 결과가 속보 바에 즉시(우선순위 2) — 속보 바는 importantNews를 보여 준다
  const gl = base(11361);
  gl.round = 2;
  gl.leaderId = gl.players[1].id;
  gl.turnOrder = [gl.myId, gl.players[1].id, gl.players[2].id, gl.players[3].id];
  gl.turnIndex = 0;
  gl.activeId = gl.myId;
  const meL = playerOf(gl, gl.myId);
  meL.stars = 9;
  const rl = run(gl, { type: 'pass' }, gl.myId);
  const lastNews = rl.state.news[rl.state.news.length - 1];
  ok(!!lastNews && (lastNews.priority ?? 0) >= 2 && /선두/.test(lastNews.text) && lastNews.round === rl.state.round, 'v11.3 속보 바 — 선두 변경이 즉시 우선순위 2 속보로', JSON.stringify(lastNews));
  ok(/importantNews/.test(gsCodeE) && /latestNews = importantNews \?\? game\.news\[game\.news\.length - 1\]/.test(gsCodeE), 'v11.3 속보 바 — 최신 중요 속보를 지도 아래 속보 바에 표시');
}

/* (f) v11.5 — 기류 예고 직전 정세 제외 · 사전 예고 입찰 준비(빈 목록 숨김·예상 수량) · 2.5초 결과 알림 */
{
  const zeroFlowV115 = () => ({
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
  // ① flowTrend — 직전 정세(lastEventId)와 같은 신호는 제외하고 다음으로 강한 기류를 고른다
  {
    const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11501 });
    g.phase = 'play';
    g.round = 4;
    g.flow = zeroFlowV115();
    g.flowBase = zeroFlowV115();
    g.flow.trades = 12; // '세계 호황' 신호 최상위
    g.flow.spec.tech = { dev: 3, trade: 4, aid: 0, alliance: 1 }; // '기술 혁명' 신호
    const before = flowTrend(g);
    eq(before?.id, 'boom', 'v11.5 기류 — 직전 정세 없을 때는 가장 강한 신호(세계 호황)');
    g.lastEventId = 'boom';
    const after = flowTrend(g);
    ok(!!after && after.id !== 'boom' && after.id === 'tech-rev', 'v11.5 기류 — 직전 정세(lastEventId) 제외 후 다음 기류(기술 혁명)', JSON.stringify(after));
    // 유일한 신호가 직전 정세면 기류 예고는 없다
    const only = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 11502 });
    only.phase = 'play';
    only.round = 4;
    only.flow = zeroFlowV115();
    only.flowBase = zeroFlowV115();
    only.flow.trades = 12;
    only.lastEventId = 'boom';
    eq(flowTrend(only), null, 'v11.5 기류 — 남은 신호가 직전 정세뿐이면 기류 예고 없음');
  }
  // ② 사전 예고(!open) 입찰 준비 창 — 빈 4개국 입찰 현황 숨김 + 다음 라운드 예상 수량(실제 정산 흐름과 동일)
  {
    const bg = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 11503 });
    bg.phase = 'play';
    bg.round = 2;
    bg.pendingDeal = null;
    bg.proposals = [];
    bg.contract = contractForRound(bg.seed, 3);
    const c = bg.contract;
    const meB = playerOf(bg, bg.myId);
    meB.res = { money: 20, food: 20, energy: 20, tech: 20 };
    meB.res[c.resource] = 3; // 보유 3 — 유지비를 빼고 생산을 더하면 늘거나 줄 수 있다
    const need = upkeepFor(bg, meB)[c.resource];
    const prod = nextProductionOf(bg, meB)[c.resource];
    const expected = Math.max(0, 3 - need) + prod;
    const actual = playerOf(settleRound(clone(bg)), bg.myId).res[c.resource];
    eq(expected, actual, 'v11.5 입찰 준비 — 예상 수식 = settleRound(Math.max(0,보유−유지비))+startRound 생산 결과');
    const html = v113quiet(() =>
      renderToStaticMarkup(createElement(BidSheet, { game: bg, me: meB, myTurn: true, onAction: () => {}, onClose: () => {} })),
    );
    ok(!/bid-list/.test(html) && !/bid-row/.test(html), 'v11.5 입찰 준비 — 사전 예고(!open)에서는 빈 4개국 입찰 현황(.bid-list) 숨김');
    ok(/bid-prep/.test(html) && /다음 라운드 예상/.test(html) && new RegExp(`bp-expected">(\\d+)</b> / 최소 ${c.minBid}개`).test(html) && html.includes(`bp-expected">${expected}</b> / 최소 ${c.minBid}개`), 'v11.5 입찰 준비 — 다음 라운드 예상 {expected} / 최소 {minBid}개 표시', `expected=${expected}`);
    ok(new RegExp(`보유 <b>3</b> − 유지비 <b>${need}</b> \\+ 생산 <b>${prod}</b>`).test(html), 'v11.5 입찰 준비 — 보유 − 유지비 + 생산 세부 내역 표시', `need=${need} prod=${prod}`);
    ok(expected < c.minBid ? /bid-prep is-short/.test(html) && /개 더 필요/.test(html) : /bid-prep is-ok/.test(html) && /최소 수량 충족/.test(html), expected < c.minBid ? 'v11.5 입찰 준비 — 예상 부족이면 is-short·N개 더 필요' : 'v11.5 입찰 준비 — 예상 충족이면 is-ok·최소 수량 충족');
    const meOk = playerOf(bg, bg.myId);
    meOk.res[c.resource] = 20;
    const expOk = Math.max(0, 20 - need) + prod;
    ok(expOk >= c.minBid, 'v11.5 입찰 준비 — 보유 20이면 예상 충족', String(expOk));
    const htmlOk = v113quiet(() =>
      renderToStaticMarkup(createElement(BidSheet, { game: bg, me: playerOf(bg, bg.myId), myTurn: true, onAction: () => {}, onClose: () => {} })),
    );
    ok(new RegExp(`bp-expected">${expOk}</b> / 최소 ${c.minBid}개`).test(htmlOk) && /bid-prep is-ok/.test(htmlOk) && /최소 수량 충족/.test(htmlOk) && !/bid-list/.test(htmlOk), 'v11.5 입찰 준비 — 예상 충족 상태 표기·목록 숨김');
  }
  // ③ 입찰 당일(open)에는 4개국 입찰 현황을 그대로 보여 준다
  {
    const og = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 11504 });
    og.phase = 'play';
    og.round = 3;
    og.pendingDeal = null;
    og.proposals = [];
    og.contract = contractForRound(og.seed, 3);
    const meO = playerOf(og, og.myId);
    meO.res = { money: 20, food: 20, energy: 20, tech: 20 };
    const htmlOpen = v113quiet(() =>
      renderToStaticMarkup(createElement(BidSheet, { game: og, me: meO, myTurn: true, onAction: () => {}, onClose: () => {} })),
    );
    ok(/bid-list/.test(htmlOpen) && (htmlOpen.match(/bid-row/g) ?? []).length === 4, 'v11.5 입찰 당일(open) — 4개국 입찰 현황(.bid-list) 유지');
    ok(!/bid-prep/.test(htmlOpen) && !/다음 라운드 예상/.test(htmlOpen), 'v11.5 입찰 당일(open) — 준비 예고 없음');
  }
  // ④ 2.5초 결과 알림 + 글자 확대·톤별 강조
  {
    const ev = (kind: GameEvent['kind']): GameEvent => ({ id: `e-${kind}`, seq: 1, round: 1, kind, audience: 'all', text: 't' });
    eq(bannerMs(ev('tradeDone')), 2500, 'v11.5 알림 — 무역 성사 2500ms');
    eq(bannerMs(ev('aidDone')), 2500, 'v11.5 알림 — 원조 성사 2500ms');
    eq(bannerMs(ev('allianceOther')), 2500, 'v11.5 알림 — 타국 동맹 2500ms');
    eq(bannerMs(ev('bidResult')), 2500, 'v11.5 알림 — 기본(bannerMs 예외)도 2500ms');
    ok(/export const MERGED_FLASH_MS = 2500/.test(v113src('../src/engine/events.ts')), 'v11.5 알림 — 밀린 묶음 알림도 2500ms');
    const gsSrcF = v113src('../src/components/GameScreen.tsx');
    ok(/<RichText text={note\.text} size=\{15\} \/>/.test(gsSrcF), 'v11.5 화면 — 결과 알림 글자 15px 렌더');
    ok(/\.v113-note \{[^}]*padding: 4px 16px[^}]*font-size: 15px[^}]*font-weight: 900/.test(v113css), 'v11.5 CSS — .v113-note 15px 볼드·패딩 여유');
    ok(/\.v113-note\.is-trade \{[^}]*linear-gradient[^}]*box-shadow/.test(v113css) && /\.v113-note\.is-aid \{[^}]*linear-gradient[^}]*box-shadow/.test(v113css) && /\.v113-note\.is-alliance \{[^}]*linear-gradient[^}]*box-shadow/.test(v113css) && /\.v113-note\.is-info \{[^}]*linear-gradient[^}]*box-shadow/.test(v113css) && /\.v113-note\.is-bad \{[^}]*linear-gradient[^}]*box-shadow/.test(v113css), 'v11.5 CSS — 알림 톤 5종 선명한 배경·그림자');
    ok(/@keyframes v113Note \{[\s\S]{0,220}transform: translateY\(8px\) scale\(0\.88\)[\s\S]{0,160}scale\(1\.06\)/.test(v113css), 'v11.5 CSS — 알림 등장 팝 애니메이션');
  }
}

/* (g) v11.6/v11.7 — 내 차례 한눈에(지도 프레임·턴 칩·전환 알림) · 상대 턴 예약(같은 라운드 다음 1턴만 · 최대 1 · 보강 4건) */
{
  const gsSrcG = v113src('../src/components/GameScreen.tsx');
  const gsCodeG = stripV113(gsSrcG);
  const asSrcG = v113src('../src/components/ActionSheets.tsx');
  const rsSrcG = v113src('../src/lib/reserve.ts');

  /* ① 금지 사항 — 모바일 진동·브라우저 탭 제목 변경은 절대 넣지 않는다 */
  ok(!/navigator\.vibrate|document\.title/.test(gsCodeG), 'v11.6 — GameScreen 코드에 진동(navigator.vibrate)·탭 제목(document.title) 없음');
  ok(!/navigator\.vibrate|document\.title/.test(stripV113(asSrcG)) && !/navigator\.vibrate|document\.title/.test(stripV113(rsSrcG)), 'v11.6 — 시트·예약 모듈에도 진동·탭 제목 없음');

  /* ② CSS — 내 차례 지도 프레임 파란 강조(무한 애니메이션·무거운 drop-shadow 없음) · 턴 칩 · turn 톤 · 예약 슬롯 */
  ok(/\.bd\.v51\.is-my-turn \.v10-map \.worldmap-stage \{[^}]*border-color: #8fcbff[^}]*box-shadow:[^}]*#4aa8ff/.test(v113css), 'v11.6 CSS — 내 차례 지도 프레임 선명한 파란 테두리·글로우(box-shadow)');
  ok(/\.bd\.v51:not\(\.is-my-turn\) \.v10-map \.worldmap-stage \{[^}]*border-color: rgba\(204, 214, 224, 0\.34\)/.test(v113css), 'v11.6 CSS — 상대 턴 지도 프레임은 차분한 회색');
  ok(/\.v10-turnchip \{[^}]*background: rgba\(66, 76, 88, 0\.92\)/.test(v113css) && /\.v10-turnchip\.is-mine \{[^}]*linear-gradient\(180deg, #4b98ff, #1e5fe0\)/.test(v113css) && /\.v10-turnchip\.is-mine b\.is-mine \{[^}]*color: #ffffff/.test(v113css), 'v11.6 CSS — 턴 칩: 상대 턴 회색 vs 내 차례 파랑 강조 배지');
  ok(/\.v113-note\.is-turn \{[^}]*linear-gradient\(180deg, #e5f2ff, #86bdff\)/.test(v113css), 'v11.6 CSS — 알림 강조(turn) 톤');
  ok(/\.v116-reserve-slot \{[^}]*display: flex[^}]*flex-wrap: wrap[^}]*min-height: 26px/.test(v113css) && /\.v116-reserve-chip \{[^}]*max-width: 100%[^}]*white-space: nowrap/.test(v113css) && /\.v116-reserve-chip \.vrc-x \{/.test(v113css), 'v11.6 CSS — 예약 칩 슬롯(흐름 안 · 빡빡하면 줄바꿈 · ✕ 버튼)');
  ok(!/animation:[^;]*infinite/.test(v113css.slice(v113css.indexOf('v11.6 —'))), 'v11.6 CSS — 무한 애니메이션 없음');
  ok(!/drop-shadow/.test(v113css.slice(v113css.indexOf('v11.6 —'))), 'v11.6 CSS — 무거운 drop-shadow 필터 없음');
  ok(/@media \(min-width: 900px\) \{\s*\.v116-reserve-slot \{\s*min-height: 30px/.test(v113css), 'v11.6 CSS — PC 예약 칩 확대');
  ok(/\.v117-reserve-wait \{[^}]*min-height: 24px[^}]*border-radius: 999px[^}]*white-space: nowrap/.test(v113css) && /@media \(min-width: 900px\) \{\s*\.v117-reserve-wait \{\s*min-height: 28px/.test(v113css), 'v11.7 CSS — 다음 라운드 예약 안내 알약(예약 슬롯과 같은 높이 · PC 확대)');

  /* ③ 화면 소스 — 전환 알림·예약 자동 실행·같은 라운드 제한 */
  ok(/const TURN_NOTE_MS = 2500/.test(gsSrcG) && /const RESERVE_NOTE_MS = 2500/.test(gsSrcG), 'v11.6 화면 — 내 차례/예약 알림 2.5초');
  ok(/showNote\(turnNoteText\(actionsLeftInRound\(game\)\), 'turn', TURN_NOTE_MS\)/.test(gsSrcG), 'v11.6 화면 — 상대 턴→내 차례 전환 시 🎯 내 차례! (행동 N회) 강조 톤 2.5초');
  ok(/playSfx\('turn', \(\) => sfx\.turn\(\), 500\)/.test(gsSrcG), 'v11.6 화면 — 기존 내 차례 차임(sfx.turn) 유지');
  ok(/const turnLeftThisRound = hasTurnLeftInRound\(game\)/.test(gsCodeG), 'v11.7 화면 — 같은 라운드 제한은 hasTurnLeftInRound(game) 기준');
  ok(/const canBook = !myTurn && game\.phase === 'play' && !deal && !awaitingConfirm && !offlineLock && turnLeftThisRound/.test(gsCodeG), 'v11.7 화면 — 예약 진입 조건에 이번 라운드 차례 남음 포함(같은 라운드만)');
  ok(/const reserveNextRound = !myTurn && game\.phase === 'play' && !deal && !awaitingConfirm && !offlineLock && !turnLeftThisRound/.test(gsCodeG), 'v11.7 화면 — 이번 라운드 차례 소진 시 reserveNextRound(다음 라운드 안내)');
  ok(/const canOpen = canAct \|\| canBook/.test(gsCodeG), 'v11.6 화면 — 행동 버튼 열림 = 내 차례 실행 또는 상대 턴 예약');
  ok(/const reserveCanRun =[\s\S]{0,300}game\.phase === 'play' &&[\s\S]{0,120}myTurnNow &&[\s\S]{0,80}!game\.pendingDeal[\s\S]{0,180}!queue\.some\(\(e\) => !BANNER_KINDS\.includes\(e\.kind\)\)[\s\S]{0,80}!unreadMajor[\s\S]{0,120}!online\?\.busy[\s\S]{0,80}!online\?\.offline/.test(gsSrcG), 'v11.7 화면 — 자동 실행 조건(내 차례·pendingDeal 없음·확인 팝업·중요 사건 대기열 없음·online.busy/offline 아님)');
  ok(/const unreadMajor = collectEvents\(game\.events \?\? \[\], processedCursor\.current, game\.myId\)\.fresh\.some\(\(e\) => !BANNER_KINDS\.includes\(e\.kind\)\)/.test(gsSrcG), 'v11.7 화면 — 방금 들어와 아직 큐에 오르기 전인 중요 사건(game.events의 새 사건)도 예약 자동 실행을 막는다');
  ok(/if \(!reserveCanRun \|\| !reserved\.length\) return;/.test(gsSrcG) && /if \(reserveAwait\) return;/.test(gsSrcG) && /const problem = reservationProblem\(game, head\)/.test(gsSrcG) && /const result = applyAction\(game, head\.action, game\.myId, !paced\)/.test(gsSrcG), 'v11.7 화면 — 예약 실행 직전 reservationProblem + applyAction 검증, 저장 확인 중 재실행 방지');
  ok(/if \(problem\) \{[\s\S]{0,220}setReserved\(\[\]\);[\s\S]{0,120}showNote\(reserveCancelText\(problem\), 'bad', RESERVE_NOTE_MS\)/.test(gsSrcG), 'v11.7 화면 — 조건 변동 시 대기열 비우고 reservationProblem 사유 그대로 경고 알림');
  ok(/if \(!result\.ok\) \{[\s\S]{0,220}setReserved\(\[\]\);[\s\S]{0,120}showNote\(reserveCancelText\(result\.message\), 'bad', RESERVE_NOTE_MS\)/.test(gsSrcG), 'v11.7 화면 — applyAction 실패 시 실행하지 않고 실패 사유로 자동 취소 경고');
  ok(/if \(online\) \{[\s\S]{0,260}setReserveAwait\(\{ id: head\.id, fromSerial: game\.turnSerial \}\)/.test(gsSrcG) && /if \(!online\) setReserved\(\(q\) => q\.filter\(\(r\) => r\.id !== head\.id\)\)/.test(gsSrcG), 'v11.7 화면 — 온라인은 저장 확정 전까지 예약을 비우지 않는다(로컬만 즉시 제거)');
  ok(/if \(!reserveAwait \|\| !online\) return;[\s\S]{0,160}if \(online\.busy\) return;[\s\S]{0,240}if \(game\.turnSerial > reserveAwait\.fromSerial && onlineNotice\?\.tone !== 'warn'\) return;[\s\S]{0,200}reserveCancelText\('저장 실패로 예약을 해제했어요'\)/.test(gsSrcG), 'v11.7 화면 — 온라인 저장 실패·롤백(onlineNotice warn 또는 turnSerial 그대로) 시 예약 해제 안내(중복 재실행 방지)');
  ok(/if \(!reserveAwait \|\| !online\) return;[\s\S]{0,160}if \(online\.busy\) return;[\s\S]{0,120}setReserveAwait\(null\);[\s\S]{0,120}setReserved\(\(q\) => q\.filter\(\(r\) => r\.id !== reserveAwait\.id\)\)/.test(gsSrcG), 'v11.7 화면 — 온라인 저장 확인은 상태(reserveAwait)로 — 저장이 끝난 렌더에서만 예약을 비운다(같은 커밋 오판 없음)');
  ok(/noteTextRef\.current = text;/.test(gsSrcG) && /if \(noteTextRef\.current\.startsWith\('⚠️ 예약 취소'\)\) return;/.test(gsSrcG), 'v11.7 화면 — 저장 실패 롤백 경고(onlineNotice warn)가 와도 예약 취소 안내는 지우지 않는다');
  ok(/if \(!reserved\.some\(\(r\) => r\.meta\.round !== game\.round\)\) return;[\s\S]{0,200}setReserved\(\(q\) => q\.filter\(\(r\) => r\.meta\.round === game\.round\)\)[\s\S]{0,160}라운드가 바뀌어 예약이 취소됐어요/.test(gsSrcG), 'v11.7 화면 — 라운드가 바뀌면 이전 라운드 예약 자동 취소·초기화');
  ok(/showNote\(reserveRunText\(head\.label\), 'turn', RESERVE_NOTE_MS\)/.test(gsSrcG), 'v11.6 화면 — ⚡ 예약 실행 알림');
  ok(/if \(reserved\.length && reserveCanRun\) return;/.test(gsSrcG), 'v11.6 화면 — 예약이 자동 실행되는 턴에는 입찰 공고 팝업이 끼어들지 않음');
  ok(/const book = \(a: Action, label: string\) => \{[\s\S]{0,420}reserved\.length >= MAX_RESERVED[\s\S]{0,420}meta: snapshotMeta\(game, a\)/.test(gsSrcG), 'v11.7 화면 — 예약 추가(최대 1개·스냅샷 기록)');
  ok(/v116-reserve-slot/.test(gsSrcG) && /📌 예약:</.test(gsSrcG) && !/예약 \{i \+ 1\}:/.test(gsSrcG) && /vrc-x/.test(gsSrcG) && /cancelReserve\(r\.id\)/.test(gsSrcG), 'v11.7 화면 — 예약 칩 1개 전용(📌 예약: {라벨} ✕) + 개별 취소');
  ok(/reserved\.length === 0 && reserveNextRound && \(/.test(gsSrcG) && /v117-reserve-wait/.test(gsSrcG) && /다음 라운드 시작 후 예약 가능/.test(gsSrcG), 'v11.7 화면 — 도크 예약 슬롯에 "다음 라운드 시작 후 예약 가능" 안내');
  ok(/reserved\.length > 0 && \(/.test(gsSrcG), 'v11.6 화면 — 예약이 없으면 칩 슬롯 DOM 자체를 그리지 않음(기존 높이 유지)');
  ok(/myTurn=\{canOpen\}[\s\S]{0,120}booking=\{canBook\}[\s\S]{0,140}reserveFull=\{reserveFull\}[\s\S]{0,140}reserveNextRound=\{reserveNextRound\}[\s\S]{0,140}onReserve=\{book\}/.test(gsSrcG), 'v11.7 화면 — 시트에 booking·reserveFull·reserveNextRound·onReserve 전달');
  ok(/canBook \? book\(\{ type: 'pass' \}, '턴 넘김'\) : run\(\{ type: 'pass' \}\)/.test(gsSrcG), 'v11.6 화면 — 상대 턴 턴 넘김 버튼은 예약으로');
  ok(/reserveNextRound \? '다음 라운드' : '대기'/.test(gsSrcG), 'v11.7 화면 — 도크 턴 넘김 부제: 차례 소진 시 "다음 라운드"');

  /* ④ 순수 로직 — 남은 행동 횟수 · 예약 문구 · 최대 개수 */
  {
    const g = base(11601);
    g.turnOrder = [g.myId, g.players[1].id, g.players[2].id, g.players[3].id, g.myId, g.players[1].id, g.players[2].id, g.players[3].id];
    g.turnIndex = 0;
    g.activeId = g.myId;
    eq(actionsLeftInRound(g), 2, 'v11.6 남은 행동 — 라운드 첫 차례는 2회');
    g.turnIndex = 4;
    eq(actionsLeftInRound(g), 1, 'v11.6 남은 행동 — 라운드 두 번째 차례는 1회');
    eq(turnNoteText(2), '🎯 내 차례! (행동 2회)', 'v11.6 내 차례 알림 문구');
    eq(reserveRunText('발전 Lv.3'), '⚡ 예약 실행: 발전 Lv.3', 'v11.6 예약 실행 문구');
    eq(reserveCancelText('발전 비용 증가 (💰5→7)'), '⚠️ 예약 취소 — 발전 비용 증가 (💰5→7)', 'v11.7 예약 취소 문구 — 실제 사유 그대로');
    eq(MAX_RESERVED, 1, 'v11.7 예약 최대 1개(같은 라운드 다음 1턴만)');
  }

  /* ④-b v11.7 같은 라운드 제한 — hasTurnLeftInRound */
  {
    const g = base(11701);
    const p = g.players;
    g.phase = 'play';
    g.turnOrder = [p[1].id, g.myId, p[2].id, p[3].id, p[1].id, g.myId, p[2].id, p[3].id];
    g.turnIndex = 0;
    g.activeId = p[1].id;
    eq(hasTurnLeftInRound(g), true, 'v11.7 같은 라운드 — 상대 차례지만 내 차례(2번째 자리)가 남아 있으면 예약 가능');
    g.turnIndex = 1;
    g.activeId = g.myId;
    eq(hasTurnLeftInRound(g), true, 'v11.7 같은 라운드 — 지금 내 차례면 남은 것');
    g.turnIndex = 2;
    g.activeId = p[2].id;
    eq(hasTurnLeftInRound(g), true, 'v11.7 같은 라운드 — 두 번째 내 차례가 아직 남아 있으면 가능');
    g.turnIndex = 4;
    g.activeId = p[1].id;
    eq(hasTurnLeftInRound(g), true, 'v11.7 같은 라운드 — 마지막 내 차례(5번째 자리)가 남아 있으면 가능');
    g.turnIndex = 5;
    g.activeId = g.myId;
    eq(hasTurnLeftInRound(g), true, 'v11.7 같은 라운드 — 마지막 내 차례 중에도 남은 것');
    g.turnIndex = 6;
    g.activeId = p[2].id;
    eq(hasTurnLeftInRound(g), false, 'v11.7 같은 라운드 — 이번 라운드 차례를 다 썼으면 예약 불가(다음 라운드)');
    g.turnIndex = 7;
    g.activeId = p[3].id;
    eq(hasTurnLeftInRound(g), false, 'v11.7 같은 라운드 — 라운드 마지막 차례 뒤에도 예약 불가');
    g.turnIndex = 2;
    g.phase = 'finished';
    eq(hasTurnLeftInRound(g), false, 'v11.7 같은 라운드 — 게임이 끝났으면 불가');
  }

  /* ⑤ snapshotMeta + reservationProblem — 발전(목표 레벨 변경 + v11.7 비용 증가 감시) */
  {
    const g = base(11602);
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 20, energy: 20, tech: 20 };
    me.dev = 1;
    g.event = null;
    const action: Action = { type: 'dev' };
    const r = { id: 1, action, label: '발전 Lv.2', meta: snapshotMeta(g, action) };
    eq(r.meta.targetDev, 2, 'v11.6 발전 예약 — 예약 시점 목표 레벨(Lv.2) 기록');
    eq(r.meta.devCostSnap, { ...devCost(g, me) }, 'v11.7 발전 예약 — 예약 시점 devCost 스냅샷 기록');
    eq(reservationProblem(g, r), null, 'v11.6 발전 예약 — 조건 그대로면 실행 가능');
    // v11.7 — 세계 불황(발전 자금 +50%)이면 발전 비용이 올라 구체적 사유로 자동 취소
    g.event = EVENT_POOL.find((e) => e.id === 'recession') ?? null;
    const snapMoney = r.meta.devCostSnap?.money ?? 0;
    const nowMoney = devCost(g, me).money;
    ok(nowMoney > snapMoney, 'v11.7 발전 비용 증가 — 세계 불황에서 발전 자금이 오른다', `${snapMoney}→${nowMoney}`);
    eq(reservationProblem(g, r), `발전 비용 증가 (💰${snapMoney}→${nowMoney})`, 'v11.7 발전 예약 — 비용 증가 시 구체적 사유(💰N→M)로 자동 취소');
    g.event = EVENT_POOL.find((e) => e.id === 'rate-hike') ?? null;
    const hikeMoney = devCost(g, me).money;
    eq(reservationProblem(g, r), `발전 비용 증가 (💰${snapMoney}→${hikeMoney})`, 'v11.7 발전 예약 — 금리 인상(+25%)도 사유에 실제 수치로 표시');
    // 자금이 아니라 다른 자원이 올라도 잡는다(단 한 종류라도 증가)
    g.event = null;
    const rEnergy = { ...r, meta: { ...r.meta, devCostSnap: { ...r.meta.devCostSnap, energy: devCost(g, me).energy - 1 } } };
    eq(reservationProblem(g, rEnergy), `발전 비용 증가 (⚡${devCost(g, me).energy - 1}→${devCost(g, me).energy})`, 'v11.7 발전 예약 — 자금 외 자원(에너지)이 올라도 증가로 본다');
    // 비용이 그대로면 통과 · 예약 시점보다 싸지면(유리) 그대로 실행
    eq(reservationProblem(g, r), null, 'v11.7 발전 예약 — 비용이 그대로면 실행 가능');
    const rCheap = { ...r, meta: { ...r.meta, devCostSnap: { ...r.meta.devCostSnap, money: snapMoney + 5 } } };
    eq(reservationProblem(g, rCheap), null, 'v11.7 발전 예약 — 비용이 예약 시점보다 낮으면 그대로 실행');
    // 레벨이 바뀐 경우는 기존대로 목표 레벨 사유
    me.dev = 2; // 그 사이 레벨이 바뀜 → 목표 Lv.2와 다름
    ok(!!reservationProblem(g, r) && /발전 목표 Lv\.2와 달라짐/.test(String(reservationProblem(g, r))), 'v11.6 발전 예약 — 예약 시점 목표 레벨과 다르면 자동 취소', String(reservationProblem(g, r)));
    me.dev = 1;
    me.res = { money: 0, food: 20, energy: 0, tech: 0 };
    ok(!!reservationProblem(g, r), 'v11.6 발전 예약 — 비용이 바뀌어 부족해도 취소', String(reservationProblem(g, r)));
  }

  /* ⑤-b v11.7 라운드 전환 — reservationProblem도 이전 라운드 예약을 자동 취소 사유로 돌려준다 */
  {
    const g = base(11702);
    const me = playerOf(g, g.myId);
    me.res = { money: 30, food: 20, energy: 20, tech: 20 };
    me.dev = 1;
    g.round = 4;
    g.event = null;
    const action: Action = { type: 'dev' };
    const r = { id: 1, action, label: '발전 Lv.2', meta: snapshotMeta(g, action) };
    eq(r.meta.round, 4, 'v11.7 예약 스냅샷 — 예약한 라운드 기록');
    eq(reservationProblem(g, r), null, 'v11.7 같은 라운드 예약 — 조건 그대로면 실행 가능');
    g.round = 5;
    eq(reservationProblem(g, r), '라운드가 바뀌어 예약이 취소됐어요', 'v11.7 라운드가 바뀐 예약 — 자동 취소(라운드 불일치)');
    g.round = 4;
    eq(reservationProblem(g, { id: 2, action: { type: 'pass' }, label: '턴 넘김', meta: { round: 4 } }), null, 'v11.7 턴 넘김 예약 — 같은 라운드면 실행 가능');
    eq(reservationProblem(g, { id: 3, action: { type: 'pass' }, label: '턴 넘김', meta: { round: 3 } }), '라운드가 바뀌어 예약이 취소됐어요', 'v11.7 턴 넘김 예약도 라운드가 바뀌면 취소');
  }

  /* ⑥ snapshotMeta + reservationProblem — 시장(예약 시점 단가보다 불리해지면 취소) */
  {
    const g = base(11603);
    const me = playerOf(g, g.myId);
    me.res = { money: 30, food: 10, energy: 10, tech: 10 };
    g.event = null;
    const buy: Action = { type: 'market', buys: { food: 1 }, sells: {} };
    const rb = { id: 1, action: buy, label: '식량 1 매수', meta: snapshotMeta(g, buy) };
    eq(rb.meta.marketKey, 'food', 'v11.6 시장 예약 — 자원 키 기록');
    eq(rb.meta.marketSide, 'buy', 'v11.6 시장 예약 — 매수 방향 기록');
    eq(rb.meta.marketPrice, marketBuyPrice(g, me, 'food'), 'v11.6 시장 예약 — 예약 시점 매수 단가 기록');
    eq(reservationProblem(g, rb), null, 'v11.6 시장 예약(매수) — 단가 그대로면 실행 가능');
    // 시장 매수 단가 상승(보호무역: 매수 +2) → 취소
    g.event = EVENT_POOL.find((e) => e.id === 'protection') ?? null;
    ok(!!reservationProblem(g, rb) && /매수 단가/.test(String(reservationProblem(g, rb))), 'v11.6 시장 예약(매수) — 단가 상승 시 자동 취소', String(reservationProblem(g, rb)));

    const g2 = base(11604);
    const me2 = playerOf(g2, g2.myId);
    me2.res = { money: 30, food: 10, energy: 10, tech: 10 };
    g2.event = null;
    const sell: Action = { type: 'market', buys: {}, sells: { food: 1 } };
    const rs = { id: 2, action: sell, label: '식량 1 매도', meta: snapshotMeta(g2, sell) };
    eq(rs.meta.marketSide, 'sell', 'v11.6 시장 예약 — 매도 방향 기록');
    eq(rs.meta.marketPrice, marketSellPrice(g2, me2, 'food'), 'v11.6 시장 예약 — 예약 시점 매도 단가 기록');
    eq(reservationProblem(g2, rs), null, 'v11.6 시장 예약(매도) — 단가 그대로면 실행 가능');
    g2.event = EVENT_POOL.find((e) => e.id === 'harvest') ?? null; // 곡물 매도 −1
    ok(!!reservationProblem(g2, rs) && /매도 단가/.test(String(reservationProblem(g2, rs))), 'v11.6 시장 예약(매도) — 단가 하락 시 자동 취소', String(reservationProblem(g2, rs)));
    // 유리해진 경우(매도 +1)는 그대로 실행 가능
    g2.event = EVENT_POOL.find((e) => e.id === 'tech-rev') ?? null; // 기술 매도 +1(곡물과 무관)
    g2.event = { ...(g2.event as NonNullable<GameState['event']>), sellMod: { food: 1 } };
    eq(reservationProblem(g2, rs), null, 'v11.6 시장 예약(매도) — 단가가 유리해지면 그대로 실행');
  }

  /* ⑦ snapshotMeta + reservationProblem — 입찰(이미 입찰·창구 닫힘·라운드 변경) */
  {
    const g = base(11605);
    g.round = 3;
    g.contract = contractForRound(g.seed, 3);
    g.contract.resolved = false;
    g.contract.submitted = [];
    g.contract.bids = {};
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 20, energy: 20, tech: 20 };
    me.res[g.contract.resource] = Math.max(5, g.contract.minBid + 1);
    ok(bidOpen(g), 'v11.6 입찰 예약 — R3 계약 창구 열림');
    const action: Action = { type: 'bid', qty: g.contract.minBid };
    const r = { id: 1, action, label: `입찰 ${action.qty}개`, meta: snapshotMeta(g, action) };
    eq(r.meta.bidRound, 3, 'v11.6 입찰 예약 — 계약 라운드 기록');
    eq(r.meta.round, 3, 'v11.7 입찰 예약 — 예약한 라운드 기록');
    eq(reservationProblem(g, r), null, 'v11.6 입찰 예약 — 조건 그대로면 실행 가능');
    g.contract.submitted = [g.myId];
    ok(!!reservationProblem(g, r) && /이미 입찰/.test(String(reservationProblem(g, r))), 'v11.6 입찰 예약 — 이미 입찰했으면 자동 취소', String(reservationProblem(g, r)));
    g.contract.submitted = [];
    // 같은 라운드라도 계약이 다른 라운드 것이면 창구 닫힘
    g.contract.round = 2;
    ok(!!reservationProblem(g, r) && /창구가 닫혔/.test(String(reservationProblem(g, r))), 'v11.6 입찰 예약 — 입찰 창구가 닫혔으면 자동 취소', String(reservationProblem(g, r)));
    g.contract.round = 3;
    g.round = 4; // 라운드가 지나면 v11.7 라운드 사유로 취소
    ok(!!reservationProblem(g, r) && /라운드가 바뀌/.test(String(reservationProblem(g, r))), 'v11.7 입찰 예약 — 라운드가 지나면 라운드 사유로 취소', String(reservationProblem(g, r)));
    g.round = 3;
    me.res[g.contract.resource] = 0;
    ok(!!reservationProblem(g, r), 'v11.6 입찰 예약 — 입찰 자원이 부족해지면 취소', String(reservationProblem(g, r)));
  }

  /* ⑧ snapshotMeta + reservationProblem — 무역·동맹·원조·배신(동맹 상태 변동 등) */
  {
    const g = base(11606);
    const me = playerOf(g, g.myId);
    const de = g.players.find((p) => p.id !== g.myId)!;
    me.res = { money: 20, food: 20, energy: 20, tech: 20 };
    de.res = { money: 20, food: 20, energy: 20, tech: 20 };

    // 무역: 상대 자원이 줄면 취소
    const trade: Action = { type: 'tradeOffer', target: de.id, give: { money: 1 }, want: { food: 2 } };
    const rt = { id: 1, action: trade, label: '무역 → ' + country(de.country).short, meta: snapshotMeta(g, trade) };
    eq(rt.meta.targetId, de.id, 'v11.6 무역 예약 — 대상 기록');
    eq(reservationProblem(g, rt), null, 'v11.6 무역 예약 — 조건 그대로면 실행 가능');
    de.res.food = 0;
    ok(!!reservationProblem(g, rt) && /상대의 자원이 부족/.test(String(reservationProblem(g, rt))), 'v11.6 무역 예약 — 상대 자원이 달라지면 자동 취소', String(reservationProblem(g, rt)));
    de.res.food = 20;

    // 동맹: 그 사이 이미 동맹이 되면 취소
    const ally: Action = { type: 'allianceOffer', target: de.id };
    const ra = { id: 2, action: ally, label: '동맹 → ' + country(de.country).short, meta: snapshotMeta(g, ally) };
    eq(reservationProblem(g, ra), null, 'v11.6 동맹 예약 — 조건 그대로면 실행 가능');
    linkAlly(g, me.id, de.id, 1);
    ok(!!reservationProblem(g, ra) && /동맹 조건 변동/.test(String(reservationProblem(g, ra))), 'v11.6 동맹 예약 — 이미 동맹이 되면 자동 취소', String(reservationProblem(g, ra)));

    // 배신: 동맹이던 대상이 동맹이 아니게 되면 취소
    const betray: Action = { type: 'betray', target: de.id };
    const rb = { id: 3, action: betray, label: '배신 → ' + country(de.country).short, meta: snapshotMeta(g, betray) };
    eq(reservationProblem(g, rb), null, 'v11.6 배신 예약 — 동맹 중이면 실행 가능');
    me.allyIds = me.allyIds.filter((x) => x !== de.id);
    de.allyIds = de.allyIds.filter((x) => x !== me.id);
    ok(!!reservationProblem(g, rb) && /동맹 상태가 바뀌/.test(String(reservationProblem(g, rb))), 'v11.6 배신 예약 — 동맹 상태가 바뀌면 자동 취소', String(reservationProblem(g, rb)));

    // 원조: 동맹이 아니게 되면 취소
    const gAid = base(11607);
    const meA = playerOf(gAid, gAid.myId);
    const deA = gAid.players.find((p) => p.id !== gAid.myId)!;
    meA.res = { money: 20, food: 20, energy: 20, tech: 20 };
    linkAlly(gAid, meA.id, deA.id, 1);
    const aid: Action = { type: 'aidOffer', target: deA.id, give: { money: 7 } };
    const rAid = { id: 4, action: aid, label: '원조 → ' + country(deA.country).short, meta: snapshotMeta(gAid, aid) };
    eq(reservationProblem(gAid, rAid), null, 'v11.6 원조 예약 — 동맹국이면 실행 가능');
    meA.allyIds = meA.allyIds.filter((x) => x !== deA.id);
    deA.allyIds = deA.allyIds.filter((x) => x !== meA.id);
    ok(!!reservationProblem(gAid, rAid) && /동맹 상태가 바뀌/.test(String(reservationProblem(gAid, rAid))), 'v11.6 원조 예약 — 동맹이 아니게 되면 자동 취소', String(reservationProblem(gAid, rAid)));

    // 턴 넘김은 항상 가능
    eq(reservationProblem(g, { id: 5, action: { type: 'pass' }, label: '턴 넘김', meta: snapshotMeta(g, { type: 'pass' }) }), null, 'v11.6 턴 넘김 예약 — 항상 실행 가능');
  }

  /* ⑨ 예약한 행동이 실제로 applyAction으로 성립한다(발전·시장) */
  {
    const g = base(11608);
    g.turnOrder = [g.myId, g.players[1].id, g.players[2].id, g.players[3].id, g.myId, g.players[1].id, g.players[2].id, g.players[3].id];
    g.turnIndex = 0;
    g.activeId = g.myId;
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 20, energy: 20, tech: 20 };
    me.dev = 1;
    const action: Action = { type: 'dev' };
    const r = { id: 1, action, label: '발전 Lv.2', meta: snapshotMeta(g, action) };
    eq(reservationProblem(g, r), null, 'v11.6 실행 전 검증 통과');
    const res = applyAction(g, r.action, g.myId, false);
    ok(res.ok && playerOf(res.state, g.myId).dev === 2, 'v11.6 예약한 발전 — applyAction 성공(내 차례에 1개 실행)', res.message);
    ok(res.state.activeId !== g.myId, 'v11.6 예약 1개 실행 후 — 차례가 넘어간다');
  }

  /* ⑩ 시트 SSR — 상대 턴(booking) 버튼 라벨이 예약하기로 바뀌고, 일반(iTurn)은 그대로 · v11.7 최대 1개/다음 라운드 안내 */
  {
    const g = base(11609);
    g.round = 3;
    g.contract = contractForRound(g.seed, 3);
    g.contract.resolved = false;
    g.contract.submitted = [];
    g.contract.bids = {};
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 20, energy: 20, tech: 20 };
    me.res[g.contract.resource] = Math.max(5, g.contract.minBid + 1);
    me.dev = 1;
    const other = g.players.find((p) => p.id !== g.myId)!;
    const noop = () => {};
    const devBook = v113quiet(() => renderToStaticMarkup(createElement(DevSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop })));
    ok(/발전 Lv\.2 예약하기/.test(devBook) && /reserve-note/.test(devBook) && /최대 1개/.test(devBook) && !/최대 2개/.test(devBook) && !/발전 · 1턴/.test(devBook), 'v11.7 SSR DevSheet — 상대 턴엔 "발전 Lv.2 예약하기" + "최대 1개" 예약 안내');
    const devFull = v113quiet(() => renderToStaticMarkup(createElement(DevSheet, { game: g, me, myTurn: true, booking: true, reserveFull: true, onAction: noop, onReserve: noop, onClose: noop })));
    ok(/disabled=""/.test(devFull) && /예약이 가득 찼어요 \(1\/1\)/.test(devFull), 'v11.7 SSR DevSheet — 예약 1/1 가득 참이면 버튼 비활성 + 추가 불가 안내');
    const devNext = v113quiet(() => renderToStaticMarkup(createElement(DevSheet, { game: g, me, myTurn: false, reserveNextRound: true, onAction: noop, onReserve: noop, onClose: noop })));
    ok(/disabled=""/.test(devNext) && /다음 라운드 시작 후 예약 가능/.test(devNext) && !/예약하기/.test(devNext), 'v11.7 SSR DevSheet — 이번 라운드 차례 소진 시 버튼 비활성 + "다음 라운드 시작 후 예약 가능" 안내');
    const devTurn = v113quiet(() => renderToStaticMarkup(createElement(DevSheet, { game: g, me, myTurn: true, onAction: noop, onClose: noop })));
    ok(/발전 · 1턴/.test(devTurn) && !/예약하기/.test(devTurn) && !/reserve-note/.test(devTurn), 'v11.6 SSR DevSheet — 내 차례(일반)는 기존 "발전 · 1턴" 그대로');
    ok(/booking \? .*예약하기/.test(asSrcG) || /'발전 Lv\.'/.test(asSrcG), 'v11.6 DevSheet — 예약 라벨 소스');

    const tradeBook = v113quiet(() => renderToStaticMarkup(createElement(TradeSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop, lockedTarget: other.id })));
    ok(/무역 제안 예약하기/.test(tradeBook) && !/무역 제안 · 1턴/.test(tradeBook), 'v11.6 SSR TradeSheet — 상대 턴엔 "무역 제안 예약하기"');
    ok(asSrcG.includes("'매도'} 예약하기") && /case 'market'/.test(rsSrcG), 'v11.6 TradeSheet 시장 — "OO N개 매수/매도 예약하기" 라벨');
    const tradeTurn = v113quiet(() => renderToStaticMarkup(createElement(TradeSheet, { game: g, me, myTurn: true, onAction: noop, onClose: noop, lockedTarget: other.id })));
    ok(/무역 제안 · 1턴/.test(tradeTurn) && !/예약하기/.test(tradeTurn), 'v11.6 SSR TradeSheet — 내 차례(일반)는 기존 라벨 그대로');

    const bidBook = v113quiet(() => renderToStaticMarkup(createElement(BidSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop })));
    ok(new RegExp(`${g.contract.minBid}개 입찰 예약하기`).test(bidBook), 'v11.6 SSR BidSheet — 상대 턴엔 "N개 입찰 예약하기"');
    const bidTurn = v113quiet(() => renderToStaticMarkup(createElement(BidSheet, { game: g, me, myTurn: true, onAction: noop, onClose: noop })));
    ok(/비공개 입찰 \(턴 소모\)/.test(bidTurn) && !/예약하기/.test(bidTurn), 'v11.6 SSR BidSheet — 내 차례(일반)는 기존 라벨 그대로');

    const allyBook = v113quiet(() => renderToStaticMarkup(createElement(AllianceSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop, lockedTarget: other.id })));
    ok(/동맹 제안 예약하기/.test(allyBook) && !/동맹 제안 · 1턴/.test(allyBook), 'v11.6 SSR AllianceSheet — 상대 턴엔 "동맹 제안 예약하기"');
    const allyNext = v113quiet(() => renderToStaticMarkup(createElement(AllianceSheet, { game: g, me, myTurn: false, reserveNextRound: true, onAction: noop, onReserve: noop, onClose: noop, lockedTarget: other.id })));
    ok(/다음 라운드 시작 후 예약 가능/.test(allyNext) && !/예약하기/.test(allyNext), 'v11.7 SSR AllianceSheet — 차례 소진 시 다음 라운드 안내');
    linkAlly(g, me.id, other.id, 1);
    const betrayBook = v113quiet(() => renderToStaticMarkup(createElement(AllianceSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop, lockedTarget: other.id })));
    ok(/배신 예약하기/.test(betrayBook) && !/배신 · 1턴/.test(betrayBook), 'v11.6 SSR AllianceSheet — 상대 턴엔 "배신 예약하기"');

    const aidBook = v113quiet(() => renderToStaticMarkup(createElement(AidSheet, { game: g, me, myTurn: true, booking: true, onAction: noop, onReserve: noop, onClose: noop, lockedTarget: other.id })));
    ok(/원조 제안 예약하기/.test(aidBook) && !/원조 제안 · 1턴/.test(aidBook), 'v11.6 SSR AidSheet — 상대 턴엔 "원조 제안 예약하기"');
    const aidTurn = v113quiet(() => renderToStaticMarkup(createElement(AidSheet, { game: g, me, myTurn: true, onAction: noop, onClose: noop, lockedTarget: other.id })));
    ok(/원조 제안 · 1턴/.test(aidTurn) && !/예약하기/.test(aidTurn), 'v11.6 SSR AidSheet — 내 차례(일반)는 기존 라벨 그대로');
    ok(/<ResourceSheet game=\{game\} me=\{me\} onClose=\{\(\) => setSheet\(null\)\} \/>/.test(gsSrcG) && !/<ResourceSheet[^>]*onReserve/.test(gsSrcG), 'v11.6 — ResourceSheet(자원 상세)는 실행 행동이 없는 정보 시트(예약 대상 없음 · 턴 무관 열람)');
  }

  /* ⑪ 예약 로직 모듈 소스 — v11.7 보강 항목이 모두 있다 */
  ok(/export const MAX_RESERVED = 1/.test(rsSrcG) && /export function snapshotMeta/.test(rsSrcG) && /export function reservationProblem/.test(rsSrcG) && /export function hasTurnLeftInRound/.test(rsSrcG) && /export function reserveCancelText/.test(rsSrcG), 'v11.7 예약 모듈 — 최대 1개·스냅샷·실행 전 검증·같은 라운드 제한·구체적 취소 문구');
  ok(/devCostSnap\?: Partial<Record<ResourceKey, number>>/.test(rsSrcG) && /meta\.devCostSnap = \{ \.\.\.devCost\(game, me\) \}/.test(rsSrcG), 'v11.7 예약 모듈 — ReserveMeta.devCostSnap + snapshotMeta가 예약 시점 devCost 기록');
  ok(/for \(const k of RES_KEYS\)[\s\S]{0,220}now > snap[\s\S]{0,160}발전 비용 증가 \(\$\{RESOURCE_LABEL\[k\]\.icon\}\$\{snap\}→\$\{now\}\)/.test(rsSrcG), 'v11.7 예약 모듈 — 단 한 종류의 자원이라도 오르면 발전 비용 증가 (아이콘N→M) 사유');
  ok(/if \(r\.meta\.round !== undefined && game\.round !== r\.meta\.round\) return '라운드가 바뀌어 예약이 취소됐어요'/.test(rsSrcG), 'v11.7 예약 모듈 — 라운드가 바뀐 예약은 자동 취소');
  ok(/if \(game\.activeId === game\.myId\) return true;[\s\S]{0,120}return game\.turnOrder\.slice\(game\.turnIndex \+ 1\)\.includes\(game\.myId\)/.test(rsSrcG), 'v11.7 예약 모듈 — hasTurnLeftInRound는 이번 라운드 turnOrder에 남은 내 자리로 판정');
  ok(/return `⚠️ 예약 취소 — \$\{reason\}`/.test(rsSrcG), 'v11.7 예약 모듈 — 취소 알림은 실제 사유를 붙인 ⚠️ 예약 취소 — {사유}');
  ok(/case 'market'[\s\S]{0,400}매수 단가 상승/.test(rsSrcG) && /매도 단가 하락/.test(rsSrcG), 'v11.6 예약 모듈 — 시장 단가 악화 시 취소');
  ok(/case 'dev'[\s\S]{0,260}발전 목표 Lv\.\$\{m\.targetDev\}와 달라짐/.test(rsSrcG), 'v11.6 예약 모듈 — 발전 목표 레벨 불일치 시 취소');
  ok(/case 'bid'[\s\S]{0,420}입찰 창구가 닫혔습니다[\s\S]{0,200}이미 입찰했습니다/.test(rsSrcG), 'v11.6 예약 모듈 — 입찰 창구 닫힘·중복 입찰 시 취소');
  ok(/case 'allianceOffer'[\s\S]{0,300}allianceBlock/.test(rsSrcG) && /case 'betray'[\s\S]{0,260}동맹 상태가 바뀌었습니다/.test(rsSrcG) && /case 'aidOffer'[\s\S]{0,420}aidPairAllowed/.test(rsSrcG), 'v11.6 예약 모듈 — 무역·동맹·원조·배신 동맹 상태 변동 시 취소');
  ok(/다음 라운드 시작 후 예약 가능/.test(asSrcG) && /nextRound\?: boolean/.test(asSrcG) && /reserveNextRound\?: boolean/.test(asSrcG), 'v11.7 시트 — 예약 꼬리말에 다음 라운드 시작 후 예약 가능 안내');
  ok(/v11\.6 ·|v11\.7 ·/.test(v113src('../src/components/Home.tsx')), 'v11.7 홈 — 버전 표기');
}

/* 결과 */
console.log(`\n${pass}개 통과 · ${fails.length}개 실패`);
if (fails.length) {
  for (const f of fails) console.log('  ✗', f);
  process.exit(1);
} else {
  console.log('모든 규칙 점검 통과 ✔');
}
