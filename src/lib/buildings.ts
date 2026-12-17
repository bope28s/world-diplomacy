import type { CountryId, GameState, ResourceKey } from '../types';

/**
 * v10.2 — 8개국 고유 5단계 3D 건물 40장(8개국 × 5단계).
 *
 * v9.3의 24장(3단계)을 최대한 살리고 부족한 중간 단계 16장만 새로 만들어
 * 나라마다 Lv.1~5가 각각 다른 미니어처로 자란다.
 *  · 기존 1단계 → Lv.1 · 기존 2단계 → Lv.3 · 기존 3단계 → Lv.5
 *  · 새 2단계 → Lv.2 · 새 4단계 → Lv.4
 *  예: 한국(반도체 팹 → 클린룸 확장 → 캠퍼스 → 고층 연구 타워 → 첨단 기술 타워 단지)
 *
 * 파일: `public/buildings/{국가 소문자}-{1|2|3|4|5}.webp` (높이 200px, 평균 18KB)
 *  · 지도 크기(px): Lv.1 46 · Lv.2 52 · Lv.3 58 · Lv.4 64 · Lv.5 70 (WorldMap의 MAP_BUILDING_H)
 *  · 판이 시작될 때 참가 4개국 20장만 미리 받아 둔다(비차단, 실패해도 게임은 진행).
 */

export const BUILDING_H = [25, 29, 32, 35, 38];

/** 발전 Lv.(1~5) → 건물 이미지 단계(1~5) — 이제 단계마다 그림이 다르다 */
export function buildingStage(lv: number): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(lv);
  if (n <= 1) return 1;
  if (n >= 5) return 5;
  return n as 1 | 2 | 3 | 4 | 5;
}

/** 나라 + 발전 Lv. → 건물 이미지 경로 */
export function buildingAsset(countryId: CountryId, lv: number): string {
  return `/buildings/${countryId.toLowerCase()}-${buildingStage(lv)}.webp`;
}

/** 한 나라의 5단계 파일 (미리 받기·검증용) */
export function buildingFiles(countryId: CountryId): [string, string, string, string, string] {
  const id = countryId.toLowerCase();
  return [
    `/buildings/${id}-1.webp`,
    `/buildings/${id}-2.webp`,
    `/buildings/${id}-3.webp`,
    `/buildings/${id}-4.webp`,
    `/buildings/${id}-5.webp`,
  ];
}

/** 40장 전체 경로 — 단위 시험이 8개국 × 5단계 매핑을 확인한다 */
export function allBuildingFiles(countries: CountryId[]): string[] {
  return countries.flatMap((c) => buildingFiles(c));
}

/** 판 시작 시 참가 4개국 20장만 미리 받는다 — 게임 진행을 막지 않는다 */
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
