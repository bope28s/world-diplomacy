import type { ResourceKey, Resources } from '../types';
import { RESOURCE_LABEL } from '../data/rules';

/**
 * v9.1 — 행동 전/후 자원 미리보기.
 * 버튼을 누르기 전에 `🔬 7 → 4`처럼 바뀌는 자원만 골라 보여 준다.
 * 실제 차감·증가는 엔진이 하고, 여기서는 표시만 만든다(규칙 변경 없음).
 */
export interface PreviewRow {
  key: ResourceKey;
  before: number;
  after: number;
  diff: number;
}

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

export function previewRows(res: Resources, delta: Partial<Resources>): PreviewRow[] {
  return ORDER.filter((k) => (delta[k] ?? 0) !== 0).map((k) => {
    const d = delta[k] ?? 0;
    return { key: k, before: res[k], after: res[k] + d, diff: d };
  });
}

/** `🔬 7 → 4` (증가는 `+`, 감소는 그대로) */
export function previewText(row: PreviewRow): string {
  return `${RESOURCE_LABEL[row.key].icon} ${row.before} → ${row.after}`;
}

/** 자원 묶음 두 개의 차 — 받는 것 − 주는 것 */
export function deltaOf(give: Partial<Resources>, want: Partial<Resources>): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of ORDER) {
    const d = (want[k] ?? 0) - (give[k] ?? 0);
    if (d !== 0) out[k] = d;
  }
  return out;
}

/** 묶음 부호 뒤집기 (원조·시장 매도처럼 순수 지출) */
export function negRes(r: Partial<Resources>): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const k of ORDER) {
    const v = r[k] ?? 0;
    if (v !== 0) out[k] = -v;
  }
  return out;
}
