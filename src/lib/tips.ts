import type { GameState, Player } from '../types';
import { upkeepGap } from '../engine/game';

/**
 * v9.4 — 첫 플레이 미니 팁.
 *
 * 별도 튜토리얼 모드 없이, **실제 게임 중 핵심 시점에만** 1줄 팁을 띄운다.
 *  · 게임 상태를 바꾸지 않는다(턴·순서·자원 영향 0, 온라인 턴 지연 없음)
 *  · 한 번 본 팁은 다시 뜨지 않고, `localStorage`에 남는다
 *  · 메뉴에서 끄거나 기록을 초기화할 수 있다
 *  · 다른 팝업(모달·사건 배너·협상 창)이 떠 있으면 화면에서 숨긴다
 */

export type TipKey = 'start' | 'dev' | 'trade' | 'diplomacy' | 'aid' | 'contract' | 'upkeep' | 'final';

export interface TipDef {
  key: TipKey;
  /** 팁 한 줄 — 1줄로 읽히는 길이 */
  text: string;
}

/** 표시 우선순위 — 급한 안내(유지비)와 마지막 라운드를 먼저 본다 */
export const TIP_ORDER: TipKey[] = ['upkeep', 'final', 'start', 'dev', 'trade', 'diplomacy', 'aid', 'contract'];

export const TIP_DEFS: Record<TipKey, TipDef> = {
  start: { key: 'start', text: '한 턴에 행동 1개입니다. 아래 네 버튼 중 하나를 고르면 다음 나라로 넘어가요.' },
  dev: { key: 'dev', text: '발전하면 별을 받고 다음 라운드부터 특화 생산이 늘어요. Lv.3에서는 전략 분기를 고릅니다.' },
  trade: { key: 'trade', text: '새 나라와 처음 거래하면 양국 ⭐+2 — 같은 나라와 반복하면 별은 없어요.' },
  diplomacy: { key: 'diplomacy', text: '동맹은 최대 2개국 — 첫 동맹은 양국 ⭐+1, 다음 라운드부터 상대 특화 생산이 늘어요.' },
  aid: { key: 'aid', text: '원조는 동맹국끼리만, 제공하면 ⭐+1(최대 2회) — 같은 나라와는 3라운드 뒤 다시 가능해요.' },
  contract: { key: 'contract', text: '특별 계약은 3·6·9라운드에만 — 최다 입찰국이 ⭐+3, 결과는 라운드 끝에 공개돼요.' },
  upkeep: { key: 'upkeep', text: '유지비는 라운드 끝에 한 번에 빠져요. 모자라면 그 자원이 0이 되고 ⭐−1입니다.' },
  final: { key: 'final', text: '마지막 라운드입니다 — 비밀임무와 공개상 3종까지 더해 최다 별이 우승해요.' },
};

export const TIPS_OFF_KEY = 'wd.tips.off';
export const TIPS_SEEN_KEY = 'wd.tips.seen';

const ALL_KEYS = Object.keys(TIP_DEFS) as TipKey[];

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** 팁 표시가 꺼져 있는가(설정 메뉴·'다시 보지 않기') */
export function tipsEnabled(): boolean {
  const s = storage();
  return s ? s.getItem(TIPS_OFF_KEY) !== '1' : true;
}

export function setTipsEnabled(on: boolean): void {
  const s = storage();
  if (!s) return;
  try {
    if (on) s.removeItem(TIPS_OFF_KEY);
    else s.setItem(TIPS_OFF_KEY, '1');
  } catch {
    /* 저장 실패는 무시 — 이번 실행에만 적용된다 */
  }
}

/** 저장값 파싱 — 모르는 키는 버린다 */
export function parseSeenTips(raw: string | null): TipKey[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((k): k is TipKey => typeof k === 'string' && ALL_KEYS.includes(k as TipKey));
  } catch {
    return [];
  }
}

export function loadSeenTips(): TipKey[] {
  const s = storage();
  return s ? parseSeenTips(s.getItem(TIPS_SEEN_KEY)) : [];
}

export function saveSeenTips(keys: TipKey[]): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(TIPS_SEEN_KEY, JSON.stringify([...new Set(keys)]));
  } catch {
    /* ignore */
  }
}

export function resetTips(): void {
  const s = storage();
  if (!s) return;
  try {
    s.removeItem(TIPS_SEEN_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * 지금 이 순간 보여 줄 수 있는 팁(조건이 참인 것 전부).
 * 게임 상태만 읽는다 — 확률·랜덤 없음.
 */
export function eligibleTips(game: GameState, me: Player): TipKey[] {
  if (game.phase !== 'play') return [];
  const out: TipKey[] = [];
  if (upkeepGap(game, me).any) out.push('upkeep');
  if (game.round >= game.maxRounds) out.push('final');
  if (game.round === 1 && me.stats.devs === 0) out.push('start');
  if (me.dev >= 2) out.push('dev');
  if (me.stats.tradeSuccess >= 1) out.push('trade');
  if ((me.allyIds ?? []).length >= 1) out.push('diplomacy');
  if (me.aidGiven >= 1) out.push('aid');
  if (me.stats.contracts >= 1) out.push('contract');
  return out;
}

/** 아직 보지 않은 팁 중 우선순위가 가장 높은 하나 — 없으면 null */
export function nextTip(game: GameState, me: Player, seen: TipKey[]): TipKey | null {
  const fresh = eligibleTips(game, me).filter((k) => !seen.includes(k));
  if (!fresh.length) return null;
  return TIP_ORDER.find((k) => fresh.includes(k)) ?? fresh[0];
}
