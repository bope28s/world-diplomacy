/**
 * v9.1 — 10라운드를 3개 챕터로 나눠 흐름에 분위기를 준다.
 * R1–3 세계의 형성 / R4–7 이해관계의 충돌 / R8–10 최후의 경쟁.
 * 별도 모달 없이 상단 표시와 짧은 전환 배너로만 알린다(흐름을 끊지 않는다).
 */
export interface Chapter {
  no: 1 | 2 | 3;
  roman: 'I' | 'II' | 'III';
  title: string;
  from: number;
  to: number;
  /** 한 줄 분위기 — 전환 배너 보조 문구 */
  mood: string;
}

export const CHAPTERS: Chapter[] = [
  { no: 1, roman: 'I', title: '세계의 형성', from: 1, to: 3, mood: '첫 동맹과 첫 계약' },
  { no: 2, roman: 'II', title: '이해관계의 충돌', from: 4, to: 7, mood: '견제와 계약 경쟁' },
  { no: 3, roman: 'III', title: '최후의 경쟁', from: 8, to: 10, mood: '역전과 결판' },
];

export function chapterOf(round: number): Chapter {
  return CHAPTERS.find((c) => round >= c.from && round <= c.to) ?? (round < 1 ? CHAPTERS[0] : CHAPTERS[2]);
}

/** 상단·배너 공통 문구 — 'CHAPTER II · 이해관계의 충돌' */
export function chapterLabel(round: number): string {
  const c = chapterOf(round);
  return `CHAPTER ${c.roman} · ${c.title}`;
}

/** 챕터 안에서 몇 번째 라운드인가 (1부터) */
export function chapterStep(round: number): number {
  const c = chapterOf(round);
  return Math.min(c.to - c.from + 1, Math.max(1, round - c.from + 1));
}
