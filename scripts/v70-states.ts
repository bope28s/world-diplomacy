/**
 * v7.0 화면 검증용 상태 — 브라우저 localStorage('wd.game.v7', version 9)에 넣고 이어하기로 연다.
 *  tsx scripts/v70-states.ts
 */
import fs from 'node:fs';
import { applyAction, createGame, startRound, playerOf, stepAITurn, tradeRecommendations } from '../src/engine/game';
import type { GameState } from '../src/types';

const OUT = 'scripts/states';
fs.mkdirSync(OUT, { recursive: true });

function humanGame(seed: number, countries: string[] = ['KR', 'US', 'DE', 'BR']): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: countries.slice(1) as never, seed });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? 'tradeKing';
  return g;
}

function toMyTurn(g: GameState) {
  const idx = g.turnOrder.indexOf(g.myId);
  g.turnIndex = idx;
  g.activeId = g.myId;
  return g;
}

/** 라운드 마지막 칸을 내 차례로 — 패스하면 정산·종료가 일어난다 */
function toLastTurn(g: GameState) {
  g.turnIndex = g.turnOrder.length - 1;
  g.activeId = g.turnOrder[g.turnIndex];
  if (g.activeId !== g.myId) {
    g.turnOrder[g.turnIndex] = g.myId;
    g.activeId = g.myId;
  }
  return g;
}

function clearRoundUI(g: GameState) {
  g.news = [];
  g.roundReport = null;
  g.contract.bids = {};
  g.contract.submitted = [];
  if (![3, 6, 9].includes(g.round)) g.contract.resolved = true;
  g.events = [];
  g.eventSeq = 0;
  return g;
}

function save(name: string, g: GameState) {
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(g));
  console.log(name, `R${g.round}`, 'active', g.activeId, 'phase', g.phase);
}

/* 1) R3 입찰 결과 — 라운드 종료와 함께 각국 입찰량이 순차 공개된다 */
{
  const g = startRound(humanGame(20261211), 3);
  const me = playerOf(g, g.myId);
  me.res = { money: 14, food: 8, energy: 5, tech: 5 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 9, food: 6, energy: 4, tech: 4 };
  }
  clearRoundUI(g);
  g.contract.round = 3;
  g.contract.resolved = false;
  g.contract.minBid = 3;
  g.contract.resource = 'food';
  g.contract.bids = { [me.id]: 5 };
  g.contract.submitted = [me.id];
  let q = 4;
  for (const p of g.players) {
    if (p.id === me.id) continue;
    g.contract.bids[p.id] = q;
    g.contract.submitted.push(p.id);
    q += 2;
  }
  toLastTurn(g);
  save('st70-bidresult', g);
}

/* 2) 행동 연출 — R5 내 차례, 발전·무역·시장을 바로 해 볼 수 있는 자원 */
{
  const g = startRound(humanGame(20261212), 5);
  const me = playerOf(g, g.myId);
  me.res = { money: 22, food: 10, energy: 8, tech: 8 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 8, food: 5, energy: 4, tech: 4 };
  }
  clearRoundUI(g);
  toMyTurn(g);
  save('st70-action', g);
}

/* 3) AI 템포 — R5 내가 첫 칸, 패스하면 AI 3개국이 협상 없이 이어서 움직이는 시드 */
{
  let found: GameState | null = null;
  for (let seed = 20261213; seed < 20261600 && !found; seed += 1) {
    const g = startRound(humanGame(seed), 5);
    const me = playerOf(g, g.myId);
    me.res = { money: 10, food: 8, energy: 4, tech: 4 };
    clearRoundUI(g);
    const one = [me.id, ...g.players.filter((p) => p.id !== me.id).map((p) => p.id)];
    g.turnOrder = [...one, ...one];
    g.turnIndex = 0;
    g.activeId = me.id;
    // 화면과 같은 조건(사람 행동 뒤 turnSerial +1)에서 AI 3칸을 미리 돌려 본다
    let s = applyAction(structuredClone(g), { type: 'pass' }, me.id, false).state;
    let steps = 0;
    let ok = true;
    while (steps < 3) {
      const n = stepAITurn(s);
      if (n === s || n.pendingDeal) {
        ok = false;
        break;
      }
      s = n;
      steps += 1;
    }
    if (ok && steps === 3) found = g;
  }
  if (!found) throw new Error('AI 템포용 시드를 찾지 못했습니다');
  save('st70-ai', found);
}

/* 4) 최종 결과 — 내가 1위(우승), 목표 달성 + 경제력 1위 */
{
  const g = startRound(humanGame(20261214), 10);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.goal = 'economy';
  me.dev = 4;
  me.stars = 15;
  us.goal = 'devKing';
  us.stars = 14;
  us.dev = 3;
  de.goal = 'tradeKing';
  de.stars = 12;
  br.goal = 'balance';
  br.stars = 10;
  me.res = { money: 14, food: 7, energy: 5, tech: 5 }; // 경제력 14+14+15+20 = 63
  us.res = { money: 9, food: 6, energy: 4, tech: 4 }; // 9+12+12+16 = 49
  de.res = { money: 7, food: 5, energy: 3, tech: 3 };
  br.res = { money: 6, food: 5, energy: 3, tech: 3 };
  clearRoundUI(g);
  g.contract.resolved = true;
  toLastTurn(g);
  save('st70-final-win', g);
}

/* 5) 최종 결과 — 1위 공동(같은 별·같은 경제력) */
{
  const g = startRound(humanGame(20261215), 10);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.goal = 'devKing';
  me.dev = 3;
  me.stars = 12;
  us.goal = 'contractKing';
  us.stars = 12;
  de.goal = 'tradeKing';
  de.stars = 9;
  br.goal = 'balance';
  br.stars = 7;
  // 경제력까지 같으면 공동 우승 — 둘 다 +1
  // R10 유지비(🌾3 💰3 🔬2 ⚡2)를 양쪽 다 내고도 경제력이 같아야 공동 우승
  me.res = { money: 10, food: 4, energy: 2, tech: 2 }; // 10+8+6+8 = 32
  us.res = { money: 10, food: 4, energy: 2, tech: 2 }; // 32
  de.res = { money: 3, food: 1, energy: 0, tech: 0 };
  br.res = { money: 2, food: 1, energy: 0, tech: 0 };
  clearRoundUI(g);
  g.contract.resolved = true;
  toLastTurn(g);
  save('st70-final-tie', g);
}

/* 6) 최종 결과 — 최종 별 동점, 경제력 우위로 단독 우승(내가 2위). 타이브레이크 문구 확인 */
{
  const g = startRound(humanGame(20261216), 10);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.goal = 'devKing';
  me.dev = 3;
  me.stars = 13;
  us.goal = 'contractKing';
  us.stars = 12;
  de.goal = 'tradeKing';
  de.stars = 8;
  br.goal = 'balance';
  br.stars = 6;
  me.res = { money: 8, food: 2, energy: 0, tech: 1 }; // 8+4+4 = 16
  us.res = { money: 9, food: 3, energy: 1, tech: 1 }; // 9+6+3+4 = 22
  de.res = { money: 3, food: 1, energy: 0, tech: 0 };
  br.res = { money: 2, food: 1, energy: 0, tech: 0 };
  clearRoundUI(g);
  g.contract.resolved = true;
  toLastTurn(g);
  save('st70-final-2nd', g);
}

/* 7) 동맹 연출 — AI가 그 자리에서 수락하는 시드를 찾아 둔다 */
{
  let found: { g: GameState; seed: number; target: string } | null = null;
  for (let seed = 20261300; seed < 20261600 && !found; seed += 1) {
    const g = startRound(humanGame(seed), 4);
    const me = playerOf(g, g.myId);
    me.res = { money: 16, food: 9, energy: 6, tech: 6 };
    clearRoundUI(g);
    toMyTurn(g);
    for (const target of g.players.filter((p) => p.id !== me.id)) {
      const r = applyAction(structuredClone(g), { type: 'allianceOffer', target: target.id }, me.id, false);
      if (r.ok && /동맹/.test(r.message) && !/거절/.test(r.message) && !r.state.pendingDeal) {
        found = { g, seed, target: target.id };
        break;
      }
    }
  }
  if (found) {
    console.log('  (동맹 수락 시드', found.seed, '대상', found.target, ')');
    save('st70-ally', found.g);
  } else {
    console.log('  (동맹 수락 시드 없음)');
  }
}

/* 8) 배신 연출 — 동맹 중인 나라를 배신한다 */
{
  const g = startRound(humanGame(20261317), 5);
  const me = playerOf(g, g.myId);
  const target = g.players.find((p) => p.id !== me.id)!;
  me.allyIds = [target.id];
  me.allySince = { [target.id]: 2 };
  target.allyIds = [me.id];
  target.allySince = { [me.id]: 2 };
  me.alliedEver = [target.id];
  target.alliedEver = [me.id];
  me.firstAllianceDone = true;
  target.firstAllianceDone = true;
  me.res = { money: 16, food: 9, energy: 6, tech: 6 };
  target.res = { money: 10, food: 7, energy: 5, tech: 8 };
  clearRoundUI(g);
  toMyTurn(g);
  save('st70-betray', g);
}

/* 9) 원조 연출 — AI가 수락하는 시드를 찾아 둔다 */
{
  let found: { g: GameState; seed: number; target: string } | null = null;
  const bundles = [{ food: 4 }, { money: 7 }, { energy: 3 }, { tech: 2 }, { food: 2, energy: 1 }];
  for (let seed = 20261700; seed < 20262500 && !found; seed += 1) {
    const g = startRound(humanGame(seed), 5);
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 12, energy: 9, tech: 8 };
    me.stars = 2;
    for (const p of g.players) {
      if (p.id === me.id) continue;
      p.stars = 6;
      p.res = { money: 5, food: 1, energy: 2, tech: 2 };
    }
    clearRoundUI(g);
    toMyTurn(g);
    for (const target of g.players.filter((p) => p.id !== me.id)) {
      for (const give of bundles) {
        const r = applyAction(structuredClone(g), { type: 'aidOffer', target: target.id, give }, me.id, false);
        if (r.ok && !/거절/.test(r.message) && !r.state.pendingDeal) {
          found = { g, seed, target: target.id };
          break;
        }
      }
      if (found) break;
    }
  }
  if (found) {
    console.log('  (원조 수락 시드', found.seed, '대상', found.target, ')');
    save('st70-aid', found.g);
  } else {
    console.log('  (원조 수락 시드 없음)');
  }
}

/* 10) 무역 성사 연출 — 추천 거래가 그대로 성사되는 시드를 찾아 둔다(무역선·자원 강조 확인용) */
{
  let found: { g: GameState; seed: number; target: string } | null = null;
  for (let seed = 20262100; seed < 20262600 && !found; seed += 1) {
    const g = startRound(humanGame(seed), 4);
    const me = playerOf(g, g.myId);
    me.res = { money: 20, food: 9, energy: 6, tech: 6 };
    for (const p of g.players) {
      if (p.id === me.id) continue;
      p.res = { money: 6, food: 3, energy: 2, tech: 5 };
    }
    clearRoundUI(g);
    toMyTurn(g);
    const rec = tradeRecommendations(g, me)[0];
    if (!rec) continue;
    const r = applyAction(structuredClone(g), { type: 'tradeOffer', target: rec.targetId, give: rec.give, want: rec.want }, me.id, false);
    if (r.ok && !/거절/.test(r.message) && !r.state.pendingDeal) {
      found = { g, seed, target: rec.targetId };
    }
  }
  if (found) {
    console.log('  (무역 성사 시드', found.seed, '대상', found.target, ')');
    save('st70-trade', found.g);
  } else {
    console.log('  (무역 성사 시드 없음)');
  }
}

/* 11) 최종 결과 — 내가 4위(비우승, 동메달이 아니라 4️⃣로 표시돼야 한다) */
{
  const g = startRound(humanGame(20261318), 10);
  const me = playerOf(g, g.myId);
  const [us, de, br] = g.players.filter((p) => p.id !== me.id);
  me.goal = 'devKing';
  me.dev = 2;
  me.stars = 6;
  us.goal = 'contractKing';
  us.stars = 13;
  de.goal = 'tradeKing';
  de.stars = 11;
  br.goal = 'balance';
  br.stars = 9;
  me.res = { money: 6, food: 4, energy: 2, tech: 2 };
  us.res = { money: 8, food: 5, energy: 3, tech: 3 };
  de.res = { money: 6, food: 4, energy: 2, tech: 2 };
  br.res = { money: 5, food: 4, energy: 2, tech: 2 };
  clearRoundUI(g);
  g.contract.resolved = true;
  toLastTurn(g);
  save('st70-final-4th', g);
}

/* 12) 복합 원조 UI — 담아 둔 조합이 초기화되지 않는지 확인할 수 있는 상태 */
{
  const g = startRound(humanGame(20263001), 4);
  const me = playerOf(g, g.myId);
  me.res = { money: 20, food: 12, energy: 9, tech: 8 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 4, food: 1, energy: 2, tech: 2 };
  }
  clearRoundUI(g);
  toMyTurn(g);
  save('st70-aidcomp', g);
}

/* 13) 유지비 직전 — 내 자원이 빠듯해 자원 변화 알림을 확인하기 좋은 상태 */
{
  const g = startRound(humanGame(20263002), 7);
  const me = playerOf(g, g.myId);
  me.res = { money: 3, food: 4, energy: 2, tech: 2 };
  for (const p of g.players) {
    if (p.id === me.id) continue;
    p.res = { money: 8, food: 6, energy: 4, tech: 4 };
  }
  clearRoundUI(g);
  toMyTurn(g);
  save('st70-tight', g);
}
