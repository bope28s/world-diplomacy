import type { Seat } from './net/room';
import { sameInstance } from './net/instance';

/**
 * 온라인 대전 재접속 표식 (v7.1).
 *  · 모바일 브라우저/PWA가 탭을 메모리에서 내리거나 앱이 다시 뜨면 sessionStorage는
 *    사라져 진행 중인 방에서 홈으로 튕긴다. 그래서 localStorage에 남긴다.
 *  · 정상 종료(방 나가기·홈으로)에서 지우고, 12시간이 지나면 만료로 본다.
 *  · v8.5 — 방 고유 ID(instanceId)를 함께 남긴다. 같은 4자리 코드를 되살려 쓴 다른 판으로
 *    옛 세션이 되돌아가지 않게 하기 위해서다.
 */
const KEY = 'wd.online';
const LEGACY_KEY = 'wd.online';
export const ONLINE_RESUME_MS = 12 * 60 * 60 * 1000;

export interface OnlineSession {
  code: string;
  seat: Seat;
  /** v8.5 — 그때 있던 판의 고유 ID(구버전 표식은 빈 문자열) */
  instanceId: string;
  /** 마지막으로 방에 있었던 시각 */
  ts: number;
}

/** 저장된 재접속 표식 — 만료·깨진 값은 지우고 null */
export function loadOnlineSession(): OnlineSession | null {
  try {
    let raw = localStorage.getItem(KEY);
    // v7.0까지 sessionStorage에 두던 값이 남아 있으면 한 번 옮겨 온다
    if (!raw) {
      const legacy = sessionStorage.getItem(LEGACY_KEY);
      if (legacy) {
        raw = legacy;
        localStorage.setItem(KEY, legacy);
        sessionStorage.removeItem(LEGACY_KEY);
      }
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnlineSession>;
    if (!parsed?.code || !parsed.seat?.id) {
      clearOnlineSession();
      return null;
    }
    const ts = typeof parsed.ts === 'number' ? parsed.ts : 0;
    if (!ts || Date.now() - ts > ONLINE_RESUME_MS) {
      clearOnlineSession();
      return null;
    }
    return {
      code: parsed.code,
      seat: parsed.seat as Seat,
      instanceId: typeof parsed.instanceId === 'string' ? parsed.instanceId : '',
      ts,
    };
  } catch {
    return null;
  }
}

export function saveOnlineSession(code: string, seat: Seat, instanceId = ''): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, seat, instanceId, ts: Date.now() } as OnlineSession));
  } catch {
    /* 저장 실패는 조용히 넘긴다 */
  }
}

let lastTouch = 0;
/** 방에 머무는 동안 만료 시계를 다시 감는다(폴링·구독이 살아 있을 때, 1분에 한 번) */
export function touchOnlineSession(code: string, seat: Seat, instanceId = ''): void {
  if (Date.now() - lastTouch < 60_000) return;
  lastTouch = Date.now();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<OnlineSession>;
    if (parsed?.code !== code || parsed.seat?.id !== seat.id) return;
    // 판이 바뀌었으면(코드 재사용) 옛 표식은 건드리지 않는다 — 복귀 판정에서 걸러진다
    if (!sameInstance(typeof parsed.instanceId === 'string' ? parsed.instanceId : '', instanceId)) return;
    localStorage.setItem(KEY, JSON.stringify({ code, seat, instanceId, ts: Date.now() } as OnlineSession));
  } catch {
    /* ignore */
  }
}

export function clearOnlineSession(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * v8.5 — 저장된 세션이 지금 읽은 방의 판과 같은가.
 * 코드가 같아도 instanceId가 다르면 48시간 지난 방을 되살려 만든 **다른 판**이다.
 * 한쪽이 비어 있으면(구버전) 통과시킨다.
 */
export function sessionMatchesRoom(
  saved: Pick<OnlineSession, 'code' | 'instanceId'> | null | undefined,
  room: { code: string; instanceId?: string } | null | undefined,
): boolean {
  if (!saved || !room) return false;
  if (saved.code !== room.code) return false;
  return sameInstance(saved.instanceId, room.instanceId ?? '');
}

/* ───────────── 사건 커서 (v8.5: code + instanceId) ───────────── */

export const EV_CURSOR_PREFIX = 'wd.evcur';

/** 사건 커서 키 — 같은 코드라도 판이 다르면 다른 키가 되어 지난 판의 커서를 읽지 않는다 */
export function evCursorKey(code: string, instanceId = ''): string {
  return `${EV_CURSOR_PREFIX}.${code}.${instanceId || 'legacy'}`;
}

/** 저장할 값 — 코드·판·마지막 seq를 함께 남긴다(키가 바뀌어도 값 자체로 한 번 더 확인) */
export function evCursorValue(seq: number, code: string, instanceId = ''): string {
  return JSON.stringify({ code, instanceId, seq });
}

/** 읽은 커서 — 코드나 판이 다르거나 깨진 값이면 null(새 판으로 보고 처음부터) */
export function parseEvCursor(raw: string | null, code: string, instanceId = ''): number | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { code?: string; instanceId?: string; seq?: unknown };
    if (!v || v.code !== code) return null;
    if (!sameInstance(typeof v.instanceId === 'string' ? v.instanceId : '', instanceId)) return null;
    const seq = Number(v.seq);
    return Number.isFinite(seq) ? seq : null;
  } catch {
    return null;
  }
}
