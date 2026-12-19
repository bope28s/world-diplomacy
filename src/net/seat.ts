import type { CountryId, Difficulty } from '../types';
import { resolveDifficulty } from '../data/rules';

/**
 * v11.2 — 온라인 방 좌석. Supabase 클라이언트(room.ts)와 분리한 순수 모듈이라
 * 단위 점검(scripts/check.ts)에서도 그대로 쓸 수 있다.
 */
export interface Seat {
  id: string;
  name: string;
  country: CountryId;
  /** v11.2 — 3단계 난이도(쉬움·보통·어려움). 구버전 방 좌석은 없을 수 있어 normalizeSeat이 채운다 */
  difficulty?: Difficulty;
  /** v11.2 이전 이름 — difficulty === 'easy' */
  support: boolean;
  advisor: boolean;
  joinedAt: number;
}

export function newSeat(name: string, country: CountryId, supportOrDifficulty: boolean | Difficulty, advisor: boolean): Seat {
  // v11.2 — 예전 호출(boolean 지원 여부)과 새 호출('easy'|'normal'|'hard')을 모두 받는다
  const difficulty: Difficulty =
    typeof supportOrDifficulty === 'boolean' ? (supportOrDifficulty ? 'easy' : 'normal') : supportOrDifficulty;
  return {
    id: `p-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim().slice(0, 10) || '플레이어',
    country,
    difficulty,
    support: difficulty === 'easy',
    advisor,
    joinedAt: Date.now(),
  };
}

/** v11.2 — 구버전 방 좌석(support만 있음)은 support ? easy : normal로 난이도를 채운다 */
export function normalizeSeat(s: Seat): Seat {
  const difficulty = resolveDifficulty(s.difficulty, s.support);
  return { ...s, difficulty, support: difficulty === 'easy' };
}
