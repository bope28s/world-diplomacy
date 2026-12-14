/** 목표 후보 조건의 달성률 분포를 재기 — v6.4 비밀 목표 수치 조정용 (REPS=20, 70조합) */
import { BALANCE } from '../src/data/rules';
import { applyAction, createGame, playerOf } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, GameState, Player, Strategy } from '../src/types';

const REPS = Number(process.env.REPS ?? 20);
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];
BALANCE.upkeep = 'progressive';
BALANCE.secondAlliancePerRound = true;

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1) out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

function run(seed: number, countries: CountryId[], styles: Strategy[]): GameState {
  let g = createGame({ simulation: true, countries, strategies: styles, seed });
  let guard = 0;
  while (g.phase !== 'finished' && guard < 700) {
    guard += 1;
    const active = playerOf(g, g.activeId);
    const a = chooseAIAction(g, active.id) ?? ({ type: 'pass' as const });
    const r = applyAction(g, a, active.id, false);
    if (!r.ok) {
      const fb = applyAction(g, { type: 'pass' }, active.id, false);
      if (!fb.ok) break;
      g = fb.state;
      continue;
    }
    g = r.state;
  }
  return g;
}

const players: Player[] = [];
let seed = 1;
const t0 = Date.now();
for (const combo of combos4()) {
  for (let i = 0; i < REPS; i += 1) {
    const off = i % STYLES.length;
    const styles = [0, 1, 2, 3].map((k) => STYLES[(off + k) % STYLES.length]);
    const g = run(seed++, combo, styles);
    if (g.phase !== 'finished') continue;
    players.push(...g.players);
  }
}
const N = players.length;
const share = (n: number) => `${((n / N) * 100).toFixed(1)}%`;
console.log(`${N}명 표본 · ${((Date.now() - t0) / 1000).toFixed(0)}s`);

const dist = (fn: (p: Player) => number) => {
  const m = new Map<number, number>();
  for (const p of players) m.set(fn(p), (m.get(fn(p)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([v, c]) => `${v}:${((c / N) * 100).toFixed(1)}%`).join(' ');
};
console.log('무역 횟수 분포', dist((p) => p.stats.trades));
console.log('교역 상대 수', dist((p) => p.tradePartners.length));
console.log('최종 자금', dist((p) => Math.min(p.res.money, 30)));
console.log('발전 Lv', dist((p) => p.dev));
console.log('특화 보유', dist((p) => Math.min(p.res[countrySpec(p)], 12)));
console.log('계약 수주', dist((p) => p.stats.contracts));
console.log('동맹 경험 국가수', dist((p) => p.alliedEver.length));
console.log('최종 동맹 수', dist((p) => p.allyIds.length));
console.log('원조 제공', dist((p) => p.aidGiven));
console.log('최소 자원', dist((p) => Math.min(p.res.money, p.res.food, p.res.energy, p.res.tech, 8)));

console.log('\n[후보 조건 달성률]');
const conds: [string, (p: Player) => boolean][] = [
  ['자금 ≥ 12', (p) => p.res.money >= 12],
  ['자금 ≥ 14', (p) => p.res.money >= 14],
  ['자금 ≥ 16', (p) => p.res.money >= 16],
  ['자금 ≥ 18', (p) => p.res.money >= 18],
  ['자금 ≥ 20', (p) => p.res.money >= 20],
  ['Lv5 + 특화 6', (p) => p.dev >= 5 && p.res[countrySpec(p)] >= 6],
  ['Lv5 + 특화 8', (p) => p.dev >= 5 && p.res[countrySpec(p)] >= 8],
  ['Lv5 + 특화 10', (p) => p.dev >= 5 && p.res[countrySpec(p)] >= 10],
  ['무역 6 + 모든 상대(3)', (p) => p.stats.trades >= 6 && p.tradePartners.length >= 3],
  ['무역 8 + 모든 상대(3)', (p) => p.stats.trades >= 8 && p.tradePartners.length >= 3],
  ['무역 10 + 모든 상대(3)', (p) => p.stats.trades >= 10 && p.tradePartners.length >= 3],
  ['무역 12 + 모든 상대(3)', (p) => p.stats.trades >= 12 && p.tradePartners.length >= 3],
  ['계약 2회', (p) => p.stats.contracts >= 2],
  ['계약 1회 + Lv4', (p) => p.stats.contracts >= 1 && p.dev >= 4],
  ['동맹 경험 3개국', (p) => p.alliedEver.length >= 3],
  ['동맹 경험 2개국', (p) => p.alliedEver.length >= 2],
  ['동맹 2개 동시 유지(최종)', (p) => p.allyIds.length >= 2],
  ['배신 없이 최종 동맹 2', (p) => p.betrayCount === 0 && p.allyIds.length >= 2],
  ['원조 제공 2회', (p) => p.aidGiven >= 2],
  ['원조 제공 1회', (p) => p.aidGiven >= 1],
  ['Lv4 + 전 자원 5', (p) => p.dev >= 4 && p.res.money >= 5 && p.res.food >= 5 && p.res.energy >= 5 && p.res.tech >= 5],
  ['Lv3 + 전 자원 4', (p) => p.dev >= 3 && p.res.money >= 4 && p.res.food >= 4 && p.res.energy >= 4 && p.res.tech >= 4],
  ['Lv4 + 전 자원 4', (p) => p.dev >= 4 && p.res.money >= 4 && p.res.food >= 4 && p.res.energy >= 4 && p.res.tech >= 4],
  ['Lv3 + 전 자원 5', (p) => p.dev >= 3 && p.res.money >= 5 && p.res.food >= 5 && p.res.energy >= 5 && p.res.tech >= 5],
  ['Lv5 단독', (p) => p.dev >= 5],
  ['Lv4 + 특화 6', (p) => p.dev >= 4 && p.res[countrySpec(p)] >= 6],
  ['Lv4 + 특화 8', (p) => p.dev >= 4 && p.res[countrySpec(p)] >= 8],
  ['자금 ≥ 8', (p) => p.res.money >= 8],
  ['자금 ≥ 9', (p) => p.res.money >= 9],
  ['자금 ≥ 10', (p) => p.res.money >= 10],
  ['경제력 ≥ 60', (p) => p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4 >= 60],
  ['경제력 ≥ 90', (p) => p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4 >= 90],
  ['경제력 ≥ 120', (p) => p.res.money + p.res.food * 2 + p.res.energy * 3 + p.res.tech * 4 >= 120],
  ['동맹 3회 이상', (p) => p.stats.alliances >= 3],
  ['동맹 4회 이상', (p) => p.stats.alliances >= 4],
  ['동맹 3개국 or 배신+동맹2', (p) => p.alliedEver.length >= 3 || (p.alliedEver.length >= 2 && p.betrayCount >= 1)],
  ['동맹2 + 배신1', (p) => p.alliedEver.length >= 2 && p.betrayCount >= 1],
  ['최종동맹2 + 두 동맹과 각 4회 교역', (p) => p.allyIds.length >= 2 && p.allyIds.every((id) => p.tradePartners.includes(id)) && p.stats.trades >= 10],
  ['원조2 or 동맹3', (p) => p.aidGiven >= 2 || p.alliedEver.length >= 3],
  ['Lv3 + 전자원4 + 균형', (p) => p.dev >= 3 && Math.min(p.res.money, p.res.food, p.res.energy, p.res.tech) >= 4],
  ['전자원5 (레벨무관)', (p) => Math.min(p.res.money, p.res.food, p.res.energy, p.res.tech) >= 5],
  ['전자원6 (레벨무관)', (p) => Math.min(p.res.money, p.res.food, p.res.energy, p.res.tech) >= 6],
  ['무역 16 + 모든 상대', (p) => p.stats.trades >= 16 && p.tradePartners.length >= 3],
  ['무역 18 + 모든 상대', (p) => p.stats.trades >= 18 && p.tradePartners.length >= 3],
  ['무역 20 + 모든 상대', (p) => p.stats.trades >= 20 && p.tradePartners.length >= 3],
  ['동맹2 + 원조1', (p) => p.alliedEver.length >= 2 && (p.aidGiven >= 1 || p.aidTaken >= 1)],
  ['동맹2 + 원조2', (p) => p.alliedEver.length >= 2 && p.aidGiven >= 2],
  ['동맹3 + 원조1', (p) => p.alliedEver.length >= 3 && p.aidGiven >= 1],
  ['동맹2 + 동시유지', (p) => p.alliedEver.length >= 2 && p.allyIds.length >= 2],
  ['자금 11', (p) => p.res.money >= 11],
  ['자금 12', (p) => p.res.money >= 12],
];
for (const [label, fn] of conds) console.log(`${label.padEnd(24)} ${share(players.filter(fn).length)}`);

function countrySpec(p: Player): keyof Player['res'] {
  const map: Record<string, keyof Player['res']> = {
    KR: 'tech',
    US: 'money',
    CN: 'money',
    DE: 'tech',
    BR: 'food',
    SA: 'energy',
    ZA: 'food',
    AU: 'energy',
  };
  return map[p.country];
}
