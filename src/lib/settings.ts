import type { CountryId, Difficulty } from '../types';
import { COUNTRIES, DEFAULT_POOL, MATCH_SIZE } from '../data/countries';
import { parseDifficulty } from '../data/rules';

/**
 * v9.4 — 마지막으로 고른 대전 설정을 기억한다.
 *
 * 홈 화면에서 나라·상대 3개국·난이도·대전 방식을 매번 다시 고르지 않도록
 * `localStorage`에 남기고, 다음에 앱을 열면 그대로 되살린다.
 * 저장하는 것은 **선택값만**이다(진행 중인 판은 persist.ts의 세이브가 따로 맡는다).
 */

export const SETUP_KEY = 'wd.setup.v1';

export interface LastSetup {
  /** 1인 AI / 온라인 */
  mode: 'ai' | 'online';
  /** 내 나라 */
  country: CountryId;
  /** 상대 3개국 */
  rivals: CountryId[];
  /** v11.2 — 3단계 난이도(쉬움·보통·어려움) */
  difficulty: Difficulty;
  /** v11.2 이전 이름 — difficulty === 'easy'와 같다(하위 호환) */
  support: boolean;
}

const POOL: readonly CountryId[] = DEFAULT_POOL;

function isCountryId(v: unknown): v is CountryId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(COUNTRIES, v);
}

/**
 * 저장값을 검증해 돌려준다 — 8개국 밖의 값·중복 상대·내 나라와 겹치는 상대는 버린다.
 * (앱 버전이 바뀌어 나라 목록이 달라져도 홈이 깨지지 않게)
 */
export function parseSetup(raw: string | null): LastSetup | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as (Partial<LastSetup> & { difficulty?: unknown }) | null;
    if (!v || typeof v !== 'object') return null;
    if (!isCountryId(v.country)) return null;
    const mode: LastSetup['mode'] = v.mode === 'online' ? 'online' : 'ai';
    const rivals: CountryId[] = [];
    for (const r of Array.isArray(v.rivals) ? v.rivals : []) {
      if (!isCountryId(r) || r === v.country || rivals.includes(r)) continue;
      rivals.push(r);
      if (rivals.length >= MATCH_SIZE - 1) break;
    }
    // v11.2 — 예전 설정에 support만 있으면 difficulty가 없으니 support ? easy : normal로 바꾼다
    const difficulty: Difficulty = parseDifficulty(v.difficulty) ?? (v.support ? 'easy' : 'normal');
    return { mode, country: v.country, rivals, difficulty, support: difficulty === 'easy' };
  } catch {
    return null;
  }
}

export function loadSetup(): LastSetup | null {
  try {
    return parseSetup(localStorage.getItem(SETUP_KEY));
  } catch {
    return null;
  }
}

export function saveSetup(s: Omit<LastSetup, 'difficulty' | 'support'> & { difficulty?: Difficulty; support?: boolean }): void {
  try {
    const difficulty: Difficulty = parseDifficulty(s.difficulty) ?? (s.support ? 'easy' : 'normal');
    const clean: LastSetup = {
      mode: s.mode === 'online' ? 'online' : 'ai',
      country: isCountryId(s.country) ? s.country : POOL[0],
      rivals: s.rivals.filter(isCountryId).filter((r) => r !== s.country).slice(0, MATCH_SIZE - 1),
      difficulty,
      support: difficulty === 'easy',
    };
    localStorage.setItem(SETUP_KEY, JSON.stringify(clean));
  } catch {
    /* 저장 실패는 조용히 넘긴다 — 다음에도 기본값으로 시작하면 된다 */
  }
}

export function clearSetup(): void {
  try {
    localStorage.removeItem(SETUP_KEY);
  } catch {
    /* ignore */
  }
}
