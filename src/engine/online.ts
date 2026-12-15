import type { GameEvent, GameState, Player } from '../types';
import { country } from '../data/countries';
import { pickAIMission, aiAidVerdict, aiAllianceVerdict, aiTradeVerdict } from './ai';
import { applyAction, runAITurns } from './game';
import { mulberry32 } from './rng';

/**
 * 온라인 상태 병합 (v7.0 — 6-C 순차 연출).
 *
 * 서버(Supabase)에는 행동한 기기가 확정한 상태가 그대로 올라간다. 다른 기기는
 *  · AI를 다시 계산하지 않고(한 기기만 계산),
 *  · 서버가 확정한 사건 기록(`GameEvent[]`)을 seq 순서대로 재생한다.
 * 두 기기가 거의 동시에 쓸 때 사건이 유실되지 않도록 id 기준으로 합치고 seq로 정렬한다.
 */
export function mergeEvents(a: GameEvent[] = [], b: GameEvent[] = []): GameEvent[] {
  const map = new Map<string, GameEvent>();
  for (const e of [...a, ...b]) {
    const prev = map.get(e.id);
    if (!prev || e.seq >= prev.seq) map.set(e.id, e);
  }
  return [...map.values()].sort((x, y) => x.seq - y.seq).slice(-140);
}

const PHASE_RANK: Record<GameState['phase'], number> = { goal: 0, play: 1, finished: 2 };

/**
 * 더 진행된 상태를 쓴다 — turnSerial이 같으면 서버가 확정한 상태를 채택한다.
 * (목표 선택 동시 저장 경쟁에서 두 기기가 goal 화면에 갇히던 문제 + v8.2 AI 제안 전달)
 */
export function mergeOnlineState(local: GameState, remote: GameState): GameState {
  const remoteSerial = remote.turnSerial ?? 0;
  const localSerial = local.turnSerial ?? 0;
  const phaseAhead = PHASE_RANK[remote.phase] > PHASE_RANK[local.phase];
  // v8.2 — 턴 번호가 같으면 서버(확정) 상태를 쓴다. AI의 동맹·원조 제안은 턴 번호를 올리지 않고
  //        pendingDeal만 세우는데, 예전에는 같은 번호라 로컬 상태를 골라 다른 기기에 협상 창이 뜨지 않았다.
  const base = remoteSerial >= localSerial || phaseAhead ? remote : local;
  return {
    ...base,
    events: mergeEvents(local.events ?? [], remote.events ?? []),
    eventSeq: Math.max(local.eventSeq ?? 0, remote.eventSeq ?? 0),
    players: base.players.map((p) => ({
      ...p,
      // 두 기기가 동시에 목표를 고를 때 서로 덮어쓰지 않게 — 서버 쪽에 없으면 로컬 선택도 살린다
      goal:
        p.goal ??
        remote.players.find((x) => x.id === p.id)?.goal ??
        local.players.find((x) => x.id === p.id)?.goal ??
        null,
      // v8.4 — AI 대행은 '지금 서버에 적힌 값'만 인정한다. 되돌린 뒤 낡은 로컬 값(true)이
      //        되살아나면 복귀한 본인이 다시 AI에게 자리를 빼앗긴다.
      aiStandIn: (remote.players.find((x) => x.id === p.id)?.aiStandIn ?? false) ? true : undefined,
    })),
  };
}

/* ───────────── v8.4 방장 AI 대행 ───────────── */

/** 대행 중인 좌석인가 — 원래 사람이었는데 지금 AI가 맡고 있는 좌석 */
export function isStandIn(p: Player | undefined | null): boolean {
  return !!p && p.isAI === true && p.aiStandIn === true;
}

/** 방장이 대행을 켜고 끌 수 있는 좌석 — 사람 좌석과 이미 대행 중인 좌석(진짜 AI는 제외) */
export function standInCandidates(state: GameState, myId: string): Player[] {
  return state.players.filter((p) => p.id !== myId && (!p.isAI || isStandIn(p)));
}

/**
 * v8.4 — 사람 좌석의 AI 대행을 켜고 끈다(순수 함수).
 *  · 켜기: isAI·aiStandIn을 함께 세우고, 비밀임무가 비어 있으면 AI가 골라 준다.
 *          걸려 있던 협상(pendingDeal)은 그 자리에서 AI가 판정하고, 이어서 자기 턴을 진행한다.
 *          (그대로 두면 응답자를 기다리며 판이 멈춘다.)
 *  · 끄기: isAI·aiStandIn만 내린다. 대행 중 쌓인 자원·발전·턴은 그대로 본인이 이어받는다.
 * 진짜 AI 좌석은 대상이 아니므로 상태를 바꾸지 않고 그대로 돌려준다.
 */
export function setStandIn(state: GameState, playerId: string, on: boolean): GameState {
  const target = state.players.find((p) => p.id === playerId);
  if (!target) return state;
  if (on && target.isAI && !target.aiStandIn) return state;
  if (on && target.aiStandIn) return state;
  if (!on && !target.aiStandIn) return state;

  const s: GameState = structuredClone(state);
  const p = s.players.find((x) => x.id === playerId) as Player;

  if (!on) {
    p.isAI = false;
    p.aiStandIn = false;
    noteStandIn(s, p, false);
    return s;
  }

  p.isAI = true;
  p.aiStandIn = true;
  if (!p.goal) p.goal = pickAIMission(p, mulberry32((s.seed ?? 0) + (s.turnSerial ?? 0) + 11));
  noteStandIn(s, p, true);

  const answered = answerPendingDealFor(s, p.id);
  if (answered.phase === 'play' && !answered.pendingDeal) return runAITurns(answered);
  return answered;
}

/** 대행 시작·복귀를 속보에 한 줄 남긴다 — 다른 참가자도 자리 주인을 알 수 있게 */
function noteStandIn(state: GameState, p: Player, on: boolean) {
  const d = country(p.country);
  state.news = [
    ...state.news,
    {
      id: `n-${state.round}-${state.turnSerial}-${state.news.length}-standin-${on ? 'on' : 'off'}`,
      round: state.round,
      icon: '🤖',
      text: `${d.flag}${d.short} ${p.name} — ${on ? 'AI 대행 시작' : '직접 조작 복귀'}`,
      tone: 'plain' as const,
      priority: 1,
    },
  ].slice(-60);
}

/** 대행을 켤 때 걸려 있던 협상을 AI 성향으로 판정한다(수락·거절) — 판이 협상에서 멈추지 않게 */
function answerPendingDealFor(state: GameState, id: string): GameState {
  const d = state.pendingDeal;
  if (!d || d.toId !== id) return state;
  const me = state.players.find((x) => x.id === id);
  const from = state.players.find((x) => x.id === d.fromId);
  if (!me || !from) return state;
  let accept = false;
  if (d.kind === 'trade') {
    accept = aiTradeVerdict(state, me, from, d.give ?? {}, d.want ?? {}).verdict === 'accept';
  } else if (d.kind === 'alliance') {
    accept = aiAllianceVerdict(state, me, from).ok;
  } else {
    accept = aiAidVerdict(state, me, from, d.aidKind ?? 'offer', d.give ?? {}, d.want ?? {}).ok;
  }
  const step = applyAction(state, { type: accept ? 'dealAccept' : 'dealReject' }, id, false);
  return step.ok ? step.state : state;
}
