import type { GameEvent, GameEventKind } from '../types';

/**
 * v7.0 배너 템포 — 연출이 다음 행동을 가리지 않도록 짧게 끊는다.
 * v11.5 — 성사·결과 알림은 읽고 파악할 수 있게 2.5초(2500ms)로 늘렸다(비차단 — 다음 입력은 즉시 동작).
 *  · 무역 성사 2.5초 · 원조 성사 2.5초 · 타국 동맹 2.5초
 */
export const BANNER_MS: Record<string, number> = {
  tradeDone: 2500,
  aidDone: 2500,
  allianceOther: 2500,
};

/** v11.5 — 성사·결과 알림 공통 표시 시간(2.5초) */
export const RESULT_NOTE_MS = 2500;

/** 선두 변경 짧은 알림 */
export const LEADER_FLASH_MS = 800;
/** 내 자원 변화(경제 가치 5 이상) 짧은 알림 */
export const RES_FLASH_MS = 1000;
/** 대기열이 밀렸을 때 묶음 배너 — v11.5 결과 알림과 같은 2.5초 */
export const MERGED_FLASH_MS = 2500;

/** 자동으로 사라지는 배너 종류 — 나머지는 확인 팝업 */
export const BANNER_KINDS: GameEventKind[] = ['tradeDone', 'allianceOther', 'aidDone'];

export function isBanner(ev: GameEvent | null | undefined): boolean {
  return !!ev && BANNER_KINDS.includes(ev.kind);
}

/** 사건 하나의 배너 표시 시간 — v11.5부터 결과 알림은 2.5초 */
export function bannerMs(ev: GameEvent): number {
  return BANNER_MS[ev.kind] ?? RESULT_NOTE_MS;
}

/**
 * 새 사건만 골라 낸다 — 발생 순서(seq) 보장·중복 방지.
 * 커서는 '지금까지 처리한 마지막 seq'다. 새로고침·재접속에서도 이 커서를 쓰면
 * 이미 본 사건은 다시 뜨지 않고, 아직 못 본 사건은 이어서 뜬다.
 */
export function collectEvents(
  events: GameEvent[],
  cursor: number,
  myId: string,
): { fresh: GameEvent[]; nextCursor: number } {
  const all = events ?? [];
  const fresh = all
    .filter((e) => e.seq > cursor && (e.audience === 'all' || e.audience === myId))
    .sort((a, b) => a.seq - b.seq);
  const max = all.reduce((m, e) => Math.max(m, e.seq), 0);
  return { fresh, nextCursor: Math.max(cursor, max) };
}

/**
 * 연출이 밀렸을 때 일반 사건 묶음 — 대기열이 길면 배너 종류를 한 줄로 합친다.
 * 중요 팝업(입찰·배신·유지비)은 묶지 않고 하나씩 그대로 보여 준다.
 */
export function mergeBacklog(
  queue: GameEvent[],
  maxBacklog = 4,
): { remaining: GameEvent[]; merged: GameEvent | null } {
  if (queue.length <= maxBacklog) return { remaining: queue, merged: null };
  const banners = queue.filter((e) => isBanner(e));
  if (banners.length < 2) return { remaining: queue, merged: null };
  const counts: Record<string, number> = {};
  for (const e of banners) {
    const key = e.kind === 'tradeDone' ? '무역' : e.kind === 'aidDone' ? '원조' : '동맹';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const text = `잇따른 소식 — ${Object.entries(counts)
    .map(([k, n]) => `${k} ${n}`)
    .join(' · ')}`;
  const first = banners[0];
  const merged: GameEvent = {
    id: `merged-${first.seq}`,
    seq: first.seq,
    round: first.round,
    kind: 'allianceOther',
    audience: 'all',
    text,
  };
  return { remaining: queue.filter((e) => !isBanner(e)), merged };
}
