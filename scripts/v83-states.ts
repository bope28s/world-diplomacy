/**
 * v8.3 지도 건물 크기 검증용 상태 생성.
 *  · tmp-v83-north.json — 독일·미국·한국·중국 전부 Lv.5(지도 상단 경계 최악)
 */
import fs from 'node:fs';
import { createGame, startRound } from '../src/engine/game';
import type { CountryId, GameState } from '../src/types';

function build(myCountry: CountryId, others: CountryId[], round: number, devs: Record<string, number>): GameState {
  const g = createGame({ myCountry, aiCountries: others, seed: 20261215 });
  g.phase = 'play';
  for (const p of g.players) p.goal = p.goals[0] ?? null;
  const s = startRound(g, round);
  for (const p of s.players) {
    p.res = { money: 26, food: 14, energy: 12, tech: 10 };
    p.dev = devs[p.country] ?? 1;
    p.stars = Math.min(20, 3 + (devs[p.country] ?? 1));
  }
  s.activeId = s.myId;
  s.turnIndex = s.turnOrder.indexOf(s.myId);
  s.events = [];
  s.event = null;
  s.pendingDeal = null;
  return s;
}

/* 1) 북쪽 밀집 — 미국·한국·중국·독일 모두 Lv.5(최상단 독일 포함, 위쪽 잘림 최악) */
{
  const devs = { US: 5, KR: 5, CN: 5, DE: 5 };
  const s = build('DE', ['US', 'KR', 'CN'], 8, devs);
  fs.writeFileSync('scripts/tmp-v83-north.json', JSON.stringify(s));
  console.log('tmp-v83-north.json |', s.players.map((p) => `${p.country}:Lv${p.dev}`).join(' '));
}

/* 2) 남쪽 밀집 — 브라질·사우디·남아공·호주 모두 Lv.5 */
{
  const devs = { BR: 5, SA: 5, ZA: 5, AU: 5 };
  const s = build('BR', ['SA', 'ZA', 'AU'], 8, devs);
  fs.writeFileSync('scripts/tmp-v83-south.json', JSON.stringify(s));
  console.log('tmp-v83-south.json |', s.players.map((p) => `${p.country}:Lv${p.dev}`).join(' '));
}
