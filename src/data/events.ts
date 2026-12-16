import type { WorldEvent } from '../types';

/**
 * 세계 이벤트 — v8.0 10종. 2·5·8라운드에 하나씩, 팝업 없이 속보로만 알린다.
 * 라운드마다 '무엇이 이득인지'를 크게 바꿔 판마다 최적 행동이 달라지게 한다.
 *  · 호황/보호무역 — 시장 대신 직접 무역
 *  · 불황/금리 인상 — 발전 지연, 자금 확보 우선
 *  · 에너지·기술 혁명 — 해당 자원 생산 폭증, 팔거나 협상 재료로
 *  · 대풍년/기후 재해 — 식량 유지비 대응
 *  · 유가 충격 — 에너지 매수 비용 상승
 */
export const EVENT_POOL: WorldEvent[] = [
  {
    id: 'boom',
    title: '세계 호황',
    icon: '📈',
    detail: '무역 성사 시 양국 💰+3 · 매도가 −1',
    tone: 'good',
    tradeBonus: 3,
    sellMod: { food: -1, energy: -1, tech: -1 },
  },
  {
    id: 'recession',
    title: '세계 불황',
    icon: '📉',
    detail: '발전 자금 +50% · 교역·시장이 유리',
    tone: 'bad',
    devCostRate: 1.5,
  },
  {
    id: 'energy-rev',
    title: '에너지 혁명',
    icon: '⚡',
    detail: '모든 나라 ⚡ 생산 +2 · ⚡ 매도 +1',
    tone: 'good',
    produce: { energy: 2 },
    sellMod: { energy: 1 },
  },
  {
    id: 'tech-rev',
    title: '기술 혁명',
    icon: '🔬',
    detail: '모든 나라 🔬 생산 +2 · 🔬 매도 +1',
    tone: 'good',
    produce: { tech: 2 },
    sellMod: { tech: 1 },
  },
  {
    id: 'protection',
    title: '보호무역',
    icon: '🧱',
    detail: '시장 매수 +2 · 매도 −1 · 직접 무역 유리',
    tone: 'bad',
    buyMod: { food: 2, energy: 2, tech: 2 },
    sellMod: { food: -1, energy: -1, tech: -1 },
  },
  {
    id: 'harvest',
    title: '대풍년',
    icon: '🌾',
    detail: '모든 나라 🌾 생산 +3 · 🌾 매도 −1',
    tone: 'good',
    produce: { food: 3 },
    sellMod: { food: -1 },
  },
  {
    id: 'climate',
    title: '기후 재해',
    icon: '🌪️',
    detail: '모든 나라 🌾 생산 −2 (브라질 면제) · 🌾 매수 +1',
    tone: 'bad',
    produce: { food: -2 },
    buyMod: { food: 1 },
    climateImmune: 'BR',
  },
  {
    id: 'oil-shock',
    title: '유가 충격',
    icon: '🛢️',
    detail: '⚡ 매수 +2 · 보유국 매도 +1',
    tone: 'bad',
    buyMod: { energy: 2 },
    sellMod: { energy: 1 },
  },
  {
    id: 'rate-hike',
    title: '금리 인상',
    icon: '🏦',
    detail: '발전 자금 +25% · 모든 나라 💰 생산 −1',
    tone: 'bad',
    devCostRate: 1.25,
    produce: { money: -1 },
  },
  {
    id: 'tourism',
    title: '관광 특수',
    icon: '✈️',
    detail: '모든 나라 💰 생산 +3',
    tone: 'good',
    produce: { money: 3 },
  },
];

export function eventById(id: string): WorldEvent | undefined {
  return EVENT_POOL.find((e) => e.id === id);
}
