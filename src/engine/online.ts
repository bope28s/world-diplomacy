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

/** 더 최신 턴(turnSerial)의 상태를 쓰되, 사건 기록과 목표 선택은 합친다 */
export function mergeOnlineState(local: GameState, remote: GameState): GameState {
  const base = (remote.turnSerial ?? 0) > (local.turnSerial ?? 0) ? remote : local;
  return {
    ...base,
    events: mergeEvents(local.events ?? [], remote.events ?? []),
    eventSeq: Math.max(local.eventSeq ?? 0, remote.eventSeq ?? 0),
    players: base.players.map((p) => ({
      ...p,
      // 두 기기가 동시에 목표를 고를 때 서로 덮어쓰지 않게
      goal: p.goal ?? remote.players.find((x) => x.id === p.id)?.goal ?? null,
    })),
  };
}
