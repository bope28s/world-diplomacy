/**
 * 방 고유 ID(`instanceId`) — v8.5.
 *
 * 4자리 코드는 1만 개뿐이라, v8.4부터 48시간 넘게 갱신이 없는 방을 되살려 **같은 코드를 다시 쓴다**.
 * 그런데 옛 기기의 localStorage 세션 표식(`wd.online`)과 사건 커서(`wd.evcur.*`)는 코드만 보고 이어 붙였기 때문에,
 * 되살아난 **다른 판**에 옛 세션이 복귀하거나 지난 판의 사건이 다시 뜰 수 있었다.
 * 그래서 방을 만들거나 되살릴 때마다 새 `instanceId`를 발급하고, 세션·커서는 `(code, instanceId)`를 함께 본다.
 *
 * supabase를 모르는 순수 모듈이라 규칙 점검(check.ts)에서 그대로 시험한다.
 */

/** 새 판 식별자 — crypto.randomUUID가 없으면(구형 웹뷰) 시각+난수로 만든다 */
export function newInstanceId(now = Date.now(), rand = Math.random): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return fallbackInstanceId(now, rand);
}

/** randomUUID를 못 쓰는 환경의 대체 형식 `r<시각36>-<난수36>` (시험 대상) */
export function fallbackInstanceId(now = Date.now(), rand = Math.random): string {
  return `r${now.toString(36)}-${Math.floor(rand() * 0x100000000).toString(36)}`;
}

/**
 * 저장된 세션·커서가 지금 방의 판과 같은가.
 *  · 한쪽이라도 비어 있으면(구버전 방·구버전 표식) '모른다'로 보고 통과시킨다 — 진행 중인 판을 끊지 않기 위해서.
 *  · 둘 다 있으면 정확히 같아야 한다.
 */
export function sameInstance(saved?: string | null, current?: string | null): boolean {
  if (!saved || !current) return true;
  return saved === current;
}
