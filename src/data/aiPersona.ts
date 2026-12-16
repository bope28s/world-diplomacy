import type { CountryId, GameState, Player, ResourceKey } from '../types';
import { country } from './countries';
import { RESOURCE_LABEL, RULES } from './rules';
import { isAllied, playerOf, relationOf, starRank, tradeDemand } from '../engine/game';

/**
 * v9.1 — AI 지도자 개성 & 기억 대사.
 *
 * 생성형 AI 없이 **엔진 상태에 있는 사실만**으로 협상 대사를 만든다.
 * 참조하는 값: 두 나라 관계(`relationship`), 상대별 교역 횟수(`tradeCounts`),
 * 마지막 배신(`lastBetrayal`)·재동맹 금지(`noAllyUntil`), 원조 기록(`aidLastRound`),
 * 현재 순위·별(`starRank`), 상대가 필요한 자원(`tradeDemand`), 동맹 자리.
 * 일어나지 않은 거래·배신은 절대 말하지 않는다.
 */

export type PersonaLabel = '경제형' | '발전형' | '경쟁형' | '외교형' | '균형형';

export interface AIPersona {
  country: CountryId;
  /** 성향 라벨 — 협상 창·국가 카드에 표시 */
  label: PersonaLabel;
  /** 한 줄 소개 (설정 문구, 사실 주장 아님) */
  trait: string;
  /** 말투 — 문장 끝맺음 */
  habits: string;
}

export const PERSONA: Record<CountryId, AIPersona> = {
  KR: {
    country: 'KR',
    label: '발전형',
    trait: '기술을 꾸준히 쌓아 뒤에서 판을 뒤집는 성장 국가',
    habits: '한 걸음씩 쌓는 쪽을 좋아한다',
  },
  US: {
    country: 'US',
    label: '경쟁형',
    trait: '자본과 기술로 판을 키우는 패권국',
    habits: '판이 커질수록 유리하다고 믿는다',
  },
  CN: {
    country: 'CN',
    label: '발전형',
    trait: '산업 생산으로 발전 속도를 밀어붙이는 제조 대국',
    habits: '다음 라운드 생산을 먼저 본다',
  },
  DE: {
    country: 'DE',
    label: '경제형',
    trait: '유지비를 아끼며 기술로 값을 만드는 산업 강국',
    habits: '숫자가 맞아야 움직인다',
  },
  BR: {
    country: 'BR',
    label: '외교형',
    trait: '식량을 무기로 모두와 거래하는 농업 대국',
    habits: '손을 많이 잡을수록 오래 간다고 본다',
  },
  SA: {
    country: 'SA',
    label: '경제형',
    trait: '에너지로 값을 부르는 자원 수출국',
    habits: '비싸게 팔 수 있는 순간을 기다린다',
  },
  ZA: {
    country: 'ZA',
    label: '균형형',
    trait: '발전 방향을 골라 판세를 읽는 균형 국가',
    habits: '한쪽으로 쏠린 판은 오래 못 간다고 본다',
  },
  AU: {
    country: 'AU',
    label: '외교형',
    trait: '원조로 관계를 넓히는 중개국',
    habits: '주고받는 관계를 오래 남긴다',
  },
};

export function personaOf(countryId: CountryId): AIPersona {
  return PERSONA[countryId] ?? PERSONA.KR;
}

/** 엔진의 판단 성향(Strategy) → 화면 라벨. 라벨과 실제 AI가 쓰는 style을 한 곳에서 묶는다 */
export function styleLabel(style: Player['style']): PersonaLabel {
  if (style === 'economy') return '경제형';
  if (style === 'grow') return '발전형';
  if (style === 'rival') return '경쟁형';
  if (style === 'diplomacy') return '외교형';
  return '균형형';
}

/**
 * v9.3 — 성향 라벨은 **그 플레이어의 실제 AI 판단 style**에서만 나온다.
 * (v9.1까지는 나라별 고정 라벨이라, 한국이 경쟁형으로 판단해도 '발전형'으로 보였다.
 *  밸런스를 건드리지 않도록 AI 판단은 그대로 두고 라벨·대사만 style에 맞춘다.)
 */
export function personaFor(p: Player): AIPersona {
  const base = personaOf(p.country);
  const label = styleLabel(p.style);
  return label === base.label ? base : { ...base, label };
}

type RelTone = 'warm' | 'neutral' | 'cold';

/**
 * v9.4 — 성향·관계에 따른 첫 문장. **전부 존댓말(~요 / ~습니다)** 로 통일했다.
 * (v9.3까지는 '~군 · ~네 · ~일세' 하오체와 '~입니다'가 섞여 있었다)
 * 성향마다 3개씩 두어, 같은 나라가 연속으로 같은 대사를 하지 않게 돌려 쓴다.
 */
const OPENERS: Record<PersonaLabel, Record<RelTone, string[]>> = {
  경제형: {
    warm: ['값을 맞춰 준 사이니, 이야기는 짧게 하겠습니다.', '지난번 거래는 셈이 맞았습니다.', '서로 계산이 통했던 사이라 기대가 큽니다.'],
    neutral: ['먼저 숫자부터 보겠습니다.', '계산이 맞아야 다음 이야기를 하겠습니다.', '조건부터 정리해 보겠습니다.'],
    cold: ['지난 계산이 아직 남아 있습니다.', '지난번 셈은 기억하고 있습니다.', '이번에는 조건을 꼼꼼히 보겠습니다.'],
  },
  발전형: {
    warm: ['함께 크는 건 언제나 반갑습니다.', '같이 성장할 수 있다니 기쁩니다.', '서로 도움이 되는 관계면 좋겠습니다.'],
    neutral: ['지금은 다음 라운드 생산이 먼저입니다.', '다음 라운드 생산을 보고 판단하겠습니다.', '조금씩 쌓아 가는 쪽이 편합니다.'],
    cold: ['밀린 쪽과 손잡을 생각은 없습니다.', '지금은 관계를 새로 열기 어렵습니다.', '서두르지 않고 지켜보겠습니다.'],
  },
  경쟁형: {
    warm: ['당신과 손잡으면 판이 커집니다.', '함께라면 더 크게 벌 수 있습니다.', '서로 힘을 보태면 좋겠습니다.'],
    neutral: ['이 판에서 누가 남을지 궁금합니다.', '이번 판의 주인공을 가려 봅시다.', '판이 커지는 쪽으로 움직이겠습니다.'],
    cold: ['이번엔 밀릴 생각이 없습니다.', '양보할 생각은 없습니다.', '이번 판은 제가 가져가겠습니다.'],
  },
  외교형: {
    warm: ['우리 사이는 나쁘지 않습니다.', '지금까지 관계는 좋았습니다.', '서로 신뢰가 쌓인 사이라 반갑습니다.'],
    neutral: ['대화는 언제나 환영입니다.', '이야기는 열린 마음으로 듣겠습니다.', '먼저 이야기를 들어 보겠습니다.'],
    cold: ['말은 듣겠지만 신뢰는 따로입니다.', '지난 일이 있어 조심스럽습니다.', '관계를 되돌리려면 시간이 필요합니다.'],
  },
  균형형: {
    warm: ['서로 남는 거래라면 좋겠습니다.', '양쪽에 이득이면 좋겠습니다.', '균형이 맞는 제안이면 받아들이겠습니다.'],
    neutral: ['한쪽만 좋은 거래는 어렵습니다.', '서로 손해가 없어야 합니다.', '조건이 균형을 봐서 정하겠습니다.'],
    cold: ['쏠린 판은 오래 못 갑니다.', '지금은 균형부터 맞춰야 합니다.', '한쪽으로 기운 상태로는 어렵습니다.'],
  },
};

/** 성향별 마무리 한 마디 — 사실 문장이 없을 때만 붙인다(전부 존댓말) */
const HABIT_LINE: Record<PersonaLabel, string> = {
  경제형: '값을 맞춰 오시면 받아들이겠습니다.',
  발전형: '다음 라운드 생산을 보고 정하겠습니다.',
  경쟁형: '판을 키울 자신이 있으시면 말을 걸어 주세요.',
  외교형: '서로 남는 장사면 좋겠습니다.',
  균형형: '한쪽으로 쏠리지 않게 하겠습니다.',
};

/**
 * v9.4 — 같은 나라가 같은 첫 문장을 연속으로 쓰지 않게 최근 대사를 기억한다.
 * 나라별로 최근 2개를 남기고, 후보(3개) 중 그 둘에 없는 것을 고른다.
 * → 연속 중복 0. (3개를 모두 기억하면 후보가 떨어지므로 2개만 남긴다)
 */
const RECENT_MAX = 2;
const recentOpeners: Partial<Record<CountryId, string[]>> = {};

function freshOpener(countryId: CountryId, label: PersonaLabel, tone: RelTone): string {
  const pool = OPENERS[label][tone];
  const used = recentOpeners[countryId] ?? [];
  const pick = pool.find((line) => !used.includes(line)) ?? pool[0];
  recentOpeners[countryId] = [...used.filter((line) => line !== pick), pick].slice(-RECENT_MAX);
  return pick;
}

/** 단위 시험·확인용 — 지금까지 같은 나라에 쓴 최근 첫 문장 */
export function recentPersonaOpeners(countryId: CountryId): string[] {
  return [...(recentOpeners[countryId] ?? [])];
}

/** 단위 시험용 — 성향·관계별 첫 문장 후보(전부 존댓말인지 검사한다) */
export function personaOpenerPool(label: PersonaLabel, tone: RelTone): string[] {
  return [...OPENERS[label][tone]];
}

const RES_ORDER: ResourceKey[] = ['money', 'food', 'energy', 'tech'];

function icons(keys: ResourceKey[]): string {
  return keys.map((k) => RESOURCE_LABEL[k].icon).join('');
}

function subject(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '가';
  return (code - 0xac00) % 28 === 0 ? '가' : '이';
}

export type PersonaPhase = 'offer' | 'incoming' | 'accepted' | 'refused' | 'counter' | 'blocked';

export interface PersonaCtx {
  kind: 'trade' | 'alliance' | 'aid';
  phase: PersonaPhase;
  /** 엔진이 돌려준 거절·차단 사유 — 있으면 그대로 인용한다 */
  reason?: string;
}

/**
 * 협상 대사 1~2문장.
 * 첫 문장은 성향·관계 말투, 둘째 문장은 엔진 상태에서 확인되는 사실 하나.
 */
export function personaLine(game: GameState, me: Player, targetId: string, ctx: PersonaCtx): string {
  const target = playerOf(game, targetId);
  if (!target || target.id === me.id) return '';
  const persona = personaFor(target);
  const rel = relationOf(game, me.id, target.id);
  const tone: RelTone = rel.score >= 2 ? 'warm' : rel.score <= -2 ? 'cold' : 'neutral';
  const opener = freshOpener(target.country, persona.label, tone);
  const fact = factLine(game, me, target, ctx);
  if (!fact) return `${opener} ${HABIT_LINE[persona.label]}`;
  return `${opener} ${fact}`;
}

/** 실제 엔진 상태에서만 만들어지는 사실 문장 */
function factLine(game: GameState, me: Player, target: Player, ctx: PersonaCtx): string {
  const short = country(target.country).short;
  const trades = Math.max(me.tradeCounts?.[target.id] ?? 0, target.tradeCounts?.[me.id] ?? 0);
  const rankList = starRank(game);
  const rank = rankList.findIndex((p) => p.id === target.id) + 1;
  const betray =
    game.lastBetrayal &&
    ((game.lastBetrayal.byId === target.id && game.lastBetrayal.toId === me.id) ||
      (game.lastBetrayal.toId === target.id && game.lastBetrayal.byId === me.id))
      ? game.lastBetrayal
      : null;
  const allySince = target.allySince?.[me.id];
  const allyNow = isAllied(game, me.id, target.id);
  const noAlly = relationOf(game, me.id, target.id).noAllyUntil;
  const aidLast = target.aidLastRound?.[me.id] ?? me.aidLastRound?.[target.id];
  const wants = tradeDemand(game, target).wants;

  if (ctx.phase === 'blocked') {
    return ctx.reason ? `지금은 어렵습니다 — ${ctx.reason}` : `${short}${subject(short)} 지금은 응할 수 없습니다.`;
  }

  if (ctx.kind === 'trade') {
    const record =
      trades > 0
        ? `우리는 이미 ${trades}번 교역했습니다.`
        : '아직 우리 사이 교역 기록은 없습니다.';
    if (ctx.phase === 'refused') {
      return ctx.reason ? `이번 조건은 어렵습니다 — ${ctx.reason}` : '이번 조건은 제게 남는 게 없습니다.';
    }
    if (ctx.phase === 'accepted') {
      return `이번 거래로 ${trades}번째 교역이 됐습니다.`;
    }
    const ask = wants.length ? ` 지금 저희가 찾는 건 ${icons(wants)}입니다.` : '';
    return `${record} 현재 ${rank}위 ⭐${target.stars}.${ask}`;
  }

  if (ctx.kind === 'alliance') {
    if (ctx.phase === 'refused') {
      return ctx.reason ? `동맹은 지금 어렵습니다 — ${ctx.reason}` : '동맹은 지금 어렵습니다.';
    }
    if (allyNow) return `R${allySince ?? game.round}부터 동맹 중입니다.`;
    if (noAlly >= game.round) return `R${noAlly + 1}까지는 재동맹이 어렵습니다.`;
    if (betray) return `R${betray.round}의 일은 아직 기억하고 있습니다.`;
    const slots = (target.allyIds ?? []).length;
    return `동맹 자리는 ${slots}/${RULES.alliance.max}입니다 — 현재 ${rank}위 ⭐${target.stars}.`;
  }

  // aid
  if (ctx.phase === 'accepted') {
    return allyNow ? '동맹끼리 주고받는 건 언제나 좋습니다.' : '이번 원조는 기록해 두겠습니다.';
  }
  if (ctx.phase === 'refused') {
    return ctx.reason ? `원조는 어렵습니다 — ${ctx.reason}` : '지금은 원조할 여유가 없습니다.';
  }
  if (aidLast !== undefined) {
    return `R${aidLast}에 원조를 주고받았습니다 — 같은 나라와는 ${RULES.aid.cooldownRounds}라운드 뒤에 다시 가능합니다.`;
  }
  if (allyNow) return '아직 우리 사이 원조 기록은 없습니다.';
  return `원조는 동맹국끼리만 할 수 있습니다 — 우리는 아직 동맹이 아닙니다.`;
}

/** 수락 직후 배너 옆에 붙는 한 줄 */
export function personaAcceptedLine(game: GameState, me: Player, targetId: string, kind: 'trade' | 'alliance' | 'aid'): string {
  return personaLine(game, me, targetId, { kind, phase: 'accepted' });
}

/** 거절 사유 팝업에 붙는 한 줄 — 엔진 사유를 그대로 인용한다 */
export function personaRefusedLine(
  game: GameState,
  me: Player,
  targetId: string,
  kind: 'trade' | 'alliance' | 'aid',
  reason?: string,
): string {
  return personaLine(game, me, targetId, { kind, phase: 'refused', reason });
}

/* ───────────── v9.1 시작 세계 정세 브리핑 ───────────── */

export interface BriefTeam {
  country: CountryId;
  short: string;
  specialty: ResourceKey;
  specialtyLabel: string;
  label: PersonaLabel;
}

export interface BriefGroup {
  key: ResourceKey;
  label: string;
  count: number;
  names: string[];
}

export interface BriefModel {
  teams: BriefTeam[];
  /** 특화 자원별 참가국 묶음 — 팝업 카드가 자체 SVG 아이콘으로 그린다 */
  groups: BriefGroup[];
  /** 2~3줄 — 참가국 특화 구도와 규칙 일정만 말한다(승률 예측 같은 추측 없음) */
  lines: string[];
}

/**
 * v9.3 — 새 판 브리핑을 팝업 카드로 그리기 위한 모델.
 * 참가 4개국은 국기·특화 아이콘·성향 라벨(엔진 style 기준)로, 글은 3줄까지만.
 * 특화 구도는 groups로 넘겨 화면이 아이콘+이름으로 그린다(문자열 이모지 없음).
 */
export function worldBriefModel(game: GameState): BriefModel {
  const teams: BriefTeam[] = game.players.map((p) => {
    const d = country(p.country);
    return {
      country: p.country,
      short: d.short,
      specialty: d.specialty,
      specialtyLabel: d.specialtyLabel,
      label: styleLabel(p.style),
    };
  });
  const groups: BriefGroup[] = RES_ORDER.map((k) => ({
    key: k,
    label: RESOURCE_LABEL[k].name,
    count: teams.filter((t) => t.specialty === k).length,
    names: teams.filter((t) => t.specialty === k).map((t) => t.short),
  })).filter((g) => g.count > 0);
  const comp = groups.map((g) => `${g.label} ${g.count}개국(${g.names.join('·')})`).join(' · ');
  const names = teams.map((t) => t.short).join(' · ');
  const firstBid = RULES.contract.rounds[0];
  return {
    teams,
    groups,
    lines: [
      `R1 — ${names} ${teams.length}개국 대표단이 한자리에 모였습니다.`,
      `특화 구도는 ${comp}.`,
      `첫 특별 계약 R${firstBid} · 첫 동맹 별 +1 · 신규 교역 별 +2 · 유지비는 R10까지 오릅니다.`,
    ],
  };
}

/**
 * 새 판 브리핑 2~3줄 — 참가 4개국의 특화 구도와 규칙 일정만 말한다.
 * (승률 예측 같은 추측은 넣지 않는다)
 */
export function worldBrief(game: GameState): string[] {
  return worldBriefModel(game).lines;
}
