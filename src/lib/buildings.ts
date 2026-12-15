import type { CountryId, GameState, ResourceKey } from '../types';

/**
 * v9.3 — 8개국 고유 3D 건물 24장(8개국 × 3단계).
 *
 * v8.2의 12장은 특화 자원 4종 × 3단계라 같은 특화국끼리 같은 건물을 썼다.
 * v9.3부터 나라마다 다른 미니어처를 쓴다 — 예: 한국(반도체 팹 → 첨단 타워),
 * 미국(고전 은행 → 아르데코 금융 타워), 브라질(농가 → 바이오 돔).
 *
 * 파일: `public/buildings/{국가 소문자}-{1|2|3}.webp` (높이 200px, 평균 17KB)
 *  · 1단계 Lv.1~2 (약 25~29px) · 2단계 Lv.3~4 (32~35px) · 3단계 Lv.5 (38px)
 *  · 판이 시작될 때 참가 4개국 12장만 미리 받아 둔다(비차단, 실패해도 게임은 진행).
 */

export const BUILDING_H = [25, 29, 32, 35, 38];

/** 발전 Lv.(1~5) → 이미지 단계(1 초기 · 2 중기 · 3 완성) */
export function buildingStage(lv: number): 1 | 2 | 3 {
  if (lv >= 5) return 3;
  if (lv >= 3) return 2;
  return 1;
}

/** 나라 + 발전 Lv. → 건물 이미지 경로 */
export function buildingAsset(countryId: CountryId, lv: number): string {
  return `/buildings/${countryId.toLowerCase()}-${buildingStage(lv)}.webp`;
}

/** 한 나라의 3단계 파일 (미리 받기·검증용) */
export function buildingFiles(countryId: CountryId): [string, string, string] {
  const id = countryId.toLowerCase();
  return [`/buildings/${id}-1.webp`, `/buildings/${id}-2.webp`, `/buildings/${id}-3.webp`];
}

/** 24장 전체 경로 — 단위 시험이 8개국 × 3단계 매핑을 확인한다 */
export function allBuildingFiles(countries: CountryId[]): string[] {
  return countries.flatMap((c) => buildingFiles(c));
}

/** 판 시작 시 참가 4개국 12장만 미리 받는다 — 게임 진행을 막지 않는다 */
export function preloadBuildings(countries: CountryId[]): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const c of countries) {
    for (const url of buildingFiles(c)) {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      } catch {
        /* 미리 받기 실패는 게임을 막지 않는다 */
      }
    }
  }
}

/** 지금 상태의 참가국 목록 (미리 받기용) */
export function participatingCountries(state: GameState): CountryId[] {
  return state.players.map((p) => p.country);
}

/** 특화 자원 기본기 — 나라별 건물이 없을 때(구버전 저장 등) 쓰는 설명 문구 */
export const SPECIALTY_BUILDING_HINT: Record<ResourceKey, string> = {
  money: '금융가',
  food: '농업 단지',
  energy: '에너지 플랜트',
  tech: '연구 단지',
};
