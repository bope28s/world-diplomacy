/**
 * v9.3 검증용 — 10라운드 마지막 턴 직전 상태.
 *
 * AI 4개국으로 10라운드를 진행하되 **마지막 한 행동 전에 멈춘다**. 그 좌석을 사람(myId)으로 바꿔
 * 브라우저에서 [패스]를 누르면 엔진이 라운드 정산·최종 집계를 실제로 수행한다.
 * (결과 화면의 순위·별·역사가 모두 진짜 그 판의 값이 된다)
 *
 * 사용: npx tsx scripts/make-v93-final.ts [seed]
 */
import { writeFileSync } from 'node:fs';
import { createGame, stepAITurn } from '../src/engine/game';

const seed = Number(process.argv[2] ?? 9316);
let g = createGame({
  simulation: true,
  countries: ['KR', 'US', 'CN', 'BR'],
  strategies: ['economy', 'grow', 'rival', 'diplomacy'],
  seed,
});

let guard = 0;
while (g.phase === 'play' && guard < 600) {
  const lastTurn = g.round === g.maxRounds && g.turnIndex >= g.turnOrder.length - 1;
  if (lastTurn) break;
  g = stepAITurn(g);
  guard += 1;
}

if (g.phase !== 'play') {
  console.error('마지막 턴 전에 끝났습니다 — seed를 바꿔 주세요', seed, g.phase);
  process.exit(1);
}

const me = g.players.find((p) => p.id === g.activeId)!;
me.isAI = false;
me.name = '나';
g.myId = me.id;
// 검증에서 여러 시트를 열 수 있게 자원을 넉넉히 (규칙 계산에는 영향 없음 — 마지막 패스만 한다)
me.res = { money: 40, food: 30, energy: 20, tech: 20 };

writeFileSync('scripts/tmp-v93-final.json', JSON.stringify(g));
console.log(`seed ${seed} · ${g.phase} R${g.round} turn ${g.turnIndex + 1}/${g.turnOrder.length} · myId ${me.id} (${me.country})`);
console.log(`별: ${g.players.map((p) => `${p.country} ${p.stars}`).join(' · ')}`);
