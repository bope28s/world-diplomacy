/**
 * 규칙 자체 점검 — v4 (1턴 1행동·교차 턴·별 20)
 */
import { applyAction, createGame, playerOf, advanceTurn, startRound, settleRound, finishGame, foodGap, devCost, marketBuyPrice, marketSellPrice, isAllied, tradeBlocked, contractLeader, starRank } from '../src/engine/game';
import { RULES } from '../src/data/rules';
import type { Action, GameState, Player } from '../src/types';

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
  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed });
  const r = applyAction(g, { type: 'setGoal', goal: g.players[0].goals[0] });
  return r.state;
}
function clone(s: GameState): GameState {
  return structuredClone(s);
}
function setMe(s: GameState, fn: (p: Player) => void): GameState {
  const c = clone(s);
  const me = c.players.find((p) => p.id === c.myId)!;
  fn(me);
  return c;
}
function passAll(s: GameState): GameState {
  let g = s;
  let guard = 0;
  while (g.phase === 'play' && g.round === s.round && guard < 12) {
    guard += 1;
    const r = applyAction(g, { type: 'pass' }, g.activeId);
    if (!r.ok) break;
    g = r.state;
  }
  return g;
}

/* 1. 생성 구조 */
{
  const g = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 1 });
  eq(g.players.length, 4, '4개국');
  eq(g.turnOrder.length, 8, '라운드당 8칸(2순환)');
  eq(g.phase, 'goal', '시작은 비밀 목표 선택');
  ok(!!g.contract && !!g.event, '계약·이벤트 생성');
  ok(!('ap' in g.players[0]), 'AP 필드 없음');
}

/* 2. 목표 선택 → 플레이, 턴 순서 */
{
  const s = base(2);
  eq(s.phase, 'play', '목표 선택 후 플레이');
  eq(s.activeId, s.players[0].id, 'R1은 1번국 시작');
  const r = applyAction(s, { type: 'dev' }, s.myId);
  ok(r.ok, '발전 성공', r.message);
  eq(r.state.turnIndex, 4, '행동 후 자동 전환(AI 3국 처리 후 2차 순환)');
  eq(r.state.activeId, s.myId, '2차 순환 내 차례');
}

/* 3. 라운드 시작 국가 순환 */
{
  const g = base(3);
  const r = startRound({ ...clone(g), maxRounds: 5 }, 2);
  eq(r.turnOrder[0], r.players[1].id, 'R2는 2번국 시작');
  eq(r.turnOrder.length, 8, '2순환 유지');
}

/* 4. 발전 — 비용·별·다음 라운드 생산 */
{
  let s = base(4);
  s = setMe(s, (p) => {
    p.res = { money: 40, food: 10, energy: 10, tech: 10 };
  });
  const before = clone(s);
  const r = applyAction(s, { type: 'dev' }, s.myId);
  ok(r.ok, '발전 성공', r.message);
  const me = playerOf(r.state, s.myId);
  eq(me.dev, 2, '발전 Lv.2');
  eq(me.stars, 2, '발전 ⭐+2');
  const cost = devCost(before, before.players[0]);
  eq(me.res.money, 40 - cost.money, '발전 자금 비용');
  eq(me.pendingBonus.tech, 1, '다음 라운드 기술 +1 예약');
  eq(me.prodBonus.tech, 0, '이번 라운드엔 미적용');
}

/* 5. 계약 입찰 — 첫 입찰 턴 소모·잠금·수정 무료 */
{
  let s = base(5);
  const res = s.contract.resource;
  s = setMe(s, (p) => {
    p.res[res] = 12;
  });
  const r1 = applyAction(s, { type: 'contractBid', qty: s.contract.minBid }, s.myId);
  ok(r1.ok, '첫 입찰 성공', r1.message);
  const me1 = playerOf(r1.state, s.myId);
  eq(me1.locked[res], s.contract.minBid, '입찰 자원 잠금');
  eq(r1.state.turnIndex, 4, '첫 입찰은 턴 소모');
}

/* 6. 계약 정산 — 낙찰 1개국·탈락 환불·동률 낮은 별 우선 */
{
  const g = base(6);
  const s = clone(g);
  s.maxRounds = 1;
  s.contract.resource = 'food';
  s.contract.minBid = 4;
  s.contract.reward = 3;
  s.contract.bids = { [s.players[0].id]: 4, [s.players[1].id]: 4 };
  s.players[0].locked.food = 4;
  s.players[1].locked.food = 4;
  s.players[0].res.food = 20;
  s.players[1].res.food = 20;
  s.players[0].stars = 6;
  s.players[1].stars = 1;
  const r = settleRound(s);
  eq(r.players[1].starBreak.contract, 3, '동률 시 별 낮은 나라 낙찰');
  eq(r.players[0].starBreak.contract, 0, '탈락국 계약 별 없음');
  eq(r.players[0].res.food, 20 + 4 - 3, '탈락국 자원 환불 후 유지비');
  eq(r.players[1].locked.food, 0, '잠금 해제');
  eq(r.roundReport?.contractWinnerId, s.players[1].id, '정산 보고에 낙찰국');
}

/* 7. 유지비 — 식량 3, 부족 시 ⭐−1 */
{
  const g = base(7);
  const s = clone(g);
  s.maxRounds = 1;
  for (const p of s.players) p.res.food = 5;
  s.players[0].res.food = 2;
  const r = settleRound(s);
  eq(r.players[0].starBreak.upkeep, -1, '식량 부족 ⭐−1');
  eq(r.players[1].starBreak.upkeep, 0, '식량 충족 별 변화 없음');
  eq(r.players[1].res.food, 2, '식량 3 소비');
  eq(r.roundReport?.upkeep[s.players[1].id], true, '정산 보고 유지비');
}

/* 8. 무역 제안은 턴을 쓰지 않는다 */
{
  let s = base(8);
  s = setMe(s, (p) => {
    p.res = { money: 10, food: 5, energy: 5, tech: 5 };
  });
  const r = applyAction(s, { type: 'tradeOffer', target: s.players[1].id, give: { money: 1 }, want: { tech: 5 } }, s.myId);
  ok(r.ok, '무역 제안 성공', r.message);
  eq(r.state.activeId, s.myId, '거절/역제안이면 내 턴 유지');
  eq(r.state.players[0].offersThisTurn, 1, '제안 횟수 기록');
}

/* 9. 무역 성사 — 최초 제안국 턴 소모 */
{
  let s = base(9);
  s = setMe(s, (p) => {
    p.res = { money: 10, food: 5, energy: 5, tech: 10 };
  });
  const partner = s.players[1];
  partner.res.food = 10;
  const r = applyAction(s, { type: 'tradeOffer', target: partner.id, give: { tech: 3 }, want: { food: 1 } }, s.myId);
  ok(r.ok, '무역 제안', r.message);
  const me = playerOf(r.state, s.myId);
  ok(me.stats.trades >= 1, '무역 성사', String(me.stats.trades));
  eq(r.state.turnIndex, 4, '체결 시 제안국 턴 소모');
}

/* 10. 시장 — 고정가·정수 */
{
  let s = base(10);
  s = setMe(s, (p) => {
    p.res = { money: 30, food: 1, energy: 1, tech: 1 };
  });
  const price = marketBuyPrice(s, s.players[0], 'food');
  const r = applyAction(s, { type: 'market', resource: 'food', side: 'buy', qty: 1 }, s.myId);
  ok(r.ok, '시장 매수', r.message);
  const me = playerOf(r.state, s.myId);
  eq(me.res.food, 2, '식량 1 매수');
  eq(me.res.money, 30 - price, '정수 가격 합계');
  ok(Number.isInteger(price), '가격 정수');
  const r2 = applyAction({ ...r.state, activeId: s.myId }, { type: 'market', resource: 'food', side: 'buy', qty: 1 }, s.myId);
  ok(!r2.ok, '라운드당 시장 매수 1개 제한', r2.message);
  const sell = marketSellPrice(s, s.players[0], 'tech');
  ok(Number.isInteger(sell), '매도가 정수');
}

/* 11. 동맹 — 3라운드·첫 무역 턴 무료 */
{
  let s = base(11);
  s = setMe(s, (p) => {
    p.res = { money: 10, food: 5, energy: 5, tech: 5 };
  });
  const r = applyAction(s, { type: 'allianceOffer', target: s.players[1].id }, s.myId);
  ok(r.ok, '동맹 제안', r.message);
  const me = playerOf(r.state, s.myId);
  if (me.allyId) {
    eq(me.allyUntil, r.state.round + RULES.alliance.rounds - 1, '동맹 3라운드');
    ok(isAllied(r.state, me.id, me.allyId), '동맹 상태');
    const s2 = clone(r.state);
    s2.activeId = s.myId;
    s2.players[0].res = { money: 10, food: 5, energy: 5, tech: 5 };
    const p2 = playerOf(s2, s2.players[1].id);
    p2.res.food = 10;
    const tr = applyAction(s2, { type: 'tradeOffer', target: p2.id, give: { tech: 2 }, want: { food: 1 } }, s.myId);
    ok(tr.ok, '동맹 무역', tr.message);
    if (playerOf(tr.state, s.myId).stats.trades > 0) {
      eq(tr.state.activeId, s.myId, '동맹 첫 무역은 턴 소모 없음');
    }
  }
}

/* 12. 제재 — 시장가 상승·직접 거래 차단·최대 2회 */
{
  let s = base(12);
  s = setMe(s, (p) => {
    p.res = { money: 20, food: 5, energy: 5, tech: 5 };
  });
  const before = marketBuyPrice(s, s.players[2], 'food');
  const r = applyAction(s, { type: 'sanction', target: s.players[2].id }, s.myId);
  ok(r.ok, '제재 성공', r.message);
  const after = marketBuyPrice(r.state, r.state.players[2], 'food');
  ok(after > before, '대상국 시장 매수 가격 상승');
  ok(tradeBlocked(r.state, s.myId, s.players[2].id), '제재국↔대상국 직접 거래 차단');
  eq(playerOf(r.state, s.myId).sanctionUsed, 1, '제재 사용 1회');
  const s2 = clone(r.state);
  s2.activeId = s.myId;
  const r2 = applyAction(s2, { type: 'sanction', target: s.players[1].id }, s.myId);
  const s3 = clone(r2.state);
  s3.activeId = s.myId;
  const r3 = applyAction(s3, { type: 'sanction', target: s3.players[3].id }, s.myId);
  ok(!r3.ok, '게임당 2회 제한', r3.message);
}

/* 13. 배신 — 적대·다음 라운드 무료 보복 */
{
  let s = base(13);
  s = setMe(s, (p) => {
    p.res = { money: 10, food: 5, energy: 5, tech: 5 };
  });
  const r = applyAction(s, { type: 'allianceOffer', target: s.players[1].id }, s.myId);
  const allied = clone(r.state);
  allied.activeId = s.myId;
  const roundBefore = allied.round;
  const b = applyAction(allied, { type: 'betray', target: s.players[1].id }, s.myId);
  ok(b.ok, '배신 성공', b.message);
  const target = playerOf(b.state, s.players[1].id);
  eq(target.retaliationRound, roundBefore + 1, '다음 라운드 무료 보복');
  eq(target.retaliationTarget, s.myId, '보복 대상');
}

/* 14. 비밀 목표 — 종료 시 +3 */
{
  const g = base(14);
  const s = clone(g);
  s.players[0].goal = 'contractKing';
  s.players[0].stats.contracts = 3;
  const r = finishGame(s, 'rounds');
  eq(r.goalResults?.[s.players[0].id], true, '목표 달성');
  const me = playerOf(r, s.players[0].id);
  eq(me.starBreak.goal, 3, '목표 ⭐+3');
  ok(r.winnerIds.length >= 1, '우승자 산출');
}

/* 15. 조기 종료 — 20별 */
{
  const g = base(15);
  const s = clone(g);
  s.players[0].stars = 18;
  s.contract.bids = { [s.players[0].id]: s.contract.minBid };
  s.players[0].locked[s.contract.resource] = s.contract.minBid;
  s.players[0].res[s.contract.resource] = 10;
  const r = settleRound(s);
  eq(r.phase, 'finished', '20별 조기 종료');
  eq(r.endedReason, 'stars', '종료 사유 별');
  ok(playerOf(r, s.players[0].id).stars >= 20, '20별 이상');
}

/* 16. 10라운드 종료 */
{
  const g = base(16);
  let s = createGame({ myCountry: 'KR', aiCountries: ['US', 'CN', 'BR'], seed: 32 });
  s = { ...s, phase: 'play' };
  let guard = 0;
  while (s.phase === 'play' && guard < 120) {
    guard += 1;
    s = advanceTurn(s);
  }
  eq(s.phase, 'finished', '10라운드 종료');
  eq(s.endedReason, 'rounds', '종료 사유 라운드');
  eq(s.round, 10, '10라운드');
  void g;
}

/* 17. 턴 대금(debt)으로 다음 차례 건너뛰기 */
{
  const g = base(17);
  const s = clone(g);
  s.activeId = s.turnOrder[1];
  s.turnIndex = 1;
  const p = playerOf(s, s.turnOrder[2]);
  p.turnDebt = 1;
  const n = advanceTurn(s);
  eq(n.activeId, s.turnOrder[3], '무역 대금 차례 건너뜀');
  eq(playerOf(n, p.id).turnDebt, 0, 'debt 소진');
}

/* 18. 온라인 직렬 번호 */
{
  const g = base(18);
  const r = applyAction(g, { type: 'pass' }, g.myId);
  eq(r.state.turnSerial, g.turnSerial + 1, '상태 변경 직렬 +1');
}

/* 19. 순위·계약 선두 */
{
  const g = base(19);
  const s = clone(g);
  s.players[0].stars = 5;
  s.players[1].stars = 9;
  eq(starRank(s)[0].id, s.players[1].id, '별 순위');
  s.contract.bids = { [s.players[0].id]: s.contract.minBid, [s.players[1].id]: s.contract.minBid + 2 };
  eq(contractLeader(s)?.id, s.players[1].id, '계약 선두');
}

/* 20. 음수 자원 없음 (기본 진행) */
{
  const g = base(20);
  let s = g;
  for (let i = 0; i < 20 && s.phase === 'play'; i += 1) {
    const r = applyAction(s, { type: 'pass' }, s.activeId);
    if (!r.ok) break;
    s = r.state;
    for (const p of s.players) {
      for (const k of ['money', 'food', 'energy', 'tech'] as const) {
        ok(p.res[k] >= 0, `자원 음수 없음 ${p.country} ${k}`, String(p.res[k]));
      }
    }
  }
}

/* 21. 식량 부족 표시값 */
{
  const s = base(21);
  const me = s.players[0];
  me.res.food = 10;
  eq(foodGap(s, me), 0, '식량 충분 gap 0');
  me.res.food = 1;
  eq(foodGap(s, me), 2, '식량 gap 2');
}

console.log(`\n규칙 점검: ${pass}개 통과 · ${fails.length}개 실패`);
if (fails.length) {
  console.log(fails.map((f) => ` ✗ ${f}`).join('\n'));
  process.exitCode = 1;
}
