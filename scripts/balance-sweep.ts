/**
 * 밸런스 스윕 — 여러 국가 보정안을 같은 시드로 돌려 승률을 비교한다.
 * 사용: tsx scripts/balance-sweep.ts [판/조합] [sweep.json]
 * sweep.json: [{ "name": "안 이름", "overrides": { "DE": { "produce": { "tech": 2 } } } }, ...]
 * 보정 키: start / produce / devQty / devBonusPick
 */
import { readFileSync } from 'node:fs';
import { applyAction, createGame, playerOf } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { COUNTRIES, DEFAULT_POOL } from '../src/data/countries';
import type { CountryId, Strategy } from '../src/types';
import { RULES } from '../src/data/rules';

const PER = Number(process.argv[2] ?? 25);
const FILE = process.argv[3];
if (!FILE) throw new Error('sweep.json 필요');
const SETS: { name: string; overrides: Record<string, any> }[] = JSON.parse(readFileSync(FILE, 'utf8'));

const ORIG: Record<string, any> = JSON.parse(JSON.stringify(COUNTRIES));
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1) out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

function reset() {
  for (const c of DEFAULT_POOL) {
    const o = ORIG[c];
    (COUNTRIES as any)[c].start = { ...o.start };
    (COUNTRIES as any)[c].produce = { ...o.produce };
    (COUNTRIES as any)[c].devQty = o.devQty;
    (COUNTRIES as any)[c].devBonusPick = o.devBonusPick;
  }
}

function apply(overrides: Record<string, any>) {
  reset();
  for (const [cid, patch] of Object.entries(overrides)) {
    const def = (COUNTRIES as any)[cid];
    if (!def) throw new Error(`국가 없음: ${cid}`);
    if (patch.start) def.start = { ...def.start, ...patch.start };
    if (patch.produce) def.produce = { ...def.produce, ...patch.produce };
    if (patch.devQty !== undefined) def.devQty = patch.devQty;
    if (patch.devBonusPick !== undefined) def.devBonusPick = patch.devBonusPick;
  }
}

function runSet(overrides: Record<string, any>) {
  apply(overrides);
  const wins: Record<string, number> = {};
  const plays: Record<string, number> = {};
  const lv5: Record<string, number> = {};
  const stars: Record<string, number> = {};
  const styleW: Record<string, { w: number; p: number }> = {};
  let games = 0;
  let errors = 0;
  let rounds = 0;
  let seed = 1;
  for (const combo of combos4()) {
    for (let i = 0; i < PER; i += 1) {
      const offset = i % STYLES.length;
      const styles = [0, 1, 2, 3].map((k) => STYLES[(offset + k) % STYLES.length]);
      let g = createGame({ simulation: true, countries: combo, strategies: styles, seed: seed++ });
      let guard = 0;
      while (g.phase !== 'finished' && guard < 600) {
        guard += 1;
        const active = playerOf(g, g.activeId);
        const action = chooseAIAction(g, active.id) ?? { type: 'pass' as const };
        const res = applyAction(g, action, active.id, false);
        if (!res.ok) {
          errors += 1;
          break;
        }
        g = res.state;
      }
      if (g.phase !== 'finished') {
        errors += 1;
        continue;
      }
      games += 1;
      rounds += g.round;
      const set = new Set(g.winnerIds);
      for (const p of g.players) {
        plays[p.country] = (plays[p.country] ?? 0) + 1;
        stars[p.country] = (stars[p.country] ?? 0) + p.stars;
        if (p.dev >= RULES.dev.max) lv5[p.country] = (lv5[p.country] ?? 0) + 1;
        const st = (styleW[p.style] ??= { w: 0, p: 0 });
        st.p += 1;
        if (set.has(p.id)) {
          st.w += 1 / set.size;
          wins[p.country] = (wins[p.country] ?? 0) + 1 / set.size;
        }
      }
    }
  }
  return { wins, plays, lv5, stars, styleW, games, errors, rounds };
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}`;
const head = ['base', ...SETS.map((s) => s.name)];
console.log(`\n${PER}판/조합 · ${combos4().length * PER}판/안 · 열 = 보정안`);
console.log(`국가   ${head.map((h) => h.padStart(12)).join('')}`);
const results = [runSet({}), ...SETS.map((s) => runSet(s.overrides))];
for (const c of DEFAULT_POOL) {
  const cells = results.map((r, i) => {
    const base = results[0].wins[c] ?? 0;
    const val = r.wins[c] ?? 0;
    const diff = i === 0 ? '' : `${val - base >= 0 ? '+' : ''}${((val - base) / Math.max(1, r.plays[c])) * 100 | 0}`;
    return `${pct(val, r.plays[c])}${diff ? `(${diff})` : ''}`.padStart(12);
  });
  console.log(`${c}   ${cells.join('')}`);
}
console.log(`Lv5%   ${results.map((r) => (DEFAULT_POOL.reduce((s, c) => s + (r.lv5[c] ?? 0), 0) / Math.max(1, DEFAULT_POOL.reduce((s, c) => s + (r.plays[c] ?? 0), 0)) * 100).toFixed(1).padStart(12)).join('')}`);
console.log(`오류   ${results.map((r) => String(r.errors).padStart(12)).join('')}`);
console.log(`평균R  ${results.map((r) => (r.rounds / Math.max(1, r.games)).toFixed(2).padStart(12)).join('')}`);
console.log('\n전략별 (승률%)');
for (const st of STYLES) {
  console.log(`${st.padEnd(10)} ${results.map((r) => { const s = r.styleW[st]; return (s ? pct(s.w, s.p) : '-').padStart(12); }).join('')}`);
}
