import type { RoomData } from './room';

/**
 * v8.4 — 오래된 방 판정(순수 함수).
 *
 * 4자리 방 코드는 1만 개뿐이다. 방을 지우지 않고 쌓기만 하면 언젠가 새 방을 만들 자리가 모자란다.
 * 그래서 ① 방을 갱신할 때마다 `updated_at`을 새로 쓰고(활동 시각),
 *      ② 48시간 넘게 아무도 갱신하지 않은 방만 새 방으로 되살린다(재사용).
 * 진행 중인 최근 방은 이 기준에 걸리지 않으므로 절대 건드리지 않는다.
 *
 * (supabase 클라이언트를 끌어오지 않는 파일 — 규칙 점검에서 그대로 시험한다.)
 */
export const ROOM_STALE_MS = 48 * 60 * 60 * 1000;

export interface RoomStampSource {
  state?: RoomData | null;
  updated_at?: string | null;
  created_at?: string | null;
}

/** 마지막 활동 시각 — DB updated_at(없으면 created_at)과 state.createdAt 중 가장 최근 */
export function roomLastActiveAt(row: RoomStampSource): number {
  const stamps = [Date.parse(row.updated_at ?? ''), Date.parse(row.created_at ?? ''), row.state?.createdAt ?? 0]
    .map((n) => (Number.isFinite(n) ? n : 0))
    .filter((n) => n > 0);
  return stamps.length ? Math.max(...stamps) : 0;
}

/** 48시간 넘게 갱신이 없는 방인가 — 시각을 알 수 없으면 손대지 않는다(false) */
export function isStaleRoom(row: RoomStampSource, now = Date.now()): boolean {
  const last = roomLastActiveAt(row);
  if (!last) return false;
  return now - last >= ROOM_STALE_MS;
}
