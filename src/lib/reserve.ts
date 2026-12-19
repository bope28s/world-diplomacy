/**
 * v11.6 — 상대 턴 행동 미리 예약 공용 로직.
 * v11.7 — 같은 라운드의 다음 1턴만 엄격히 예약(최대 1개) · 발전 비용 증가 감시 · 구체적 취소 사유.
 *
 * 화면(GameScreen·ActionSheets)과 단위 테스트(check.ts)가 같은 판정을 쓰도록 순수 함수로 둔다.
 *  · snapshotMeta      — 예약 시점의 조건(발전 목표 레벨·발전 비용·시장 단가·입찰 라운드·대상)을 기록
 *  · reservationProblem — 내 차례가 되어 실행하기 직전, 그 사이 바뀐 조건이 있으면 구체적 사유를 돌려준다
 *  · hasTurnLeftInRound — 이번 라운드에 내 차례가 아직 남아 있는가(같은 라운드 제한)
 *  · 예약 대기열은 최대 MAX_RESERVED(1)개
 */
import type { Action, GameState, ResourceKey } from '../types';
import { RESOURCE_LABEL, RULES, aidEligible } from '../data/rules';
import {
  RES_KEYS,
  aidPairAllowed,
  allianceBlock,
  bidOpen,
  canPay,
  devCost,
  isAllied,
  marketBuyPrice,
  marketSellPrice,
  myPlayer,
  sumPartial,
} from '../engine/game';

/** 예약 대기열 최대 개수 — v11.7부터 같은 라운드의 다음 1턴만 예약한다 */
export const MAX_RESERVED = 1;

/** 예약 시점의 조건 스냅샷 — 실행 직전 검증에 쓴다 */
export interface ReserveMeta {
  /** 예약한 라운드 */
  round: number;
  /** 발전(dev) — 예약 시점의 목표 레벨(=예약 당시 me.dev + 1) */
  targetDev?: number;
  /** v11.7 — 발전(dev) 예약 시점의 발전 비용(자원별) — 실행 직전 비용이 올랐으면 자동 취소 */
  devCostSnap?: Partial<Record<ResourceKey, number>>;
  /** 시장(market) — 자원·방향·예약 시점 단가 */
  marketKey?: ResourceKey;
  marketSide?: 'buy' | 'sell';
  marketPrice?: number;
  /** 입찰(bid) — 예약한 계약 라운드 */
  bidRound?: number;
  /** 무역·동맹·원조·배신 대상 */
  targetId?: string;
}

export interface ReservedAction {
  /** 대기열 항목 고유 id (취소·중복 실행 방지) */
  id: number;
  action: Action;
  /** 예약 칩에 보여 줄 짧은 이름 (예: '발전 Lv.3', '무역 → 독일') */
  label: string;
  meta: ReserveMeta;
}

/** 예약 시점의 조건을 기록한다 */
export function snapshotMeta(game: GameState, action: Action): ReserveMeta {
  const me = myPlayer(game);
  const meta: ReserveMeta = { round: game.round };
  if (action.type === 'dev') {
    meta.targetDev = me.dev + 1;
    meta.devCostSnap = { ...devCost(game, me) };
  } else if (action.type === 'market') {
    const buys = action.buys ?? {};
    const sells = action.sells ?? {};
    const key = RES_KEYS.find((k) => (buys[k] ?? 0) > 0) ?? RES_KEYS.find((k) => (sells[k] ?? 0) > 0);
    if (key) {
      const side: 'buy' | 'sell' = (buys[key] ?? 0) > 0 ? 'buy' : 'sell';
      meta.marketKey = key;
      meta.marketSide = side;
      meta.marketPrice = side === 'buy' ? marketBuyPrice(game, me, key) : marketSellPrice(game, me, key);
    }
  } else if (action.type === 'bid') {
    meta.bidRound = game.contract.round;
  } else if ('target' in action && typeof action.target === 'string') {
    meta.targetId = action.target;
  }
  return meta;
}

/**
 * 예약을 실행하기 직전 조건 검증.
 *  · 문제가 있으면 사람이 읽을 사유 문자열, 조건이 그대로면 null.
 *  · 라운드: 예약한 라운드가 지났으면 취소(같은 라운드의 다음 1턴만 예약).
 *  · 시장: 예약 시점보다 불리해졌으면 취소(매수 단가 상승 / 매도 단가 하락).
 *  · 발전: 예약 시점 목표 레벨과 다르면 취소 · 발전 비용이 예약 시점보다 올랐으면 구체적 사유로 취소.
 *  · 입찰: 이미 입찰했거나 입찰 창구가 닫혔으면 취소.
 *  · 무역·동맹·원조·배신: 동맹 상태 변동·자원 부족 등 조건이 어긋났으면 취소.
 */
export function reservationProblem(game: GameState, r: ReservedAction): string | null {
  if (game.phase !== 'play') return '게임이 진행 중이 아닙니다';
  if (r.meta.round !== undefined && game.round !== r.meta.round) return '라운드가 바뀌어 예약이 취소됐어요';
  const me = myPlayer(game);
  const a = r.action;
  const m = r.meta;
  switch (a.type) {
    case 'pass':
      return null;
    case 'dev': {
      if (m.targetDev !== undefined && me.dev + 1 !== m.targetDev) return `발전 목표 Lv.${m.targetDev}와 달라짐`;
      if (me.dev >= RULES.dev.max) return '이미 최고 단계(Lv.5)입니다';
      const nowCost: Partial<Record<ResourceKey, number>> = { ...devCost(game, me) };
      // v11.7 — 예약 시점보다 한 종류의 자원이라도 비용이 올랐으면 구체적 사유로 자동 취소
      if (m.devCostSnap) {
        for (const k of RES_KEYS) {
          const snap = m.devCostSnap[k];
          const now = nowCost[k] ?? 0;
          if (snap !== undefined && now > snap) {
            return `발전 비용 증가 (${RESOURCE_LABEL[k].icon}${snap}→${now})`;
          }
        }
      }
      if (!canPay(me, nowCost)) return '발전 비용이 부족합니다';
      return null;
    }
    case 'market': {
      const k = m.marketKey;
      if (!k || !m.marketSide || m.marketPrice === undefined) return '시장 조건을 확인할 수 없습니다';
      const now = m.marketSide === 'buy' ? marketBuyPrice(game, me, k) : marketSellPrice(game, me, k);
      if (m.marketSide === 'buy' && now > m.marketPrice) return `매수 단가 상승 (${m.marketPrice}→${now})`;
      if (m.marketSide === 'sell' && now < m.marketPrice) return `매도 단가 하락 (${m.marketPrice}→${now})`;
      return null;
    }
    case 'bid': {
      if (!bidOpen(game)) return '입찰 창구가 닫혔습니다';
      if (m.bidRound !== undefined && game.contract.round !== m.bidRound) return '입찰 라운드가 바뀌었습니다';
      if (game.contract.submitted.includes(game.myId)) return '이미 입찰했습니다';
      if (a.qty < game.contract.minBid) return '최소 입찰 수량에 못 미칩니다';
      if (me.res[game.contract.resource] < a.qty) return '입찰 자원이 부족합니다';
      return null;
    }
    case 'allianceOffer': {
      const t = game.players.find((p) => p.id === a.target);
      if (!t || t.id === game.myId) return '대상을 찾을 수 없습니다';
      // 동맹 중이 됐거나 자리가 찼거나 재동맹 금지·동맹 상태가 바뀐 경우 모두 여기서 걸린다
      const block = allianceBlock(game, me, t);
      return block ? `동맹 조건 변동 — ${block}` : null;
    }
    case 'betray': {
      const t = game.players.find((p) => p.id === a.target);
      if (!t) return '대상을 찾을 수 없습니다';
      if (!isAllied(game, game.myId, a.target)) return '동맹 상태가 바뀌었습니다';
      if (game.round >= game.maxRounds) return '마지막 라운드에는 배신할 수 없습니다';
      return null;
    }
    case 'aidOffer':
    case 'aidRequest': {
      const t = game.players.find((p) => p.id === a.target);
      if (!t || t.id === game.myId) return '대상을 찾을 수 없습니다';
      if (!isAllied(game, game.myId, a.target)) return '동맹 상태가 바뀌었습니다';
      if (!aidPairAllowed(game, me, t)) return '원조 조건이 바뀌었습니다';
      if (a.type === 'aidOffer') {
        if (me.aidGiven >= RULES.aid.maxGive) return '원조 제공 한도를 다 썼습니다';
        if (!aidEligible(a.give ?? {})) return '원조 최소 가치에 못 미칩니다';
        if (!canPay(me, a.give ?? {})) return '줄 자원이 부족합니다';
      } else {
        if (me.aidTaken >= RULES.aid.maxTake) return '원조 요청 한도를 다 썼습니다';
        if (t.aidGiven >= RULES.aid.maxGive) return '상대의 제공 한도가 찼습니다';
        if (!aidEligible(a.want ?? {})) return '원조 최소 가치에 못 미칩니다';
        if (!canPay(t, a.want ?? {})) return '상대의 자원이 부족합니다';
      }
      return null;
    }
    case 'tradeOffer': {
      const t = game.players.find((p) => p.id === a.target);
      if (!t || t.id === game.myId) return '대상을 찾을 수 없습니다';
      if (!sumPartial(a.give ?? {})) return '내놓을 자원이 비었습니다';
      if (!sumPartial(a.want ?? {})) return '받을 자원이 비었습니다';
      if (!canPay(me, a.give ?? {})) return '줄 자원이 부족합니다';
      if (!canPay(t, a.want ?? {})) return '상대의 자원이 부족합니다';
      return null;
    }
    default:
      return '예약할 수 없는 행동입니다';
  }
}

/** 예약 실행 알림 문구 */
export function reserveRunText(label: string): string {
  return `⚡ 예약 실행: ${label}`;
}

/** v11.7 — 예약 자동 취소 알림 문구 (경고 톤) — 고정 문구 대신 실제 사유를 그대로 보여 준다 */
export function reserveCancelText(reason: string): string {
  return `⚠️ 예약 취소 — ${reason}`;
}

/**
 * v11.7 — 이번 라운드에 내가 아직 행동할 차례가 남아 있는가(지금 내 차례 포함).
 *  · 예약은 같은 라운드의 다음 내 차례에만 실행된다 — 이번 라운드 차례를 모두 마쳐
 *    다음 내 차례가 다음 라운드라면 예약 진입(canBook)을 막는다.
 *  · turnOrder는 한 라운드의 전체 차례(4개국×2회)이고, 지금은 turnIndex 위치다.
 */
export function hasTurnLeftInRound(game: GameState): boolean {
  if (game.phase !== 'play') return false;
  if (game.activeId === game.myId) return true;
  return game.turnOrder.slice(game.turnIndex + 1).includes(game.myId);
}

/** 내 차례 전환 알림 문구 */
export function turnNoteText(actionsLeft: number): string {
  return `🎯 내 차례! (행동 ${actionsLeft}회)`;
}

/**
 * 이번 라운드에 남은 내 행동 횟수(지금 차례 포함).
 *  · turnOrder에서 내 자리는 한 라운드에 2칸(2회 행동), 지금이 몇 번째인지로 센다.
 *  · 1번째 차례 → 2회, 2번째 차례 → 1회
 */
export function actionsLeftInRound(game: GameState): number {
  const slots = Math.max(1, game.turnOrder.filter((id) => id === game.myId).length);
  const used = game.turnOrder.slice(0, game.turnIndex + 1).filter((id) => id === game.myId).length;
  return Math.max(1, slots - used + 1);
}
