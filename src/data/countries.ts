import type { CountryDef, CountryId } from '../types';
import { BALANCE } from './rules';

/**
 * 참가 8개국 — v6.3 시작 자원. 핵심 원칙: **어느 나라도 1턴에 곧바로 발전할 수 없다.**
 * Lv.2 발전 비용이 💰5 ⚡2 🔬2이므로, 시작 에너지+기술 합을 3 이하로 묶어 첫 턴에는
 * 무역(신규 교역 ⭐+2)·동맹(첫 동맹 ⭐+1)·시장 구매·원조를 먼저 고민하게 만든다.
 * (money/food/energy/tech)
 *   KR 6/4/1/2 · US 4/3/0/1 · CN 2/4/2/1 · DE 7/3/0/2
 *   BR 4/6/1/0 · SA 5/3/2/0 · ZA 2/4/2/1 · AU 5/5/1/0
 * 1라운드 시작 때 기본 생산이 한 번 들어가므로, 생산 후에도 에너지나 기술 한쪽이 2 미만이거나
 * (CN·ZA는) 자금이 발전비에 못 미치도록 맞췄다 — 8개국 모두 1턴 발전 불가.
 * 기본 생산은 v6.1과 같고, 국가마다 고유 능력 1개(미국 시장 구매 −1, 중국 발전 자금 −1, 독일 유지비 절감,
 * 사우디 에너지 계약 보너스, 호주 원조 보너스, 브라질 곡물 수출국, 남아공 발전 보너스 선택).
 * v7.0 호주만 BALANCE.auVariant에 따라 생산·시작 자원이 바뀐다(A 원본 / B 기본 · C 식량).
 */
export const COUNTRIES: Record<CountryId, CountryDef> = {
  KR: {
    id: 'KR',
    name: '대한민국',
    short: '한국',
    flag: '🇰🇷',
    capital: '서울',
    lon: 127.0,
    lat: 37.5,
    color: '#5b8dff',
    specialty: 'tech',
    specialtyLabel: '기술',
    tagline: '기술은 넘치고 밥상은 비는 나라',
    produce: { money: 3, food: 1, energy: 1, tech: 3 },
    start: { money: 8, food: 4, energy: 0, tech: 2 },
    ability: '기술 수출 자금 +1',
    abilityDetail:
      '다른 나라에 기술을 순수하게 2개 이상 주는 직접 무역(받는 기술은 빼고 계산)이 성사되면 자금 +1. 기술 3 생산으로 세계 최대 기술 수출국.',
    labelDx: -14,
    labelDy: -30,
  },
  US: {
    id: 'US',
    name: '미국',
    short: '미국',
    flag: '🇺🇸',
    capital: '워싱턴 D.C.',
    lon: -77.0,
    lat: 38.9,
    color: '#ff7a6b',
    specialty: 'money',
    specialtyLabel: '자금',
    tagline: '자본과 기술로 판을 사는 패권국',
    produce: { money: 3, food: 2, energy: 1, tech: 3 },
    start: { money: 4, food: 3, energy: 0, tech: 1 },
    ability: '시장 구매 −1 자금',
    abilityDetail: '국제시장에서 자원 1개를 살 때마다 1 자금을 덜 낸다. 자금 3·기술 3 생산으로 사고팔기에 강하다.',
    labelDx: 6,
    labelDy: 26,
  },
  CN: {
    id: 'CN',
    name: '중국',
    short: '중국',
    flag: '🇨🇳',
    capital: '베이징',
    lon: 116.4,
    lat: 39.9,
    color: '#ff5f6d',
    specialty: 'money',
    specialtyLabel: '자금',
    tagline: '산업으로 판을 키우는 제조 대국',
    produce: { money: 1, food: 2, energy: 2, tech: 3 },
    start: { money: 2, food: 2, energy: 2, tech: 1 },
    ability: '발전 자금 −1',
    abilityDetail: '국가 발전에 드는 자금이 1 줄어든다. 기술 3·에너지 2 생산으로 발전을 밀어붙이는 산업 대국.',
    labelDx: -8,
    labelDy: -32,
  },
  DE: {
    id: 'DE',
    name: '독일',
    short: '독일',
    flag: '🇩🇪',
    capital: '베를린',
    lon: 13.4,
    lat: 52.5,
    color: '#e9bd4c',
    specialty: 'tech',
    specialtyLabel: '기술',
    tagline: '기술로 밥상을 사 오는 산업 강국',
    produce: { money: 3, food: 1, energy: 1, tech: 3 },
    /** v7.1 — 독일 시작 식량 3 → 5 (기술 생산 3의 높은 초반 비용을 완화) */
    /** v8.0 — 시작 기술 2 → 3 (능력 재설계로 잃은 초반 발전력을 보완) */
    start: { money: 9, food: 5, energy: 0, tech: 3 },
    ability: '산업 유지비 절감',
    abilityDetail: '발전 Lv.2 이상이면 라운드 유지비의 기술이 1 줄어든다. 기술 3·식량 1 생산의 산업 강국.',
    labelDx: -8,
    labelDy: -26,
  },
  BR: {
    id: 'BR',
    name: '브라질',
    short: '브라질',
    flag: '🇧🇷',
    capital: '브라질리아',
    lon: -47.9,
    lat: -15.8,
    color: '#46c98b',
    specialty: 'food',
    specialtyLabel: '식량',
    tagline: '세계의 밥상, 농업 대국',
    produce: { money: 1, food: 5, energy: 2, tech: 1 },
    start: { money: 7, food: 6, energy: 1, tech: 0 },
    ability: '곡물 수출국',
    abilityDetail: '식량을 팔 때 자금 +1, 기후 재해로 인한 식량 생산 감소도 받지 않는다. 식량 5 생산으로 모두의 허기를 책임진다.',
    labelDx: 24,
    labelDy: 22,
  },
  SA: {
    id: 'SA',
    name: '사우디아라비아',
    short: '사우디',
    flag: '🇸🇦',
    capital: '리야드',
    lon: 46.7,
    lat: 24.7,
    color: '#2bb3c0',
    specialty: 'energy',
    specialtyLabel: '에너지',
    tagline: '기름값을 흔드는 나라',
    produce: { money: 2, food: 1, energy: 5, tech: 1 },
    start: { money: 5, food: 3, energy: 2, tech: 0 },
    ability: '에너지 계약 보너스',
    abilityDetail: '에너지 특별 계약(3·6·9R)을 수주하면 자금 +3. 식량은 없어 무역선이 목숨줄, 기술 1 생산이 발전을 받친다.',
    labelDx: 10,
    labelDy: 28,
  },
  AU: {
    id: 'AU',
    name: '호주',
    short: '호주',
    flag: '🇦🇺',
    capital: '캔버라',
    lon: 134.0,
    lat: -24.5,
    color: '#a97bff',
    specialty: 'food',
    specialtyLabel: '식량',
    tagline: '넓은 땅, 적은 사람 — 남반구의 밥상',
    produce: { money: 2, food: 3, energy: 2, tech: 1 },
    start: { money: 5, food: 5, energy: 1, tech: 0 },
    ability: '원조 중개국',
    abilityDetail: '동맹국에 원조를 보내 성사시키면 자금 +3. 식량 4 생산으로 브라질과 함께 세계의 밥상을 나누 진다.',
    labelDx: 0,
    labelDy: 26,
  },
  ZA: {
    id: 'ZA',
    name: '남아프리카공화국',
    short: '남아공',
    flag: '🇿🇦',
    capital: '프리토리아',
    lon: 28.2,
    lat: -25.7,
    color: '#ffb03a',
    specialty: 'energy',
    specialtyLabel: '에너지·기술',
    tagline: '남반구의 자원·물류 거점',
    produce: { money: 2, food: 1, energy: 3, tech: 2 },
    start: { money: 2, food: 7, energy: 2, tech: 1 },
    ability: '발전 보너스 선택',
    abilityDetail: '발전할 때 에너지·기술 중 하나를 골라 생산 +1. 더 부족한 쪽을 고르면 된다.',
    labelDx: 18,
    labelDy: 26,
  },
};

/** 후보 8개국 — 한 판에 4개국이 겨룬다(8C4 = 70조합) */
export const DEFAULT_POOL: CountryId[] = ['KR', 'US', 'CN', 'DE', 'BR', 'SA', 'ZA', 'AU'];

/* ───────────── 호주 보정안 (v7.0) ─────────────
 * v6.5 기준 호주 승률은 17.9~19.2%로 밴드(20~30%) 아래였다.
 *  · A: v6.5 그대로 — 💰2/🌾3/⚡2/🔬1 · 시작 5/5/1/0
 *  · B: 기본 기술 생산 1→2(환산 가치 18→22) + 1턴 바로 발전을 막기 위해 시작 자금 5→2
 *  · C: 기본 식량 생산 3→4
 * B·C 모두 R1 생산 후에도 발전 비용(💰5 ⚡2 🔬2)을 바로 낼 수 없다 — 첫 턴은 교역·동맹·시장·원조로 재료를 모은다.
 */
const AU_STOCK: Record<'A' | 'B' | 'C', { produce: CountryDef['produce']; start: CountryDef['start'] }> = {
  A: { produce: { money: 2, food: 3, energy: 2, tech: 1 }, start: { money: 5, food: 5, energy: 1, tech: 0 } },
  B: { produce: { money: 2, food: 3, energy: 2, tech: 2 }, start: { money: 2, food: 5, energy: 1, tech: 0 } },
  C: { produce: { money: 2, food: 4, energy: 2, tech: 1 }, start: { money: 5, food: 5, energy: 1, tech: 0 } },
};

/** 호주 보정안을 적용한다 — 시뮬레이션이 변형별로 호출하고, 실제 게임은 기본값 B를 쓴다 */
export function applyAuVariant(v: 'A' | 'B' | 'C' = BALANCE.auVariant) {
  const stock = AU_STOCK[v] ?? AU_STOCK.B;
  COUNTRIES.AU.produce = { ...stock.produce };
  COUNTRIES.AU.start = { ...stock.start };
  COUNTRIES.AU.abilityDetail =
    '동맹국에 원조를 보내 성사시키면 자금 +3. ' +
    `💰${stock.produce.money} 🌾${stock.produce.food} ⚡${stock.produce.energy} 🔬${stock.produce.tech} 생산으로 ` +
    '브라질과는 다른 결의 남반구 자원국 — 동맹을 맺고 원조로 판을 잇는다.';
}

/** 브라질 미세 보정 — AI 개선 뒤 밴드(20~30%)를 넘지 않게 하는 스위치 */
export function applyBrTweaks(opts: { food?: number; money?: number; produceFood?: number } = {}) {
  const food = opts.food ?? BALANCE.brStartFood;
  const money = opts.money ?? BALANCE.brStartMoney;
  const produceFood = opts.produceFood ?? BALANCE.brProduceFood;
  COUNTRIES.BR.start = { ...COUNTRIES.BR.start, food, money };
  COUNTRIES.BR.produce = { ...COUNTRIES.BR.produce, food: produceFood };
}

applyAuVariant(BALANCE.auVariant);
applyBrTweaks();





/** 한 판 참가국 수 */
export const MATCH_SIZE = 4;

export function country(id: CountryId): CountryDef {
  const def = COUNTRIES[id];
  if (!def) throw new Error(`알 수 없는 국가: ${id}`);
  return def;
}
