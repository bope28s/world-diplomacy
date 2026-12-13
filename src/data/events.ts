import type { WorldEvent } from '../types';

/**
 * 세계 이벤트 — 2·5·8라운드에만, 이벤트당 명확한 효과 1개.
 * 팝업 없이 메인 화면 속보/브리핑으로만 알린다.
 */
export const EVENT_POOL: WorldEvent[] = [
  {
    id: 'good-harvest',
    title: '대풍년',
    icon: '🌾',
    detail: '이번 라운드 모든 나라 식량 생산 +2.',
    tone: 'good',
    produce: { food: 2 },
  },
  {
    id: 'climate-hit',
    title: '기후 재해',
    icon: '🌪️',
    detail: '이번 라운드 모든 나라 식량 생산 −2 (브라질 면제).',
    tone: 'bad',
    produce: { food: -2 },
    climateImmune: 'BR',
  },
  {
    id: 'oil-shock',
    title: '오일 쇼크',
    icon: '🛢️',
    detail: '이번 라운드 에너지 시장 매수 +2.',
    tone: 'bad',
    buyMod: { energy: 2 },
  },
  {
    id: 'ai-boom',
    title: 'AI 붐',
    icon: '🤖',
    detail: '이번 라운드 모든 나라 기술 생산 +1.',
    tone: 'good',
    produce: { tech: 1 },
  },
  {
    id: 'rate-hike',
    title: '금리 인상',
    icon: '🏦',
    detail: '이번 라운드 국가 발전 자금 비용 +25%.',
    tone: 'bad',
    devCostRate: 1.25,
  },
  {
    id: 'tourism-boom',
    title: '관광 특수',
    icon: '✈️',
    detail: '이번 라운드 모든 나라 자금 생산 +2.',
    tone: 'good',
    produce: { money: 2 },
  },
  {
    id: 'free-trade',
    title: '자유무역',
    icon: '📜',
    detail: '이번 라운드 무역 체결 시 양국 자금 +2.',
    tone: 'good',
    tradeBonus: 2,
  },
  {
    id: 'strait-tension',
    title: '해협 긴장',
    icon: '🚢',
    detail: '이번 라운드 식량·에너지 시장 매수 +1.',
    tone: 'bad',
    buyMod: { food: 1, energy: 1 },
  },
];

export function eventById(id: string): WorldEvent | undefined {
  return EVENT_POOL.find((e) => e.id === id);
}
