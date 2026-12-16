import type { CountryId } from '../types';
import { DEFAULT_POOL } from '../data/countries';

/**
 * v9.4 — 온라인 초대 링크 `/join/{4자리 코드}`.
 *
 * 대기실에서 링크를 복사·공유하면, 받은 사람은 앱을 열자마자 그 방의
 * 입장 화면(이름·국가 선택)으로 간다. 없는 방·이미 시작된 방·자리 없는 방은
 * 링크에서 바로 안내한다.
 */

export const SITE_URL = 'https://world-diplomacy.vercel.app';

export function inviteUrl(code: string): string {
  return `${SITE_URL}/join/${code}`;
}

/** `/join/7284` → '7284' (그 밖의 경로는 null) */
export function parseJoinCode(pathname: string): string | null {
  const m = /^\/join\/(\d{4})\/?$/.exec(pathname ?? '');
  return m ? m[1] : null;
}

/** `/join/7284`에서 코드를 지운 홈 경로 — 입장 뒤 주소창을 정리한다 */
export function cleanPath(pathname: string): string {
  return parseJoinCode(pathname) ? '/' : pathname;
}

export function inviteShareText(code: string): string {
  return `세계 외교 대전 초대 — 방 코드 ${code}\n${inviteUrl(code)}`;
}

/** 공유 시트를 사용자가 닫은 경우(AbortError) — 오류가 아니라 정상 취소 */
export function isShareCancel(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const err = e as { name?: string; message?: string };
  return err.name === 'AbortError' || /abort/i.test(err.message ?? '');
}

export type JoinIssue = 'loading' | 'ok' | 'missing' | 'started' | 'full';

export interface JoinCheckInput {
  status: 'lobby' | 'playing' | 'finished';
  seats: { country: CountryId }[];
}

/**
 * 방에 들어갈 수 있는 상태인가 — 네트워크 없이 판정하는 순수 함수(단위 시험 대상).
 *  · 방이 없으면 missing · 이미 시작/종료면 started · 4자리가 다 찼으면 full
 */
export function joinIssue(check: JoinCheckInput | null): JoinIssue {
  if (!check) return 'missing';
  if (check.status !== 'lobby') return 'started';
  if (check.seats.length >= 4) return 'full';
  return 'ok';
}

/** 초대 링크 화면의 안내 문구 — 없는 방·시작된 방·가득 찬 방을 구분한다 */
export function joinIssueMessage(issue: JoinIssue, code: string): string {
  if (issue === 'missing')
    return `방 ${code}을(를) 찾을 수 없어요 — 코드를 확인하거나, 방이 닫혔거나 만료(48시간)됐는지 방장에게 물어봐 주세요.`;
  if (issue === 'started') return `방 ${code}은(는) 이미 시작됐어요 — 방장이 새 판을 열면 다시 들어갈 수 있습니다.`;
  if (issue === 'full') return `방 ${code}은(는) 자리가 다 찼어요(최대 4명) — 방장에게 빈자리를 물어보세요.`;
  if (issue === 'loading') return `방 ${code}을(를) 확인하는 중입니다…`;
  return `초대받은 방 ${code} — 이름과 나라를 고르고 입장하세요.`;
}

/** 이미 쓰인 나라를 뺀 첫 나라 — 초대 링크로 들어올 때 기본 선택 */
export function firstFreeCountry(taken: readonly CountryId[]): CountryId {
  return DEFAULT_POOL.find((c) => !taken.includes(c)) ?? DEFAULT_POOL[0];
}

/**
 * v9.4 — '국가 변경 후 재대전': 좌석 순서는 그대로 두고 나라만 다시 배정한다.
 *  · 서로 겹치지 않는다(중복 국가 방지 — joinRoom과 같은 규칙)
 *  · 가능하면 이전에 고른 나라와도 다르게 준다(실제로 '변경'이 되도록)
 *  · 8개국 중 4자리까지만 쓰므로 항상 다른 나라를 줄 수 있다
 */
export function reassignCountries<T extends { country: CountryId }>(
  seats: readonly T[],
  pool: readonly CountryId[] = DEFAULT_POOL,
  rng: () => number = Math.random,
): T[] {
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const used = new Set<CountryId>();
  return seats.map((s) => {
    const pick =
      shuffled.find((c) => !used.has(c) && c !== s.country) ??
      shuffled.find((c) => !used.has(c)) ??
      s.country;
    used.add(pick);
    return { ...s, country: pick };
  });
}
