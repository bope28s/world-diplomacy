import type { WorldEvent } from '../types';

/**
 * 세계 이벤트 — 라운드당 1개, 단일 효과만.
 * 팝업 없이 메인 화면 뉴스 한 줄로만 알린다.
 */
export const EVENT_POOL: WorldEvent[] = [
  {
    id: 'good-harvest',
    title: '대풍년',
    icon: '🌾',
    detail: '곡물이 넘칩니다. 이번 라운드 모든 나라 식량 생산 +2.',
    tone: 'good',
    produce: { food: 2 },
  },
  {
    id: 'climate-hit',
    title: '기후 재해',
    icon: '🌪️',
    detail: '흉작과 물류 차질. 이번 라운드 모든 나라 식량 생산 −2 (브라질 면제).',
    tone: 'bad',
    produce: { food: -2 },
    climateImmune: 'BR',
  },
  {
    id: 'oil-shock',
    title: '오일 쇼크',
    icon: '🛢️',
    detail: '에너지 값이 폭등합니다. 이번 라운드 에너지 시장 매수 +2.',
    tone: 'bad',
    buyMod: { energy: 2 },
  },
  {
    id: 'ai-boom',
    title: 'AI 붐',
    icon: '🤖',
    detail: '기술 수요가 폭발합니다. 이번 라운드 기술 생산 +1, 기술 판매 +1.',
    tone: 'good',
    produce: { tech: 1 },
    sellMod: { tech: 1 },
  },
  {
    id: 'rate-hike',
    title: '금리 인상',
    icon: '🏦',
    detail: '자금 조달이 비싸집니다. 이번 라운드 국가 발전 자금 비용 +25%.',
    tone: 'bad',
    devCostRate: 1.25,
  },
  {
    id: 'tourism-boom',
    title: '관광 특수',
    icon: '✈️',
    detail: '사람과 돈이 몰립니다. 이번 라운드 모든 나라 자금 생산 +2.',
    tone: 'good',
    produce: { money: 2 },
  },
  {
    id: 'free-trade',
    title: '자유무역',
    icon: '📜',
    detail: '무역 장벽이 낮아집니다. 이번 라운드 무역 체결 시 양국 자금 +2.',
    tone: 'good',
    tradeBonus: 2,
  },
  {
    id: 'strait-tension',
    title: '해협 긴장',
    icon: '🚢',
    detail: '주요 항로가 막힙니다. 이번 라운드 식량 매수 +1, 에너지 매수 +1.',
    tone: 'bad',
    buyMod: { food: 1, energy: 1 },
  },
  {
    id: 'chip-boom',
    title: '반도체 호황',
    icon: '💠',
    detail: '기술 수출국에 특수. 이번 라운드 기술 생산 +1, 기술 판매 +1.',
    tone: 'good',
    produce: { tech: 1 },
    sellMod: { tech: 1 },
  },
  {
    id: 'grain-crisis',
    title: '곡물 위기',
    icon: '🚫',
    detail: '식량이 무기가 됩니다. 이번 라운드 식량 생산 −1, 식량 매수 +2.',
    tone: 'bad',
    produce: { food: -1 },
    buyMod: { food: 2 },
  },
];

export function eventById(id: string): WorldEvent | undefined {
  return EVENT_POOL.find((e) => e.id === id);
}
