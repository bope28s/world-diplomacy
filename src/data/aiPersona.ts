import type { CountryId, DipMemoryKind, GameState, Player, ResourceKey } from '../types';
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
    warm: ['값이 맞았습니다.', '지난 거래는 셈이 맞았어요.', '서로 계산이 통했어요.'],
    neutral: ['숫자부터 보겠습니다.', '조건을 정리해 보겠습니다.', '계산이 먼저입니다.'],
    cold: ['지난 셈이 아직 남았습니다.', '지난 계산은 기억합니다.', '조건을 꼼꼼히 보겠습니다.'],
  },
  발전형: {
    warm: ['함께 크면 좋겠습니다.', '같이 성장해서 반갑습니다.', '서로 도움이 되면 좋겠습니다.'],
    neutral: ['다음 생산이 먼저입니다.', '생산을 보고 판단하겠습니다.', '조금씩 쌓아 가겠습니다.'],
    cold: ['지금은 관계를 열기 어렵습니다.', '서두르지 않겠습니다.', '조용히 지켜보겠습니다.'],
  },
  경쟁형: {
    warm: ['손잡으면 판이 커집니다.', '함께라면 더 크게 법니다.', '서로 힘을 보태면 좋겠습니다.'],
    neutral: ['누가 남을지 궁금합니다.', '판의 주인공을 가려 봅시다.', '판을 키우겠습니다.'],
    cold: ['밀릴 생각이 없습니다.', '양보는 없습니다.', '이번 판은 제가 가져갑니다.'],
  },
  외교형: {
    warm: ['우리는 나쁘지 않습니다.', '관계가 좋았습니다.', '신뢰가 쌓였으면 좋겠습니다.'],
    neutral: ['대화를 환영합니다.', '이야기를 듣겠습니다.', '열린 마음으로 보겠습니다.'],
    cold: ['듣기는 하겠습니다.', '지난 일은 따로입니다.', '시간이 필요합니다.'],
  },
  균형형: {
    warm: ['서로 남았으면 좋겠습니다.', '양쪽 이득이면 좋겠습니다.', '균형이라면 받겠습니다.'],
    neutral: ['한쪽만 좋으면 어렵습니다.', '손해가 없어야 합니다.', '균형을 보고 정하겠습니다.'],
    cold: ['쏠린 판은 싫습니다.', '균형부터 맞춥시다.', '기운 상태로는 어렵습니다.'],
  },
};

/** 성향별 마무리 한 마디 — 사실 문장이 없을 때만 붙인다(전부 존댓말) */
const HABIT_LINE: Record<PersonaLabel, string> = {
  경제형: '값을 맞춰 주세요.',
  발전형: '생산을 보고 정하겠습니다.',
  경쟁형: '말을 걸어 주세요.',
  외교형: '서로 남는 장사면 좋겠습니다.',
  균형형: '균형을 보겠습니다.',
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


export type PersonaPhase = 'offer' | 'incoming' | 'accepted' | 'refused' | 'counter' | 'blocked';

export interface PersonaCtx {
  kind: 'trade' | 'alliance' | 'aid';
  phase: PersonaPhase;
  /** 엔진이 돌려준 거절·차단 사유 — 있으면 그대로 인용한다 */
  reason?: string;
  /**
   * v11.0 — 이번 판정에서 **실제로 작동한** 외교 기억만 넘어온다(engine의 `data.memory`).
   * 값이 없으면 기억을 말하지 않는다 — 일어나지 않은 일을 언급하지 않기 위한 장치다.
   */
  memory?: DipMemoryKind;
}

/** 기억 대사 — 그 기억이 실제로 판정에 작용했을 때만 만들어진다 */
const MEMORY_LINE: Record<DipMemoryKind, string> = {
  tradeCrisis: '지난번 유지비 위기를 교역으로 넘겨 주셔서 기억하고 있습니다.',
  aidCrisis: '위기 때 보내 주신 원조는 잊지 않았습니다.',
  steadyTrade: '우리는 꾸준히 서로 남는 거래를 해 왔습니다.',
  betrayal: '지난 배신은 아직 기억하고 있습니다.',
};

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
  // v11.0 — 실제로 작동한 기억이 있으면 그 사실을 먼저 말한다
  if (ctx.memory) return `${opener} ${MEMORY_LINE[ctx.memory]}`;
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
    return ctx.reason ? `지금은 어렵습니다 — ${ctx.reason}` : `${short}은 응할 수 없습니다.`;
  }

  if (ctx.kind === 'trade') {
    const record = trades > 0 ? `우리는 ${trades}번 교역했습니다.` : '아직 교역 기록은 없습니다.';
    if (ctx.phase === 'refused') {
      return ctx.reason ? `조건이 안 맞습니다 — ${ctx.reason}` : '남는 게 없습니다.';
    }
    if (ctx.phase === 'accepted') {
      return `이번이 ${trades}번째 교역입니다.`;
    }
    const ask = wants.length ? ` ${icons(wants)} 원합니다.` : '';
    return `${record} ${rank}위 ⭐${target.stars}.${ask}`;
  }

  if (ctx.kind === 'alliance') {
    if (ctx.phase === 'refused') {
      return ctx.reason ? `지금은 어렵습니다 — ${ctx.reason}` : '동맹은 어렵습니다.';
    }
    if (allyNow) return `R${allySince ?? game.round}부터 동맹입니다.`;
    if (noAlly >= game.round) return `R${noAlly + 1}까지 재동맹 불가입니다.`;
    if (betray) return `R${betray.round}의 일은 기억합니다.`;
    const slots = (target.allyIds ?? []).length;
    return `동맹 자리 ${slots}/${RULES.alliance.max} · ${rank}위 ⭐${target.stars}.`;
  }

  // aid
  if (ctx.phase === 'accepted') {
    return allyNow ? '동맹끼리 반갑습니다.' : '기록해 두겠습니다.';
  }
  if (ctx.phase === 'refused') {
    return ctx.reason ? `지금은 어렵습니다 — ${ctx.reason}` : '지금은 여유가 없습니다.';
  }
  if (aidLast !== undefined) {
    return `R${aidLast} 원조 완료 · ${RULES.aid.cooldownRounds}라운드 뒤 가능합니다.`;
  }
  if (allyNow) return '아직 원조 기록은 없습니다.';
  return '원조는 동맹끼리만 가능합니다.';
}

/** 수락 직후 배너 옆에 붙는 한 줄 */
export function personaAcceptedLine(
  game: GameState,
  me: Player,
  targetId: string,
  kind: 'trade' | 'alliance' | 'aid',
  memory?: DipMemoryKind,
): string {
  return personaLine(game, me, targetId, { kind, phase: 'accepted', memory });
}

/** 거절 사유 팝업에 붙는 한 줄 — 엔진 사유를 그대로 인용한다 */
export function personaRefusedLine(
  game: GameState,
  me: Player,
  targetId: string,
  kind: 'trade' | 'alliance' | 'aid',
  reason?: string,
  memory?: DipMemoryKind,
): string {
  return personaLine(game, me, targetId, { kind, phase: 'refused', reason, memory });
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
  const firstBid = RULES.contract.rounds[0];
  void firstBid;
  return {
    teams,
    groups,
    // v11.0 — 중복 2줄(R1 · 4개국 / 특화 ...)을 지우고 쉬운 2줄만 남긴다
    lines: [`처음 교역한 나라마다 ⭐+${RULES.stars.newPartner} · 첫 동맹 ⭐+${RULES.alliance.firstStar}`, `3·6·9라운드 특별 계약 입찰 진행`],
  };
}

/**
 * 새 판 브리핑 2~3줄 — 참가 4개국의 특화 구도와 규칙 일정만 말한다.
 * (승률 예측 같은 추측은 넣지 않는다)
 */
export function worldBrief(game: GameState): string[] {
  return worldBriefModel(game).lines;
}
