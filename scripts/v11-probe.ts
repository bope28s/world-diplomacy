/**
 * v11.0 기능 검증용 프로브 — 두 수 앞 판단이 실제로 선택을 바꾸는지, 외교 기억이 쌓이고 쓰이는지,
 * 정세 연동 가중치가 판의 흐름에 반응하는지 실제 엔진으로 세어 본다.
 *
 *   npx tsx scripts/v11-probe.ts            # 350판 표본
 *   GAMES=700 npx tsx scripts/v11-probe.ts
 */
import { COUNTRIES, DEFAULT_POOL } from '../src/data/countries';
import { EVENT_POOL } from '../src/data/events';
import { chooseAIAction, LOOKAHEAD_TOP, lookaheadStats, estTradeAccept } from '../src/engine/ai';
import { applyAction, createGame, flowWindow, eventWeights, playerOf, starRank } from '../src/engine/game';
import type { CountryId, GameState, Strategy } from '../src/types';

const GAMES = Number(process.env.GAMES ?? 350);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy'];
const combos: CountryId[][] = [];
for (let a = 0; a < DEFAULT_POOL.length; a += 1)
  for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
    for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
      for (let d = c + 1; d < DEFAULT_POOL.length; d += 1) combos.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);

const memCreated: Record<string, number> = {};
const memUsed: Record<string, number> = {};
const eventWins: Record<string, number> = {};
const weightMax: Record<string, number> = {};
let decisions = 0;
let games = 0;
let trades = 0;

function tail(g: GameState) {
  // 기억 기록은 상태에서 직접 센다
  for (const p of g.players) for (const m of p.memory ?? []) memCreated[m.kind] = (memCreated[m.kind] ?? 0) + 1;
}


for (let i = 0; i < GAMES; i += 1) {
  const combo = combos[i % combos.length];
  const styles = [0, 1, 2, 3].map((k) => STYLES[(i + k) % STYLES.length]);
  let g = createGame({ simulation: true, countries: combo, strategies: styles, seed: 50000 + i });
  let guard = 0;
  const seenEvents = new Set<string>();
  while (g.phase !== 'finished' && guard < 700) {
    guard += 1;
    decisions += 1;
    const action = chooseAIAction(g, g.activeId) ?? ({ type: 'pass' as const });
    const r = applyAction(g, action, g.activeId, false);
    if (!r.ok) {
      const fb = applyAction(g, { type: 'pass' }, g.activeId, false);
      if (!fb.ok) break;
      g = fb.state;
      continue;
    }
    g = r.state;
    if (g.event && g.event.id && !seenEvents.has(`${g.round}-${g.event.id}`)) {
      seenEvents.add(`${g.round}-${g.event.id}`);
      eventWins[g.event.id] = (eventWins[g.event.id] ?? 0) + 1;
    }
    if (g.memoryUse) memUsed[g.memoryUse.kind] = (memUsed[g.memoryUse.kind] ?? 0) + 1;
  }
  if (g.phase !== 'finished') continue;
  games += 1;
  trades += flowWindow(g).trades;
  tail(g);
  // 가중치 표본
  const w = eventWeights(g);
  for (const e of EVENT_POOL) weightMax[e.id] = Math.max(weightMax[e.id] ?? 0, w[e.id]);
}

console.log(`\n=== v11.0 프로브 · ${games}판 ===`);
console.log(`AI 판단 ${decisions}회 · 실질 교역 ${(trades / Math.max(1, games)).toFixed(1)}/판`);
const la = lookaheadStats;
console.log(
  `두 수 앞 후보 ${LOOKAHEAD_TOP}개 · 후속 가치 60% — 선택을 바꾼 비율 ${((la.changed / Math.max(1, la.decisions)) * 100).toFixed(1)}% (${la.changed}/${la.decisions})`,
);
console.log('  바뀐 선택의 행동 종류', JSON.stringify(la.byAction));
console.log('\n[외교 기억 — 기록 건수(전체 판 누적) / 판당]');
for (const k of ['tradeCrisis', 'aidCrisis', 'steadyTrade', 'betrayal']) {
  console.log(`${k.padEnd(13)}${String(memCreated[k] ?? 0).padStart(6)}  (${((memCreated[k] ?? 0) / Math.max(1, games)).toFixed(2)}/판)`);
}
console.log('\n[기억 보정이 실제 판정에 쓰인 횟수 / 판당]');
for (const k of ['tradeCrisis', 'aidCrisis', 'betrayal']) {
  console.log(`${k.padEnd(13)}${String(memUsed[k] ?? 0).padStart(6)}  (${((memUsed[k] ?? 0) / Math.max(1, games)).toFixed(2)}/판)`);
}
console.log('\n[세계 이벤트 분포]');
const totalEvents = Object.values(eventWins).reduce((a, b) => a + b, 0);
for (const e of EVENT_POOL) {
  console.log(`${e.id.padEnd(13)}${(((eventWins[e.id] ?? 0) / Math.max(1, totalEvents)) * 100).toFixed(1)}%  최대가중치 ${weightMax[e.id]?.toFixed(1) ?? '10.0'}`);
}
void COUNTRIES;
void starRank;
void estTradeAccept;
