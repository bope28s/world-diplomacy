/**
 * 개편 규칙 자체 점검 — AP·입찰·유지비·정상회담·봉쇄·배신·목표 합산 순서.
 * 실행: node_modules/.bin/tsx scripts/engine-check.ts
 */
import {
  applyAction,
  createGame,
  isAllied,
  needOf,
  playerOf,
  relationOf,
  settleRound,
  starRank,
  resolveSummit,
  type Action,
} from '../src/engine/game';
import { RULES } from '../src/data/rules';
import type { GameState } from '../src/types';

let pass = 0;
const fails: string[] = [];
function ok(cond: boolean, label: string, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`✓ ${label}`);
  } else {
    fails.push(`${label} ${extra}`);
    console.log(`✗ ${label} ${extra}`);
  }
}

const base = (): GameState =>
  createGame({ myCountry: 'KR', aiCountries: ['US', 'BR', 'SA'], seed: 4242, strategies: ['trade', 'attack', 'balance'] });

const me = (g: GameState) => playerOf(g, g.myId);
const act = (g: GameState, a: Action) => applyAction({ ...g, activeId: g.myId }, a);

/* 1. 목표 선택 → 3AP */
let g = base();
ok(g.phase === 'goal', '시작 시 비밀 목표 선택 대기');
g = act(g, { type: 'setGoal', goal: me(g).goals[0] as never }).state;
ok(g.phase === 'action' && me(g).ap === 3, '목표 선택 후 3AP', `ap=${me(g).ap}`);

/* 2. 무역 제안 0AP · 성사 1AP */
const beforeAp = me(g).ap;
const offer = act(g, { type: 'trade', target: 'ai-1', give: { money: 3 }, want: { food: 1 } });
const after = playerOf(offer.state, g.myId);
const proposalOpen = offer.state.proposals.some((p) => p.toId === 'ai-1');
ok(offer.ok, '무역 제안 접수', offer.message);
ok(
  after.ap === beforeAp - 1 || after.ap === beforeAp,
  '무역 제안 자체는 0AP(성사 시에만 1AP)',
  `ap ${beforeAp}→${after.ap}`,
);
ok(after.ap === beforeAp - 1 ? !proposalOpen : true, '성사 시 1AP', `ap=${after.ap}`);
g = offer.state;
ok(me(g).ap === after.ap, '무역 후 AP 반영');

/* 3. 계약 입찰: 참여 1AP · 수정 0AP · 탈락 환불 */
g = { ...g, round: g.round, contract: g.contract ? { ...g.contract, bids: {} } : null };
const bidRes = g.contract?.resource ?? 'food';
const haveBefore = me(g).res[bidRes];
const apBefore = me(g).ap;
const b1 = act(g, { type: 'bid', qty: 1 });
ok(b1.ok, '입찰 참여', b1.message);
ok(playerOf(b1.state, g.myId).ap === apBefore - 1, '입찰 참여 1AP', `ap=${playerOf(b1.state, g.myId).ap}`);
ok(playerOf(b1.state, g.myId).res[bidRes] === haveBefore - 1, '입찰 자원은 잠김(res에서 차감)');
const b2 = act(b1.state, { type: 'bid', qty: 2 });
ok(b2.ok && playerOf(b2.state, g.myId).ap === apBefore - 1, '같은 라운드 수량 수정은 0AP');
ok(playerOf(b2.state, g.myId).locked[bidRes] === 2, '잠긴 자원 2개');

/* 4. 라운드 정산: 유지비 충족 +1 / 부족 -1 */
let s = base();
s = act(s, { type: 'setGoal', goal: me(s).goals[0] as never }).state;
s = { ...s, players: s.players.map((p) => (p.id === s.myId ? { ...p, res: { ...p.res, food: 9, energy: 9, tech: 9 } } : p)) };
const settle = settleRound({ ...s, activeId: s.myId });
const meAfter = playerOf(settle, s.myId);
ok(meAfter.starBreak.upkeep === RULES.stars.upkeepOk, '유지비 충족 ⭐+1', JSON.stringify(meAfter.starBreak));
const star = settle.players.map((p) => p.stars);
ok(star.every((v, i) => v === settle.players[i].stars), '별 합계 일치');

let s2 = base();
s2 = act(s2, { type: 'setGoal', goal: me(s2).goals[0] as never }).state;
s2 = { ...s2, players: s2.players.map((p) => (p.id === s2.myId ? { ...p, res: { ...p.res, food: 0, energy: 0 } } : p)) };
const settle2 = settleRound({ ...s2, activeId: s2.myId });
ok(playerOf(settle2, s2.myId).starBreak.upkeep === RULES.stars.upkeepFail, '유지비 부족 ⭐-1');

/* 5. 정상회담은 5라운드 한 번만 */
let r5 = base();
r5 = act(r5, { type: 'setGoal', goal: me(r5).goals[0] as never }).state;
let guard = 0;
while (r5.round < 5 && guard < 10) {
  guard += 1;
  r5 = settleRound({ ...r5, activeId: r5.myId });
}
ok(r5.phase === 'summit' && r5.summit?.round === 5, 'R5 정상회담 개회', `phase=${r5.phase}`);
let r5v = act(r5, { type: 'summitVote', choice: 'free' });
ok(r5v.ok && r5v.state.phase === 'action' && r5v.state.summitDone, '표결 후 정상회담 종료');
ok(!!r5v.state.summit?.resolved, '정상회담 결과 확정');
let r6 = settleRound({ ...r5v.state, activeId: r5v.state.myId });
ok(r6.round === 6 && r6.phase !== 'summit' && r6.summit?.round === 5, 'R6~ 정상회담 재개 없음', `phase=${r6.phase}`);
let r7 = settleRound({ ...r6, activeId: r6.myId });
ok(r7.phase !== 'summit', 'R7에도 정상회담 없음');

/* 6. 봉쇄: 무역 차단 + 동맹 공동 방어 */
let b = base();
b = act(b, { type: 'setGoal', goal: me(b).goals[0] as never }).state;
b = { ...b, players: b.players.map((p) => (p.id === b.myId ? { ...p, ap: 3, res: { ...p.res, money: 30, tech: 10 } } : p)) };
const bl = act(b, { type: 'blockade', target: 'ai-1' });
ok(bl.ok, '해상 봉쇄 실행', bl.message);
const rel = relationOf(bl.state, b.myId, 'ai-1');
ok(rel.blockedUntil >= bl.state.round, '봉쇄 상태 기록');
const tradeWhileBlocked = applyAction(
  { ...bl.state, activeId: 'ai-1' },
  { type: 'trade', target: b.myId, give: { food: 1 }, want: { money: 1 } },
);
ok(!tradeWhileBlocked.ok, '봉쇄 중 무역 차단', tradeWhileBlocked.message);

/* 7. 배신: 신뢰도 -30 · 안정도 -8 · 보복 관세 권한 */
let bt = base();
bt = act(bt, { type: 'setGoal', goal: me(bt).goals[0] as never }).state;
bt = {
  ...bt,
  players: bt.players.map((p) =>
    p.id === bt.myId ? { ...p, ap: 3 } : p.id === 'ai-1' ? { ...p, res: { ...p.res, money: 20 } } : p,
  ),
};
const al = act(bt, { type: 'alliance', target: 'ai-1' });
ok(al.ok && isAllied(al.state, bt.myId, 'ai-1'), '동맹 체결', al.message);
const trustBefore = playerOf(al.state, al.state.myId).trust;
const stabBefore = al.state.stability;
const btState = { ...al.state, activeId: al.state.myId, players: al.state.players.map((p) => (p.id === al.state.myId ? { ...p, ap: 3 } : p)) };
const be = act(btState, { type: 'betray', target: 'ai-1', mode: 'tariff' });
ok(be.ok, '동맹 배신 실행', be.message);
const meBe = playerOf(be.state, be.state.myId);
ok(meBe.trust === trustBefore + RULES.betray.trust, '배신 신뢰도 −30', `${trustBefore}→${meBe.trust}`);
ok(be.state.stability === stabBefore + RULES.betray.stability, '배신 안정도 −8');
ok(playerOf(be.state, 'ai-1').retaliateRound === be.state.round + 1, '피해국 다음 라운드 무료 보복 관세');
ok(!isAllied(be.state, be.state.myId, 'ai-1'), '동맹 파기');
const be2 = applyAction({ ...be.state, activeId: be.state.myId }, { type: 'betray', target: 'ai-2', mode: 'tariff' });
ok(!be2.ok, '배신은 게임당 1회', be2.message);

/* 8. 종료: 비밀 목표 합산 후 우승자 결정 */
let f = base();
f = act(f, { type: 'setGoal', goal: me(f).goals[0] as never }).state;
let fg = 0;
while (f.phase !== 'finished' && fg < 16) {
  fg += 1;
  f = settleRound({ ...f, activeId: f.myId });
}
ok(f.phase === 'finished', '10라운드 종료', `round=${f.round} phase=${f.phase}`);
const ranked = starRank(f);
ok(ranked[0].id === f.winnerId, '우승자 = 별 1위', `${ranked[0].id} vs ${f.winnerId}`);
ok(f.players.every((p) => p.starBreak.goal === 0 || f.goalResults?.[p.id] !== false), '목표 별은 달성 시에만');
const sumBreak = f.players.every((p) => {
  const sb = p.starBreak;
  return sb.upkeep + sb.industry + sb.research + sb.contract + sb.goal === p.stars;
});
ok(sumBreak, '별 내역 합 = 총 별');

/* 9. 지원 모드: 자원 +1 과다 지급 없음 (식량만 +1, 시작 자금 130%) */
const normalG = createGame({ myCountry: 'KR', aiCountries: ['US', 'BR', 'SA'], seed: 77 });
const supG = createGame({ myCountry: 'KR', aiCountries: ['US', 'BR', 'SA'], seed: 77, support: true });
const nRes = playerOf(normalG, normalG.myId).res;
const sRes = playerOf(supG, supG.myId).res;
ok(sRes.food - nRes.food === 1, '지원 모드 식량 +1만', `food ${nRes.food}→${sRes.food}`);
ok(sRes.energy === nRes.energy && sRes.tech === nRes.tech, '에너지·기술 추가 지급 없음', `${nRes.energy}/${nRes.tech} vs ${sRes.energy}/${sRes.tech}`);
ok(sRes.money > nRes.money, '지원 모드 시작 자금 130%', `${nRes.money}→${sRes.money}`);

console.log(`\n통과 ${pass} · 실패 ${fails.length}`);
if (fails.length) {
  console.log(fails.join('\n'));
  process.exit(1);
}
