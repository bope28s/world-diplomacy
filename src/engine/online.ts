import type { GameEvent, GameState } from '../types';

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
    })),
  };
}
