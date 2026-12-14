import type { Seat } from './net/room';

/**
 * 온라인 대전 재접속 표식 (v7.1).
 *  · 모바일 브라우저/PWA가 탭을 메모리에서 내리거나 앱이 다시 뜨면 sessionStorage는
 *    사라져 진행 중인 방에서 홈으로 튕긴다. 그래서 localStorage에 남긴다.
 *  · 정상 종료(방 나가기·홈으로)에서 지우고, 12시간이 지나면 만료로 본다.
 */
const KEY = 'wd.online';
const LEGACY_KEY = 'wd.online';
export const ONLINE_RESUME_MS = 12 * 60 * 60 * 1000;

export interface OnlineSession {
  code: string;
  seat: Seat;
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
    return { code: parsed.code, seat: parsed.seat as Seat, ts };
  } catch {
    return null;
  }
}

export function saveOnlineSession(code: string, seat: Seat): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, seat, ts: Date.now() } as OnlineSession));
  } catch {
    /* 저장 실패는 조용히 넘긴다 */
  }
}

let lastTouch = 0;
/** 방에 머무는 동안 만료 시계를 다시 감는다(폴링·구독이 살아 있을 때, 1분에 한 번) */
export function touchOnlineSession(code: string, seat: Seat): void {
  if (Date.now() - lastTouch < 60_000) return;
  lastTouch = Date.now();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<OnlineSession>;
    if (parsed?.code !== code || parsed.seat?.id !== seat.id) return;
    localStorage.setItem(KEY, JSON.stringify({ code, seat, ts: Date.now() } as OnlineSession));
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
