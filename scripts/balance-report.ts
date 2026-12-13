/**
 * 밸런스 진단 — 국가별 승률과 별 구성·경제력·유지비·목표·계약 지표를 본다.
 * 사용:
 *   node_modules/.bin/tsx scripts/balance-report.ts [판/조합] [overrides.json]
 * overrides.json 예: { "KR": { "start": { "money": 20 }, "produce": { "tech": 3 } } }
 */
import { readFileSync } from 'node:fs';
import { applyAction, createGame, playerOf, economyWorth } from '../src/engine/game';
import { chooseAIAction } from '../src/engine/ai';
import { COUNTRIES, DEFAULT_POOL } from '../src/data/countries';
import { RULES } from '../src/data/rules';
import type { CountryId, Strategy } from '../src/types';

const PER = Number(process.argv[2] ?? 50);
const OV = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : {};
for (const [cid, patch] of Object.entries(OV as Record<string, any>)) {
  const def = (COUNTRIES as any)[cid];
  if (!def) throw new Error(`국가 없음: ${cid}`);
  for (const key of ['start', 'produce'] as const) {
    if (patch[key]) def[key] = { ...def[key], ...patch[key] };
  }
  if (patch.devQty !== undefined) def.devQty = patch.devQty;
  if (patch.sellBonus !== undefined) def.sellBonus = patch.sellBonus;
  if (patch.buyDiscount !== undefined) def.buyDiscount = patch.buyDiscount;
  if (patch.devMoneyDiscount !== undefined) def.devMoneyDiscount = patch.devMoneyDiscount;
}
const STYLES: Strategy[] = ['economy', 'grow', 'rival', 'diplomacy', 'balance'];

function combos4(): CountryId[][] {
  const out: CountryId[][] = [];
  for (let a = 0; a < DEFAULT_POOL.length; a += 1)
    for (let b = a + 1; b < DEFAULT_POOL.length; b += 1)
      for (let c = b + 1; c < DEFAULT_POOL.length; c += 1)
        for (let d = c + 1; d < DEFAULT_POOL.length; d += 1) out.push([DEFAULT_POOL[a], DEFAULT_POOL[b], DEFAULT_POOL[c], DEFAULT_POOL[d]]);
  return out;
}

interface CStat {
  plays: number;
  wins: number;
  stars: number;
  dev: number;
  break_: { dev: number; trade: number; contract: number; upkeep: number; goal: number; economy: number };
  contracts: number;
  bids: number;
  econFinal: number;
  upkeepFail: number;
  goalDone: number;
  dev5: number;
  res: { money: number; food: number; energy: number; tech: number };
  roundsWon: number;
}
function blank(): CStat {
  return {
    plays: 0,
    wins: 0,
    stars: 0,
    dev: 0,
    break_: { dev: 0, trade: 0, contract: 0, upkeep: 0, goal: 0, economy: 0 },
    contracts: 0,
    bids: 0,
    econFinal: 0,
    upkeepFail: 0,
    goalDone: 0,
    dev5: 0,
    res: { money: 0, food: 0, energy: 0, tech: 0 },
    roundsWon: 0,
  };
}

const stats = new Map<string, CStat>();
for (const c of DEFAULT_POOL) stats.set(c, blank());
const styleStats: Record<string, { wins: number; plays: number; stars: number }> = {};
const errors: string[] = [];
let games = 0;
let rounds = 0;
let early = 0;
let tiebreaks = 0;
let econBonuses = 0;

const t0 = Date.now();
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
        errors.push(`${action.type}: ${res.message}`);
        break;
      }
      g = res.state;
    }
    if (g.phase !== 'finished') {
      errors.push(`미종료 R${g.round} ${g.phase} seed`);
      continue;
    }
    games += 1;
    rounds += g.round;
    if (g.round < g.maxRounds) early += 1;
    if (g.tiebreak?.reason === 'economy') tiebreaks += 1;
    const winners = new Set(g.winnerIds);
    const share = 1 / Math.max(1, winners.size);
    if (winners.size) {
      const w = g.players.find((p) => winners.has(p.id))!;
      stats.get(w.country)!.roundsWon += 1;
    }
    for (const p of g.players) {
      const s = stats.get(p.country)!;
      s.plays += 1;
      s.stars += p.stars;
      s.dev += p.dev;
      if (p.dev >= RULES.dev.max) s.dev5 += 1;
      s.break_.dev += p.starBreak.dev;
      s.break_.trade += p.starBreak.trade;
      s.break_.contract += p.starBreak.contract;
      s.break_.upkeep += p.starBreak.upkeep;
      s.break_.goal += p.starBreak.goal;
      s.break_.economy += p.starBreak.economy;
      if (p.starBreak.economy > 0) econBonuses += 1;
      s.contracts += p.stats.contracts;
      s.bids += p.stats.bids;
      s.econFinal += economyWorth(p.res);
      if (p.starBreak.upkeep < 0) s.upkeepFail += 1;
      if (g.goalResults?.[p.id]) s.goalDone += 1;
      for (const k of ['money', 'food', 'energy', 'tech'] as const) s.res[k] += p.res[k];
      const st = (styleStats[p.style] ??= { wins: 0, plays: 0, stars: 0 });
      st.plays += 1;
      st.stars += p.stars;
      if (winners.has(p.id)) {
        s.wins += share;
        st.wins += share;
      }
    }
  }
}

const pct = (n: number, d: number) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
const avg = (n: number, d: number) => (n / Math.max(1, d)).toFixed(2);
console.log(`\n=== ${games}판 · ${((Date.now() - t0) / 1000).toFixed(1)}s · 오류 ${errors.length} · 평균 ${avg(rounds, games)}R · 조기 ${pct(early, games)} · 타이브레이크 ${tiebreaks} · 경제보너스 ${avg(econBonuses, games)}/판`);
console.log('\n국가   승률    별   발전  [발전 교역 계약 식량 목표 경제]  계약 입찰 경제말 자원말(💰/🌾/⚡/🔬)  유지실패 목표달성 Lv5');
for (const c of DEFAULT_POOL) {
  const s = stats.get(c)!;
  console.log(
    `${c} ${pct(s.wins, s.plays).padStart(6)} ${avg(s.stars, s.plays).padStart(6)} ${avg(s.dev, s.plays).padStart(5)}  [${[
      'dev',
      'trade',
      'contract',
      'upkeep',
      'goal',
      'economy',
    ]
      .map((k) => avg((s.break_ as any)[k], s.plays).padStart(5))
      .join(' ')}]  ${avg(s.contracts, s.plays)} ${avg(s.bids, s.plays)} ${avg(s.econFinal, s.plays).padStart(6)} ${[
      'money',
      'food',
      'energy',
      'tech',
    ]
      .map((k) => avg((s.res as any)[k], s.plays))
      .join('/')}  ${pct(s.upkeepFail, s.plays)} ${pct(s.goalDone, s.plays)} ${pct(s.dev5, s.plays)}`,
  );
}
console.log('\n전략별');
for (const st of STYLES) {
  const s = styleStats[st];
  if (!s) continue;
  console.log(`${st.padEnd(10)} ${pct(s.wins, s.plays).padStart(6)} 별 ${avg(s.stars, s.plays)}`);
}
if (errors.length) console.log('\n오류', [...new Set(errors)].slice(0, 5), errors.length);
