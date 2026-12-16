import { mulberry32 } from './rng';

/** v10.0 — 황금 항로: 해당 두 나라 사이에서 실질 교역이 성사되면 제안한 쪽 자금 +1 */
export const GOLDEN_ROUTE_BONUS = 1;

/**
 * 라운드마다 4개국 중 무작위 1쌍을 '황금 항로'로 정한다.
 * 시드 + 라운드로만 결정하므로 같은 판을 보는 모든 기기(온라인 포함)와
 * 시뮬레이션이 완전히 같은 쌍을 본다.
 */
export function goldenRouteFor(seed: number, round: number, playerIds: string[]): [string, string] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < playerIds.length; i += 1) {
    for (let j = i + 1; j < playerIds.length; j += 1) pairs.push([playerIds[i], playerIds[j]]);
  }
  if (!pairs.length) return ['', ''];
  const rand = mulberry32(seed + round * 4177 + 23);
  const pick = pairs[Math.floor(rand() * pairs.length) % pairs.length];
  return [pick[0], pick[1]];
}

/** 이 두 나라가 지금 라운드의 황금 항로 쌍인가 */
export function isGoldenPair(route: [string, string] | undefined | null, a: string, b: string): boolean {
  if (!route) return false;
  return (route[0] === a && route[1] === b) || (route[0] === b && route[1] === a);
}
