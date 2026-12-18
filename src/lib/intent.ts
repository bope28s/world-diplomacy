import type { GameState, Player, ResourceKey } from '../types';
import { country } from '../data/countries';
import { RESOURCE_LABEL, RULES } from '../data/rules';
import { bidOpen, devCost, playerOf } from '../engine/game';

/**
 * v11.0 — AI 수 읽기 힌트.
 *
 * AI가 다음 차례에 **발전**이나 **특별 계약 입찰** 같은 큰 행동을 노리고 자원을 모으는 상태를
 * 엔진 값만으로 읽어 1줄로 알려 준다. 추측(승률·의도 창작)은 하지 않고,
 * '지금 가진 자원'과 '필요한 자원'의 차이만 말한다. 과도한 텍스트를 피하려고
 *  · 한 줄만,  · 가장 임박한 AI 하나만,  · 판정이 확실할 때(부족 2개 이내 또는 입찰 요건 충족)만 돌려준다.
 */
export interface IntentHint {
  /** 대상 AI */
  playerId: string;
  /** 지도·참모 줄에 그대로 쓰는 한 줄 */
  text: string;
  kind: 'dev' | 'bid';
}

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

/** 이 나라가 지금 발전 비용에서 모자란 자원(총 개수) */
function devShort(p: Player, cost: { money: number; energy: number; tech: number }): { key: ResourceKey; n: number }[] {
  const out: { key: ResourceKey; n: number }[] = [];
  if (p.res.money < cost.money) out.push({ key: 'money', n: cost.money - p.res.money });
  if (p.res.energy < cost.energy) out.push({ key: 'energy', n: cost.energy - p.res.energy });
  if (p.res.tech < cost.tech) out.push({ key: 'tech', n: cost.tech - p.res.tech });
  return out;
}

export function intentHint(state: GameState, me: Player): IntentHint | null {
  if (state.phase !== 'play') return null;
  const ais = state.players.filter((p) => p.isAI && p.id !== me.id);
  if (!ais.length) return null;

  // ① 특별 계약 입찰 — 요건을 이미 채운 AI가 있으면 지금 가장 임박한 큰 행동이다
  if (bidOpen(state) && !state.contract.submitted.includes(me.id)) {
    const c = state.contract;
    const ready = ais
      .filter((p) => !c.submitted.includes(p.id) && p.res[c.resource] >= c.minBid)
      .sort((a, b) => b.res[c.resource] - a.res[c.resource] || a.id.localeCompare(b.id))[0];
    if (ready) {
      return {
        playerId: ready.id,
        kind: 'bid',
        text: `${country(ready.country).short}, ${RESOURCE_LABEL[c.resource].icon}${ready.res[c.resource]} 보유 — 계약 입찰 요건 충족`,
      };
    }
  }

  // ② 발전 준비 — 부족이 1~2개로 좁혀진 AI. 선두에 가까운 나라를 먼저 보여 준다
  // v11.1 — 모든 준비 중 AI를 다 띄우지 않는다. 플레이어가 그 부족 자원을 줄 수 있거나(무역·원조로 활용),
  //         나와 별 차 2 이내로 순위 경쟁 중인 상대일 때만 전략적으로 의미가 있다.
  const rows = ais
    .filter((p) => p.dev < RULES.dev.max)
    .map((p) => {
      const short = devShort(p, devCost(state, p));
      const total = short.reduce((s, x) => s + x.n, 0);
      return { p, short, total };
    })
    .filter((r) => r.total > 0 && r.total <= 2)
    .filter((r) => r.short.some((x) => me.res[x.key] > 0) || Math.abs(r.p.stars - me.stars) <= 2)
    .sort((a, b) => a.total - b.total || b.p.stars - a.p.stars || a.p.id.localeCompare(b.p.id));
  const top = rows[0];
  if (top) {
    const which = top.short
      .map((x) => `${RESOURCE_LABEL[x.key].icon}${x.n}`)
      .join(' ');
    return {
      playerId: top.p.id,
      kind: 'dev',
      // 360px 한 줄 — 나라 이름·부족 자원·목표 레벨만
      text: `${country(top.p.country).short}, ${which}만 더 모으면 Lv.${top.p.dev + 1} 발전`,
    };
  }
  return null;
}

/** 힌트 대상이 '지금 이 순간 큰 행동을 할 수 있는' 상태인지 — 화면 강조용 */
export function hintIsImmediate(state: GameState, hint: IntentHint): boolean {
  const p = playerOf(state, hint.playerId);
  if (!p) return false;
  if (hint.kind === 'bid') return bidOpen(state) && !state.contract.submitted.includes(p.id);
  const short = devShort(p, devCost(state, p));
  return short.length === 0 && p.dev < RULES.dev.max;
}

void ORDER;
