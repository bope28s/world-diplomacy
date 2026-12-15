/**
 * v8.2 UI 검증용 상태 생성.
 *  · tmp-v82-ally.json    — R6, 나 ↔ 독일 동맹, 중국은 R6까지 재동맹 금지(→ R7부터 가능), 브라질은 동맹 자리 꽉 참
 *  · tmp-v82-allyfull.json— R6, 나 ↔ 독일·중국 동맹(내 자리 꽉 참), 브라질은 빈자리
 *  · tmp-v82-bid.json     — R3 입찰 공개, 내 차례 아님(입찰 버튼 '내 차례에 입찰 가능')
 */
import fs from 'node:fs';
import { createGame, relationOf, startRound } from '../src/engine/game';
import type { GameState } from '../src/types';

function build(round: number): GameState {
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 20261215 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const started = startRound(g, round);
  for (const p of started.players) p.res = { money: 26, food: 14, energy: 12, tech: 10 };
  started.activeId = started.myId;
  started.turnIndex = started.turnOrder.indexOf(started.myId);
  started.events = [];
  started.event = null;
  started.pendingDeal = null;
  return started;
}

const link = (a: GameState['players'][number], b: GameState['players'][number], round: number) => {
  a.allyIds = [...a.allyIds, b.id];
  b.allyIds = [...b.allyIds, a.id];
  a.allySince = { ...a.allySince, [b.id]: round };
  b.allySince = { ...b.allySince, [a.id]: round };
  a.alliedEver = [...a.alliedEver, b.id];
  b.alliedEver = [...b.alliedEver, a.id];
};

/* 1) 재동맹 금지 · 상대 자리 없음 */
{
  const s = build(6);
  const me = s.players.find((p) => p.id === s.myId)!;
  const de = s.players.find((p) => p.country === 'DE')!;
  const cn = s.players.find((p) => p.country === 'CN')!;
  const br = s.players.find((p) => p.country === 'BR')!;
  link(me, de, 2);
  const rel = relationOf(s, me.id, cn.id);
  rel.score = -3;
  rel.noAllyUntil = 6; // R7부터 재동맹
  br.allyIds = [de.id, cn.id]; // 브라질 자리 꽉 참(표시용)
  fs.writeFileSync('scripts/tmp-v82-ally.json', JSON.stringify(s));
  console.log('tmp-v82-ally.json | round', s.round, '| 내 동맹', me.allyIds.length, '| 중국 noAllyUntil', rel.noAllyUntil);
}

/* 2) 내 자리 꽉 참 */
{
  const s = build(6);
  const me = s.players.find((p) => p.id === s.myId)!;
  const de = s.players.find((p) => p.country === 'DE')!;
  const cn = s.players.find((p) => p.country === 'CN')!;
  link(me, de, 2);
  link(me, cn, 3);
  fs.writeFileSync('scripts/tmp-v82-allyfull.json', JSON.stringify(s));
  console.log('tmp-v82-allyfull.json | round', s.round, '| 내 동맹', me.allyIds.length);
}

/* 3b) 비밀임무 선택 화면 — 난이도 라벨 없이 '평화 유지국' 카드 */
{
  const g = createGame({ myCountry: 'KR', aiCountries: ['DE', 'CN', 'BR'], seed: 20261215 });
  g.phase = 'goal';
  g.events = [];
  g.event = null;
  g.pendingDeal = null;
  for (const p of g.players) if (p.id !== g.myId) p.goal = p.goals[0] ?? null;
  fs.writeFileSync('scripts/tmp-v82-goal.json', JSON.stringify(g));
  console.log('tmp-v82-goal.json | phase', g.phase, '| 내 임무', g.players.find((p) => p.id === g.myId)?.goal);
}

/* 3) 입찰 공개 · 내 차례 아님 */
{
  const s = build(3);
  const other = s.players.find((p) => p.id !== s.myId)!;
  s.activeId = other.id;
  s.turnIndex = s.turnOrder.indexOf(other.id);
  fs.writeFileSync('scripts/tmp-v82-bid.json', JSON.stringify(s));
  const open = s.contract.round === s.round && !s.contract.resolved;
  console.log('tmp-v82-bid.json | round', s.round, '| 입찰 열림', open, '| 내 차례', s.activeId === s.myId);
}
