import type { GameState, Player, ResourceKey } from '../types';
import { RESOURCE_LABEL, RULES, devStarReward } from '../data/rules';
import { country } from '../data/countries';
import {
  bidOpen,
  devCost,
  foodGap,
  marketBuyPrice,
  tradeDemand,
  upkeepGap,
} from '../engine/game';

/**
 * v9.4 — 참모 한 줄을 **구체적 수치·대상**으로.
 *
 * v9.3까지는 "시장 매수·무역·원조로 채우세요"처럼 어느 나라와 무엇을 얼마나
 * 하라는 말이 없었다. 여기서는 엔진 상태에서 계산한 숫자와 상대 나라를 문장에 넣고,
 * 그 행동을 바로 열 수 있는 시트(`sheet`)와 버튼 이름을 함께 돌려준다.
 * (줄 길이는 360px에서 2줄 안에 들어가도록 짧게 유지한다)
 */

export type AdviceSheet = 'trade' | 'dev' | 'bid' | 'alliance' | 'aid' | null;

export interface Advice {
  /** 속보 아래 한 줄 */
  text: string;
  /** 바로 열 행동 시트 — 없으면 안내만 */
  sheet: AdviceSheet;
  /** 버튼 이름 */
  label: string;
  /** 무역 시트를 열 때 미리 고를 상대 */
  targetId?: string;
}

const ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

/** 받침 유무에 따라 조사를 고른다 (브라질과 / 사우디와) */
export function particle(word: string, withFinal: string, withoutFinal: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return withoutFinal;
  return (code - 0xac00) % 28 === 0 ? withoutFinal : withFinal;
}

/** 이 자원을 가장 여유 있게 가진(또는 내놓는) 상대 — 무역 시트 기본 상대 */
export function bestPartnerFor(game: GameState, me: Player, key: ResourceKey): Player | null {
  const others = game.players.filter((p) => p.id !== me.id && p.res[key] > 0);
  if (!others.length) return null;
  const sells = others.filter((p) => tradeDemand(game, p).sells.includes(key));
  const pool = sells.length ? sells : others;
  return [...pool].sort((a, b) => b.res[key] - a.res[key] || a.id.localeCompare(b.id))[0] ?? null;
}

/** 자원 묶음을 짧게 '⚡1 🔬2'로 — 360px 참모 줄이 버튼 앞에서 잘리지 않게 */
function resAmounts(map: Partial<Record<ResourceKey, number>>): string {
  return ORDER.filter((k) => (map[k] ?? 0) > 0)
    .map((k) => `${RESOURCE_LABEL[k].icon}${map[k]}`)
    .join(' ');
}

/** 계약 제목 꾸미는 말(사업·프로젝트 등)을 떼어 참모 한 줄에 짧게 */
function shortContract(title: string): string {
  return title.replace(/ (사업|프로젝트|펀드|공급|지원|건설)$/, '');
}

function whoAndWith(p: Player, withFinal: string, withoutFinal: string): string {
  const short = country(p.country).short;
  return `${short}${particle(short, withFinal, withoutFinal)}`;
}

export function advisorAdvice(game: GameState, me: Player): Advice {
  // 1) 배신 피해 — 가장 급한 결정(1턴을 써서 보복할 수 있다)
  if ((me.retaliationChoices ?? []).length) {
    return {
      text: '⚔️ 배신 피해 — 1턴으로 보복 가능.',
      sheet: 'alliance',
      label: '외교 열기',
    };
  }

  // 2) 이번 라운드 유지비 부족 — 부족 자원·수량을 숫자로, 채울 상대를 지목
  const up = upkeepGap(game, me);
  if (up.any) {
    const lack = ORDER.filter((k) => (up[k] ?? 0) > 0);
    const first = lack[0];
    const partner = first ? bestPartnerFor(game, me, first) : null;
    // 식량만 모자란 경우가 가장 흔하다 — 360px에서 버튼과 나란히 놓아도 잘리지 않게 짧게
    if (lack.length === 1 && lack[0] === 'food') {
      const price = marketBuyPrice(game, me, 'food') * Math.min(up.food, RULES.market.limit.food);
      const trade = partner ? `${whoAndWith(partner, '과', '와')} 무역` : `시장 💰${price}`;
      return {
        text: `🌾 식량 ${up.food}개 부족 · ${trade}`,
        sheet: 'trade',
        label: '무역 열기',
        targetId: partner?.id,
      };
    }
    return {
      text: `⚠️ 유지비 부족 · ${resAmounts(up)}`,
      sheet: 'trade',
      label: '무역 열기',
      targetId: partner?.id,
    };
  }

  // 3) 식량 부족 — 예: "🌾 식량 2개 부족 · 브라질과 무역"
  const gap = foodGap(game, me);
  if (gap > 0) {
    const partner = bestPartnerFor(game, me, 'food');
    const price = marketBuyPrice(game, me, 'food') * Math.min(gap, RULES.market.limit.food);
    const via = partner ? `${whoAndWith(partner, '과', '와')} 무역` : `시장 💰${price}`;
    return {
      text: `🌾 식량 ${gap}개 부족 · ${via}`,
      sheet: 'trade',
      label: '무역 열기',
      targetId: partner?.id,
    };
  }

  // 4) 특별 계약 입찰 — 지금 낼 수 있는 수량까지 (예: 🏆 재난 복구 · ⚡4+ (보유 6))
  if (bidOpen(game) && !game.contract.submitted.includes(me.id)) {
    const c = game.contract;
    return {
      text: `🏆 ${shortContract(c.title)} · ${RESOURCE_LABEL[c.resource].icon}${c.minBid}+ (보유 ${me.res[c.resource]})`,
      sheet: 'bid',
      label: '입찰 열기',
    };
  }

  // 5) 발전 — 필요한 비용만 짧게
  if (me.dev < RULES.dev.max) {
    const cost = devCost(game, me);
    const canPay =
      me.res.money >= cost.money && me.res.energy >= cost.energy && me.res.tech >= cost.tech;
    if (canPay) {
      return {
        text: `🏭 발전 가능 ⭐+${devStarReward(me.dev + 1)} · 💰${cost.money} ⚡${cost.energy} 🔬${cost.tech}`,
        sheet: 'dev',
        label: '발전 열기',
      };
    }
  }

  // 6) 신규 교역 — 아직 거래하지 않은 나라를 지목
  const fresh = game.players
    .filter((p) => p.id !== me.id && !me.partners.includes(p.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (fresh.length) {
    const t = fresh[0];
    return {
      text: `🤝 ${whoAndWith(t, '과', '와')} 교역 없음 · 첫 거래 ⭐+2`,
      sheet: 'trade',
      label: '무역 열기',
      targetId: t.id,
    };
  }

  // 7) 동맹 — 남은 자리와 대상을 지목
  if ((me.allyIds ?? []).length < RULES.alliance.max) {
    const target =
      game.players
        .filter((p) => p.id !== me.id && !(me.allyIds ?? []).includes(p.id))
        .sort((a, b) => a.id.localeCompare(b.id))[0] ?? null;
    return {
      text: target
        ? `🌐 동맹 자리 있음 · ${whoAndWith(target, '과', '와')} ⭐+${RULES.alliance.firstStar}`
        : `🌐 동맹 최대 ${RULES.alliance.max}국 · 첫 동맹 ⭐+${RULES.alliance.firstStar}`,
      sheet: 'alliance',
      label: '외교 열기',
    };
  }

  // 8) 원조 — 남은 횟수까지
  const aidLeft = RULES.aid.maxGive - me.aidGiven;
  if (aidLeft > 0) {
    const ally = game.players.find((p) => (me.allyIds ?? []).includes(p.id)) ?? null;
    return {
      text: ally
        ? `🎁 ${country(ally.country).short}에 원조 ⭐+1 (${me.aidGiven}/${RULES.aid.maxGive})`
        : `🎁 원조 동맹끼리 · ${me.aidGiven}/${RULES.aid.maxGive}회`,
      sheet: 'aid',
      label: '원조 열기',
    };
  }

  return {
    text: `🏆 ${game.maxRounds}R 최다 별 · 동점은 경제력`,
    sheet: null,
    label: '',
  };
}
